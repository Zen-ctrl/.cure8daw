import test from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { mkdir, mkdtemp, realpath, writeFile, unlink, rmdir } from 'node:fs/promises'
import { live } from '../src/imports/ableton.js'
import { importProject } from '../src/imports/index.js'
import { normalize } from '../src/music.js'

// Small hand-built fixtures, reflecting the element layouts in docs/ableton-compat.md.
// None of the original sets, MIDI sequences, recordings or plug-in data are included.
const read = (xml) => live(Buffer.from(xml), 'Set')
const set = (tracks, settings = '', metadata = '') =>
  `<Ableton ${metadata}><LiveSet><Tracks>${tracks}</Tracks>${settings}</LiveSet></Ableton>`
const main = (tempo, more = '') =>
  `<MainTrack><DeviceChain><Mixer><Tempo>${tempo}</Tempo>${more}</Mixer></DeviceChain></MainTrack>`
const manual = (v) => `<Manual Value="${v}"/>`
const timeline = (events) => `<ArrangerAutomation><Events>${events}</Events></ArrangerAutomation>`
const initial = (value, type = 'Float') => timeline(`<${type}Event Time="-63072000" Value="${value}"/>`)
const sequencer = (clips) => `<DeviceChain><MainSequencer>${clips}</MainSequencer></DeviceChain>`
const notes = (events, pitch = 60) =>
  `<Notes><KeyTracks><KeyTrack><Notes>${events}</Notes><MidiKey Value="${pitch}"/></KeyTrack></KeyTracks></Notes>`
const events = '<MidiNoteEvent Time="1.5" Duration="1" Velocity="64" IsEnabled="true"/>'
const midi = `<MidiClip Time="2"><CurrentEnd Value="6"/>${notes(events)}</MidiClip>`
const track = `<MidiTrack>${sequencer(timeline(midi))}</MidiTrack>`
const ref = (
  dir = 'Samples',
  name = 'take.aif',
) => `<SampleRef><FileRef><HasRelativePath Value="true"/><RelativePathType Value="3"/>
  <RelativePath><RelativePathElement Id="0" Dir="${dir}"/><RelativePathElement Id="1" Dir="Recorded"/></RelativePath>
  <Name Value="${name}"/><Type Value="2"/><Data>AA00</Data></FileRef></SampleRef>`
const audio = (reference, settings = '') =>
  `<AudioTrack>${sequencer('<Sample>' + timeline(`<AudioClip Time="4">${settings}${reference}</AudioClip>`) + '</Sample>')}</AudioTrack>`

test('Live 8 MasterChain and Mixer events supply initial tempo, gain, pan and group mute', () => {
  const mixer = `<DeviceChain><Mixer><Volume>${initial(0.3162277341)}</Volume><Pan>${initial(-0.45)}</Pan><SoloSink Value="true"/></Mixer></DeviceChain>`
  const group = `<GroupTrack Id="45"><DeviceChain><Mixer><Speaker>${initial('false', 'Bool')}</Speaker></Mixer></DeviceChain></GroupTrack>`
  const slots = `<ClipSlotList><ClipSlot><ClipSlot><Value>${midi}</Value></ClipSlot></ClipSlot></ClipSlotList>`
  const source = `<MidiTrack><TrackGroupId Value="45"/>${mixer}${sequencer(slots)}</MidiTrack>`
  const tempo = timeline(
    '<FloatEvent Time="-63072000" Value="120"/><FloatEvent Time="0" Value="150"/><FloatEvent Time="5" Value="75"/>',
  )
  const master = `<MasterTrack><MasterChain><Mixer><Tempo>${tempo}</Tempo></Mixer></MasterChain></MasterTrack>`
  const p = read(
    set(group + source, master, 'MajorVersion="4" MinorVersion="8.1_226" Creator="Ableton Live 8.3.4"'),
  )
  const t = p.tracks[0]
  assert.equal(p.bpm, 150)
  assert.ok(Math.abs(t.volume + 10) < 0.0001)
  assert.deepEqual([t.pan, t.solo, t.mute, t.clips[0].start], [-0.45, true, true, 0])
  assert.equal(t.clips[0].notes[0].velocity, 64 / 127)
})

test('Manual takes priority in hybrid files, independently of version metadata and field order', () => {
  const mixer = `<DeviceChain><Mixer><Volume>${manual(0.5)}${initial(1)}</Volume><Speaker>${initial('false', 'Bool')}${manual(true)}</Speaker></Mixer></DeviceChain>`
  const decoy = `<Devices><DeviceChain><Mixer><Volume>${manual(0)}</Volume></Mixer></DeviceChain><LiveSet>${main(manual(177))}</LiveSet></Devices>`
  const t = `<MidiTrack><Name><UserName Value="Custom"/><EffectiveName Value="Auto"/></Name>${mixer}${decoy}${sequencer(midi)}</MidiTrack>`
  for (const metadata of ['', 'Creator="Unrecognized" MajorVersion="999" MinorVersion="0"']) {
    const p = read(set(t, main(manual(99.25) + initial(150), `<Volume>${manual(0.5)}</Volume>`), metadata))
    assert.equal(p.bpm, 99.25)
    assert.equal(p.tracks[0].name, 'Custom')
    assert.equal(p.tracks[0].mute, false)
    assert.ok(Math.abs(p.master + 6.0206) < 0.001)
    assert.equal(p.tracks[0].volume, p.master)
  }
})

test('gzip and raw Live 10 nested FileRef directories resolve the right collected file, never parent traversal', async (t) => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cure8-als-')))
  const samples = path.join(root, 'Samples'),
    folder = path.join(samples, 'Recorded')
  const correct = path.join(folder, 'take.aif'),
    decoy = path.join(root, 'take.aif')
  const file = path.join(root, 'Set.als')
  t.after(async () => {
    for (const path of [file, correct, decoy]) await unlink(path).catch(() => {})
    for (const path of [folder, samples, root]) await rmdir(path)
  })
  await mkdir(folder, { recursive: true })
  await writeFile(correct, 'FORM')
  await writeFile(decoy, 'FORM')
  const input = set(audio(ref(), '<CurrentEnd Value="8"/>'))
  for (const data of [input, gzipSync(input)]) {
    await writeFile(file, data)
    const p = await importProject(file)
    assert.equal(p.tracks[0].clips[0].audioPath, correct)
    assert.equal(p.tracks[0].clips[0].fileName, 'take.aif')
  }
  for (const dir of ['..', 'C:', 'X/../Samples', '//example.invalid', 'Samples\\Sub']) {
    await writeFile(file, set(audio(ref(dir), '<CurrentEnd Value="8"/>')))
    const p = await importProject(file)
    assert.ok(p.tracks[0].clips[0].offline)
    assert.ok(p.warnings.some((w) => w.includes('path components')))
  }
})

test('unwarped loop lengths convert from seconds after master tempo is known', () => {
  const body =
    '<IsWarped Value="false"/><Loop><LoopStart Value=".5"/><LoopEnd Value="1.5"/><LoopOn Value="true"/></Loop>'
  const parse = (extra) => read(set(audio(ref(), body + extra), main(manual(150)))).tracks[0].clips
  assert.deepEqual(
    parse('<CurrentEnd Value="10"/>').map((c) => [c.start, c.duration, c.offset]),
    [
      [4, 2.5, 0.5],
      [6.5, 2.5, 0.5],
      [9, 1, 0.5],
    ],
  )
  assert.equal(parse('')[0].duration, 2.5)
})

test('Live 11 and 12 textual and numeric scales map only to supported engine scales', () => {
  const parse = (value, on = 'true') =>
    read(
      set(
        track,
        `<ScaleInformation><Root Value="10"/><Name Value="${value}"/></ScaleInformation><InKey Value="${on}"/>`,
      ),
    )
  for (const [value, name] of [
    ['2', 'Dorian'],
    ['3', 'Mixolydian'],
    ['4', 'Lydian'],
    ['5', 'Phrygian'],
    ['6', 'Locrian'],
    ['10', 'Blues'],
    ['11', 'Minor pentatonic'],
    ['12', 'Major pentatonic'],
    ['13', 'Harmonic minor'],
    ['14', 'Harmonic major'],
    ['17', 'Melodic minor'],
    ['Minor Blues', 'Blues'],
    ['Natural Minor', 'Minor'],
  ]) {
    const p = normalize(parse(value))
    assert.deepEqual([p.root, p.scale], [10, name])
  }
  assert.ok(parse('22').warnings.some((w) => w.includes('Unrecognized Live scale')))
  assert.equal(parse('13', 'false').scale, undefined)
})

test('trim clips crossing the origin and ignore zero probability and disabled notes', () => {
  const data = notes(
    events +
      '<MidiNoteEvent Time="3" Duration="1" Probability="0.0"/><MidiNoteEvent Time="4" IsEnabled="0"/><MidiNoteEvent Time="5" Duration=".5" Probability=".5"/>',
  )
  const p = read(
    set(
      `<MidiTrack>${sequencer(`<MidiClip Time="-2"><CurrentEnd Value="4"/>${data}</MidiClip>`)}</MidiTrack>`,
    ),
  )
  const c = p.tracks[0].clips[0]
  assert.deepEqual([c.start, c.duration], [0, 4])
  assert.deepEqual(
    c.notes.map((n) => [n.start, n.duration]),
    [
      [0, 0.5],
      [3, 0.5],
    ],
  )
  assert.ok(p.warnings.some((w) => w.includes('chance')))
})

test('XML fragments recover direct clips, simple events and longer notes when end markers are missing', () => {
  const fragment =
    '<MidiClip><Name Value="Lead"/><Notes><MidiNoteEvent Pitch="64" Time="9" Duration=".5"/></Notes></MidiClip>'
  for (const xml of [
    `<Ableton>${fragment}</Ableton>`,
    `<LiveClip>${fragment}</LiveClip>`,
    `<LiveSet><Tracks><MidiTrack>${fragment}</MidiTrack></Tracks></LiveSet>`,
  ]) {
    const p = read(xml)
    const c = p.tracks[0].clips[0]
    assert.deepEqual([c.name, c.duration, c.notes[0].pitch], ['Lead', 9.5, 64])
    assert.ok(p.warnings.some((w) => w.includes('estimated')))
  }
})

test('unsafe XML, over-budget loops, device content, take lanes and disabled clips never become playable', () => {
  assert.throws(() => read(`<!DOCTYPE Ableton [<!ENTITY payload "bad">]>${set(track)}`))
  assert.throws(() => read(`<NotLive>${track}</NotLive>`))
  assert.throws(() => read(set('<MidiTrack/>'.repeat(513))), /Too many Live tracks/)
  const tiny = ' <Loop><LoopEnd Value=".003"/><LoopOn Value="true"/></Loop>'
  const huge = `<MidiClip Time="0"><CurrentEnd Value="262144"/>${tiny}${notes(events.repeat(90))}</MidiClip>`
  assert.throws(() => read(set(`<MidiTrack>${sequencer(huge)}</MidiTrack>`)), /pattern expansion/)
  const hidden = ['Devices', 'FreezeSequencer', 'TakeLanes']
    .map((tag) => `<${tag}>${timeline(midi)}</${tag}>`)
    .join('')
  const inactive = midi.replace('<CurrentEnd', '<Disabled Value="true"/><CurrentEnd')
  const p = read(set(`<MidiTrack>${sequencer(hidden + inactive + midi)}</MidiTrack>`))
  assert.equal(p.tracks[0].clips.length, 1)
})
