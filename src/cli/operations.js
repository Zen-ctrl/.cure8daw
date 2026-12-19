import { basename, extname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readLimited } from '../files.js'
import { midi } from '../imports/midi.js'
import { clip, normalize, thawTrack, track } from '../music.js'
import { audioExtension } from './io.js'

export const mediaTools = {
  importAsset:
    'asset (1-based ID from assets), start? (song beat, default playhead). Append approved audio or MIDI as new tracks. Run alone.',
  freezeMidi: 'op freeze or unfreeze, track? Preserve the source MIDI. Run alone.',
  transcribe:
    'track?, clip?, mode? melody/harmony/drums, grid? 0..4 beats. Append muted MIDI for an embedded audio clip. Run alone.',
}
const fields = {
  importAsset: ['asset', 'start'],
  freezeMidi: ['op', 'track'],
  transcribe: ['track', 'clip', 'mode', 'grid'],
}
const MiB = 1024 * 1024
const mediaBytes = (bank) => Array.from(bank.values()).reduce((n, buf) => n + buf.length, 0)

// Named inputs are opened by the caller once. Agents only receive short IDs
// and cannot substitute a path between approving and using an asset.
export async function loadAssets(paths = [], media) {
  if (paths.length > 32) throw Error('Choose at most 32 assets.')
  const assets = []
  let remaining = Math.min(384 * MiB, 512 * MiB - mediaBytes(media))
  for (const path of paths) {
    const type = audioExtension.test(path) ? 'audio' : /\.(mid|midi|kar|rmi)$/i.test(path) ? 'midi' : null
    if (!type) throw Error('Each --asset must be an audio or MIDI file.')
    const bytes = await readLimited(path, Math.min(remaining, 128 * MiB))
    if (!bytes.length) throw Error('Empty asset.')
    remaining -= bytes.length
    const file = basename(path)
    assets.push({
      info: { asset: assets.length + 1, type, file, bytes: bytes.length },
      bytes,
      id: randomUUID(),
      title: basename(file, extname(file)),
    })
  }
  return assets
}

export async function mediaStage(current, cmd, media, assets) {
  for (const key of Object.keys(cmd))
    if (key !== 'action' && !fields[cmd.action].includes(key)) throw Error('Unknown field ' + key + '.')
  const tracks = [...current.p.tracks]
  let p = { ...current.p, tracks },
    t = cmd.track === undefined ? current.t : cmd.track - 1,
    c = 0
  const pending = new Map()
  let label
  if (cmd.action === 'importAsset') {
    const item = assets[cmd.asset - 1]
    const start = cmd.start === undefined ? current.beat : cmd.start
    if (!Number.isSafeInteger(cmd.asset) || !item) throw Error('Choose an asset ID authorized at launch.')
    if (!Number.isFinite(start) || start < 0 || start > 1e7) throw Error('Invalid start beat.')
    t = tracks.length
    if (item.info.type === 'audio') {
      const { audioDuration } = await import('./audio.js')
      const duration = ((await audioDuration(item.bytes)) * p.bpm) / 60
      if (duration > 1e6 || duration < 0.01) throw Error('Audio is outside the clip duration limits.')
      const audio = {
        ...clip(item.title, start, duration),
        audioId: item.id,
        fileName: item.info.file,
        offset: 0,
      }
      tracks.push(track(item.title, 'audio', t, [audio]))
      if (!media.has(item.id)) pending.set(item.id, item.bytes)
    } else {
      const song = midi(item.bytes, item.title)
      if (!song.tracks.length) throw Error('No MIDI tracks found.')
      for (const lane of song.tracks) {
        for (const event of lane.clips) {
          event.start += start
          if (event.start > 1e7) throw Error('Imported clip exceeds timeline limits.')
        }
        tracks.push(lane)
      }
      p.warnings = [...p.warnings, ...song.warnings]
    }
    label = 'Imported ' + item.info.file + ' at beat ' + start
  } else {
    if ((cmd.track !== undefined && !Number.isSafeInteger(cmd.track)) || !tracks[t])
      throw Error('Choose a track starting at 1.')
    if (cmd.action === 'freezeMidi') {
      if (cmd.op === 'freeze') {
        const { freeze } = await import('./audio.js')
        p = await freeze(p, t, pending)
        label = 'Froze ' + tracks[t].name
      } else if (cmd.op === 'unfreeze') {
        tracks[t] = thawTrack(tracks[t])
        label = 'Restored ' + tracks[t].name
      } else throw Error('Use freeze or unfreeze.')
    } else {
      const index = cmd.clip === undefined ? (t === current.t ? current.c : 0) : cmd.clip - 1
      const input = tracks[t].clips[index]
      if (
        (cmd.clip !== undefined && !Number.isSafeInteger(cmd.clip)) ||
        !input?.audioId ||
        input.offline ||
        !media.has(input.audioId)
      )
        throw Error('Choose an embedded audio clip.')
      const { transcribeAudio } = await import('./audio.js')
      const take = await transcribeAudio(media.get(input.audioId), {
        bpm: p.bpm,
        mode: cmd.mode,
        grid: cmd.grid,
        source: input,
      })
      t = tracks.length
      const lane = track(input.name + ' · MIDI', take.mode === 'drums' ? 'drums' : 'piano', t, [
        clip(input.name, input.start, take.duration, take.notes),
      ])
      lane.mute = true
      tracks.push(lane)
      label = 'Transcribed ' + take.notes.length + ' notes from ' + input.name
    }
  }
  if (mediaBytes(media) + mediaBytes(pending) > 512 * MiB)
    throw Error('Media and undo history exceed 512 MiB. Save and reopen a smaller session.')
  return { p: normalize(p), t, c, n: -1, labels: [label], edited: true, tail: [], pending }
}
