import test from 'node:test'
import assert from 'node:assert/strict'
import { promisify } from 'node:util'
import { crc32 } from 'node:zlib'
import yauzl from 'yauzl'
import { browserLibrary } from '../browser-studio/file-library.js'
import { organizedZip } from '../browser-studio/library-zip.js'
import { browserAudioExporter } from '../browser-studio/audio-downloads.js'

function file(path, data = path) {
  const entry = new File([data], path.split('/').at(-1), { lastModified: 12345 })
  Object.defineProperty(entry, 'webkitRelativePath', { value: path })
  return entry
}

function leaf(name) {
  return { name, isFile: true, file: (resolve) => queueMicrotask(() => resolve(new File([name], name))) }
}

function directory(name, ...batches) {
  return {
    name,
    isDirectory: true,
    createReader() {
      let index = 0
      return { readEntries: (resolve) => queueMicrotask(() => resolve(batches[index++] ?? [])) }
    },
  }
}

test('nested drops read all batches and never enumerate VST or Logic bundles', async () => {
  let calls = 0
  const bundle = (name) => ({
    name,
    isDirectory: true,
    createReader() {
      calls++
      throw Error('Package')
    },
  })
  const library = browserLibrary()
  const dropped = [
    directory(
      'Studio',
      Array.from({ length: 100 }, (_, i) => leaf('take' + i + '.wav')),
      [directory('Projects', [leaf('Session.FLP'), leaf('Show.als')]), bundle('Strings.VST3')],
      [bundle('Drums.vst'), bundle('Piano.logicx'), leaf('vst.dll'), leaf('test.so')],
      [leaf('notes.txt'), leaf('setup.exe'), leaf('.hidden.mid')],
      [{ name: 'gone.wav', file: (_, reject) => reject(Error('Offline')) }],
      [
        {
          name: 'No access',
          isDirectory: true,
          createReader() {
            throw Error('Denied')
          },
        },
      ],
    ),
  ]
  const result = await library('drop', dropped)
  assert.equal(result.items.length, 107)
  assert.equal(result.skipped, 2)
  assert.equal(result.limited, false)
  assert.equal(calls, 0)
  const names = result.items.slice(100).map((item) => [item.relative, item.kind, item.format, item.folder])
  assert.deepEqual(names, [
    ['Studio/Projects/Session.FLP', 'project', 'FL Studio', false],
    ['Studio/Projects/Show.als', 'project', 'Ableton', false],
    ['Studio/Strings.VST3', 'plugin', 'VST3', true],
    ['Studio/Drums.vst', 'plugin', 'VST2', true],
    ['Studio/Piano.logicx', 'project', 'Logic', true],
    ['Studio/vst.dll', 'plugin', 'VST2', false],
    ['Studio/test.so', 'plugin', 'VST2', false],
  ])
  const blocked = result.items.slice(102).map((item) => item.id)
  for (const id of blocked) await assert.rejects(library('open', id), /desktop/)
  assert.deepEqual(await library('organize', blocked), { copied: 0, failed: 0, skipped: 5 })
})

test('folder and file selections are local to this tab and only opaque IDs reopen media', async () => {
  const music = file('Sets/Winter/vocal.flac')
  const folder = [
    music,
    file('Sets/Song.logicx/Alternatives/000/ProjectData'),
    file('Sets/Song.logicx/Audio Files/drums.wav'),
    file('Sets/Toy.vst3/Contents/x86/Toy.dll'),
    file('Sets/Toy.vst3/no.mid'),
    file('Sets/.hidden/notes.mid'),
    file('Sets/../unsafe.mp3'),
    file('Sets/archive.zip'),
    file('Sets/riff.MIDI'),
    file('Sets/Band.CURE8'),
  ]
  const files = [file('Piano.lso'), file('Old.mmpz'), file('drums.vst2')]
  let cancel = false
  const library = browserLibrary(
    async (part, tab) => {
      assert.equal(part, music)
      assert.equal(tab, 'my-tab')
      return 'opened'
    },
    (isFolder) => (cancel ? null : isFolder ? folder : files),
  )
  const result = await library('pick')
  assert.deepEqual(
    result.items.map((item) => item.format),
    ['FLAC', 'Logic', 'VST3', 'MIDI', 'CURE8'],
  )
  assert.ok(result.items.every((item) => !('file' in item)))
  const first = result.items[0]
  assert.equal(first.modified, 12345)
  assert.equal(first.size, music.size)
  assert.equal(await library('open', first.id, 'my-tab'), 'opened')
  await assert.rejects(library('open', first.relative), /again/)
  const all = await library('files')
  assert.equal(all.items.length, 8)
  await assert.rejects(library('open', all.items.at(-3).id), /desktop/)
  cancel = true
  assert.equal(await library('pick'), null)
  assert.equal((await library('list')).items.length, 8)
  assert.equal((await browserLibrary()('list')).items.length, 0)
  assert.deepEqual(await library('clear'), { items: [], limited: false, skipped: 0 })
  await assert.rejects(library('open', first.id), /again/)
})

test('explicit Linux VST roots work without walking hidden folders or application packages', async () => {
  const library = browserLibrary()
  const result = await library('drop', [
    directory('.vst', [leaf('tone.so')]),
    file('.vst3/Bass.vst3/Contents/.hidden'),
    file('Music/.cache/recording.wav'),
    file('Music/.vst/Pulse.so'),
    directory('Unrelated.app', [leaf('sample.wav')]),
    file('Applications/FX.component/Example.mid'),
    file('Tracks/node_modules/test/demo.mp3'),
  ])
  assert.deepEqual(
    result.items.map((item) => item.relative),
    ['.vst/tone.so', '.vst3/Bass.vst3'],
  )
})

test('deep trees, large selections and concurrent reads stay bounded', async () => {
  const library = browserLibrary()
  let nested = leaf('song.wav')
  for (let i = 0; i < 32; i++) nested = directory('folder', [nested])
  const tree = await library('drop', [nested, file('ok.mid')])
  assert.equal(tree.limited, true)
  assert.equal(tree.items.length, 1)
  const operation = library(
    'drop',
    Array.from({ length: 10001 }, (_, i) => file(i + '.mid')),
  )
  await assert.rejects(library('clear'), /finish/)
  const capped = await operation
  assert.equal(capped.limited, true)
  assert.equal(capped.items.length, 10000)
  await assert.rejects(
    library(
      'organize',
      capped.items.map((item) => item.id),
    ),
    /512/,
  )
})

async function unpack(blob) {
  const reader = await promisify(yauzl.fromBuffer)(Buffer.from(await blob.arrayBuffer()), {
    lazyEntries: true,
  })
  const result = new Map()
  await new Promise((done, fail) => {
    reader.on('error', fail)
    reader.on('entry', (entry) => {
      reader.openReadStream(entry, (err, stream) => {
        if (err) return fail(err)
        const chunks = []
        stream.on('data', (chunk) => chunks.push(chunk))
        stream.on('error', fail)
        stream.on('end', () => {
          const data = Buffer.concat(chunks)
          if (crc32(data) !== entry.crc32 || result.has(entry.fileName)) return fail(Error('Bad ZIP'))
          result.set(entry.fileName, data)
          reader.readEntry()
        })
      })
    })
    reader.on('end', done)
    reader.readEntry()
  })
  return result
}

test('organized ZIP preserves bytes, groups by format, strips parent paths and resolves collisions', async () => {
  const audio = Buffer.alloc(1024 * 1024 + 1, 57)
  const files = [
    file('Samples/Café.WAV', audio),
    file('Mixes/CAFE\u0301.wav', 'different'),
    file('nul.mid'),
    file('Sessions/Set.ALS'),
    file('Sessions/Studio.FLP'),
    file('CURE8/preview.cure8'),
    file('Legacy/session.logic'),
    file('Samples/name:\u202etake.aif'),
  ]
  const archive = await organizedZip(files)
  assert.equal(archive.type, 'application/zip')
  const entries = await unpack(archive)
  assert.deepEqual(
    [...entries.keys()],
    [
      'Audio/Café.wav',
      'Audio/CAFÉ (2).wav',
      'MIDI/CURE8 nul.mid',
      'Ableton/Set.als',
      'FL Studio/Studio.flp',
      'CURE8/preview.cure8',
      'Logic/session.logic',
      'Audio/name take.aif',
    ],
  )
  for (const [i, bytes] of [...entries.values()].entries())
    assert.deepEqual(bytes, Buffer.from(await files[i].arrayBuffer()))
  for (const path of [
    'Engine.vst3',
    'host.dll',
    'run.exe',
    'song.wav.exe',
    '../nested.mid',
    'bad\\path.aif',
  ]) {
    await assert.rejects(organizedZip([new File(['bad'], path)]), /music files/)
  }
  await assert.rejects(organizedZip([]), /512/)
  await assert.rejects(organizedZip(Array(513).fill(files[0])), /512/)
  await assert.rejects(organizedZip(Array(256).fill(files[0])), /256 MiB/)
})

test('A browser conversion downloads one ZIP with exact, collision-safe names and frozen bytes', async () => {
  const downloads = []
  const save = browserAudioExporter({
    run: ({ op, files }) => {
      assert.equal(op, 'audio-batch')
      return organizedZip(files, true)
    },
    download: (name, ext, blob) => {
      downloads.push(blob)
      return name + '.' + ext
    },
  })
  const { id, kind } = await save('begin', { count: 5 })
  assert.equal(kind, 'zip')
  const names = ['Café', 'CAFE\u0301', 'CON', '🎵'.repeat(78), '🎵'.repeat(78)]
  const bytes = new Uint8Array(1024 * 1024 + 1)
  bytes.set(new TextEncoder().encode('fLaC'))
  const expected = new Map()
  for (const [i, name] of names.entries()) {
    bytes[bytes.length - 1] = i
    const leaf = await save('add', { id, name, bytes, format: 'flac' })
    expected.set('Audio/' + leaf, Buffer.from(bytes))
  }
  bytes.fill(0)
  assert.equal(downloads.length, 0)
  assert.deepEqual(await save('finish', { id }), { count: 5, download: 'CURE8 Converted.zip' })
  assert.equal(downloads.length, 1)
  const entries = await unpack(downloads[0])
  assert.deepEqual(entries, expected)
  assert.equal(entries.size, names.length)
  assert.deepEqual([...entries.keys()].slice(0, 3), ['Audio/Café.flac', 'Audio/CAFÉ (2).flac', 'Audio/CURE8 CON.flac'])
})
