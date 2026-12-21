import { project, clip, track, note, step } from './music.js'
import { readBrief } from './critique.js'

// Each groove is one bar of sixteenths. Underscores are rests.
export const starters = [
  [
    'House',
    124,
    9,
    'Minor',
    'piano',
    [0, 5, 2, 6],
    'x___x___x___x___',
    '____x_______x___',
    '__x___x___x___x_',
    'Four on the floor with offbeat hats.',
  ],
  [
    'Boom bap',
    92,
    2,
    'Minor',
    'piano',
    [0, 3, 5, 4],
    'x_____x___x____x',
    '____x_______x___',
    'x_x_x_x_x_xxx_x_',
    'Leave room for the backbeat.',
  ],
  [
    'Trap',
    144,
    6,
    'Harmonic minor',
    'pluck',
    [0, 0, 5, 4],
    'x_____x____x__x_',
    '________x_______',
    'x_x_x_xxx_x_xxxx',
    'Half-time snare with short hat rolls.',
  ],
  [
    'Afrobeats',
    105,
    7,
    'Major',
    'pluck',
    [0, 4, 5, 3],
    'x____x____x___x_',
    '___x__x_____x___',
    'x_x___x_x_x___x_',
    'Layer a syncopated topline over the bass.',
  ],
  [
    'Drum & bass',
    174,
    4,
    'Minor',
    'pad',
    [0, 2, 5, 6],
    'x_________x_____',
    '____x_______x___',
    'x_x_x_x_x_x_x_xx',
    'Let long chords float over the break.',
  ],
  [
    'Ambient',
    72,
    0,
    'Lydian',
    'pad',
    [0, 1, 5, 0],
    '',
    '',
    '',
    'Sustain the chords and leave space for long tails.',
  ],
  [
    'Lo-fi',
    78,
    5,
    'Major',
    'piano',
    [1, 4, 0, 5],
    'x______x__x_____',
    '____x_______x___',
    'x_x__xx_x_x__xx_',
    'Try short phrases behind the beat.',
  ],
  [
    'Techno',
    132,
    0,
    'Phrygian',
    'pluck',
    [0, 0, 1, 0],
    'x___x___x___x___',
    '____x_______x___',
    '__x___xx__x___xx',
    'Develop one small motif over a steady pulse.',
  ],
  [
    'Pop',
    116,
    0,
    'Major',
    'piano',
    [0, 4, 5, 3],
    'x_____x_x_____x_',
    '____x_______x___',
    'x_x_x_x_x_x_x_x_',
    'Start with a short hook, then repeat and vary it.',
  ],
  [
    'Neo soul',
    86,
    3,
    'Dorian',
    'piano',
    [0, 3, 1, 4],
    'x____x____x____x',
    '____x_______x___',
    'x__xx_x_x__xx_x_',
    'Add passing notes between seventh chords.',
  ],
  [
    'Reggaeton',
    96,
    11,
    'Minor',
    'pad',
    [0, 5, 2, 6],
    'x___x___x___x___',
    '___x__x____x__x_',
    'x_x_x_x_x_x_x_x_',
    'Answer the syncopated snare with a short melody.',
  ],
  [
    'Synthwave',
    108,
    9,
    'Minor',
    'pad',
    [0, 5, 6, 2],
    'x___x___x___x___',
    '____x_______x___',
    'x_x_x_x_x_x_x_x_',
    'Use an octave leap to open the lead.',
  ],
].map(([name, bpm, root, scale, voice, degrees, kick, snare, hat, tip]) => ({
  name,
  bpm,
  root,
  scale,
  voice,
  degrees,
  kick,
  snare,
  hat,
  tip,
}))

export function starterProject(index, tempo, backing = true) {
  const item = starters[index]
  if (!Number.isInteger(index) || !item) throw Error('Choose a genre.')
  if (!Number.isFinite(tempo) || tempo < 20 || tempo > 999)
    throw Error('Choose a tempo between 20 and 999 BPM.')
  const { name, root, scale, voice, degrees, kick, snare, hat } = item
  const p = { ...project(name + ' sketch'), root, scale, bpm: tempo }
  p.critique = readBrief({ genre: name })
  const chords = [],
    bass = [],
    kit = []
  if (backing)
    degrees.forEach((d, i) => {
      const start = i * 4
      for (const j of [0, 2, 4, ...(name === 'Neo soul' || name === 'Lo-fi' ? [6] : [])])
        chords.push(note(step(p, d + j, 3), start, voice === 'pluck' ? 0.7 : 3.8, 0.5))
      bass.push(
        note(step(p, d, 2), start, name === 'Ambient' ? 3.6 : name === 'Synthwave' ? 0.39 : 1.7, 0.68),
      )
      if (name === 'Synthwave')
        for (let j = 1; j < 8; j++) bass.push(note(step(p, d, 2 + (j % 2)), start + j * 0.5, 0.39, 0.56))
      ;[kick, snare, hat].forEach((row, part) => {
        for (let pos = 0; pos < row.length; pos++) {
          if (row[pos] === 'x')
            kit.push(note([36, 38, 42][part], start + pos / 4, 0.16, [0.8, 0.65, 0.35][part]))
        }
      })
    })
  const add = (label, type, notes) =>
    p.tracks.push(track(label, type, p.tracks.length, [clip(label, 0, 16, notes)]))
  add('Melody', voice === 'pad' ? 'pluck' : 'lead', [])
  add('Harmony', voice, chords)
  add('Bass', 'bass', bass)
  if (kick)
    add(
      'Drums',
      'drums',
      kit.sort((a, b) => a.start - b.start),
    )
  return p
}
