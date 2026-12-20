import { btn, opts, escape as esc } from './views.js'
export function modelName(config) {
  if (config.mode === 'bundled') return 'Qwen3 · 0.6B'
  if (config.mode === 'file') return config.name
  if (config.mode === 'server') return config.model
  if (config.mode === 'harness') return 'Agent · port ' + config.port
  return config.bridge.enabled ? 'Bridge · port ' + config.bridge.port : 'Connect AI'
}
export const defaultPath = (kind) => (kind === 'server' ? '/v1/chat/completions' : '/v1/assist')
export function connections(config, automatic, count) {
  const bridge = config.bridge,
    kind = config.mode === 'harness' || config.lastMode === 'harness' ? 'harness' : 'server'
  const externalOnly = config.lite && !config.engine && config.engineMB === 0
  const smallControl = config.immutableModel
    ? config.bundled
      ? btn('model:bundled', 'Check', '', 'Use Qwen3 0.6B') +
        btn('model:remove', 'Power', 'Keep the app intact', 'Disable built-in model')
      : btn('model:bundled', 'Power', 'Use the model included in this app', 'Enable Qwen3 0.6B')
    : config.bundled
      ? btn('model:bundled', 'Check', '', 'Use Qwen3 0.6B') +
        btn('model:remove', 'Trash2', '', 'Remove 639 MB')
      : btn('download:0', 'Download', '', 'Download Qwen3 · 639 MB')
  const local = externalOnly
    ? '<section><p>Use a local model server or agent below. The Intel Mac Full edition includes Qwen and the CPU engine.</p></section>'
    : `<section>
 ${
   config.lite
     ? `<div class="row"><b>Local CPU engine</b><span class="push"></span>${config.engine ? btn('model:removeEngine', 'Trash2', 'Keep models and remove the optional runtime', 'Remove engine') : btn('download:engine', 'Download', 'Verified llama.cpp CPU build', 'Install engine · ' + (config.engineMB || 28) + ' MB')}</div>
 <p>${config.engine ? 'Engine installed. Choose a GGUF model or download weights below.' : 'Optional for local GGUF files. External connections work without it.'}</p>`
     : ''
 }
 <div class="row"><b>On this computer</b><span class="push"></span>${btn('model:file', 'FolderOpen', 'Select local weights', 'Use GGUF')}</div>
 <div class="row">${smallControl}
 ${config.qwen4 ? btn('model:large', 'Check', '', 'Use Qwen4 35B') + btn('model:remove4', 'Trash2', '', 'Remove 27.7 GB') : btn('download:1', 'Download', '', 'Qwen4 35B · 27.7 GB')}</div>
 <div class="row" id="progress" hidden></div></section>`
  return `<div id="connections">
 <div class="row"><span class="muted">${config.lite ? 'Lite · Optional local setup' : 'Full edition'}</span><span class="push"></span>
 <span class="cut">${config.mode === 'off' ? 'Chat disconnected' : esc(modelName(config)) + (config.tokenSet ? ' · session key' : '')}</span>${config.mode === 'off' ? '' : btn('model:off', 'Power', 'Disconnect chat', 'Disconnect')}</div>
 ${local}
 <section>
 <div class="row"><b>Connect the co-producer</b><span class="push"></span><select id="provider" aria-label="Connection type">${opts({ server: 'OpenAI-compatible', harness: 'Custom agent · JSON' }, kind)}</select></div>
 <p>Send prompts and a project summary to a local service you trust. It may use an online provider.</p>
 <div class="row endpoint"><span>127.0.0.1</span><span>:</span><input type="number" title="Port" id="port" min="1024" max="65535" value="${Number(config.port) || 11434}"><input id="serverPath" title="POST path" maxlength="512" value="${esc(config.path || defaultPath(kind))}"></div>
 <div class="row"><input id="serverModel" aria-label="Model ID" maxlength="150" placeholder="Model ID" value="${esc(config.model || '')}" ${kind === 'harness' ? 'hidden' : ''}><input id="auth" aria-label="Bearer token" type="password" maxlength="4096" autocomplete="off" placeholder="Token · optional, session only">${btn('connect', null, 'Use this connection', 'Use connection', 'primary')}</div>
 </section>
 <section>
 <div class="row"><b>Control from another app</b><span class="push"></span><span class="bridgeFlag ${bridge.enabled ? 'enabled' : ''}">${bridge.enabled ? 'Listening' : 'Off'}</span></div>
 <p>Give a trusted MCP or HTTP client access to project data and music controls. The key expires when you stop the bridge or quit.</p>
 ${bridge.enabled ? `<div class="row"><input readonly title="MCP URL · HTTP routes use the same port under /v1" value="http://127.0.0.1:${bridge.port}/mcp">${btn('bridge:copy', 'Copy', 'Copy the bearer key to your clipboard', 'Copy key') + btn('bridge:stop', 'Square', 'Disconnect all clients', 'Stop')}</div>` : `<div class="row"><span class="muted">Port</span><input type="number" id="bridgePort" value="0" min="0" max="65535"><span class="muted">0 picks a free port</span><span class="push"></span>${btn('bridge:start', 'Plug2', 'Allow local clients with the session key', 'Start bridge')}</div>`}
 </section>
 <div class="row"><b>Music controls</b><span class="push"></span><select id="approval" aria-label="Agent control policy">${opts({ review: 'Review every request', auto: 'Apply trusted edits directly' }, automatic ? 'auto' : 'review')}</select></div>
 <p>${automatic ? 'Connected agents can change your music and start playback immediately. Undo reverses a batch of edits.' : 'Check the proposed steps in the sidebar before applying them.'} Files, recording, devices and plug-ins always need your approval.</p>
 <div class="row">${btn('catalog', 'ListMusic', 'Show command names and fields', count + ' commands') + btn('settings', 'Settings2', 'Audio and MIDI', 'Studio settings') + btn('studioReset','RotateCcw','','Restore defaults')}<span class="push"></span>${btn('dismiss', null, '', 'Done', 'primary')}</div>
 </div>`
}
export function toolList(tools) {
  return `<p>Use Edit mode for plain language or a JSON command. Track and clip numbers start at 1. Times are in beats from 0. A batch accepts up to 64 steps.</p>
 <code class="sample">{"commands":[{"action":"setTrack","track":1,"pan":-0.2},{"action":"view","tab":"Mix"}]}</code>
 <input type="search" id="filterCommand" placeholder="Find an action or parameter">
 <div class="list commands">${Object.entries(tools)
   .sort()
   .map(([name, description]) => `<div><b>${esc(name)}</b><p>${esc(description)}</p></div>`)
   .join('')}</div>
 <div class="row">${btn('connections', 'ChevronDown', 'Back', 'Connections')}</div>`
}
