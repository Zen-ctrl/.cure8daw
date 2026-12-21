import test from 'node:test'
import assert from 'node:assert/strict'
import { packParts } from '../src/files.js'
import { project, track, clip, note } from '../src/music.js'
import { packProject } from '../browser-studio/files-codec.js'
import { printStore, commitPrint } from '../src/instrument-print.js'

const limit = 512 * 1024 * 1024
const size = 44 + 44100 * 6
const encoded = new Uint8Array(size)
const saved = 'existing-media'
const codecs = {
  desktop: {
    encode: (bytes) => Buffer.from(bytes),
    measure: (p, bank) => packParts(p, bank).reduce((sum, part) => sum + part.length, 0),
  },
  browser: {
    encode: (bytes) => new Blob([bytes]),
    measure: async (p, bank) => (await packProject(p, bank)).bytes,
  },
}

function fixture(codec, existingSize, custom = {}) {
  const tab = { ids: new Set([saved]) }
  const files = new Map([
    [saved, codec === codecs.browser ? { size: existingSize } : { length: existingSize }],
  ])
  const media = new Map()
  const old = { ...clip('Old recording', 0, 1), audioId: saved }
  const p = project()
  const lane = track('Source', 'piano', 0, [clip('MIDI', 0, 2, [note(60, 0, 1)])])
  lane.solo = true
  p.tracks = [lane, track('Audio', 'audio', 1, [old, { ...old, start: 1 }])]
  const out = track('Atelier', 'audio', 2, [clip('Print', 0, 1)])
  const before = structuredClone(p)
  let prospective
  const api = {
    instrumentPrint: printStore({
      ...codec,
      media: files,
      owner: () => tab,
      measure: async (draft, bank) => {
        prospective = draft
        assert.equal(bank.size, 2)
        assert.equal(bank.get(saved).size, existingSize)
        assert.equal(bank.get(draft.tracks.at(-1).clips[0].audioId).length, size)
        return codec.measure(draft, bank)
      },
    }),
  }
  const options = {
    api,
    tab: 'home',
    project: p,
    additions: [out],
    lane,
    bytes: encoded,
    buffer: 'decoded',
    media,
    active: () => true,
    check: () => {},
    apply() {
      lane.mute = true
      lane.solo = false
      p.tracks.push(out)
    },
    ...custom,
  }
  function unchanged() {
    assert.deepEqual(p, before)
    assert.deepEqual([...tab.ids], [saved])
    assert.equal(files.size, 1)
    assert.equal(media.size, 0)
  }
  return { options, p, before, tab, files, media, unchanged, prospective: () => prospective }
}
for (const [name, codec] of Object.entries(codecs)) {
  test(name + ' rejects over-limit 24-bit prints and header overflow before storing or muting', async () => {
    for (const existing of [limit - size + 1, limit - size, limit - size - 2048]) {
      const f = fixture(codec, existing)
      await assert.rejects(commitPrint(f.options), /512 MB|project space/)
      f.unchanged()
    }
  })
  test(name + ' counts duplicate references once and retains the exact staged revision', async () => {
    const f = fixture(codec, limit - size - 32768)
    assert.equal(await commitPrint(f.options), true)
    assert.deepEqual(f.prospective(), f.p)
    const id = f.p.tracks.at(-1).clips[0].audioId
    assert.equal(f.tab.ids.has(id), true)
    assert.equal(f.media.get(id), 'decoded')
    assert.equal(f.files.get(id).size ?? f.files.get(id).length, size)
    assert.equal(f.p.tracks[0].mute, true)
    assert.equal(f.p.tracks[0].solo, false)
    await assert.rejects(f.options.api.instrumentPrint('cancel', id), /pending/)
  })
  test(
    name + ' releases staged files after cancellation, stale project or edit failure and allows retry',
    async () => {
      for (const op of ['cancel', 'changed', 'failed']) {
        const stop = () => {
          throw Error(op)
        }
        const f = fixture(codec, 2048)
        const overrides =
          op === 'cancel' ? { active: () => false } : op === 'changed' ? { check: stop } : { apply: stop }
        const result = commitPrint({ ...f.options, ...overrides })
        if (op === 'cancel') assert.equal(await result, false)
        else await assert.rejects(result, new RegExp(op))
        f.unchanged()
        f.options.additions = [track('Another', 'audio', 2, [clip('Retry', 0, 1)])]
        assert.equal(await commitPrint(f.options), true)
        assert.equal(f.files.size, 2)
        assert.equal(f.media.size, 1)
      }
    },
  )
  test(name + ' measures the extra example MIDI and printed audio together', async () => {
    const f = fixture(codec, 2048)
    const example = track('Example MIDI', 'drums', 2, [clip('Example', 0, 4, [note(36, 0, 0.2)])])
    example.mute = true
    const additions = [example, ...f.options.additions]
    await commitPrint({ ...f.options, lane: null, additions, apply: () => f.p.tracks.push(...additions) })
    assert.deepEqual(f.prospective(), f.p)
    assert.equal(f.p.tracks[0].mute, false)
  })
}
