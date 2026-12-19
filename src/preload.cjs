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
  'stash',
  'save',
  'render',
  'visualExport',
  'midi',
  'autosave',
  'recover',
  'changed',
  'ai',
  'config',
  'themes',
  'extensions',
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
api.on = (topic, fn) => {
  if (['web', 'command', 'progress', 'launch', 'agentRequest'].includes(topic))
    ipcRenderer.on(topic, (_, value) => fn(value))
}
contextBridge.exposeInMainWorld('studio', api)
