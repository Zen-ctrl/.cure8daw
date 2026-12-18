// Opt-in development check. This runs the installed Chrome CLI in a new
// profile. The profile has no personal tabs, cookies or extension access.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { webSearch } from '../src/web/policy.js'
import { pack, unpack } from '../src/files.js'
const run = promisify(execFile)
const directory = join(process.cwd(), 'build-cache', 'live-sample')
const tempo = process.argv.includes('--second-song') ? 120 : 108
const file = (suffix) => join(directory, 'concert-' + tempo + suffix)
const sha = (x) => createHash('sha256').update(x).digest('hex')
export async function probe(req, docs, browser) {
  await mkdir(directory, { recursive: true })
  if (req.sampleTest === 'setup') return { tempo }
  if (req.sampleTest === 'search') {
    const exe = join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe')
    const profile = await mkdtemp(join(directory, 'chrome-'))
    const url = webSearch(req.query, 'freesound')
    const { stdout } = await run(
      exe,
      [
        '--headless',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-sync',
        '--disable-background-networking',
        '--user-data-dir=' + profile,
        '--window-size=1360,990',
        '--timeout=16000',
        '--dump-dom',
        url,
      ],
      { windowsHide: true, maxBuffer: 10 * 1024 * 1024, timeout: 30000 },
    )
    if (!stdout.includes('Freesound - Search')) throw Error('Chrome did not reach Freesound.')
    const results = stdout
      .split('class="bw-search__result"')
      .slice(1)
      .flatMap((card) => {
        const url = card.match(/href="(\/people\/[\w.-]+\/sounds\/(\d+)\/)"/)
        const name = card.match(/\bdata-title="([^"]+)"/)?.[1]
        if (!name || !url || !card.includes('title="License: Creative Commons 0"')) return []
        return [
          {
            id: url[2],
            source: 'https://freesound.org' + url[1],
            name,
            duration: Number(card.match(/data-duration="([\d.]+)"/)?.[1]),
          },
        ]
      })
    if (!results.length) throw Error('Chrome found no public CC0 result cards.')
    console.log('Installed Google Chrome matched', url, JSON.stringify(results.map((c) => c.id)))
    return { url, results, handoff: await browser.testPair?.(url) }
  }
  if (req.sampleTest === 'save') {
    const bytes = pack(req.project, docs.media)
    const read = unpack(bytes)
    const entry = read.project.tracks.at(-1).clips[0]
    const buffer = read.media.get(entry.audioId)
    if (!buffer?.length || entry.offline) throw Error('Saved project lost the loop.')
    const capture = Buffer.from(req.recording)
    await writeFile(file('.cure8'), bytes)
    await writeFile(file('.webm'), capture)
    const report = {
      ...req.report,
      projectSha256: sha(bytes),
      embeddedSha256: sha(buffer),
      captureBytes: capture.length,
    }
    await writeFile(file('.json'), JSON.stringify(report, null, 2))
    console.log('Live results', JSON.stringify(report))
    return true
  }
  throw Error('Unknown verification step.')
}
