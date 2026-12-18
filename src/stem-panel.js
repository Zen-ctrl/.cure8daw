import { $, escape as esc, icon } from './views.js'

const call = (op, args) => window.studio.separate(op, args)
const running = (job) => job && ['queued', 'running'].includes(job.status)
const check = (id, label) =>
  `<label class="option"><input type="checkbox" id="${id}"><span>${label}</span></label>`
export function stemPanel({ modal, toast, getTab, add }) {
  let health = null,
    timer,
    publishing = false
  async function open() {
    const state = await call('config'),
      tab = getTab()
    const job = tab.stemJob
    if (getTab() !== tab) return
    modal(
      'Stems & MIDI',
      `<div id="stemLab">
     <div class="row"><b>${icon('Monitor')} Local service</b><span class="push"></span><button data-lab="docs">Setup guide</button></div>
     <details id="quickSetup" ${health ? 'hidden' : ''}><summary>First time on Windows?</summary>
     <p>Install Python 3.12 x64. Click Setup guide, then open a terminal in that folder. Run each line separately. Setup downloads the CPU packages. The first job downloads the model weights. Reserve 12 GB of free space.</p>
     <pre>py -3.12 windows.py setup<br>py -3.12 windows.py serve</pre>
     <p>For NVIDIA CUDA 12.8, add <code>--cuda</code> to both commands and allow 25 GB. Keep the terminal running. Paste its private session token below. Press Ctrl+C there when finished. Read WINDOWS.md for storage and license details.</p></details>
     <div id="stemLink" class="row" ${health ? 'hidden' : ''}>
       <span class="muted">127.0.0.1</span>
       <input aria-label="Local port" type="number" id="stemPort" value="${state.port}" min="1024" max="65535">
       <input id="stemToken" type="password" autocomplete="off" aria-label="Pipeline token" placeholder="${state.hasToken ? 'Use environment token' : 'Session token'}">
       <button data-lab="connect">Connect</button>
     </div>
     <p id="stemConnection">${health ? '' : 'Start the Python service on this PC. The token stays in memory for this session.'}</p>
     <div id="stemForm" ${running(job) || job?.manifest ? 'hidden' : ''}>
       <div class="labBox"><b>${icon('Waves')} Audio stems</b><p>Separate vocals, drums, bass, guitar, piano and other instruments with BS-RoFormer-SW. The six source masks determine the null test.</p>
       ${check('useDemucs', 'Blend drums and bass with Demucs')}
       <label id="blendLine" hidden>Demucs share <select id="blend"><option>25%</option><option selected>50%</option><option>75%</option></select></label>
       ${check('voiceSplit', 'Add lead, backing and dry lead vocals')}</div>
       <div class="labBox">${check('transcribe', 'Reconstruct MIDI')}
       <div id="midiExtras" hidden><p>Basic Pitch captures bass and, with the vocal split, dry lead. It also estimates piano and guitar when MuScriptor is off. Drum MIDI needs MuScriptor. MIDI exports retain pitch bends. The editor imports note timing and velocity.</p>
       ${check('research', 'I have access and will use the research models for noncommercial work only')}
       <div id="researchModels" hidden>
       ${check('poly', 'Use MuScriptor for piano, guitar and drums')}
       ${check('clarify', 'Clarify overlapping instruments with SAM-Audio')}
       <div id="clarifyOptions" hidden>
       <p>SAM guides are temporary. Only their transcribed MIDI is available. Requires approved Hugging Face access on the worker.</p>
       <input id="instrumentList" maxlength="300" placeholder="synth lead, brass, acoustic guitar" aria-label="Instrument prompts">
       <div class="row"><span>Source</span><select id="targetStem">${['other', 'guitar', 'piano', 'vocals', 'bass', 'drums'].map((n) => '<option>' + n + '</option>').join('')}</select>
       <span>Candidates</span><select id="judge"><option>1</option><option>2</option><option>4</option></select></div>
       <p>Leave prompts empty to request a synth lead if the other stem exceeds the threshold. Use MuScriptor for polyphonic prompts.</p>
       <div class="row"><label for="threshold">Threshold in dBFS</label><input type="number" id="threshold" value="-28" min="-120" max="12"></div>
       <p>Optional time ranges in seconds</p>
       <input id="guideTimes" maxlength="640" placeholder="0.5-4, 7-9.2" aria-label="Guide spans">
       <p>Optional monophonic overrides from your prompt list</p>
       <input id="monoList" maxlength="300" placeholder="flute, lead guitar" aria-label="Monophonic prompts">
       </div></div></div></div>
       <div class="row"><span class="muted">${tab.state.p.bpm} BPM · Start at bar 1</span><button class="primary" data-lab="start">Choose source audio…</button></div>
     </div>
     <div id="stemResult"></div><p id="stemError" role="alert"></p>
     <button data-lab="detach" hidden>Dismiss unreachable job</button>
     <div class="row"><button data-lab="disconnect" ${!health ? 'hidden' : ''}>Disconnect</button><span class="push"></span><button data-do="dismiss">Close</button></div>
   </div>`,
    )
    const lab = $('#stemLab')
    lab.onchange = () => {
      $('#blendLine').hidden = !$('#useDemucs').checked
      $('#midiExtras').hidden = !$('#transcribe').checked
      $('#researchModels').hidden = !$('#research').checked
      $('#clarifyOptions').hidden = !$('#clarify').checked
    }
    const connected = () => {
      $('#quickSetup').hidden = $('#stemLink').hidden = !!health
      $('#stemToken').value = ''
      lab.querySelector('[data-lab="disconnect"]').hidden = !health
      lab.querySelector('[data-lab="start"]').disabled = !health?.ffmpeg || !health.workers.separator
      if (!health) return
      $('#stemConnection').textContent =
        'Connected · ' +
        (health.ffmpeg ? 'FFmpeg ready' : 'FFmpeg missing') +
        ' · ' +
        Object.entries(health.workers)
          .filter(([, v]) => v)
          .map(([k]) => k)
          .join(', ')
    }
    function status() {
      if (!lab.isConnected || getTab() !== tab) return
      const j = tab.stemJob,
        r = $('#stemResult')
      $('#stemForm').hidden = !!(running(j) || j?.manifest)
      if (!j) {
        r.replaceChildren()
        return
      }
      const m = j.manifest
      const row = (item) =>
        `<div class="row labFile"><span>${icon(item.name.endsWith('.wav') ? 'AudioLines' : 'Piano')}</span><span class="cut" title="${esc(item.model || item.instrument || item.name)}">${esc(item.name)}</span><div class="push"></div><span class="muted">${item.name.endsWith('.wav') ? (item.model.includes('htdemucs') ? 'Ensemble' : 'Mask') : { sam_guide: 'SAM → MIDI', track_a: 'Direct', merged: 'Timeline' }[item.source] || 'MIDI'}</span><button data-lab="add" data-asset="${esc(item.name)}">+ Add track</button></div>`
      const db = m?.null_test?.dbfs
      r.innerHTML = `<div class="row"><b>${j.status === 'completed' ? 'Ready to add · ' + m.audio_stems.length + ' stems · ' + m.midi_tracks.length + ' MIDI files' : esc(j.status) + (j.stage === j.status ? '' : ' · ' + esc(j.stage))}</b><span class="push"></span>${running(j) ? '<button data-lab="cancel">Cancel job</button>' : '<button data-lab="new">New job</button>'}</div>
     ${j.error ? '<p>' + esc(j.error) + '</p>' : ''}${m ? `<p>${Number(m.duration).toFixed(1)} s · ${m.lufs == null ? 'Silent' : Number(m.lufs).toFixed(1) + ' LUFS'} · Null residual ${db == null ? 'silent' : Number(db).toFixed(1) + ' dBFS'}</p><div class="list">${[...m.audio_stems, ...m.midi_tracks].map(row).join('')}</div><p>${(m.warnings || []).map(esc).join('<br>')}</p><button class="primary" data-lab="save">Save all & manifest…</button>` : ''}`
    }
    function warn(e) {
      if (!lab.isConnected) return toast(e.message)
      $('#stemError').textContent = e.message
    }
    async function refresh() {
      clearTimeout(timer)
      if (!lab.isConnected || !running(tab.stemJob) || !health) return
      const job = tab.stemJob
      try {
        const result = await call('job', { id: job.id })
        if (job !== tab.stemJob) return
        tab.stemJob = result
        status()
        if (lab.isConnected) {
          $('#stemError').textContent = ''
          lab.querySelector('[data-lab="detach"]').hidden = true
        }
      } catch (e) {
        if (lab.isConnected) lab.querySelector('[data-lab="detach"]').hidden = false
        warn(e)
      }
      if (lab.isConnected && running(tab.stemJob)) timer = setTimeout(refresh, 1800)
    }
    lab.onclick = async (e) => {
      const button = e.target.closest('[data-lab]')
      if (!button || publishing) return
      const op = button.dataset.lab
      button.disabled = true
      $('#stemError').textContent = ''
      const id = tab.stemJob?.id
      try {
        if (op === 'docs') return await call('docs')
        if (op === 'connect') {
          health = await call('connect', { port: +$('#stemPort').value, token: $('#stemToken').value.trim() })
          if (lab.isConnected) {
            connected()
            await refresh()
          }
        }
        if (op === 'disconnect') {
          await call('disconnect')
          health = null
          return open()
        }
        if (op === 'start') {
          const midi_mode = $('#transcribe').checked
          const research = midi_mode && $('#research').checked
          const use_sam = research && $('#clarify').checked
          const use_muscriptor = research && $('#poly').checked
          const phrases = (id) =>
            $(id)
              .value.toLowerCase()
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          const ranges = use_sam
            ? phrases('#guideTimes').map((range) => {
                if (!/^\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?$/.test(range))
                  throw Error('Use seconds such as 0.5-4, 7-9.2.')
                const [a, b] = range.split('-').map(Number)
                if (a >= b) throw Error('Each time range must end after its start.')
                return [a, b]
              })
            : []
          if (use_sam && !$('#threshold').checkValidity())
            throw Error('Choose a threshold from −120 to +12 dBFS.')
          const config = {
            bpm: tab.state.p.bpm,
            demucs_weight: parseInt($('#blend').value, 10) / 100,
            ensemble_mode: $('#useDemucs').checked,
            split_vocals: $('#voiceSplit').checked,
            midi_mode,
            allow_noncommercial: research,
            use_muscriptor,
            use_sam,
            ...(use_sam
              ? {
                  clarify_instruments: phrases('#instrumentList'),
                  clarify_spans: ranges,
                  monophonic_instruments: phrases('#monoList'),
                  other_threshold_dbfs: Number($('#threshold').value || -28),
                  sam_target: $('#targetStem').value,
                  reranking_candidates: +$('#judge').value,
                }
              : {}),
          }
          for (const [key, on] of Object.entries({
            separator: true,
            demucs: config.ensemble_mode,
            basic_pitch: midi_mode,
            muscriptor: use_muscriptor,
            sam: use_sam,
          }))
            if (on && !health?.workers[key])
              throw Error('Configure the ' + key + ' worker first. See Setup guide.')
          if ((use_muscriptor || use_sam) && !health.hf_token)
            throw Error('Start the service with your approved Hugging Face token.')
          const result = await call('start', { config })
          if (result) {
            tab.stemJob = result
            status()
            await refresh()
          }
        }
        if (op === 'cancel') {
          tab.stemJob = await call('cancel', { id })
          status()
          await refresh()
        }
        if (op === 'detach') {
          clearTimeout(timer)
          delete tab.stemJob
          button.hidden = true
          toast('Stopped tracking the job. Any running service keeps processing.')
          status()
        }
        if (op === 'new') {
          delete tab.stemJob
          status()
        }
        if (op === 'save') {
          publishing = true
          const output = await call('save', { id })
          if (output) toast('Saved ' + output.count + ' files and manifest · ' + output.dir)
        }
        if (op === 'add') {
          publishing = true
          await add(() => call('add', { id, name: button.dataset.asset, tab: tab.id }))
          toast('Added ' + button.dataset.asset + ' at bar 1')
        }
      } catch (err) {
        warn(err)
      } finally {
        publishing = false
        button.disabled = false
      }
    }
    connected()
    status()
    await refresh()
  }
  return open
}
