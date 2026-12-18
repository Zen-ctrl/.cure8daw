// node examples/world-flight.mjs [path.cure8]
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { demo, normalize } from '../src/music.js'
import { pack, unpack } from '../src/files.js'
import { readLook } from '../src/visual-settings.js'
import { events } from '../src/sound.js'

const song = demo()
song.name = 'Afterimage · World Flight'
song.visuals = readLook({
  scene: 'world',
  layout: 'scene',
  seed: 7824,
  palette: 'orchid',
  pattern: 'manual',
  glow: 0.77,
})
const file = process.argv[2] || 'Afterimage-World-Flight.cure8'
await writeFile(file, pack(song, new Map()), { flag: 'wx' })
const { project, media } = unpack(await readFile(file))
const copy = normalize(project)
assert.equal(media.size, 0)
assert.deepEqual(copy.visuals, song.visuals)
assert.equal(copy.tracks.length, 8)
assert.equal(events(copy).length, events(song).length)
console.log(copy.name, copy.visuals.scene, copy.visuals.seed, events(copy).length, 'notes')
