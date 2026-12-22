import { pitchName } from './music.js'

export const panelMarkup = `
<div class="phRow phTop">
  <button id="phBack">← Sampler</button>
  <strong id="phName" class="cut" translate="no"></strong><span class="push"></span>
  <label>Root <select id="phRoot" aria-label="Recorded pitch"></select></label>
  <button id="phDetect" title="Estimate the note of a single pitched sound">Find root</button>
  <label>Play <select id="phPlayMode"><option value="gate">Follow note</option><option value="loop">Loop</option><option value="shot">One shot</option></select></label>
</div>
<div id="phSound">
  <canvas id="phWave" width="1600" height="156" aria-label="Sample waveform. Drag a divider to adjust the cut."></canvas>
  <div id="phPads" aria-label="Audition slices"></div>
</div>
<div class="phRow">
  <label>Slices <select id="phCount"></select></label>
  <label><input type="checkbox" id="phSmart" checked> Find attacks</label>
  <label id="phEdgeControl">Cut <select id="phEdge"></select><input id="phSlide" type="range" min="1" aria-label="Move cut"><output id="phTime"></output></label>
</div>
<div class="phRule phRow">
  <strong>Voice guide</strong><span id="phGuideInfo" class="cut">Sing, hum or beatbox · up to 30 s</span>
  <span class="push"></span><label><input type="checkbox" id="phClean"> Clean noise</label>
  <label><input type="checkbox" id="phLive"> Live · use headphones</label>
</div>
<div class="phRow">
  <button id="phRecord">● Record</button><button id="phLoad">Open guide…</button>
  <input hidden id="phFile" type="file" accept="audio/*,.wav,.aif,.aiff,.caf">
  <select id="phClips" aria-label="Use a project clip as the voice guide" hidden></select>
  <button id="phGuide">Hear guide</button>
  <select id="phRestore" aria-label="Load an edited MIDI pattern" hidden></select>
  <meter id="phMeter" min="0" max="1" value="0" aria-label="Recording level" hidden></meter>
  <span class="push"></span>
  <label>Follow <select id="phMode"><option value="mixed">Voice + hits</option><option value="melody">Melody</option><option value="beatbox">Beatbox</option></select></label>
  <label>Timing <select id="phGrid"><option value="0">As sung</option><option value=".25">1/16</option><option value=".5">1/8</option></select></label>
</div>
<div class="phRow">
  <strong>Pattern</strong><span id="phCounts"></span><span class="push"></span>
  <button id="phRebuild" title="Rebuild the cuts from the current guide">Retrace</button>
  <button id="phMatch" title="Match the sound of each voice attack to a slice">Match sound</button>
  <button id="phArrange">Add bass + drums</button>
  <button id="phRepeat">Repeat</button><button id="phUndo">Undo</button>
</div>
<div id="phRibbon" aria-label="Sample triggers"></div>
<div class="phRow" id="phInspector" hidden>
  <label>Slice <select id="phSlice"></select></label>
  <label>Pitch <select id="phPitch"></select></label>
  <label>Beat <input type="number" id="phStart" min="0" step="0.01"></label>
  <label>Length <input type="number" id="phLength" min="0.005" step="0.01"></label>
  <label>Level <input id="phVelocity" type="range" min="0" max="100"></label>
  <label><input id="phFixed" type="checkbox"> Original pitch</label>
  <label><input id="phReverse" type="checkbox"> Reverse</label>
  <button id="phSplit" title="Split this trigger into two, then edit the second">Split</button>
  <button id="phDelete">Remove</button>
</div>
<div class="phRule" id="phAgent" hidden>
  <div class="phRow">
    <strong id="phModel"></strong><span class="push"></span>
    <label id="phAfterControl"><input id="phAfter" type="checkbox"> Suggest after take</label>
    <label id="phShareControl" hidden><input id="phShare" type="checkbox"> Share pattern with MCP / HTTP</label>
  </div>
  <div class="phRow" id="phDirections">
    <input id="phText" maxlength="500" aria-label="Musical direction" placeholder="Reverse the last cut…">
    <button id="phTalk" hidden>Dictate</button><button id="phAsk">Suggest edit</button>
  </div>
  <div class="phHelp" id="phPrivacy"></div>
</div>
<div id="phReview" class="phRow" hidden>
  <strong>Suggestion</strong><span id="phDiff"></span><span class="push"></span>
  <button id="phCompare">Hear original</button><button id="phReject">Discard</button>
  <button id="phAccept">Use suggestion</button>
</div>
<div class="phRule phRow">
  <label><input type="checkbox" id="phKeepSound" checked> Keep sound</label>
  <label><input type="checkbox" id="phKeepGuide"> Keep voice</label>
  <label id="phAlignControl" hidden><input type="checkbox" id="phAlign" checked> Align with guide</label>
  <span class="push"></span>
  <button id="phPreview">▶ Preview</button>
  <button class="primary" id="phCommit">Add audio + MIDI</button>
</div>
<div class="phRow phFeedback"><output id="phStatus" role="status"></output><span class="push"></span>
  <button id="phFinish" hidden>Finish take</button><button id="phCancel" hidden>Cancel</button></div>`

export function options(select, count, name, offset = 0) {
  const list = Array.from({ length: count }, (_, i) => new Option(name(i + offset), String(i + offset)))
  select.replaceChildren(...list)
}

export function waveDisplay(q, source) {
  const wave = q('Wave')
  const ctx = wave.getContext('2d')
  const w = wave.width,
    h = wave.height
  const peaks = new Float32Array(w)
  for (let c = 0; c < source.numberOfChannels; c++) {
    const pcm = source.getChannelData(c)
    for (let i = 0; i < pcm.length; i++) {
      const x = Math.floor((i * w) / pcm.length)
      peaks[x] = Math.max(peaks[x], Math.abs(pcm[i]))
    }
  }
  const height = (h - 16) / Math.max(0.0001, ...peaks)
  return (points, selected, live = false) => {
    const x = (n) => Math.round((points[n] * w) / source.duration)
    ctx.clearRect(0, 0, w, h)
    for (let i = 0; i < points.length - 1; i++) {
      ctx.fillStyle = i === selected ? '#244338' : i % 2 ? '#20262c' : '#181d22'
      ctx.fillRect(x(i), 0, x(i + 1) - x(i), h)
      ctx.fillStyle = i === selected ? '#90f1be' : '#95a6b5'
      for (let j = x(i); j < x(i + 1); j++) {
        const v = Math.max(2, peaks[j] * height)
        ctx.fillRect(j, (h - v) / 2, 1, v)
      }
      if (!i) continue
      ctx.fillStyle = '#fcdfa3'
      ctx.fillRect(x(i) - 1, 0, 2, h)
      ctx.fillRect(x(i) - 6, 0, 12, 12)
    }
    if (live) {
      for (const b of q('Pads').children) b.setAttribute('aria-pressed', +b.dataset.pad === selected)
      return
    }
    q('Pads').style.gridTemplateColumns = points
      .slice(1)
      .map((p, i) => 'minmax(0,' + (p - points[i]).toFixed(8) + 'fr)')
      .join(' ')
    q('Pads').replaceChildren(
      ...points.slice(1).map((p, i) => {
        const btn = document.createElement('button')
        btn.dataset.pad = i
        btn.textContent = i + 1
        btn.title = `Play slice ${i + 1} · ${(p - points[i]).toFixed(3)} s`
        btn.setAttribute('aria-pressed', i === selected)
        return btn
      }),
    )
  }
}

export function patternView(q, phrase, chosen, review) {
  const ribbon = q('Ribbon'),
    n = phrase?.events[chosen]
  q('Counts').textContent = phrase
    ? `${phrase.events.length} cuts · ${phrase.bass.length} bass · ${phrase.drums.length} hits`
    : ''
  q('Inspector').hidden = !n || review
  if (!n) {
    ribbon.textContent =
      'Record or drop a voice guide here. Pick a note to change its slice, pitch or timing.'
    return
  }
  const frag = document.createDocumentFragment()
  for (const [i, e] of phrase.events.entries()) {
    const btn = document.createElement('button')
    btn.dataset.trigger = i
    btn.title = `Beat ${e.start.toFixed(2)} · ${e.duration.toFixed(2)} beats · ${Math.round(e.velocity * 100)}%`
    btn.setAttribute('aria-pressed', chosen === i)
    const mark = document.createElement('span')
    mark.textContent = `${e.reverse ? '← ' : ''}${e.slice + 1}`
    btn.append(mark, e.unpitched ? 'Hit' : pitchName(e.pitch))
    frag.append(btn)
  }
  ribbon.replaceChildren(frag)
  const active = ribbon.children[chosen]
  if (
    active.offsetLeft < ribbon.scrollLeft ||
    active.offsetLeft + active.offsetWidth > ribbon.scrollLeft + ribbon.clientWidth
  )
    ribbon.scrollLeft = active.offsetLeft - ribbon.clientWidth / 2
  q('Slice').value = n.slice
  q('Pitch').value = n.pitch
  q('Start').value = +n.start.toFixed(4)
  q('Length').value = +n.duration.toFixed(4)
  q('Velocity').value = Math.round(n.velocity * 100)
  q('Fixed').checked = !!n.unpitched
  q('Reverse').checked = !!n.reverse
}

// Follow the audio clock with one advancing index and no timers per note.
export function followPreview(q, clock, bpm, events) {
  const start = clock.currentTime
  let cursor = 0,
    frame,
    active
  const ribbon = q('Ribbon')
  function tick() {
    const now = ((clock.currentTime - start) * bpm) / 60
    let next = -1
    while (cursor < events.length && events[cursor].start <= now) next = cursor++
    if (next !== -1) {
      active?.classList.remove('sounding')
      active = ribbon.children[next]
      active?.classList.add('sounding')
      if (
        active &&
        (active.offsetLeft < ribbon.scrollLeft ||
          active.offsetLeft + active.offsetWidth > ribbon.scrollLeft + ribbon.clientWidth)
      )
        ribbon.scrollLeft = active.offsetLeft - 6
    }
    if (cursor < events.length) frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  return () => {
    cancelAnimationFrame(frame)
    active?.classList.remove('sounding')
  }
}
