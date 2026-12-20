// Three inks, no shared SVG definitions. Each panel can be repeated in a rack.
const black = '#101216'
const paper = '#f5eedc'
const accent = 'var(--circuit-accent,#a8edb6)'
const repeat = (count, draw) => Array.from({ length: count }, (_, i) => draw(i)).join('')
const box = (x, y, w, h, color) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}"/>`
const disc = (x, y, r, color) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`
const ink = (d, color, width = 0) =>
  `<path d="${d}" ${width ? `fill="none" stroke="${color}" stroke-width="${width}"` : `fill="${color}"`}/>`
const move = (transform, children) => `<g transform="${transform}">${children}</g>`
const rotate = (angle, children, x = 180, y = 75) => move(`rotate(${angle} ${x} ${y})`, children)
const ground = (color) => box(0, 0, 360, 150, color)
const rings = (x, y, r, gap, n, a, b) => repeat(n, (i) => disc(x, y, r - i * gap, i % 2 ? b : a))
const spark = (x, y, r, color) =>
  move(`translate(${x} ${y}) scale(${r / 10})`, ink('M0 -10Q0 0 10 0Q0 0 0 10Q0 0 -10 0Q0 0 0 -10Z', color))

const plates = {
  d50: () =>
    ground(black) +
    repeat(7, (i) =>
      move(
        `translate(${i * 78 - 144} 0)`,
        ink('M0 150L87 0H165L78 150Z', i % 2 ? accent : paper) +
          ink('M0 150L87 0H165Z', black) +
          ink('M87 0L78 150L165 0Z', i % 2 ? paper : accent),
      ),
    ) +
    spark(209, 58, 35, black) +
    spark(209, 58, 21, paper),

  juno106: () =>
    ground(black) +
    repeat(8, (i) =>
      ink(`M-2 ${i * 19 + 10}H${75 + i * 8}c63 0 37 -72 100 -72H362`, i === 2 ? paper : accent, 12),
    ) +
    disc(280, 112, 28, paper) +
    disc(280, 112, 18, black) +
    disc(280, 112, 10, accent),

  jupiter8: () =>
    ground(black) +
    rotate(
      -16,
      repeat(
        4,
        (i) =>
          `<ellipse cx="180" cy="75" rx="${118 + 23 * i}" ry="${20 + 7 * i}" stroke="${i % 2 ? accent : paper}" stroke-width="2" fill="none"/>`,
      ) +
        disc(180, 75, 73, black) +
        disc(180, 75, 66, accent) +
        ink('M115 53Q180 79 245 53M113 68Q180 94 247 68M112 82Q180 108 248 82', black, 6) +
        ink('M-6 75C-6 135 366 135 366 75', paper, 6) +
        disc(46, 47, 12, accent) +
        disc(307, 103, 8, paper),
    ),

  jv1080: () =>
    ground(paper) +
    repeat(8, (i) =>
      move(
        `translate(0 ${i * 24 - 62})`,
        ink('M-2 60 L90 25 L230 51 L362 0V20 L230 71 L90 45 L-2 80Z', i % 4 === 3 ? accent : black) +
          ink('M90 25L230 51V71L90 45Z', i % 4 === 3 ? black : accent) +
          ink('M250 53L278 42', paper, 4),
      ),
    ),

  jx3p: () =>
    ground(black) +
    repeat(3, (i) =>
      move(
        `translate(${i * 104 - 28} 0)`,
        ink('M0 -2H91L158 75L91 152H0L67 75Z', i === 1 ? paper : accent) +
          ink('M24 -2L91 75L24 152M46 -2L113 75L46 152', black, 8),
      ),
    ),

  promars: () =>
    ground(accent) +
    repeat(36, (i) => rotate(i * 10, ink('M180 88L163 -156H197Z', black), 180, 88)) +
    disc(180, 88, 79, black) +
    disc(180, 88, 72, paper) +
    disc(207, 90, 71, black) +
    box(0, 97, 360, 53, black) +
    repeat(5, (i) => box(0, 98 + i * 10, 360, i + 2, accent)),

  sh101: () =>
    ground(paper) +
    repeat(4, (i) =>
      move(
        `translate(${i * 90} 0)`,
        ink('M0 117L80 6V117Z', black) +
          ink('M0 117L61 76V117Z', accent) +
          box(0, 129, 80, 9, i === 1 ? black : accent),
      ),
    ),

  sh2: () =>
    ground(black) +
    repeat(2, (i) => rings(110 + i * 140, 75, 104, 10, 10, i ? paper : accent, black)) +
    disc(110, 75, 8, accent) +
    disc(250, 75, 8, paper) +
    ink('M0 75H360', black, 5) +
    ink('M110 75H250', paper, 2),

  srxdancetrax: () =>
    ground(accent) +
    rotate(
      -18,
      move(
        'skewX(21)',
        repeat(6, (r) => repeat(8, (c) => box(c * 67 - 116 + (r % 2) * 33.5, r * 46 - 65, 33.5, 46, black))),
      ),
    ) +
    disc(180, 75, 71, paper) +
    rings(180, 75, 65, 5, 7, black, accent) +
    disc(180, 75, 28, paper) +
    disc(180, 75, 7, black),

  srxkeyboards: () =>
    ground(accent) +
    move(
      'translate(44 -5) skewX(-23)',
      repeat(14, (i) => {
        const y = (i % 7) * 7
        return box(i * 26, y, 23, 112, black) + box(i * 26, y, 23, 100, paper)
      }) + repeat(13, (i) => ([2, 6].includes(i % 7) ? '' : box(i * 26 + 17, (i % 7) * 7, 14, 65, black))),
    ),

  srxorchestra: () =>
    ground(black) +
    repeat(18, (i) => ink(`M${20 * i} 152Q${133 + i * 5} 88 ${54 + i * 18} -3`, i % 3 ? accent : paper, 4)) +
    ink('M-2 31C135 -41 191 194 362 112', black, 30) +
    ink('M-2 31C135 -41 191 194 362 112', accent, 14) +
    disc(78, 39, 22, paper) +
    disc(78, 39, 9, black),

  srxworld: () =>
    ground(paper) +
    box(0, 68, 360, 14, black) +
    repeat(6, (i) =>
      move(`translate(${i * 68 + 10} 75)`, ink('M-32 0L0 -42L32 0L0 42Z', accent) + spark(0, 0, 21, black)),
    ) +
    disc(180, 75, 87, paper) +
    disc(180, 75, 79, black) +
    disc(180, 75, 72, accent) +
    rotate(
      21,
      repeat(
        3,
        (i) =>
          `<ellipse cx="180" cy="75" rx="${16 + i * 22}" ry="72" stroke="${black}" stroke-width="4" fill="none"/>`,
      ) + ink('M108 75H252M118 38Q180 62 242 38M118 112Q180 88 242 112', black, 4),
    ),

  system1: () =>
    ground(black) +
    repeat(2, (i) =>
      rotate(
        i * 180,
        repeat(5, (j) => {
          const x = 51 + j * 17,
            y = 14 + j * 26
          return ink(`M0 ${y} H${x} L${x + 31} ${33 + j * 21}H141`, accent, 5) + disc(19 + j * 9, y, 7, paper)
        }),
      ),
    ) +
    box(119, 14, 122, 122, black) +
    box(125, 20, 110, 110, accent) +
    box(137, 32, 86, 86, black) +
    repeat(3, (i) => repeat(3, (j) => box(148 + i * 23, 43 + j * 23, 18, 18, (i + j) % 2 ? paper : accent))),

  system100: () =>
    ground(paper) +
    repeat(4, (i) => box(6 + i * 88, 6, 83, 138, black)) +
    repeat(4, (i) => repeat(3, (j) => disc(26 + i * 88 + j * 21, 24, 5, paper))) +
    repeat(3, (i) => {
      const x = 38 + i * 88,
        y = i === 1 ? 58 : 82
      return (
        ink(`M${x} ${y}q19 ${(138 - y) * 2} 110 0`, paper, 16) +
        ink(`M${x} ${y}q19 ${(138 - y) * 2} 110 0`, accent, 10) +
        rings(x, y, 14, 5, 3, accent, black) +
        rings(x + 110, y, 14, 5, 3, accent, black)
      )
    }),

  system8: () =>
    ground(black) +
    repeat(10, (i) =>
      move(
        `translate(${180 + i * 5} 75) scale(${(220 - i * 21) / 100})`,
        ink('M-100 -22L-45 -55H45L100 -22V22L45 55H-45L-100 22Z', i % 2 ? black : i === 6 ? paper : accent),
      ),
    ),

  tb303: () =>
    ground(black) +
    repeat(11, (i) =>
      ink(
        `M-4 ${i * 15 + 20}H24C57 ${20 + i * 15} 46 ${-40 + i * 15} 81 ${-40 + i * 15}S110 ${39 + i * 15} 144 ${39 + i * 15}S177 ${-70 + i * 15} 209 ${-70 + i * 15}S239 ${20 + i * 15} 271 ${20 + i * 15}S302 ${-32 + i * 15} 366 ${-32 + i * 15}`,
        i === 4 ? paper : accent,
        8,
      ),
    ),

  tr808: () =>
    ground(accent) +
    box(0, 108, 360, 42, black) +
    repeat(
      3,
      (i) =>
        rings(72 + i * 108, 64, 48, 10, 4, black, i === 1 ? paper : accent) +
        disc(72 + i * 108, 64, 11, i === 1 ? black : paper),
    ) +
    repeat(16, (i) => box(14 + i * 21, 124, 17, 14, i % 4 === 0 ? paper : accent)),

  tr909: () =>
    ground(paper) +
    repeat(8, (i) =>
      move(
        `translate(${10 + i * 44} ${i % 2 ? 41 : 7})`,
        ink('M0 0H38V37L0 84Z', i % 3 === 2 ? accent : black) +
          disc(19, 86, 18, i % 3 === 2 ? black : accent) +
          disc(19, 86, 6, paper),
      ),
    ),

  concerto: () =>
    ground(black) +
    repeat(18, (i) => rotate(-68 + i * 8, ink('M180 165L171 -15H189Z', i % 3 ? paper : accent), 180, 165)) +
    disc(180, 165, 67, black) +
    disc(180, 165, 54, accent) +
    ink('M95 143L269 12L275 20L108 156Z', black) +
    ink('M104 150L277 10L114 150Z', paper) +
    spark(277, 10, 13, paper),

  soundcanvasva: () =>
    ground(black) +
    repeat(3, (r) =>
      repeat(8, (c) =>
        move(
          `translate(${c * 46 - 2} ${r * 50 + 3})`,
          rotate(
            (r * 3 + c) * 90,
            ink('M0 0A42 42 0 0 1 42 42H0Z', (c + r) % 3 === 0 ? paper : accent) + disc(10, 32, 6, black),
            21,
            21,
          ),
        ),
      ),
    ),
}

export function circuitArt(id) {
  const draw = Object.hasOwn(plates, id) ? plates[id] : plates.system8
  return `<svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">${draw()}</svg>`
}
