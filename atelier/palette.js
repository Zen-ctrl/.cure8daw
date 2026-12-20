export const version = '0.1.0'
const designs = [
  [
    'Ember',
    'Synth',
    'Twin oscillators drift apart into a warm, rounded chord.',
    'ff9666',
    '351317',
    'ffc379',
    'e74227',
  ],
  [
    'Halation',
    'Synth',
    'A bright brass swell with a saw edge and a long glow.',
    'fdc94a',
    '3b1c2d',
    'ffe3ac',
    'f25c44',
  ],
  [
    'Arc',
    'Lead',
    'A pulsing lead that cuts through a busy rhythm section.',
    '90deff',
    '0e1748',
    'e5fff4',
    '3265e9',
  ],
  [
    'Meridian',
    'Bass',
    'A rounded bass foundation with a smooth, weighty low end.',
    '7ae6be',
    '022c2d',
    'ceeea6',
    '158876',
  ],
  [
    'Filament',
    'Bass',
    'Resonant plucks with a sharp front and a springy tail.',
    'd7e865',
    '23332e',
    'faf2ba',
    '849d45',
  ],
  [
    'Switchyard',
    'Lead',
    'A nasal reed tone with a bright, wiry edge.',
    'ff9475',
    '311938',
    'ffc5ae',
    'bd4162',
  ],
  [
    'Silt',
    'Keys',
    'A short wooden mallet strike with a hollow ring.',
    'e5b787',
    '342923',
    'f4e4c4',
    'b25d3d',
  ],
  [
    'Lumen',
    'Keys',
    'Electric tines chime over a soft, sustained body.',
    'cdb6ff',
    '281641',
    'fecce9',
    '8065ca',
  ],
  [
    'Graphite',
    'Keys',
    'Muted felt keys with a delicate, close attack.',
    'c5cfd7',
    '222326',
    'f4f1e6',
    '74797c',
  ],
  [
    'Prism',
    'Keys',
    'A glassy bell with a bright, shifting cluster of overtones.',
    '8eecf9',
    '121841',
    'ffcbf3',
    '6c68e1',
  ],
  [
    'Marigold',
    'Strings',
    'Round nylon plucks that sit softly under a vocal.',
    'ffbc5d',
    '522215',
    'ffe393',
    'e16729',
  ],
  [
    'Trellis',
    'Strings',
    'Picked steel with a crisp attack and a fine metallic shimmer.',
    'a7e9cb',
    '102c33',
    'f2d39a',
    '4c9d98',
  ],
  [
    'Tidepool',
    'Pad',
    'Slow, liquid movement for chords that spill into each other.',
    '83d7ff',
    '092646',
    'adedde',
    '307ba5',
  ],
  [
    'Northstar',
    'Pad',
    'A high, shimmering string bed that opens gradually.',
    'bbb6ff',
    '171730',
    'fbefcc',
    '6159b6',
  ],
  [
    'Choirglass',
    'Pad',
    'Vowel-like resonances float above a soft sustained tone.',
    'ff9dc7',
    '351731',
    'ffd6c4',
    'b84a88',
  ],
  [
    'Canopy',
    'Keys',
    'Drawbar harmonics give held chords a full organ tone.',
    'bddd84',
    '132f22',
    'fbe19a',
    '568d46',
  ],
  [
    'Nightjar',
    'Winds',
    'An airy flute with a soft breath at the start of each note.',
    '9ad1fc',
    '1d2244',
    'ffdfb1',
    '4864a1',
  ],
  [
    'Sundial',
    'Strings',
    'Bowed ensemble tones for long, overlapping phrases.',
    'f5ac80',
    '402121',
    'fce2ba',
    'ae5645',
  ],
  [
    'Lowline',
    'Drums',
    'Deep electronic kicks, soft noise snares and dry hats.',
    'ff8267',
    '301b20',
    'ffe1aa',
    'ba3934',
  ],
  [
    'Hotwire',
    'Drums',
    'A tight kit with a metallic top and snappy transients.',
    'b7f573',
    '16242a',
    'd1f4f6',
    '3cae97',
  ],
]
export const instruments = designs.map(([name, family, description, ...inks], index) => {
  const [color, paper, light, shade] = inks.map((x) => '#' + x)
  return { index, id: name.toLowerCase(), name, family, description, color, paper, light, shade }
})
export const label = (i) => String(i + 1).padStart(2, '0')
export const drumKeys = [36, 38, 39, 42, 46, 45, 50, 49]
export const kitLabels = ['Kick', 'Snare', 'Clap', 'Closed', 'Open', 'Low tom', 'Hi tom', 'Crash']
export const scaffold = (i) =>
  instruments[i].family === 'Drums'
    ? drumKeys
    : [0, 2, 3, 5, 7, 10, 12, 15].map(
        (n) => n + (instruments[i].family === 'Bass' ? 36 : i === 16 || i === 9 ? 60 : 48),
      )
export function phrase(index) {
  const steps = Array.from({ length: 16 }, () => [])
  const keys = scaffold(index)
  function part(row, beats) {
    for (const beat of beats) steps[beat].push(keys[row])
  }
  if (index >= 18) {
    part(0, index === 18 ? [0, 6, 10] : [0, 4, 8, 12])
    part(1, [4, 12])
    part(3, [0, 2, 4, 6, 8, 10, 12])
    part(4, [14])
    part(2, [12])
    part(index === 18 ? 5 : 6, [15])
  } else if ([0, 1, 7, 8, 12, 13, 14, 15, 17].includes(index)) {
    part(0, [0, 6])
    part(2, [0, 6, 10])
    part(4, [0, 10])
    part(5, [6])
    part(6, [10])
  } else if ([3, 4].includes(index)) {
    part(0, [0, 3, 10])
    part(4, [6])
    part(5, [9, 14])
    part(6, [12])
  } else {
    const variant = [
      [0, 4, 2, 5, 4, 7, 6],
      [6, 4, 5, 4, 0, 2, 4],
      [4, 5, 6, 2, 4, 5, 0],
    ][index % 3]
    ;[0, 2, 4, 7, 8, 10, 13].forEach((beat, j) => part(variant[j], [beat]))
  }
  return steps
}
export const defaultGate = (i) => ([0, 1, 7, 8, 12, 13, 14, 15, 17].includes(i) ? 3.85 : 1.55)
