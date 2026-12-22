import { instruments, phrase, label, defaultGate } from '../atelier/palette.js'
import { artwork } from '../atelier/art.mjs'
import { circuitArt } from './plugins/circuit-art.js'
import { playableMidi, pluginNotes } from './plugins/vx.js'
import { readSample, sampleWav } from './plugins/circuit-sampler.js'
import { escape as esc } from './views.js'
import { samplerMarkup, samplerEditor } from './sampler.js'

export function demoPart(index, root = 60) {
  if (index == null)
    return [0, 4, 7, 12].map((d, i) => ({
      pitch: Math.min(127, root + d),
      start: i,
      duration: 0.8,
      velocity: 0.78,
    }))
  const steps = phrase(index)
  return steps.flatMap((keys, i) =>
    keys.map((pitch) => {
      let ticks = Math.min(16 - i, index >= 18 ? 0.75 : defaultGate(index))
      for (let j = i + 1; j < i + ticks; j++) if (steps[j].includes(pitch)) ticks = j - i
      return {
        pitch,
        start: i / 4,
        duration: ticks / 4,
        velocity: (i % 4 === 0 ? 110 : i % 2 === 0 ? 93 : 78) / 127,
      }
    }),
  )
}

// Keep late clips aligned without allocating silence from the start of the song.
export function partFor(notes, bpm, preview) {
  const rows = notes.filter((n) => n.velocity > 0)
  if (!rows.length) throw Error('Select a MIDI track containing audible notes.')
  const offset = rows.reduce((a, n) => Math.min(a, n.start), Infinity)
  const end = preview ? Math.min(4, bpm / 15) : Infinity
  const part = []
  let length = 0
  for (const row of rows) {
    const start = row.start - offset
    if (start >= end) continue
    const duration = Math.min(row.duration, end - start)
    part.push({ ...row, start, duration })
    length = Math.max(length, start + duration)
    if (part.length > 8192) throw Error('Choose a shorter part with up to 8,192 notes.')
  }
  const duration = (length * 60) / bpm + (preview ? 0.65 : 2.5)
  if (duration > 180)
    throw Error('Choose a shorter MIDI part. The render limit is 3 minutes including the tail.')
  return { offset, bpm, notes: part, duration }
}

async function synthesize(api, options, signal) {
  const engine = await api.atelierEngine()
  signal.throwIfAborted()
  const worker = new Worker(new URL('./atelier-worker.js', import.meta.url), { type: 'module' })
  let abort
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      worker.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data.bytes))
      worker.onerror = (e) => {
        e.preventDefault()
        reject(Error(e.message || 'Could not start the Atelier engine.'))
      }
      worker.postMessage({ engine, options })
    })
  } finally {
    signal.removeEventListener('abort', abort)
    worker.terminate()
  }
}

export function openSoundBank({
  model,
  sampler,
  audioClip,
  index,
  api,
  modal,
  dialog,
  project,
  selected,
  getAudio,
  level,
  decode,
  print,
  voice,
  back,
}) {
  const kit = !!model || sampler
  const targets = project.tracks.flatMap((t, i) => (playableMidi(t) ? [{ name: t.name, i }] : []))
  let patch = instruments[index] || instruments[0],
    sample,
    source,
    busy = false
  const controller = new AbortController()
  modal(
    sampler ? 'Sampler' : kit ? 'Circuit · ' + model.title : 'CURE8 Atelier',
    `
  <section id="soundBank" ${kit ? 'class="isSample"' : ''}>
   ${kit ? '' : `<div class="bankPatches" aria-label="Atelier instruments">${instruments.map((p) => `<button data-sound="${p.index}" style="--swatch:${p.color}"><i></i><span translate="no">${p.name}</span><small>${p.family}</small></button>`).join('')}</div>`}
   <div class="bankBody">
     ${sampler ? samplerMarkup(!!audioClip) : '<div class="bankArt" aria-hidden="true"></div><h3 translate="no"></h3><p class="bankInfo"></p>'}
     ${
       kit
         ? `<label>Recording · 15 seconds or less<input id="bankFile" type="file" accept="audio/*,.wav,.aif,.aiff,.caf"></label>
       <label for="bankRoot">Recorded pitch · MIDI note</label>
       <select id="bankRoot">${Array.from({ length: 128 }, (_, i) => `<option value="${i}" ${i === 60 ? 'selected' : ''}>${['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][i % 12]}${Math.floor(i / 12) - 1} · ${i}</option>`).join('')}</select>`
         : '<div class="bankKnobs"><label>Tone<input type="range" id="bankTone" value="100"></label><label>Width<input type="range" id="bankWidth" value="32"></label></div>'
     }
     ${sampler ? '<button id="openPhrase">Play it with your voice <span>Sing, beatbox or import a guide →</span></button>' : ''}
     <label for="bankSource">MIDI source</label><select id="bankSource">
       <option value="">Example phrase</option>
       ${targets.map(({ name, i }) => `<option value="${i}" ${i === selected ? 'selected' : ''} translate="no">${i + 1} · ${esc(name)}</option>`).join('')}
     </select>
     <label for="bankBits">Render quality</label><select id="bankBits">
       <option value="24">24-bit PCM · studio</option>
       <option value="16">16-bit PCM · compact</option>
     </select>
     <p id="bankHint"></p>
     <div class="row"><button id="bankBack">${sampler ? 'Device' : kit ? 'Circuit' : 'Extensions'}</button><span class="push"></span><button id="bankPlay">Audition</button><button class="primary" id="bankPrint">Render to track</button></div>
     <div id="bankStatus" role="status"></div>
   </div>
  </section>`,
  )
  const root = dialog.querySelector('#soundBank')
  const q = (selector) => root.querySelector(selector)
  const status = q('#bankStatus'),
    button = q('#bankPlay')
  const active = () => root.isConnected && dialog.open && !controller.signal.aborted
  function stop() {
    if (source) {
      source.onended = null
      source.stop()
      source.disconnect()
      source = null
    }
    button.textContent = 'Audition'
  }
  function close() {
    if (dialog.open && root.isConnected) return
    dialog.removeEventListener('close', close)
    controller.abort()
    stop()
  }
  dialog.addEventListener('close', close)
  function changeSound() {
    stop()
    if (!sampler) {
      root.style.setProperty('--patch', kit ? model.accent : patch.color)
      q('.bankArt').innerHTML = kit ? circuitArt(model.id) : artwork(patch)
      q('h3').textContent = kit ? model.source + ' · Sampler' : label(patch.index) + ' / ' + patch.name
      q('.bankInfo').textContent = kit
        ? 'Choose your own note or drum hit. Set its recorded pitch to play the MIDI part with this recording.'
        : patch.description
      for (const b of root.querySelectorAll('[data-sound]'))
        b.setAttribute('aria-pressed', String(+b.dataset.sound === patch.index))
    }
    q('#bankHint').textContent =
      q('#bankSource').value === ''
        ? 'Adds the example MIDI and its audio together.'
        : 'Keeps the original MIDI on a muted track. Undo restores it.'
    status.textContent = ''
  }
  const err = (e) => {
    if (active()) status.textContent = e.message
  }
  async function guard(fn) {
    if (busy) return
    busy = true
    root.inert = true
    try {
      await fn()
    } catch (e) {
      err(e)
    } finally {
      root.inert = false
      busy = false
    }
  }
  async function load(file) {
    stop()
    if (!file) return
    status.textContent = 'Reading recording…'
    sample = await readSample(file, getAudio())
    if (!active()) return
    editor?.setBuffer(sample, file.name)
    status.textContent = sample.duration.toFixed(2) + ' s · Ready'
  }
  const editor = sampler
    ? samplerEditor({
        root,
        getAudio,
        stop,
        guard,
        load,
        clip: audioClip,
        bpm: project.bpm,
        preview: (pitch) => run(true, pitch),
      })
    : null
  if (kit) q('#bankFile').onchange = () => guard(() => load(q('#bankFile').files[0]))
  if (editor) q('#openPhrase').onclick = () => guard(async () => {
    stop()
    const source = editor.source()
    const { openPhrase } = await import('./phrase-panel.js')
    if (!active()) return
    openPhrase({
      bank: root, dialog, project, active, api, level, signal: controller.signal, ctx: getAudio(),
      source, name: q('#sampleName').textContent.slice(0, 48),
      settings: { ...editor.settings(), bpm: project.bpm, root: +q('#bankRoot').value, bits: +q('#bankBits').value },
      ...voice,
    })
  })
  async function run(preview, pitch) {
    if (preview && source && pitch == null) return stop()
    stop()
    const wave = editor?.source() ?? sample
    if (kit && !wave) throw Error('Choose a recording first.')
    const ctx = getAudio()
    if (preview) await ctx.resume()
    if (!active()) return
    const selected = q('#bankSource').value
    const lane = selected === '' ? null : project.tracks[+selected]
    const key = kit ? Number(q('#bankRoot').value) : 60
    const notes =
      pitch != null
        ? [{ pitch, start: 0, duration: project.bpm / 60, velocity: 0.86 }]
        : lane
          ? pluginNotes(lane)
          : demoPart(kit ? null : patch.index, key)
    const part = partFor(notes, project.bpm, preview)
    if (editor) {
      Object.assign(part, editor.settings())
      if (part.mode === 'shot') {
        const end = part.notes.reduce(
          (max, n) =>
            Math.max(max, (n.start * 60) / project.bpm + wave.duration * 2 ** ((key - n.pitch) / 12)),
          0,
        )
        if (!preview && end > 180)
          throw Error('Shorten the one-shot or raise the note pitch to fit three minutes.')
        part.duration = Math.max(part.duration, preview ? Math.min(end, 6) : end)
      }
    }
    part.bits = preview ? 16 : Number(q('#bankBits').value)
    status.textContent = preview ? 'Preparing preview…' : 'Rendering locally…'
    const bytes = kit
      ? await sampleWav(wave, key, part)
      : await synthesize(
          api,
          {
            ...part,
            index: patch.index,
            tone: +q('#bankTone').value / 100,
            width: +q('#bankWidth').value / 100,
          },
          controller.signal,
        )
    if (!active()) return
    const buffer = await decode(bytes)
    if (!active()) return
    status.textContent = ''
    if (!preview) {
      const name = sampler
        ? 'Sampler · ' + q('#sampleName').textContent.slice(0, 48)
        : kit
          ? 'Circuit · ' + model.title
          : 'Atelier · ' + patch.name
      return print({
        buffer,
        bytes,
        lane,
        name,
        offset: part.offset,
        notes: part.notes,
        active,
        drums: kit ? false : patch.family === 'Drums',
      })
    }
    source = ctx.createBufferSource()
    source.buffer = buffer
    const gain = ctx.createGain()
    gain.gain.value = 0.32 * Math.min(1, level())
    source.connect(gain).connect(ctx.destination)
    source.onended = stop
    source.start()
    button.textContent = 'Stop'
  }
  root.onclick = (e) => {
    const b = e.target.closest('button')
    if (!b || busy) return
    if (b.dataset.sound) {
      patch = instruments[+b.dataset.sound]
      return changeSound()
    }
    if (b.id === 'bankBack') {
      dialog.close()
      close()
      return back()
    }
    if (b === button || b.id === 'bankPrint') return guard(() => run(b === button))
  }
  q('#bankSource').onchange = changeSound
  if (kit) q('#bankRoot').onchange = stop
  else for (const control of root.querySelectorAll('[type=range]')) control.oninput = stop
  changeSound()
  q('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
}
