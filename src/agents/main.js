import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { atomic } from '../files.js'
import { transcribe } from './dictation.js'

const modes = ['off', 'freefall', 'laya']
const revision = 'ed6524f5ce8961e6b8dbd25004fa9b8ac8e80ec5'
export const unavailable = {
  review: true,
  message: 'Decision service unavailable · Check this edit manually',
}
const fallback = 'Review this edit before applying it.'
function fraction(n) {
  return Number.isFinite(n) && n >= 0 && n <= 1
}

// A decision can add a review requirement. A positive recommendation never
// changes the app's approval setting or authorizes any tool by itself.
export function interpret(mode, reply, req) {
  if (!Number.isFinite(reply?.risk) || reply.risk < 0 || reply.risk > 4 || !fraction(reply.addressed))
    return unavailable
  const mustReview = req.actions.some((action) =>
    [
      'removeTrack',
      'removeClip',
      'removeNotes',
      'replaceNotes',
      'file',
      'record',
      'device',
      'plugin',
      'settings',
      'history',
      'workspace',
      'separate',
      'browser',
    ].includes(action),
  )
  const uncertainVoice = req.voice && reply.addressed < 0.5
  let review = mustReview || req.long || reply.risk >= 2 || uncertainVoice
  let reason = mustReview
    ? 'Protected edit'
    : req.long
      ? 'Long edit'
      : reply.risk >= 2
        ? 'Freefall flagged this edit'
        : uncertainVoice
          ? 'Check this dictated instruction'
          : ''
  const result = { addressed: reply.addressed, risk: reply.risk }
  let label = 'Freefall'
  if (mode === 'laya') {
    if (!['A', 'B'].includes(reply.choice) || typeof reply.abstain !== 'boolean' || !fraction(reply.routine))
      return unavailable
    const routine = reply.choice === 'A'
    const uncertain = reply.abstain || reply.routine < 0.8
    review ||= !routine || uncertain
    reason ||= reply.abstain
      ? 'Model abstained'
      : !routine
        ? 'Model requested review'
        : uncertain
          ? 'Low certainty'
          : ''
    label = 'Laya + Freefall'
    result.routine = reply.routine
  }
  return {
    ...result,
    review,
    message: review ? label + ' · ' + (reason || fallback) : label + ' · Routine request',
  }
}

function safeRequest(input) {
  if (
    !input ||
    typeof input.intent !== 'string' ||
    !Array.isArray(input.actions) ||
    input.actions.length > 64 ||
    !Array.isArray(input.steps) ||
    input.steps.length > 64 ||
    !input.steps.length ||
    !input.actions.every((action) => typeof action === 'string' && /^[a-zA-Z]{1,64}$/.test(action)) ||
    !input.steps.every((step) => typeof step === 'string')
  )
    throw Error('Invalid decision request.')
  const long =
    input.steps.length > 8 ||
    input.steps.some((step) => step.length > 200) ||
    input.intent.length + input.steps.join(' ').length > 850
  return {
    intent: input.intent.slice(0, 1200),
    steps: input.steps.map((v) => v.slice(0, 200)),
    actions: input.actions,
    long,
    voice: input.voice === true,
  }
}

function findPython() {
  if (process.platform !== 'win32') {
    const paths = ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3']
    return paths.find((path) => existsSync(path))
  }
  const candidates = [
    process.env.LOCALAPPDATA &&
      join(process.env.LOCALAPPDATA, 'Programs', 'Python', 'Python312', 'python.exe'),
    process.env.USERPROFILE &&
      join(process.env.USERPROFILE, 'AppData', 'Local', 'Programs', 'Python', 'Python312', 'python.exe'),
    process.env.ProgramFiles && join(process.env.ProgramFiles, 'Python312', 'python.exe'),
  ]
  return candidates.find((path) => path && existsSync(path))
}

function pythonTask(exe, file, directory) {
  if (!exe) throw Error('Install Python 3.12 x64 for your account before running the local decision tools.')
  return spawn(exe, ['-IB', '-X', 'utf8', file, directory], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
    cwd: dirname(file),
  })
}

export function createAgents({ data, sidecar, python = findPython(), folder = join(data, 'Laya-0.3.20') }) {
  const preferences = join(data, 'agent-review.json'),
    installedPy = join(folder, 'Scripts', 'python.exe')
  const installed = () => {
    try {
      return (
        existsSync(installedPy) &&
        existsSync(join(folder, 'LayaModel', 'model.safetensors')) &&
        JSON.parse(readFileSync(join(folder, 'ready.json'), 'utf8')).revision === revision
      )
    } catch {
      return false
    }
  }
  let mode = 'off'
  try {
    const saved = JSON.parse(readFileSync(preferences, 'utf8'))
    if (modes.includes(saved.mode)) mode = saved.mode
  } catch {}
  let worker,
    idle,
    setup,
    speech,
    request,
    serial = 0,
    message = ''
  function info() {
    return { mode, installed: installed(), python: !!python, installing: !!setup, message }
  }
  function finish(value) {
    if (!request) return
    clearTimeout(request.timer)
    request.resolve(value)
    request = null
  }
  function stop() {
    clearTimeout(idle)
    const child = worker
    worker = null
    finish(unavailable)
    if (child && child.exitCode === null) child.kill()
  }
  function start() {
    if (worker) return
    const ready = installed()
    if (mode === 'laya' && !ready) throw Error('Install Laya first.')
    const exe = mode === 'laya' ? installedPy : python || (ready && installedPy)
    const child = (worker = pythonTask(exe, join(sidecar, 'decide.py'), join(folder, 'LayaModel')))
    const fail = () => {
      if (worker === child) stop()
    }
    child.on('close', fail)
    child.on('error', fail)
    child.stdin.on('error', fail)
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (worker !== child || !request) return
      try {
        const reply = JSON.parse(line)
        if (reply.id !== request.id || reply.error) return fail()
        finish(interpret(mode, reply, request.req))
        idle = setTimeout(stop, 180000)
        idle.unref()
      } catch {
        fail()
      }
    })
  }
  function review(payload) {
    if (mode === 'off') return null
    if (request || setup) return unavailable
    const req = safeRequest(payload)
    try {
      start()
      clearTimeout(idle)
      const id = ++serial
      return new Promise((resolve) => {
        request = { resolve, id, req, timer: setTimeout(stop, 60000) }
        worker.stdin.write(
          JSON.stringify({ id, mode, steps: req.steps, intent: req.intent, voice: req.voice }) + '\n',
        )
      })
    } catch {
      stop()
      return unavailable
    }
  }
  function install() {
    if (process.platform !== 'win32') throw Error('The Laya installer requires Windows x64.')
    if (setup) return info()
    if (installed()) return info()
    stop()
    const child = (setup = pythonTask(python, join(sidecar, 'install.py'), folder))
    message = 'Starting local setup'
    child.stdin.end()
    createInterface({ input: child.stdout }).on('line', (line) => {
      try {
        const status = JSON.parse(line).status
        if (typeof status === 'string') message = status.slice(0, 140)
      } catch {}
    })
    child.on('error', () => {
      message = 'Could not start Python 3.12.'
    })
    child.on('close', () => {
      setup = null
      if (!installed() && !message.startsWith('Setup failed'))
        message = 'Setup failed. Check Python 3.12, internet and available space.'
    })
    return info()
  }

  async function invoke(op, payload) {
    if (op === 'status') return info()
    if (op === 'install') return install()
    if (op === 'mode') {
      if (!modes.includes(payload)) throw Error('Unknown decision engine.')
      if (payload === 'laya' && !installed()) throw Error('Install Laya first.')
      if (payload === 'freefall' && !python && !installed()) throw Error('Install Python 3.12 first.')
      await atomic(preferences, JSON.stringify({ mode: payload }))
      stop()
      mode = payload
      return info()
    }
    if (op === 'review') return review(payload)
    if (op === 'cancelSpeech') {
      speech?.abort()
      return
    }
    if (op === 'speech') {
      if (speech) throw Error('Dictation is busy.')
      speech = new AbortController()
      try {
        return await transcribe(payload, speech.signal)
      } finally {
        speech = null
      }
    }
    throw Error('Unknown assistant request.')
  }
  return {
    invoke,
    dispose() {
      stop()
      speech?.abort()
      setup?.kill()
    },
  }
}

export function registerAgents(config) {
  const service = createAgents(config)
  config.handle('agents', service.invoke)
  return service.dispose
}
