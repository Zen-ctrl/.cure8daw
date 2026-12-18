// Opt-in live check, launched only by the development harness. Set CURE8_CHROME_TEST
// to the Chrome for Testing executable and CURE8_PLAYWRIGHT to the Playwright
// package directory if it isn't already available to Node.
import { fork } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { safeAgentUrl } from '../src/web/policy.js'

const lab = fileURLToPath(new URL('../../web-connect-lab/', import.meta.url))

export async function handoff({ url, token, extension }) {
  const directory = resolve(extension)
  return new Promise((accept, reject) => {
    // IPC keeps the code out of command lines, files and environment variables.
    const child = fork(fileURLToPath(import.meta.url), ['--handoff'], {
      execPath: process.versions.electron ? 'node' : process.execPath,
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      windowsHide: true,
      timeout: 100000,
      env: { ...process.env, DEBUG: '', PWDEBUG: '' },
    })
    child.once('error', () => reject(Error('Could not launch the Node handoff check.')))
    child.once('exit', () => reject(Error('Node exited before completing the live handoff.')))
    child.once('message', ({ result, error }) => (error ? reject(Error(error)) : accept(result)))
    child.send({ url, token, extension: directory })
  })
}

async function run({ url, token, extension }) {
  const search = new URL(safeAgentUrl(url))
  if (
    search.origin !== 'https://freesound.org' ||
    search.pathname !== '/search/' ||
    !search.searchParams.has('q')
  )
    throw Error('Expected a public Freesound search.')
  const { chromium } = createRequire(import.meta.url)(process.env.CURE8_PLAYWRIGHT || 'playwright')
  const executablePath = process.env.CURE8_CHROME_TEST || join(lab, 'chrome-win64', 'chrome.exe')
  await mkdir(lab, { recursive: true })
  const base = await realpath(lab)
  const profile = await mkdtemp(join(base, 'handoff-'))
  let context,
    stage = 'launching Chrome for Testing'
  try {
    context = await chromium.launchPersistentContext(profile, {
      executablePath,
      headless: true,
      chromiumSandbox: true,
      timeout: 20000,
      acceptDownloads: false,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: [
        '--headless=new',
        '--disable-background-networking',
        '--disable-sync',
        '--no-first-run',
        '--disable-extensions-except=' + extension,
        '--load-extension=' + extension,
      ],
    })
    context.setDefaultTimeout(10000)
    const version = context.browser().version()
    stage = 'loading the original MV3 extension'
    const isWorker = (w) => /^chrome-extension:\/\/[a-p]{32}\/worker\.js$/.test(w.url())
    const worker =
      context.serviceWorkers().find(isWorker) ||
      (await context.waitForEvent('serviceworker', { predicate: isWorker }))
    const options = await context.newPage()
    const optionsUrl = new URL('options.html', worker.url()).href
    await options.goto(optionsUrl)
    if (options.url() !== optionsUrl) throw Error()
    stage = 'pairing the extension with cure8daw'
    await options.evaluate(async (code) => {
      const { pair } = await import('./link.js')
      await pair(code)
    }, token)
    await options.locator('#clear').waitFor({ state: 'visible' })

    stage = 'opening the public search in Chrome for Testing'
    const tab = await context.newPage()
    const response = await tab.goto(search.href, { waitUntil: 'domcontentloaded', timeout: 30000 })
    if (!response?.ok()) {
      stage += ' (HTTP ' + response?.status() + ')'
      throw Error()
    }
    stage = 'verifying the live search and its address'
    const title = await tab.title()
    const live = tab.url()
    if (!title.includes('Freesound - Search') || live !== search.href) throw Error()
    stage = 'sending the live tab address for review'
    // Exercise the same link policy, session storage and authenticated send as
    // the toolbar action. No extra tab permissions or simulated browser events.
    await options.evaluate(async (url) => {
      const { selectedLink, sendLink } = await import('./link.js')
      const { code } = await chrome.storage.session.get('code')
      const selected = selectedLink({ url })
      if (selected !== url) throw Error()
      await sendLink(selected, code)
    }, live)
    await options.locator('#clear').click()
    return { version, url: live, status: response.status(), title }
  } catch {
    throw Error('Live handoff failed while ' + stage + '.')
  } finally {
    try {
      await context?.close()
    } finally {
      if (dirname(profile) === base && (await realpath(profile)) === profile)
        await rm(profile, { recursive: true, maxRetries: 5, retryDelay: 150 })
    }
  }
}

if (process.send && process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--handoff') {
  process.once('message', async (input) => {
    try {
      process.send({ result: await run(input) })
    } catch (err) {
      process.send({
        error: err.message.startsWith('Live handoff failed')
          ? err.message
          : 'Check Playwright and Chrome for Testing setup.',
      })
    } finally {
      process.disconnect()
    }
  })
}
