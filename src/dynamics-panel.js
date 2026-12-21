import {
  compressorDefaults,
  compressorRanges,
  limiterDefaults,
  limiterRanges,
  readTrackDynamics,
  readMasterDynamics,
} from './dynamics.js'
import { previewProcessor, prepareDynamics } from './dynamics-node.js'

export function dynamicsButton(i, t) {
  return `<button class="dynButton ${t?.fx.compressor ? 'buttonOn' : ''}" data-do="dynamics:${i}"
    title="Compressor · sidechain · master limiter"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 1v13h13m-11-2 5-6 6-2"/></svg>Dynamics</button>`
}

const controls = {
  threshold: ['Threshold', 0.5, ' dB'],
  ratio: ['Ratio', 0.1, ':1'],
  compAttack: ['Attack', 0.1, ' ms'],
  compRelease: ['Release', 1, ' ms'],
  makeup: ['Makeup', 0.1, ' dB'],
  compMix: ['Mix', 0.01, '%'],
  ceiling: ['Ceiling', 0.1, ' dB'],
  limiterRelease: ['Release', 1, ' ms'],
}

function fields(ranges) {
  return Object.entries(ranges)
    .map(([name, [min, max]]) => {
      const [label, step] = controls[name]
      return `<label class="dynKnob">${label}<output></output><input type="range" name="${name}" min="${min}" max="${max}" step="${step}"></label>`
    })
    .join('')
}

function watch(node, element) {
  if (!node) return () => {}
  const meter = node.parameters.get('meter')
  meter.value = 1
  node.port.onmessage = ({ data }) => {
    const gr = -20 * Math.log10(Math.max(0.0001, data))
    element.textContent = `${gr.toFixed(1)} dB reduction`
  }
  return () => {
    node.port.onmessage = null
    meter.value = 0
  }
}

export function openDynamics({ state, index, modal, dlg, edit, audio, toast }) {
  const p = state.p,
    track = p.tracks[index]
  if (!track) return toast('Select a track first.')
  if (state.record) return toast('Finish recording before editing dynamics.')
  const fx = { ...compressorDefaults },
    master = { ...limiterDefaults }
  readTrackDynamics(fx, track.fx, index, p.tracks.length)
  readMasterDynamics(master, p)
  const current = { ...fx },
    output = { ...master }
  modal(
    'Dynamics · ' + track.name,
    `<form id="dynamics">
    <section><div class="row"><label><input type="checkbox" name="compressor"> Track compressor</label>
    <span class="push"></span><span class="dynMeter"></span></div>
    <label class="dynKey">Sidechain<select name="sidechain"><option value="0">This track</option></select></label>
    <p>External tracks trigger compression before their faders, even when muted.</p>
    <div class="dynGrid">${fields(compressorRanges)}</div></section>
    <section><div class="row"><label><input type="checkbox" name="limiter"> Master limiter</label>
    <span class="push"></span><span class="dynMeter"></span></div>
    <p>Limit sample peaks across the whole mix. Turn off to use the original master compressor.</p>
    <div class="dynGrid">${fields(limiterRanges)}</div></section>
    <p>Apply to switch effects or routing. During playback, active controls preview live.</p>
    <div class="row"><button type="button" id="dynReset">Reset both</button><span class="push"></span>
    <button type="button" data-do="dismiss">Cancel</button><button type="submit" class="primary">Apply</button></div>
    </form>`,
  )
  const form = dlg.querySelector('#dynamics')
  const select = form.elements.sidechain
  p.tracks.forEach((t, i) => {
    if (i !== index) select.add(new Option(`${i + 1} · ${t.name}`, String(i + 1)))
  })
  const graph = audio.project === p ? audio.graph : null
  const compressor = graph?.nodes[index]?.compressor,
    peak = graph?.peak
  const meters = form.querySelectorAll('.dynMeter')
  const unwatch = [watch(compressor, meters[0]), watch(peak, meters[1])]
  function refresh() {
    for (const [name, value] of Object.entries({ ...fx, ...master })) {
      const input = form.elements[name]
      if (input.type === 'checkbox') input.checked = value
      else {
        input.value = value
        if (!controls[name]) continue
        const unit = controls[name][2]
        const text = (unit === '%' ? Math.round(value * 100) : value) + unit
        input.previousElementSibling.textContent = text
        input.setAttribute('aria-valuetext', text)
      }
    }
    if (compressor)
      previewProcessor(compressor, fx.compressor && fx.sidechain === current.sidechain ? fx : current)
    if (peak) previewProcessor(peak, master.limiter ? master : output, true)
  }
  refresh()
  let applied = false
  dlg.addEventListener(
    'close',
    () => {
      for (const stop of unwatch) stop()
      if (!applied && graph && graph === audio.graph) {
        previewProcessor(compressor, current)
        previewProcessor(peak, output, true)
      }
    },
    { once: true },
  )
  form.oninput = ({ target: input }) => {
    const target = Object.hasOwn(master, input.name) ? master : fx
    target[input.name] = input.type === 'checkbox' ? input.checked : +input.value
    if (input.type !== 'checkbox') {
      if (target === fx) fx.compressor = true
      else master.limiter = true
    }
    refresh()
  }
  form.querySelector('#dynReset').onclick = () => {
    Object.assign(fx, compressorDefaults)
    Object.assign(master, limiterDefaults)
    refresh()
  }
  form.onsubmit = async (event) => {
    event.preventDefault()
    const button = form.querySelector('[type="submit"]')
    button.disabled = true
    try {
      if (fx.compressor || master.limiter) await prepareDynamics(audio.ensure())
      if (!dlg.open || !form.isConnected || p !== state.p || p.tracks[index] !== track) return
      edit('Dynamics', () => {
        Object.assign(track.fx, fx)
        Object.assign(p, master)
      })
      applied = true
      dlg.close()
    } catch (error) {
      toast(error.message)
    } finally {
      button.disabled = false
    }
  }
}
