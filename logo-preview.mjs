import sharp from 'sharp'
import fs from 'node:fs'
fs.mkdirSync('dist/brand', { recursive: true })
const svg = fs.readFileSync('assets/mark.svg', 'utf8')
for (const [bg, fg, fn] of [
  ['#000', '#fff', 'black'],
  ['#fff', '#000', 'white'],
]) {
  const path = svg.replace('#fff', fg)
  const out =
    '<svg width="900" height="450" xmlns="http://www.w3.org/2000/svg"><rect width="900" height="450" fill="' +
    bg +
    '"/>' +
    path.replace('<svg ', '<svg x="126" y="81" width="648" height="288" ') +
    '</svg>'
  await sharp(Buffer.from(out))
    .png()
    .toFile('dist/brand/cure8-' + fn + '.png')
  fs.writeFileSync('dist/brand/cure8-' + (fn === 'black' ? 'white' : 'black') + '-ink.svg', path)
}
