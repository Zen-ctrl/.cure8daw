import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath, link } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { metadata } from '../src/imports/logic-metadata.js'
import { logicArchive, folderProject } from '../src/imports/logic.js'
import { importProject, exportMidi } from '../src/imports/index.js'
import { pack, unpack } from '../src/files.js'
const binary = Buffer.from(
  'YnBsaXN0MDDVAQIDBAUGBwgKC11BY3RpdmVWYXJpYW50XkJlYXRzUGVyTWludXRlVU90aGVyXVNvbmdHZW5kZXJLZXlXU29uZ0tleRAHI0BgiAAAAAAAoQlVaGVsbG9VbWlub3JSRiMIEyEwNkRMTldZX2UAAAAAAAABAQAAAAAAAAAMAAAAAAAAAAAAAAAAAAAAaA==',
  'base64',
)
const xml = Buffer.from(
  '<?xml version="1.0"?><plist><dict><key>BeatsPerMinute</key><real>118.75</real><key>SongKey</key><string>D</string></dict></plist>',
)
const makeMidi = () =>
  exportMidi({
    bpm: 108,
    tracks: [
      {
        name: 'Piano',
        instrument: 'piano',
        clips: [{ start: 0, duration: 4, notes: [{ pitch: 64, start: 0, duration: 1, velocity: 0.7 }] }],
      },
    ],
  })
async function work(t) {
  const parent = await realpath(tmpdir()),
    dir = await mkdtemp(join(parent, 'cure8-logic-test-'))
  t.after(async () => {
    if (dir.startsWith(join(parent, 'cure8-logic-test-')) && (await realpath(dir)) === dir)
      await rm(dir, { recursive: true, force: true })
  })
  return dir
}
test('read only scalar project metadata from binary and XML plists', () => {
  assert.deepEqual(metadata(binary), {
    SongKey: 'F#',
    SongGenderKey: 'minor',
    BeatsPerMinute: 132.25,
    ActiveVariant: 7,
  })
  assert.deepEqual(metadata(xml), { BeatsPerMinute: 118.75, SongKey: 'D' })
  for (const b of [
    binary.subarray(0, 38),
    Buffer.from('not a plist'),
    Buffer.from('<!DOCTYPE plist [<!ENTITY foo "x">]><plist/>'),
    Buffer.alloc(2200000),
  ])
    assert.deepEqual(metadata(b), {})
})
test('Logic package selects the active alternative, salvages MIDI separately and does not dereference other alternatives', async () => {
  const row = (name, bytes) => ({
    name: 'Session/Idea.logicx/' + name,
    size: bytes?.length || 40,
    read: async () => {
      assert.ok(bytes, 'read an inactive file')
      return bytes
    },
  })
  const p = await logicArchive(
    [
      row('Resources/ProjectInformation.plist', binary),
      row('Alternatives/000/ProjectData'),
      row('Alternatives/007/MetaData.plist', xml),
      row('Alternatives/007/ProjectData', Buffer.from('unrecognized revision')),
      row('Alternatives/007/Project File Backups/001/ProjectData'),
      row('Media/MIDI Files/Keys.mid', makeMidi()),
      row('Media/Audio Files/../../bad.wav'),
    ],
    'Bundle.zip',
  )
  assert.equal(p.name, 'Idea')
  assert.equal(p.bpm, 118.75)
  assert.equal(p.root, 2)
  assert.equal(p.tracks.length, 1)
  assert.equal(p.tracks[0].clips[0].notes[0].pitch, 64)
  assert.match(p.warnings.join(' '), /Media recovery only/)
  assert.match(p.warnings.join(' '), /alternative 007/)
  assert.equal(unpack(pack(p, new Map())).project.tracks[0].clips[0].notes[0].pitch, 64)
})
test('folder layouts resolve adjacent recordings, skip hard links and preserve originals', async (t) => {
  const root = await work(t),
    file = join(root, 'Song.logicx')
  await mkdir(join(file, 'Alternatives', '002'), { recursive: true })
  const source = join(file, 'Alternatives', '002', 'ProjectData')
  await writeFile(source, 'old')
  const dir = join(root, 'Audio Files')
  await mkdir(dir)
  await writeFile(join(dir, 'track.wav'), 'fixture')
  await writeFile(join(root, 'unrelated.wav'), 'do not include')
  await link(join(root, 'unrelated.wav'), join(dir, 'linked.wav'))
  assert.equal(await folderProject(root), file)
  const p = await importProject(file)
  assert.equal(p.tracks.length, 1)
  assert.equal(p.tracks[0].clips[0].audioPath, await realpath(join(dir, 'track.wav')))
  assert.equal(p.tracks[0].clips[0]._wholeAsset, true)
  assert.equal((await readFile(source)).toString(), 'old')
  await writeFile(join(root, 'another.flp'), 'invalid')
  await assert.rejects(folderProject(root), /2 candidate/)
})
test('unsupported standalone projects fail explicitly without a fictitious arrangement', async (t) => {
  const root = await work(t)
  for (const ext of ['logic', 'logicx', 'lso']) {
    const file = join(root, 'unknown.' + ext)
    await writeFile(file, 'nonsense')
    await assert.rejects(importProject(file), /No readable Logic/)
  }
})
if (process.env.CURE8_LOGIC_FIXTURES)
  test('real package, version-independent header probe and native save round trip', async (t) => {
    const root = process.env.CURE8_LOGIC_FIXTURES
    const p = await importProject(join(root, 'F23_av.logicx'))
    assert.equal(p.tracks.length, 7)
    const bank = new Map()
    for (const tr of p.tracks)
      for (const c of tr.clips)
        if (c.audioPath) {
          assert.equal(c.offline, false)
          c.audioId = String(bank.size + 1)
          bank.set(c.audioId, await readFile(c.audioPath))
        }
    const saved = unpack(pack(p, bank))
    assert.equal(saved.media.size, 3)
    for (const [id, buf] of bank) assert.deepEqual(saved.media.get(id), buf)
    const fresh = await work(t)
    const raw = await readFile(join(root, 'F4c_midinotes_bar2.logicx', 'Alternatives', '000', 'ProjectData'))
    raw.writeUInt16LE(65432, 4)
    await writeFile(join(fresh, 'new.logic'), raw)
    const updated = await importProject(join(fresh, 'new.logic'))
    assert.deepEqual(
      updated.tracks[0].clips[0].notes.map((n) => n.pitch),
      [36, 60, 84],
    )
    assert.equal(updated.tracks[0].clips[0].start, 4)
  })
