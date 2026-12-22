const { contextBridge, ipcRenderer, webUtils } = require('electron')
const api = {}
if (process.platform === 'linux') {
  if (process.sandboxed !== true) throw Error('CURE8 requires a sandboxed renderer.')
  api.sandboxed = true
}
for (const name of [
  'window',
  'queuedProject',
  'agents',
  'separate',
  'closeDoc',
  'share',
  'recentRecovery',
  'guard',
  'project',
  'load',
  'audio',
  'voiceFile',
  'pitchLoop',
  'checkSketch',
  'instrumentPrint',
  'stash',
  'save',
  'render',
  'audioExport',
  'visualExport',
  'midi',
  'autosave',
  'recover',
  'changed',
  'ai',
  'config',
  'themes',
  'extensions',
  'atelierEngine',
  'audioCodec',
  'circuitFolders',
  'bridge',
  'agentReply',
  'model',
  'download',
  'cancel',
  'scan',
  'inspect',
  'plugin',
  'proteus',
  'updates',
  'ready',
  'report',
])
  api[name] = (...args) => ipcRenderer.invoke(name, ...args)
api.web = async (...args) => {
  const result = await ipcRenderer.invoke('web', ...args)
  if (result?.webError) throw Error(result.webError)
  return result
}
api.drop = (file, id) => ipcRenderer.invoke('drop', webUtils.getPathForFile(file), id)
// Only File objects supplied by Chromium can grant a path on drop. All later
// actions use session IDs issued by the main process, never renderer paths.
api.library = (op, arg, tab) => {
  if (typeof op !== 'string') throw Error('Invalid library operation.')
  if (op === 'drop') {
    if (!Array.isArray(arg) || !arg.length || arg.length > 5000) throw Error('Drop up to 5,000 files or folders.')
    const paths = []
    for (const file of arg) paths.push(webUtils.getPathForFile(file))
    arg = paths
  }
  return ipcRenderer.invoke('library', op, arg, tab)
}
api.on = (topic, fn) => {
  if (['web', 'command', 'progress', 'launch', 'agentRequest'].includes(topic))
    ipcRenderer.on(topic, (_, value) => fn(value))
}
contextBridge.exposeInMainWorld('studio', api)
