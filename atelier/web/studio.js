import { instruments, label, phrase, scaffold, kitLabels } from '../palette.js'
import { bounce, midi, session } from './export.js'
const $ = (s) => document.querySelector(s)
const make = (tag, text, cls) => {
  const b = document.createElement(tag)
  if (text) b.textContent = text
  if (cls) b.className = cls
  return b
}
const button = (text, fn, cls) => {
  const b = make('button', text, cls)
  b.onclick = fn
  return b
}
const tell = (text) => ($('#status').textContent = text)
const fail = (e) => tell('Try again · ' + e.message)
const map = 'awsedftgyhujkolp;'
const held = new Map()
const bound = new Map()
const controls = ['tone', 'volume', 'spread']
let context,
  node,
  opening,
  playing = false,
  epoch = 0,
  seq = 256,
  current
const binary = await fetch('engine.wasm').then((r) => r.arrayBuffer())
const compiled = await WebAssembly.compile(binary)
function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key))
  } catch {
    return null
  }
}
const cacheKey = (i) => 'atelier-v1-' + i
function save() {
  try {
    localStorage.setItem(cacheKey(current.index), JSON.stringify(current))
    localStorage.setItem('selected', String(current.index))
  } catch {
    tell('Local storage is full. Export your pattern.')
  }
}
const noteName = (n) =>
  ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][n % 12] + (Math.floor(n / 12) - 1)
for (let i = 0; i < 12; i++) $('#key').add(new Option(noteName(i + 12).slice(0, -1) + ' min', i))
const pitchClass = (transpose) => (transpose + 120) % 12
function setState(i) {
  const old = read(cacheKey(i)),
    keys = scaffold(i)
  const state = { index: i, bpm: 112, transpose: 0, steps: phrase(i), tone: 100, volume: 80, spread: 32 }
  if (!old || old.index !== i) return state
  if (
    Array.isArray(old.steps) &&
    old.steps.length === 16 &&
    old.steps.every((step) => Array.isArray(step) && step.length <= 8 && step.every((n) => keys.includes(n)))
  )
    state.steps = old.steps.map((step) => [...new Set(step)])
  for (const id of controls)
    if (Number.isInteger(old[id]) && old[id] >= 0 && old[id] <= 100) state[id] = old[id]
  if (Number.isInteger(old.bpm) && old.bpm >= 40 && old.bpm <= 240) state.bpm = old.bpm
  if (i < 18 && Number.isInteger(old.transpose) && old.transpose >= -24 && old.transpose <= 35)
    state.transpose = old.transpose
  return state
}
function send(op, detail = {}) {
  node?.port.postMessage({ op, ...detail })
}
function highlight(step) {
  for (const b of document.querySelectorAll('#grid .now')) b.classList.remove('now')
  if (step >= 0) for (const b of document.querySelectorAll(`[data-tick="${step}"]`)) b.classList.add('now')
}
async function connect() {
  context ??= new AudioContext({ latencyHint: 'interactive' })
  if (context.state === 'suspended') await context.resume()
  if (!opening)
    opening = (async () => {
      await context.audioWorklet.addModule('worklet.js')
      const rack = new AudioWorkletNode(context, 'atelier', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { module: compiled, state: current },
      })
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Audio engine unavailable')), 5000)
        rack.onprocessorerror = () => {
          clearTimeout(timer)
          reject(Error('Audio engine failed to start'))
        }
        rack.port.onmessage = ({ data }) => {
          if (data.ready) {
            clearTimeout(timer)
            resolve()
          } else if (data.level !== undefined) {
            $('#level i').style.transform = 'scaleX(' + data.level / 100 + ')'
            $('#level').setAttribute('aria-valuenow', data.level)
          } else highlight(playing ? data.step : -1)
        }
      })
      node = rack
      rack.onprocessorerror = () => {
        stop()
        rack.disconnect()
        opening = node = null
        tell('Audio paused. Press Play to restart.')
      }
      rack.connect(context.destination)
      send('update', { state: current })
      tell(context.sampleRate / 1000 + ' kHz · Local audio')
    })().catch((e) => {
      opening = null
      throw e
    })
  return opening
}
function stop() {
  epoch++
  playing = false
  send('stop')
  $('#play').textContent = '▶ Play'
  highlight(-1)
}
async function toggle() {
  if (playing) return stop()
  playing = true
  const start = ++epoch
  try {
    await connect()
    if (start !== epoch || !playing) return
    $('#play').textContent = '■ Stop'
    send('start')
  } catch (e) {
    stop()
    fail(e)
  }
}
function repaint(note) {
  const el = bound.get(note)
  if (el)
    el.classList.toggle(
      'on',
      [...held.values()].some((v) => v.note === note),
    )
}
function release(id) {
  const voice = held.get(id)
  if (!voice) return
  held.delete(id)
  send('lift', { token: voice.token })
  repaint(voice.note)
}
function allOff() {
  for (const id of held.keys()) release(id)
}
async function trigger(id, note, velocity = 0.82) {
  release(id)
  const voice = { note, token: ++seq }
  held.set(id, voice)
  repaint(note)
  try {
    await connect()
    if (held.get(id) === voice) send('press', { token: voice.token, key: note, velocity })
  } catch (e) {
    release(id)
    fail(e)
  }
}
function panic() {
  stop()
  allOff()
  send('panic')
}
function keys() {
  const drum = current.index >= 18
  const base = scaffold(current.index)[0] + current.transpose
  $('#octaves').hidden = drum
  $('#octave').textContent = noteName(base)
  $('#key').hidden = drum
  $('#key').value = pitchClass(current.transpose)
  $('#up').disabled = current.transpose >= 24
  $('#down').disabled = current.transpose < -12
  $('#keysLabel').textContent = drum ? 'Drum pads' : 'Keyboard'
  const root = $('#keyboard')
  root.replaceChildren()
  bound.clear()
  let whites = 0
  const notes = drum ? scaffold(current.index) : Array.from({ length: 25 }, (_, i) => base + i)
  notes.forEach((key, i) => {
    const black = !drum && [1, 3, 6, 8, 10].includes(key % 12)
    const letter = (drum ? 'asdfghjk' : map)[i]?.toUpperCase() || ''
    const b = make('button', drum ? kitLabels[i] : letter, drum ? 'pad' : black ? 'black' : 'white')
    if (black) b.style.left = (whites * 100) / 15 + '%'
    else whites++
    if (drum) b.append(make('small', letter))
    b.setAttribute('aria-label', (drum ? kitLabels[i] : noteName(key)) + ' ' + letter)
    b.onpointerdown = (e) => {
      if (e.button !== 0) return
      b.setPointerCapture(e.pointerId)
      void trigger('p' + e.pointerId, key)
    }
    b.onlostpointercapture = b.onpointercancel = b.onpointerup = (e) => release('p' + e.pointerId)
    b.onkeydown = (e) => {
      if ([' ', 'Enter'].includes(e.key)) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) void trigger('b' + key, key)
      }
    }
    b.onkeyup = (e) => {
      if ([' ', 'Enter'].includes(e.key)) release('b' + key)
    }
    b.onblur = () => release('b' + key)
    bound.set(key, b)
    root.append(b)
  })
}
function edit() {
  save()
  send('update', { state: current })
}
function grid() {
  const root = $('#grid'),
    drum = current.index >= 18
  root.replaceChildren(make('span'))
  for (let i = 0; i < 16; i++) {
    const c = make('span', i % 4 === 0 ? String(i / 4 + 1) : '·', 'count')
    c.dataset.tick = i
    root.append(c)
  }
  const cells = []
  scaffold(current.index)
    .reverse()
    .forEach((key, row) => {
      const name = drum ? kitLabels[7 - row] : noteName(key + current.transpose)
      root.append(make('span', name))
      current.steps.forEach((notes, i) => {
        const b = button(
          '',
          () => {
            if (notes.includes(key)) notes.splice(notes.indexOf(key), 1)
            else notes.push(key)
            b.setAttribute('aria-pressed', notes.includes(key))
            edit()
          },
          i % 4 === 0 ? 'beat' : '',
        )
        const index = cells.length
        b.tabIndex = index === 0 ? 0 : -1
        b.dataset.tick = i
        b.setAttribute('aria-label', name + ', step ' + (i + 1))
        b.setAttribute('aria-pressed', notes.includes(key))
        b.onkeydown = (e) => {
          const delta = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -16, ArrowDown: 16 }[e.key]
          if (!delta) return
          e.preventDefault()
          cells[index + delta]?.focus()
        }
        b.onfocus = () => {
          for (const cell of cells) cell.tabIndex = cell === b ? 0 : -1
        }
        root.append(b)
        cells.push(b)
      })
    })
}
function catalog() {
  const query = $('#search').value.trim().toLowerCase()
  const matches = instruments.filter((p) =>
    (p.name + ' ' + p.family + ' ' + p.description).toLowerCase().includes(query),
  )
  $('#count').textContent = matches.length
  const list = $('#list')
  list.replaceChildren()
  if (!matches.length) list.append(make('p', 'No matches. Try bass or keys.'))
  for (const p of matches) {
    const b = button('', () => select(p.index))
    const img = make('img')
    img.src = '../art/' + p.id + '.svg'
    img.alt = ''
    const label = make('span')
    label.append(make('b', p.name), make('small', p.family))
    b.append(img, label)
    b.dataset.id = p.id
    b.setAttribute('aria-pressed', p.index === current.index)
    list.append(b)
  }
}
function select(i) {
  allOff()
  const showAll = $('#search').value && !$('#list [data-id="' + instruments[i].id + '"]')
  const p = instruments[i]
  current = setState(i)
  if (showAll) $('#search').value = ''
  const style = document.documentElement.style
  style.setProperty('--accent', p.color)
  style.setProperty('--paper', p.paper)
  $('#category').textContent = label(i) + ' / 20　' + p.family
  $('h1').textContent = p.name
  $('#description').textContent = p.description
  $('#cover').src = '../art/' + p.id + '.svg'
  $('#bpm').value = current.bpm
  document.title = p.name + ' · CURE8 Atelier'
  for (const c of controls) {
    $('#' + c).value = current[c]
    $('output[for=' + c + ']').value = current[c]
  }
  if (showAll || !$('#list button')) catalog()
  else
    for (const item of document.querySelectorAll('nav button'))
      item.setAttribute('aria-pressed', item.dataset.id === p.id)
  $('#list [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  grid()
  keys()
  edit()
  if (playing) send('start')
}
for (const id of controls)
  $('#' + id).oninput = (e) => {
    current[id] = Number(e.target.value)
    $('output[for=' + id + ']').value = current[id]
    send('control', { state: current })
    save()
  }
$('#bpm').onchange = (e) => {
  current.bpm = Math.max(40, Math.min(240, Math.round(+e.target.value || current.bpm)))
  e.target.value = current.bpm
  edit()
}
function transpose(delta) {
  if (current.index >= 18) return
  if (current.transpose + delta < -24 || current.transpose + delta > 35) return
  allOff()
  current.transpose += delta
  keys()
  grid()
  edit()
}
$('#key').onchange = (e) => transpose(Number(e.target.value) - pitchClass(current.transpose))
$('#up').onclick = () => transpose(12)
$('#down').onclick = () => transpose(-12)
$('#prev').onclick = () => select((current.index + 19) % 20)
$('#next').onclick = () => select((current.index + 1) % 20)
$('#search').oninput = catalog
$('#play').onclick = toggle
$('#panic').onclick = panic
$('#restore').onclick = () => {
  current.steps = phrase(current.index)
  grid()
  edit()
}
$('#clear').onclick = () => {
  current.steps = Array.from({ length: 16 }, () => [])
  grid()
  edit()
}
$('#export').onclick = () => {
  if (!current.steps.some((s) => s.length)) return tell('Add a step before exporting.')
  $('#saveDialog').showModal()
}
$('#help').onclick = () => $('#guide').showModal()
for (const b of document.querySelectorAll('[data-save]'))
  b.onclick = async () => {
    const format = b.dataset.save
    const state = structuredClone(current)
    $('#saveDialog').close()
    try {
      let data = format === 'mid' ? midi(state) : bounce(compiled, state)
      if (format === 'cure8') data = await session(state, data)
      const a = make('a')
      a.download = 'CURE8 ' + instruments[state.index].name + ' ' + state.bpm + '.' + format
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }))
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
      tell('Download requested · ' + a.download)
    } catch (e) {
      fail(e)
    }
  }
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return panic()
  if (
    $('dialog[open]') ||
    e.target.matches('input,select,textarea') ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    e.repeat
  )
    return
  const k = e.key.toLowerCase()
  if (k === ' ') {
    if (e.target.matches('button:focus-visible')) return
    e.preventDefault()
    return toggle()
  }
  if (k === 'z' || k === 'x') return transpose(k === 'z' ? -12 : 12)
  const drum = current.index >= 18
  const i = (drum ? 'asdfghjk' : map).indexOf(k)
  if (i >= 0)
    void trigger(
      'k' + e.code,
      drum ? scaffold(current.index)[i] : scaffold(current.index)[0] + current.transpose + i,
    )
})
window.addEventListener('keyup', (e) => release('k' + e.code))
window.addEventListener('blur', allOff)
let access
$('#midi').hidden = !navigator.requestMIDIAccess
$('#midi').onclick = async () => {
  if (access) {
    for (const port of access.inputs.values()) port.onmidimessage = null
    access.onstatechange = null
    access = null
    allOff()
    $('#midi').textContent = 'Connect MIDI'
    return
  }
  try {
    const audio = connect()
    const [devices] = await Promise.all([navigator.requestMIDIAccess({ sysex: false }), audio])
    access = devices
    const update = () => {
      allOff()
      for (const port of access.inputs.values())
        port.onmidimessage = ({ data: [status, key, velocity] }) => {
          const id = 'm' + port.id + ':' + (status & 15) + ':' + key
          if ((status & 240) === 144 && velocity) void trigger(id, key, velocity / 127)
          else if ([128, 144].includes(status & 240)) release(id)
          else if ((status & 240) === 176 && [120, 123].includes(key)) allOff()
        }
      $('#midi').textContent = 'Disconnect MIDI (' + access.inputs.size + ')'
    }
    access.onstatechange = update
    update()
  } catch (e) {
    fail(e)
  }
}
const last = read('selected')
select(Number.isInteger(last) && instruments[last] ? last : 0)
tell('Local audio · Ready')
