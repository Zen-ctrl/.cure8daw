import { selectedLink, sendLink } from './link.js'

const title = 'Send this tab to cure8daw'

async function notice(tabId, text, message) {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: text === 'OK' ? '#2b6432' : '#814435' })
  await chrome.action.setBadgeText({ tabId, text })
  await chrome.action.setTitle({ tabId, title: message })
  setTimeout(() => {
    chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {})
    chrome.action.setTitle({ tabId, title }).catch(() => {})
  }, 5000)
}

async function handoff(tab) {
  const { code } = await chrome.storage.session.get('code')
  if (!code) return chrome.runtime.openOptionsPage()
  const url = selectedLink(tab)
  if (!url) return notice(tab.id, '!', 'Choose a public HTTPS page without sign-in parameters.')
  try {
    await sendLink(url, code)
  } catch (err) {
    if (err.message === 'busy') return notice(tab.id, '…', 'Review the pending link in cure8daw first.')
    if (err.message === 'slow') return notice(tab.id, '…', 'Wait a moment before sending another link.')
    if (err.message === 'invalid') return notice(tab.id, '!', 'This address cannot be opened in cure8daw.')
    await chrome.storage.session.remove('code')
    return chrome.runtime.openOptionsPage()
  }
  return notice(tab.id, 'OK', 'Sent for review. Choose Open link in cure8daw.')
}

chrome.action.onClicked.addListener((tab) => handoff(tab).catch(() => {}))
