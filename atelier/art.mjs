// Original five-ink geometric studies. No raster source or external resources.
export function artwork({ index: i, color: a, paper: p, light: l, shade: s }) {
  const each = (n, fn) => Array.from({ length: n }, (_, j) => fn(j)).join('')
  const dot = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`
  const rect = (x, y, w, h, c, r = 0) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`
  const path = (d, c, w = 0) =>
    `<path d="${d}" ${w ? `stroke="${c}" stroke-width="${w}" fill="none"` : `fill="${c}"`}/>`
  const turn = (r, v, x = 360, y = 210) => `<g transform="rotate(${r} ${x} ${y})">${v}</g>`
  const rings = (x, y, r, g, n, colors) => each(n, (j) => dot(x, y, r - j * g, colors[j % colors.length]))
  const horizon = (y, c) => rect(0, y, 720, 420 - y, c)
  const build = [
    () =>
      rings(320, 214, 304, 22, 14, [s, p]) +
      dot(455, 215, 163, a) +
      each(10, (j) => rect(0, 218 + j * 20, 720, j * 1.6 + 1, p)) +
      dot(403, 158, 55, l),
    () =>
      each(48, (j) => turn(j * 7.5, path('M360 210l-22 -440h44Z', j % 2 ? p : s))) +
      rings(360, 210, 175, 16, 7, [a, p, s]) +
      dot(360, 210, 81, l),
    () =>
      each(14, (j) =>
        path(
          `M-10 ${146 + j * 24}H163Q230 ${146 + j * 24} 285 ${78 + j * 24}S390 ${12 + j * 24} 470 ${78 + j * 24}S590 ${146 + j * 24} 740 ${146 + j * 24}`,
          [s, a, l, a][j % 4],
          12,
        ),
      ) + dot(590, 64, 32, l),
    () =>
      each(
        14,
        (j) =>
          `<ellipse cx="360" cy="${57 + j * 24}" rx="${285 - 1.4 * (j - 7) ** 2}" ry="43" stroke="${j === 7 ? l : a}" stroke-width="${j === 7 ? 9 : 3}" fill="${p}"/>`,
      ) +
      dot(360, 217, 90, s) +
      dot(360, 189, 63, l) +
      rect(0, 209, 720, 3, a),
    () =>
      turn(
        22,
        each(28, (j) => rect(-75 + j * 33, -220, 9, 860, j % 3 ? s : a)) +
          dot(360, 210, 159, p) +
          each(29, (j) =>
            path(`M${225 + j * 10} 86Q${356 - j * 3} 210 ${503 - j * 10} 335`, j % 4 ? l : a, 3),
          ),
      ),
    () =>
      each(7, (j) =>
        path(`M-5 ${92 + j * 35}H${125 + j * 18}l103 -90h85l172 171H735`, [s, a, l][j % 3], 17),
      ) + dot(628, 73, 33, a),
    () =>
      each(9, (j) =>
        each(5, (k) => dot(8 + j * 88, 32 + k * 89, 14 + ((k * 5 + j * 9) % 26), [s, a, l][(j + k * 2) % 3])),
      ) + turn(-12, rect(132, 146, 445, 128, p, 63) + dot(505, 210, 40, a) + rect(164, 207, 269, 6, l)),
    () =>
      dot(360, 212, 169, s) +
      each(21, (j) => {
        let h = 17 + Math.round(278 * Math.abs(Math.sin(j * 0.47)) * (1 - Math.abs(j - 10) / 13))
        return rect(30 + j * 32, 210 - h / 2, 20, h, j % 3 ? l : a, 10)
      }),
    () =>
      turn(
        -24,
        each(20, (j) => rect(-90 + j * 47, 22 * (j % 3) - 172, 37, 510 + (j % 4) * 22, j % 4 === 0 ? s : a)),
      ) +
      dot(514, 234, 96, p) +
      dot(514, 234, 83, l) +
      rect(0, 231, 720, 5, p),
    () =>
      each(14, (j) => path(`M${96 + j * 22} 372l196 -328 196 328Z`, [s, a, l][j % 3], 5)) +
      dot(525, 107, 33, l),
    () =>
      each(22, (j) =>
        turn((j * 360) / 22, `<ellipse cx="360" cy="100" rx="32" ry="94" fill="${j % 2 ? a : s}"/>`),
      ) +
      rings(360, 210, 84, 13, 6, [l, p]) +
      dot(360, 210, 18, a),
    () =>
      each(18, (j) => path(`M${-420 + 64 * j} 430l490 -444M${-420 + 64 * j} -10l490 444`, j % 4 ? s : a, 8)) +
      each(5, (j) => dot(83 + j * 139, 210, 25, j % 2 ? a : l)),
    () =>
      dot(360, 191, 146, l) +
      each(11, (j) => path(`M0 ${161 + j * 24}q90 -85 180 0t180 0t180 0t180 0v130H0Z`, [a, s, p][j % 3])),
    () =>
      each(12, (j) => turn(j * 30, path('M360 210L332 -15L360 170L390 -18Z', j % 2 ? s : a))) +
      path('M360 3Q349 194 126 210Q350 226 360 417Q370 226 594 210Q370 194 360 3Z', l) +
      dot(360, 210, 20, p),
    () =>
      each(7, (j) => rings(28 + j * 111, 190 + Math.round(Math.cos(j * 2) * 69), 93, 13, 7, [p, s, a, l])) +
      horizon(355, s) +
      rect(0, 355, 720, 6, l),
    () =>
      each(10, (j) => rect(j * 76 - 8, 65 + ((j * 71) % 146), 58, 435, [s, a, l][j % 3], 29)) +
      each(4, (j) => rect(0, 28 + j * 13, 720, 4, l)),
    () =>
      dot(489, 159, 120, a) +
      dot(439, 126, 120, p) +
      each(6, (j) =>
        path(
          `M-20 ${118 + j * 29}Q195 ${62 + j * 23} 344 ${259 + j * 22}Q454 ${153 + j * 29} 745 ${236 + j * 33}`,
          j % 2 ? s : l,
          9,
        ),
      ) +
      dot(590, 75, 8, l),
    () =>
      dot(360, 210, 188, a) +
      each(60, (j) => turn(j * 6, rect(358, 22, j % 5 ? 3 : 6, j % 5 ? 23 : 73, p))) +
      path('M360 210L147 325L344 220Z', p) +
      path('M360 210L464 82L365 222Z', l) +
      dot(360, 210, 14, p),
    () =>
      rings(201, 206, 168, 19, 8, [s, p]) +
      dot(201, 206, 59, a) +
      each(8, (j) =>
        each(4, (k) => rect(408 + k * 74, 29 + j * 47, 62, 34, j % 3 === k % 3 ? (j % 2 ? a : l) : s, 7)),
      ),
    () =>
      each(12, (j) => turn(30 * j, rect(344, 17, 32, 75, j % 3 ? a : l, 6))) +
      dot(360, 210, 104, s) +
      path('M426 59L288 226H347L291 362L448 174H380Z', l) +
      each(
        12,
        (j) =>
          rect(0, 21 + j * 34, j % 3 ? 92 : 123, 12, s) + rect(j % 3 ? 628 : 597, 21 + j * 34, 123, 12, s),
      ),
  ]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="420" viewBox="0 0 720 420">${rect(0, 0, 720, 420, p)}${build[i]()}</svg>`
}
