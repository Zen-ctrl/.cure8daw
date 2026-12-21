import { execFile } from 'node:child_process'
import { lstat } from 'node:fs/promises'
import { isAbsolute, join, parse, resolve, sep, win32 } from 'node:path'
import { promisify } from 'node:util'
import { atomic, readLimited } from '../files.js'

const windows = process.platform === 'win32'
const limit = 16
const key = (path) => (windows ? path.toLowerCase() : path)

// Only the explicit drive picker / confirmed Scan drives action may expand a
// volume into these conventional locations. No volume root is ever recursed.
export function windowsDriveLocations(drive) {
  if (typeof drive !== 'string' || !/^[a-z]:[\\/]$/i.test(drive)) return []
  return [
    ...['Program Files', 'Program Files (x86)'].flatMap((base) =>
      [
        'Common Files/VST3',
        'Common Files/VST2',
        'Common Files/VSTPlugins',
        'Steinberg/VSTPlugins',
        'Cakewalk/VSTPlugins',
        'VSTPlugins',
        'VST2',
        'VST3',
      ].map((part) => win32.join(drive, base, part)),
    ),
    ...['VSTPlugins', 'VST', 'VST2', 'VST3'].map((name) => win32.join(drive, name)),
  ]
}

export async function windowsMachineFolders(defaults, drives = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', c => c + ':\\')) {
  if (!windows) return []
  const paths = [...defaults.flatMap((path) => candidates(path, false)), ...drives.flatMap(windowsDriveLocations)]
  const unique = new Map(paths.map((path) => [key(path), path]))
  return localFolders([...unique.values()])
}

// A drive selection is shorthand for a fixed set of vendor directories.
// Never hand a drive or the top of a volume to the recursive scanner.
function candidates(path, expand) {
  if (typeof path !== 'string' || path.length > 4096 || !isAbsolute(path)) return []
  if (/[\x00-\x1f]|^[\\/]{2}|(?:^|[\\/])\.{1,2}(?:[\\/]|$)|\.asar(?:[\\/]|$)/i.test(path)) return []
  if (windows && (!/^[a-z]:[\\/][^:*?"<>|]*$/i.test(path) || /[. ](?:[\\/]|$)/.test(path))) return []
  const dir = resolve(path)
  if (dir !== parse(dir).root) return [dir]
  if (!windows || !expand) return []
  return ['Program Files', 'Program Files (x86)'].flatMap((base) =>
    [
      'Common Files/VST3',
      'Steinberg/VSTPlugins',
      'Common Files/VST2',
      'VstPlugins',
      'Cakewalk/VstPlugins',
    ].map((part) => join(dir, base, part, 'Roland')),
  )
}

// Node's lstat only identifies some Windows reparse tags. Check every ancestor
// before accessing its child, including the drive type before the first stat.
// The command is constant. Only JSON data travels over stdin, and only indices
// come back. No shell interpolation, recursion or DLL inspection.
const checkWindows = String.raw`
$ErrorActionPreference = 'Stop'
$reader = [IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
$paths = (ConvertFrom-Json -InputObject $reader.ReadToEnd()).paths
$ready = @{}
for ($i = 0; $i -lt $paths.Count; $i++) {
  try {
    $p = [IO.Path]::GetPathRoot($paths[$i])
    if (!$ready.ContainsKey($p)) {
      $ready[$p] = $false
      $drive = [IO.DriveInfo]::new($p)
      $ready[$p] = $drive.DriveType -in 'Fixed','Removable' -and $drive.IsReady
    }
    if (!$ready[$p]) { continue }
    $valid = $true
    foreach ($name in $paths[$i].Substring($p.Length).Split('\')) {
      $p = [IO.Path]::Combine($p, $name)
      $attr = [IO.File]::GetAttributes($p)
      if (($attr -band [IO.FileAttributes]::ReparsePoint) -or !($attr -band [IO.FileAttributes]::Directory)) {
        $valid = $false
        break
      }
    }
    if ($valid) { [Console]::WriteLine($i) }
  } catch { continue }
}
exit 0`

async function localFolders(paths) {
  if (!paths.length) return []
  if (windows) {
    const exe = join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32/WindowsPowerShell/v1.0/powershell.exe',
    )
    const args = ['-NoProfile', '-NonInteractive', '-Command', checkWindows]
    const request = promisify(execFile)(exe, args, {
      timeout: 6000,
      windowsHide: true,
      maxBuffer: 8192,
    })
    request.child.stdin.on('error', () => {})
    request.child.stdin.end(JSON.stringify({ paths }))
    const { stdout } = await request.catch(() => {
      throw Error('Windows could not check your local instrument folders.')
    })
    const valid = new Set(stdout.split(/\s+/))
    return paths.filter((_, i) => valid.has(String(i)))
  }
  // On macOS, /Volumes can contain both local disks and mounted shares.
  const mounts = []
  if (process.platform === 'darwin') {
    const { stdout } = await promisify(execFile)('/sbin/mount', [], {
      timeout: 3000,
    })
    for (const match of stdout.matchAll(/^.*? on (\/.*) \(([^)]+)\)$/gm)) {
      mounts.push({
        path: match[1],
        local: match[2].split(', ').includes('local'),
      })
    }
    mounts.sort((a, b) => b.path.length - a.path.length)
  }
  const result = []
  for (const path of paths) {
    if (process.platform === 'darwin') {
      const mount = mounts.find((m) => m.path === '/' || path === m.path || path.startsWith(m.path + '/'))
      if (!mount?.local || mount.path === path || path === '/Volumes') continue
    }
    let prefix = '/'
    for (const name of path.slice(1).split(sep)) {
      prefix = join(prefix, name)
      const info = await lstat(prefix).catch(() => null)
      if (!info?.isDirectory() || info.isSymbolicLink()) break
      if (prefix === path) result.push(path)
    }
  }
  return result
}

export function createCircuitFolders(data) {
  const file = join(data, 'circuit-folders.json')
  let tail = Promise.resolve()
  function enqueue(task) {
    const result = tail.then(task)
    tail = result.catch(() => {})
    return result
  }
  async function read() {
    try {
      const info = await lstat(file)
      if (!info.isFile() || info.nlink !== 1) return []
      const list = JSON.parse(await readLimited(file, 256 * 1024))
      return Array.isArray(list) ? list.slice(0, limit).flatMap((p) => candidates(p, false)) : []
    } catch (err) {
      if (err.code === 'ENOENT' || err instanceof SyntaxError) return []
      throw err
    }
  }
  async function save(paths) {
    await atomic(file, JSON.stringify(paths))
    return paths
  }
  async function checked(paths) {
    const unique = new Map()
    for (const path of paths) if (!unique.has(key(path))) unique.set(key(path), path)
    return (await localFolders([...unique.values()])).slice(0, limit)
  }
  return {
    folders: () => enqueue(async () => checked(await read())),
    add: (selected) =>
      enqueue(async () => {
        if (!Array.isArray(selected)) throw Error('Choose local plug-in folders.')
        const choices = selected.slice(0, 64).flatMap((p) => candidates(p, true))
        const next = await checked([...choices, ...(await read())])
        if (selected.length && !choices.some((path) => next.includes(path)))
          throw Error('No local plug-in folders found. Choose the folder containing your instruments.')
        return save(next)
      }),
    clear: () => enqueue(() => save([])),
  }
}
