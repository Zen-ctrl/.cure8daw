import { btn, icon, escape as esc } from './views.js'
import { inspectNotes, nextOutside } from './note-aid.js'
import { chordIdeas } from './progression-aid.js'
import { projectEdit } from './edits.js'
import { spell, chord } from './music.js'

const pref = 'cure8.theoryTips.v1'
let tips
function tipsEnabled() {
  if (tips === undefined) {
    try {
      tips = localStorage.getItem(pref) !== 'off'
    } catch {
      tips = true
    }
  }
  return tips
}
export function tipsToggle() {
  const on = tipsEnabled()
  return `<button class="aidTips" data-do="aidTips" aria-pressed="${on}" title="Turn inline music theory tips ${on ? 'off' : 'on'} in all projects">${icon('Lightbulb')}Tips ${on ? 'on' : 'off'}</button>`
}

function tip(r) {
  if (!tipsEnabled() || !r.available) return ''
  const n = r.selected,
    home = r.scaleNotes[0].name
  const line = !n
    ? 'Click a scale tone to hear it. The numbers show its place in the scale.'
    : !n.inScale
      ? 'A note outside the scale can add tension. Try moving by a half step on the next beat.'
      : n.degree === 1
        ? 'Try ending the phrase on ' + home + ' to give it a sense of rest.'
        : n.degree === r.scaleNotes.length && (n.pitch + 1) % 12 === r.scaleNotes[0].pitch % 12
          ? 'Listen for the pull up a half step to ' + home + '.'
          : n.prior && Math.abs(n.prior.semitones) > 5
            ? 'After a leap, try a step in the opposite direction.'
            : n.chords.length > 1
              ? 'Hold this note while you compare these chords.'
              : 'Try returning to ' + home + ' at the end of the phrase.'
  return `<div class="aidTip">${icon('Lightbulb')}<span>${esc(line)}</span></div>`
}
function tones(r) {
  return `<div class="aidTones">${r.scaleNotes.map((t) => `<button title="Hear ${esc(t.name)} · ${t.degree === 1 ? 'Tonic' : 'Degree ' + t.degree}" data-do="hearMidi:${t.pitch}" class="${r.selected?.degree === t.degree ? 'isPitch' : ''}"><b>${esc(t.name)}</b><small>${t.degree}</small></button>`).join('')}</div>`
}
function noteInfo(r) {
  const n = r.selected
  if (!r.available) return `<div class="aidDetail">${esc(r.reason)}</div>`
  if (!n)
    return `<div class="aidDetail">${r.total ? 'Select a note to see its degree, interval and harmony options.' : 'Draw a note to explore its sound in this key.'}</div>`
  const hear = btn('hearMidi:' + n.pitch, 'Volume2', 'Hear selected note', n.name)
  const label = n.inScale ? (n.degree === 1 ? 'Tonic · 1' : 'Degree ' + n.degree) : 'Outside scale'
  const chordLabel = n.chord
    ? `<span title="Possible chord at this note’s onset in this clip">${esc(n.chord.label)}</span>`
    : ''
  return `<div class="aidDetail"><div class="aidRow aidName">${hear}<strong>${label}</strong><span class="push"></span>${chordLabel}</div>
    ${n.prior ? `<div class="aidPrior">${esc(n.prior.interval)} from ${esc(n.prior.name)}</div>` : ''}
    ${!n.inScale ? `<div class="aidRow aidNear">${n.neighbors.map((t) => `<div class="aidRow">${btn('hearMidi:' + t.pitch, 'Play', 'Hear ' + t.name, t.name) + btn('aidUse:' + t.pitch, null, 'Move just this note to ' + t.name, 'Use')}</div>`).join('') || 'Neighboring pitches are occupied.'}</div>` : ''}
    ${n.harmonies.length ? `<div class="aidRow aidPair"><select id="aidHarmonyPitch" aria-label="Harmony interval">${n.harmonies.map((h) => `<option value="${h.pitch}">${esc(h.label)} · ${esc(h.name)}</option>`).join('')}</select>${btn('aidHear', 'Play', 'Hear both notes') + btn('aidAdd', 'Plus', 'Add harmony at the same time and velocity', 'Add')}</div>` : ''}
    ${n.chords.length ? `<div class="aidRow aidFits">Fits ${n.chords.map((c) => btn('hearMidi:' + c.pitches.join(','), null, 'Hear ' + c.label + ' · ' + c.roman, c.label)).join('')}</div>` : ''}
    </div>`
}

export function paintAidDock(s) {
  const dock = document.getElementById('aidDock')
  if (!s.showAids || !dock) return
  const r = inspectNotes(s.p, s.t, s.c, s.n)
  dock.setAttribute('aria-label', 'Music theory aids')
  dock.innerHTML = `<div class="aidRow aidHead"><b class="cut">${esc(r.key)}</b><span class="push"></span>${tipsToggle() + btn('toggleAids', 'X', 'Close theory aids')}</div>
  ${tones(r)}
  ${r.available ? `<div class="aidRow aidCount">${r.total - r.outside} / ${r.total} in scale<span class="push"></span>${r.outside ? btn('aidNext', 'ArrowRight', 'Select the next note outside the scale', 'Next outside · ' + r.outside) : ''}</div>` : ''}
  ${noteInfo(r)}
  <div class="aidRow aidLinks">${r.outside ? btn('fitScale', null, 'Move out-of-scale notes to nearby available pitches in this clip. One undo restores the originals.', 'Fit clip') : ''}${btn('aidIdeas', 'ListMusic', 'Open next chord ideas in Theory', 'Chord ideas') + btn('aidAsk:note', 'Sparkles', 'Prepare a question without sending', 'Ask')}</div>
  ${tip(r)}`
  dock.scrollTop = 0
}
export function aidOverview(s) {
  const r = inspectNotes(s.p, s.t, s.c, s.n)
  const last = s.progression.at(-1)
  const ideas = chordIdeas(s.p, s.progression, s.seventh, s.voiceLead)
  return `<div id="aidOverview">
    <div class="aidRow aidSummary">
    ${r.available ? btn('aidOpen', 'Piano', 'Open note guide for this clip', 'Note guide') + `<span class="cut">${r.total - r.outside} / ${r.total} in scale</span>` + (r.outside ? btn('aidNext', 'ArrowRight', 'Find the next note outside the scale', 'Next outside') : '') : `<span class="cut" title="${esc(r.reason)}">${esc(r.reason)}</span>`}
    <span class="push"></span>${btn('snapscale', 'Magnet', 'Guide new MIDI notes and keyboard input', 'Scale lock', s.snap ? 'on' : '') + tipsToggle()}</div>
    <div class="aidRow aidIntro"><strong>${last == null ? 'Start a progression' : 'After ' + esc(chord(s.p, last, s.seventh).label)}</strong><span class="push"></span>${btn('aidAsk:next', 'Sparkles', 'Prepare a question without sending', 'Ask about the next chord')}</div>
    <div class="aidIdeas">${ideas
      .map(
        (c) => `<div class="aidIdea"><div class="aidRow">
     <button class="aidListen" data-theory="detected:${c.pitches.join(',')}" data-do="hearMidi:${c.pitches.join(',')}" title="Hear ${esc(c.label)} or drag it to the timeline">${icon('Play')}<b>${esc(c.label)}</b> <span>${esc(c.roman)}</span></button>
     <span class="push"></span>${btn('chord:' + c.degree, 'Plus', 'Append ' + c.label + ' to the progression')}</div>
     <div class="aidSpelling">${c.pitches.map((n) => esc(spell(s.p, n))).join('　')}</div>
     ${tipsEnabled() ? `<div class="aidReason">${esc(c.reason)}</div>` : ''}</div>`,
      )
      .join('')}</div></div>`
}

export function runAid(s, a, arg, { activate, refresh, preview, edit, toast, askAbout }) {
  if (a === 'aidTips') {
    tips = !tipsEnabled()
    try {
      localStorage.setItem(pref, tips ? 'on' : 'off')
    } catch {}
    for (const button of document.querySelectorAll('[data-do="aidTips"]')) button.outerHTML = tipsToggle()
    if (document.querySelector('#aidOverview,#aidDock')) refresh()
    return
  }
  if (a === 'toggleAids') {
    s.showAids = !s.showAids
    refresh()
    if (s.showAids) document.getElementById('rollGrid')?.revealNote(s.n)
    return
  }
  if (a === 'aidOverview' || a === 'aidIdeas') {
    s.aidHarmony = a === 'aidIdeas' || !s.aidHarmony
    return activate('Theory')
  }
  if (a === 'aidAsk')
    return askAbout(
      arg === 'next' ? 'What chord should I try next?' : 'How does my selected note fit the scale?',
    )
  const r = inspectNotes(s.p, s.t, s.c, s.n)
  if (a === 'aidNext' || a === 'aidOpen') {
    if (!r.available) {
      s.aidHarmony = true
      return activate('Theory')
    }
    if (a === 'aidNext') {
      const i = nextOutside(s.p, s.t, s.c, s.n)
      if (i < 0)
        return toast(r.total ? 'All sounding notes are in scale.' : 'This clip has no sounding notes.')
      s.n = i
    }
    s.showAids = true
    return activate(s.tab === 'Stacked' ? 'Stacked' : 'Clip')
  }
  const selected = r.selected
  if (!selected || !['aidHear', 'aidAdd', 'aidUse'].includes(a)) return
  const use = a === 'aidUse'
  const pitch = use ? Number(arg) : Number(document.getElementById('aidHarmonyPitch')?.value)
  const choice = (use ? selected.neighbors : selected.harmonies).find((h) => h.pitch === pitch)
  if (!choice) return toast('Choose an available pitch for this note.')
  if (a === 'aidHear') return preview([selected.pitch, pitch])
  const note = s.p.tracks[s.t].clips[s.c].notes[s.n]
  const start = Math.max(0, note.start),
    duration = note.duration + Math.min(0, note.start),
    velocity = note.velocity ?? 1
  const command = use
    ? { action: 'setNote', note: s.n + 1, pitch }
    : { action: 'addNotes', notes: [{ start, duration, velocity, pitch }] }
  const step = projectEdit(s.p, s.t, s.c, 0, command)
  edit((use ? 'Move note to ' : 'Add harmony · ') + choice.name, () => step.apply())
  document.getElementById('rollGrid')?.revealNote(s.n)
}
