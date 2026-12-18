// Development only. npm run benchmark uses a hidden editor with a temporary profile.
// Each sample includes forced style/layout. The harness has no GPU presentation or fs timing.
import { project, note, clip, track } from '../src/music.js'
const $ = (q) => document.querySelector(q)
const count = (q) => document.querySelectorAll(q).length
const layout = () => document.body.offsetHeight
const wait = () => new Promise((resolve) => setTimeout(resolve, 60))
function profile(run, reps = 5) {
  run()
  layout()
  const samples = []
  for (let i = 0; i < reps; i++) {
    const t = performance.now()
    run()
    layout()
    samples.push(+(performance.now() - t).toFixed(2))
  }
  return samples.sort((a, b) => a - b)[Math.floor(reps / 2)]
}
function fixture() {
  const p = project('Benchmark')
  p.tracks = Array.from({ length: 48 }, (_, i) =>
    track(
      'Session ' + (i + 1),
      'piano',
      i,
      Array.from({ length: 80 }, (_, j) =>
        clip(
          'Phrase ' + (j + 1),
          j * 16,
          16,
          Array.from({ length: 24 }, (_, k) => note(50 + ((i + k) % 20), k * 0.5, 0.47)),
        ),
      ),
    ),
  )
  const notes = Array.from({ length: 12000 }, (_, i) => note(51 + (i % 25), i * 0.125, 0.125))
  p.tracks[0].clips.push(clip('Long take', 1280, 1500, notes))
  return p
}
export async function measure({ s, select, snapshot, redraw, arrange, detail, act, api }) {
  const p = fixture()
  const result = {
    tracks: p.tracks.length,
    clips: p.tracks.reduce((n, t) => n + t.clips.length, 0),
    notes: p.tracks.flatMap((t) => t.clips).reduce((n, c) => n + c.notes.length, 0),
  }
  result.demoRedraw = profile(() => redraw(true))
  s.p = p
  select(0, 0)
  s.tab = 'Clip'
  redraw()
  await wait()
  result.snapshot = profile(() => snapshot('Bench'), 9)
  result.arrange = profile(() => arrange(s))
  result.clipElements = count('.block')
  result.selectClip = profile(() => {
    const b = $('.lane[data-track="0"] .block[data-c="1"]')
    b.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }))
    window.dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true }))
  })
  select(0, 80)
  detail(s)
  await wait()
  result.roll = profile(() => detail(s, true))
  result.rollElements = count('.note,.stem')
  result.redraw = profile(() => redraw(true))
  result.rollEnd = profile(() => {
    const view = $('#notes')
    view.scrollLeft = view.scrollLeft > 0 ? 0 : view.scrollWidth
    view.dispatchEvent(new Event('scroll'))
  })
  result.nodes = count('*')
  // Only after all timed sections, exercise actual pointer events at the viewport edges.
  const check = (ok, label) => {
    if (!ok) throw Error('Benchmark correctness: ' + label)
  }
  const event = (target, name, x = 250, y = 100) =>
    target.dispatchEvent(new PointerEvent(name, { button: 0, bubbles: true, clientX: x, clientY: y }))
  const song = $('#arrange')
  song.scrollLeft = 79 * 16 * s.px - 120
  song.scrollTop = song.scrollHeight
  song.dispatchEvent(new Event('scroll'))
  const last = $('.lane[data-track="47"] .block[data-c="79"]')
  check(last, 'offscreen clip missing')
  event(last, 'pointerdown')
  event(window, 'pointerup')
  check(s.t === 47 && s.c === 79 && last.classList.contains('chosen'), 'wrong clip index')
  event(last, 'pointerdown')
  event(window, 'pointermove', 300)
  event(window, 'pointerup', 300)
  const moved = s.p.tracks[47].clips[79].start
  check(moved > 79 * 16, 'move last clip')
  await act('undo')
  check(s.p.tracks[47].clips[79].start === 79 * 16, 'undo last clip')
  await act('redo')
  check(s.p.tracks[47].clips[79].start === moved, 'redo last clip')
  await act('undo')
  select(0, 80)
  const long = s.p.tracks[0].clips[80]
  long.notes = long.notes.concat(
    Array.from({ length: 10400 }, (_, i) => note(60, (12000 + i) * 0.125, 0.125)),
  )
  long.duration = long.notes.length * 0.125
  redraw()
  $('#arrange').revealTrack(0, 80)
  const view = $('#notes')
  view.scrollLeft = view.scrollWidth
  view.dispatchEvent(new Event('scroll'))
  check($('.note[data-n="22399"]') && $('.stem[data-v="22399"]'), 'lost note or velocity beyond 20000')
  const orig = long.notes.at(-1)
  event($('.stem[data-v="22399"]'), 'pointerdown')
  event(window, 'pointermove', 250, 114)
  event(window, 'pointerup', 250, 114)
  check(long.notes.at(-1).velocity < orig.velocity, 'edit last velocity')
  await act('undo')
  check(s.p.tracks[0].clips[80].notes.at(-1).velocity === 0.75, 'undo last velocity')
  $('#rollGrid').revealNote(12345)
  const n = $('.note[data-n="12345"]')
  check(n, 'reveal jumped to wrong note')
  const pitch = s.p.tracks[0].clips[80].notes[12345].pitch
  event(n, 'pointerdown')
  event(window, 'pointermove', 250, 100 - s.nh)
  event(window, 'pointerup', 250, 100 - s.nh)
  check(s.p.tracks[0].clips[80].notes[12345].pitch === pitch + 1, 'moved wrong note')
  await act('undo')
  check(s.p.tracks[0].clips[80].notes[12345].pitch === pitch, 'undo note move')
  select(47, 79)
  redraw()
  $('#arrange').revealTrack(47, 79)
  const canvas = $('.lane[data-track="47"] .block.chosen[data-c="79"] canvas')
  for (let i = 0; i < 40 && canvas?.width === 300; i++) await wait()
  check(
    canvas
      ?.getContext('2d')
      .getImageData(0, 0, canvas.width, canvas.height)
      .data.some((value) => value > 0),
    'missing clip drawing',
  )
  await new Promise((resolve) => setTimeout(resolve, 1150))
  await api.report({ capture: 'stress' })
  result.extendedChecks = true
  return result
}
