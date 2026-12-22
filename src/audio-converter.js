import { decodeAIFF, isAIFF } from './aiff.js'
import { decodeCAF, isCAF } from './caf.js'
import { classifyFile } from './library-types.js'
import { formatLabels, mountExportFormat } from './export-format.js'

const maxFiles = 500
const maxBytes = 512 * 1024 ** 2
const maxEntries = 5000
const accepted = '.wav,.aif,.aiff,.aifc,.caf,.mp3,.flac,.ogg,.opus,.m4a,.aac,.webm'
const wait = () => new Promise((resolve) => setTimeout(resolve, 0))
const message = (e) => e?.message || 'Could not convert this file.'
const countLabel = (n) => n + (n === 1 ? ' file' : ' files')

// Capture these handles inside the drop event. The browser clears its transfer
// store as soon as the listener returns, including during a directory scan.
function dropped(data) {
  const entries = Array.from(data.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => {
      try {
        return item.webkitGetAsEntry?.() || item.getAsFile()
      } catch {
        return item.getAsFile()
      }
    })
  return entries.length && entries.every(Boolean) ? entries : Array.from(data.files)
}

// File and FileSystemEntry objects only. Never infer or walk a source path.
export async function collectAudio(entries, capacity, signal) {
  const files = []
  let visited = 0,
    skipped = 0,
    limited = false
  async function visit(items, depth) {
    for (const entry of items) {
      signal.throwIfAborted()
      if (files.length === capacity || ++visited > maxEntries) {
        limited = true
        return
      }
      if (visited % 128 === 0) await wait()
      try {
        if (entry.isDirectory) {
          if (depth >= 16 || entry.name.startsWith('.') || /\.(?:app|vst3?|logicx)$/i.test(entry.name)) {
            skipped++
            continue
          }
          const reader = entry.createReader()
          while (!limited) {
            signal.throwIfAborted()
            const page = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))
            if (!page.length) break
            await visit(page, depth + 1)
          }
        } else if (classifyFile(entry.name)?.kind === 'audio') {
          const file = entry.isFile
            ? await new Promise((resolve, reject) => entry.file(resolve, reject))
            : entry
          if (file.size > 0 && file.size <= maxBytes) files.push(file)
          else skipped++
        } else skipped++
      } catch {
        signal.throwIfAborted()
        skipped++
      }
      if (limited) return
    }
  }
  await visit(entries, 0)
  signal.throwIfAborted()
  return { files, skipped, limited }
}

function framesAt(seconds, rate) {
  const frames = Math.round(seconds * rate)
  if (!Number.isFinite(frames) || frames < 1) throw Error('No playable audio.')
  if (seconds > 1800 || frames > 86400000)
    throw Error(
      'Too long. Use at most ' + Math.min(30, Math.floor(86400000 / rate / 60)) + ' minutes at this rate.',
    )
  return frames
}

// Reject long compressed files before asking Web Audio to allocate the full
// decoded buffer. Metadata can be unavailable, so also check the decoded frames.
async function checkDuration(file, rate, signal) {
  if (file.size < 4 * 1024 ** 2 || typeof Audio === 'undefined' || /\.(?:aiff?|aifc|caf)$/i.test(file.name))
    return
  const url = URL.createObjectURL(file)
  const audio = new Audio()
  try {
    audio.preload = 'metadata'
    audio.muted = true
    await new Promise((resolve) => {
      const timer = setTimeout(done, 3000)
      function done() {
        clearTimeout(timer)
        signal.removeEventListener('abort', done)
        resolve()
      }
      signal.addEventListener('abort', done, { once: true })
      audio.onloadedmetadata = audio.onerror = done
      audio.src = url
    })
    signal.throwIfAborted()
    if (Number.isFinite(audio.duration) && audio.duration > 0) framesAt(audio.duration, rate)
  } finally {
    audio.onloadedmetadata = audio.onerror = null
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(url)
  }
}

// Decode at the destination rate, independently of the playback device.
// Only the native-rate AIFF/CAF readers and surround input need a second pass.
export async function decodeSource(file, rate, signal) {
  signal.throwIfAborted()
  if (!file.size || file.size > maxBytes) throw Error('Use a nonempty audio file up to 512 MiB.')
  await checkDuration(file, rate, signal)
  signal.throwIfAborted()
  const context = new OfflineAudioContext(1, 1, rate)
  const bytes = new Uint8Array(await file.arrayBuffer())
  signal.throwIfAborted()
  if (bytes.length !== file.size) throw Error('The file changed. Choose it again.')
  const bounded = {
    createBuffer(channels, frames, hz) {
      framesAt(frames / hz, rate)
      return context.createBuffer(channels, frames, hz)
    },
  }
  let buffer
  if (isAIFF(bytes)) buffer = decodeAIFF(bounded, bytes)
  else if (isCAF(bytes)) buffer = decodeCAF(bounded, bytes)
  else {
    try {
      buffer = await context.decodeAudioData(bytes.buffer)
    } catch {
      signal.throwIfAborted()
      if (!/\.(mp3|flac|ogg|opus|m4a|aac|webm)$/i.test(file.name))
        throw Error('Could not decode this audio file.')
      const { decodeFallback } = await import('./audio-encode.js')
      // decodeAudioData may have transferred/detached the first buffer.
      const data = bytes.byteLength ? bytes.buffer : await file.arrayBuffer()
      signal.throwIfAborted()
      buffer = await decodeFallback(data, rate, { signal })
    }
  }
  signal.throwIfAborted()
  const frames = framesAt(buffer.length / buffer.sampleRate, rate)
  if (![1, 2, 4, 6].includes(buffer.numberOfChannels)) throw Error('Choose mono, stereo, quad or 5.1 audio.')
  if (buffer.sampleRate === rate && buffer.numberOfChannels <= 2) return buffer
  const offline = new OfflineAudioContext(Math.min(2, buffer.numberOfChannels), frames, rate)
  const source = offline.createBufferSource()
  source.buffer = buffer
  source.connect(offline.destination)
  source.start()
  return offline.startRendering()
}

async function transcode(file, settings, signal, onProgress) {
  const buffer = await decodeSource(file, settings.rate, signal)
  signal.throwIfAborted()
  const { encodeAudio } = await import('./audio-encode.js')
  signal.throwIfAborted()
  onProgress(0)
  return encodeAudio(buffer, settings, { signal, onProgress })
}

// Convert one file at a time. Queue records retain no decoded buffers or output
// bytes. ZIP entries are provisional until the sink starts the download.
export async function convertBatch(rows, settings, { save, signal, update, process = transcode }) {
  if (!rows.length || rows.length > maxFiles) throw Error('Choose 1 to 500 files.')
  signal.throwIfAborted()
  const batch = rows.length > 1 ? await save('begin', { count: rows.length }) : null
  if (rows.length > 1 && !batch) return { canceled: true }
  const zip = batch?.kind === 'zip'
  let download,
    canceled = false
  try {
    for (const [index, row] of rows.entries()) {
      if (signal.aborted) break
      const change = (state, text, progress = 0) => {
        row.state = state
        row.text = text
        update(row, index, progress)
      }
      change('working', 'Reading…')
      try {
        const { file } = row
        const bytes = await process(file, settings, signal, (fraction) => {
          if (signal.aborted) return
          const part = Math.max(0, Math.min(1, fraction))
          const text = 'Encoding ' + Math.floor(part * 100) + '%'
          if (row.text !== text) change('working', text, part)
        })
        signal.throwIfAborted()
        change('saving', zip ? 'Adding to ZIP…' : 'Saving…', 1)
        const { format } = settings
        const dot = file.name.lastIndexOf('.')
        const suffix = file.name.slice(dot + 1).toLowerCase() === format ? ' converted' : ''
        const name = file.name.slice(0, dot) + suffix
        const result = batch
          ? await save('add', { id: batch.id, name, format, bytes })
          : await save('single', { name, format, bytes })
        if (!result) {
          change('ready', 'Ready')
          canceled = true
          break
        }
        change(zip ? 'packed' : 'done', result, 1)
      } catch (e) {
        if (signal.aborted && row.state !== 'saving') {
          change('ready', 'Ready')
          break
        }
        change('error', message(e), 1)
      }
      await wait()
    }
  } finally {
    if (batch) {
      let problem
      try {
        const receipt = await save('finish', { id: batch.id })
        download = receipt.download
        if (zip && receipt.count && !download) problem = 'No ZIP download requested. Try again.'
      } catch (error) {
        problem = message(error)
        throw error
      } finally {
        for (const [index, row] of rows.entries()) {
          if (row.state !== 'packed') continue
          row.state = problem ? 'error' : 'done'
          if (problem) row.text = problem
          update(row, index, 1)
        }
      }
    }
  }
  return { download, canceled: canceled || signal.aborted }
}

// Kept separate from the project importer. No input becomes a track or a
// recovery asset, even when the same file is converted more than once.
export function openAudioConverter({ modal, api, initialFiles = [] }) {
  modal(
    'Audio converter',
    `<section id="audioConverter">
      <input type="file" accept="${accepted}" multiple hidden id="converterFiles">
      <input type="file" webkitdirectory multiple hidden id="converterFolder">
      <div id="converterDrop">
        <div><strong>Drop audio files or folders here</strong><small>Convert copies locally without adding tracks.</small></div>
        <button id="converterAdd">Add files</button><button id="converterBrowse">Add folder</button>
      </div>
      <div class="row"><b id="converterCount"></b><span class="push"></span><button id="converterClear">Clear list</button></div>
      <ol id="converterQueue" aria-label="Audio files"></ol>
      <div id="converterSettings"></div>
      <p id="converterDestination"></p>
      <progress id="converterProgress" aria-label="Conversion progress" hidden></progress>
      <div class="row"><span id="converterSummary" role="status"></span>
      <button id="converterCancel" hidden>Stop</button>
      <button id="converterStart" class="primary">Convert</button></div>
    </section>`,
  )
  const root = document.getElementById('audioConverter')
  const dialog = root.closest('dialog')
  const get = (key) => root.querySelector('#converter' + key)
  const format = mountExportFormat(get('Settings'), {}, 'convert')
  const lifetime = new AbortController()
  const { signal } = lifetime
  const queue = get('Queue'),
    progress = get('Progress')
  const rows = []
  let task
  const observer = new MutationObserver(() => {
    if (!root.isConnected || !dialog.open) dispose()
  })
  function dispose() {
    lifetime.abort()
    observer.disconnect()
    task?.abort()
    rows.length = 0
    queue.replaceChildren()
  }
  observer.observe(dialog, { childList: true, attributes: true, attributeFilter: ['open'] })
  window.addEventListener('pagehide', dispose, { signal })
  function notice(text) {
    get('Summary').textContent = text
  }
  function rowStatus(row) {
    row.node.dataset.state = row.state
    row.label.textContent = row.text
    row.label.title = row.text
  }
  function append(file) {
    const node = document.createElement('li')
    node.innerHTML =
      '<b class="cut" dir="auto" translate="no"></b><small></small><span dir="auto"></span><button>Remove</button>'
    const [name, size, label, remove] = node.children
    const row = { file, node, label, state: 'ready', text: 'Ready' }
    name.textContent = file.name
    name.title = file.webkitRelativePath || file.name
    size.textContent =
      file.size < 1e6 ? Math.ceil(file.size / 1000) + ' KB' : (file.size / 1e6).toFixed(1) + ' MB'
    remove.setAttribute('aria-label', 'Remove ' + file.name)
    remove.onclick = () => {
      if (task) return
      rows.splice(rows.indexOf(row), 1)
      node.remove()
      refresh()
    }
    rows.push(row)
    rowStatus(row)
    queue.append(node)
  }
  function refresh(text) {
    const count = rows.length
    const remaining = rows.filter((r) => r.state !== 'done')
    const n = remaining.length || count
    const busy = Boolean(task)
    get('Count').textContent = countLabel(count)
    queue.hidden = !count
    queue.inert = busy
    get('Add').disabled = get('Browse').disabled = busy || count === maxFiles
    get('Clear').disabled = busy || !count
    format.setDisabled(busy)
    get('Cancel').hidden = !busy
    get('Cancel').disabled = false
    get('Start').hidden = busy
    get('Start').disabled = !count
    const action =
      !remaining.length && count
        ? 'Convert again'
        : remaining.some((r) => r.state === 'error')
          ? 'Retry'
          : 'Convert'
    get('Start').textContent = action + (n ? ' · ' + countLabel(n) : '')
    get('Destination').textContent = api.browser
      ? n > 1
        ? 'Download one ZIP with the converted files. Maximum 256 MiB per ZIP.'
        : 'Download the converted file.'
      : n > 1
        ? 'Choose one output folder. Duplicate names are numbered automatically.'
        : 'Choose a filename and location after conversion.'
    notice(
      text ||
        (count
          ? 'Ready to convert to ' + formatLabels[format.read().format] + '.'
          : 'Up to 500 files. Each file can be up to 512 MiB and 30 minutes.'),
    )
  }

  async function run(work) {
    if (task || signal.aborted) return
    task = new AbortController()
    refresh('Preparing…')
    let result
    try {
      result = await work(task.signal)
    } catch (error) {
      result = task.signal.aborted ? 'Stopped.' : message(error)
    } finally {
      task = null
      progress.hidden = true
      if (!signal.aborted) refresh(result)
    }
  }
  function stop(event) {
    if (!task) return
    event.preventDefault()
    event.stopPropagation()
    task.abort()
    get('Cancel').disabled = true
    notice('Stopping… Files already converted will be kept.')
  }
  get('Cancel').onclick = stop
  dialog.addEventListener('cancel', stop, { signal })
  dialog.addEventListener(
    'click',
    (event) => {
      if (event.target.closest('[data-do="dismiss"]')) stop(event)
    },
    { signal, capture: true },
  )

  function add(entries) {
    if (!entries.length) return
    return run(async (cancel) => {
      notice('Checking files…')
      const { files, skipped, limited } = await collectAudio(entries, maxFiles - rows.length, cancel)
      cancel.throwIfAborted()
      files.forEach(append)
      if (limited) return 'Reached the queue or folder limit. Add fewer files at once.'
      if (skipped) return 'Skipped ' + skipped + '. Choose readable audio files from 1 byte to 512 MiB.'
    })
  }
  get('Browse').hidden = !('webkitdirectory' in get('Folder'))
  get('Add').onclick = () => get('Files').click()
  get('Browse').onclick = () => get('Folder').click()
  get('Files').onchange = get('Folder').onchange = ({ target }) => {
    const files = Array.from(target.files)
    target.value = ''
    add(files)
  }
  function onDrag(event) {
    event.stopPropagation()
    event.preventDefault()
    root.classList.toggle('acceptDrop', event.type === 'dragover' && !task)
    if (event.type === 'drop' && !task) add(dropped(event.dataTransfer))
  }
  // Prevent a drop inside this dialog from also reaching the workspace importer.
  for (const type of ['dragover', 'drop']) dialog.addEventListener(type, onDrag, { signal })
  dialog.addEventListener(
    'dragleave',
    (e) => {
      if (!dialog.contains(e.relatedTarget)) root.classList.remove('acceptDrop')
    },
    { signal },
  )
  get('Clear').onclick = () => {
    rows.length = 0
    queue.replaceChildren()
    refresh()
  }
  function resetRows() {
    for (const row of rows) {
      row.state = 'ready'
      row.text = 'Ready'
      rowStatus(row)
    }
  }
  get('Settings').onchange = () => {
    if (task) return
    resetRows()
    refresh()
  }
  get('Start').onclick = () =>
    run(async (cancel) => {
      const settings = format.read()
      const pending = rows.filter((row) => row.state !== 'done')
      const selected = pending.length ? pending : rows.slice()
      if (!pending.length) resetRows()
      progress.max = selected.length
      progress.value = 0
      progress.hidden = false
      if (selected.length > 1 && !api.browser) notice('Choose an output folder…')
      const result = await convertBatch(selected, settings, {
        signal: cancel,
        save: (op, request) => api.audioExport(op, request),
        update(row, index, amount) {
          if (signal.aborted) return
          rowStatus(row)
          if (cancel.aborted) return
          progress.value = index + amount
          if (row.text === 'Reading…') {
            notice(
              'Converting ' +
                (index + 1) +
                ' of ' +
                selected.length +
                ' to ' +
                formatLabels[settings.format] +
                '…',
            )
            row.node.scrollIntoView({ block: 'nearest' })
          }
        },
      })
      const ok = selected.filter((row) => row.state === 'done').length
      const failed = selected.filter((row) => row.state === 'error').length
      return [
        result.canceled && 'Stopped.',
        ok &&
          (api.browser ? 'Download requested for ' + countLabel(ok) + '.' : 'Saved ' + countLabel(ok) + '.'),
        failed && failed + ' failed. Check the list and retry.',
      ]
        .filter(Boolean)
        .join(' ')
    })
  refresh()
  if (initialFiles.length) add(Array.from(initialFiles))
  get('Add').focus()
}
