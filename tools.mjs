import sharp from 'sharp'
import pngToIco from 'png-to-ico'
import fs from 'node:fs'
import * as lucide from 'lucide'
const svg = fs.readFileSync('assets/mark.svg', 'utf8')
const icon =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" rx="240" fill="#000"/>' +
  svg.replace('<svg ', '<svg x="40" y="302" width="944" height="420" ') +
  '</svg>'
const smallIcon = icon
  .replace(/<g stroke-width[\s\S]*?<\/g>/, '')
  .replace('stroke-width="16"', 'stroke-width="23"')
const frames = await Promise.all(
  [256, 128, 64, 48, 32, 24, 16].map((size) =>
    sharp(Buffer.from(size <= 24 ? smallIcon : icon))
      .resize(size)
      .png()
      .toBuffer(),
  ),
)
fs.writeFileSync('assets/cure8.ico', await pngToIco(frames))
fs.writeFileSync('assets/icon.png', frames[0])
fs.copyFileSync('node_modules/vexflow/LICENSE', 'assets/VexFlow-LICENSE.txt')
const names =
  'BookOpen Music ScrollText PanelLeft LayoutGrid History Undo2 Redo2 FolderOpen Save Settings2 Upload Download Music2 Piano Plug2 AudioLines Play Pause SkipBack Square Circle Repeat2 Volume2 Maximize2 Minus X Plus ChevronDown ChevronRight ArrowUp ArrowDown ArrowLeftRight ArrowUpDown Ellipsis SlidersHorizontal MousePointer2 PencilLine Scissors Copy Trash2 WandSparkles GripVertical Mic RotateCcw Check CheckCheck Headphones ListMusic FilePlus2 FileMusic KeyboardMusic ArrowRight Sparkles Layers3 Lightbulb CircleHelp Waves RefreshCw Clock3 Loader CircleStop Search Power Bookmark Disc3 AudioWaveform LibraryBig ListFilter Mic2 Monitor Speaker Folder Clock Menu ZoomIn ZoomOut ChevronUp AlignStartVertical MoveHorizontal Music4 Activity TriangleAlert PanelBottom Globe2 ChevronLeft ArrowUpRight ExternalLink Link2 Unlink VolumeX ShieldCheck PanelRight Maximize Minimize ArrowDownToLine Inbox Headphones SearchCheck ShieldHalf MousePointerClick CircleX Globe LockKeyhole CloudDownload Palette ImagePlus Shuffle Layers2 Magnet ChartSpline Blend Orbit Aperture Camera Video SplitSquareHorizontal Dices Snowflake Focus'.split(
    ' ',
  )
const icons = {}
for (const name of names) {
  const data = lucide[name]
  if (!data) {
    console.log(name)
    continue
  }
  icons[name] = data
    .map(
      ([tag, attrs]) =>
        '<' +
        tag +
        ' ' +
        Object.entries(attrs)
          .map(([k, v]) => k + '="' + v + '"')
          .join(' ') +
        '/>',
    )
    .join('')
}
fs.writeFileSync('assets/icons.js', 'export default ' + JSON.stringify(icons))
fs.copyFileSync('node_modules/lucide/LICENSE', 'assets/Lucide-LICENSE.txt')
fs.copyFileSync(
  'node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2',
  'assets/geist.woff2',
)
fs.copyFileSync('node_modules/@fontsource-variable/geist/LICENSE', 'assets/Geist-LICENSE.txt')
