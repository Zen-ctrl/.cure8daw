// Use the OS reported by the desktop process, even in a sandboxed renderer.
// Apply this only to interface copy. Project names and chat must stay verbatim.
let mac = false

export function setKeyPlatform(system) {
  mac = system === 'macOS'
}

export function keyHint(text) {
  if (!mac) return text
  return text
    .replaceAll('Ctrl+Y', 'Cmd+Shift+Z')
    .replaceAll('Ctrl+Shift+Tab', 'Cmd+Shift+[')
    .replaceAll('Ctrl+Tab', 'Cmd+Shift+]')
    .replace(/\bCtrl\b/g, 'Cmd')
    .replace(/\bAlt\b/g, 'Option')
}

// Cmd+Tab is owned by macOS. Keep Control+Tab and add the Mac tab shortcuts.
export function macTabAction(event) {
  if (!mac || !event.metaKey || !event.shiftKey || event.altKey || event.ctrlKey) return
  if (event.code === 'BracketLeft') return 'cycle:-1'
  if (event.code === 'BracketRight') return 'cycle:1'
}
