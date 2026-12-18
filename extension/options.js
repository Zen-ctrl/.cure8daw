import { pair } from './link.js'

const form = document.querySelector('#pair')
const clear = document.querySelector('#clear')
const code = document.querySelector('#code')
const status = document.querySelector('#status')

function update(paired, text, error = false) {
  code.value = ''
  form.hidden = paired
  clear.hidden = !paired
  status.classList.toggle('error', error)
  status.textContent = text
}

async function refresh() {
  const saved = (await chrome.storage.session.get('code')).code
  update(
    !!saved,
    saved ? 'This browser has a session code. Click the extension icon on the tab you want to send.' : '',
  )
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.code) void refresh()
})
clear.onclick = async () => {
  await chrome.storage.session.remove('code')
  update(false, 'Pairing forgotten.')
  code.focus()
}
form.onsubmit = async (e) => {
  e.preventDefault()
  const entered = code.value.trim()
  update(false, 'Checking the local connection…')
  const button = form.querySelector('button')
  button.disabled = code.disabled = true
  try {
    await pair(entered)
    update(true, 'Connected. Return to a tab and click the cure8daw extension icon to send it.')
  } catch (err) {
    update(
      false,
      err.message === 'slow'
        ? 'Wait ten seconds and try again.'
        : 'Check that cure8daw is open, then copy a fresh code from Web → Connect.',
      true,
    )
  } finally {
    button.disabled = code.disabled = false
  }
}
void refresh()
