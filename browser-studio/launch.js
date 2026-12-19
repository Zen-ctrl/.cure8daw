const extensionAPI = globalThis.browser ?? globalThis.chrome
const studioURL = extensionAPI.runtime.getURL('src/index.html')

async function currentStudio() {
  // Consult only our own extension contexts. No tabs permission, host access
  // or persisted tab IDs, which could inadvertently refer to an unrelated site.
  if (extensionAPI.runtime.getContexts) {
    const views = await extensionAPI.runtime.getContexts({ contextTypes: ['TAB'] })
    const match = views.find((v) => v.documentUrl?.split('#')[0] === studioURL && v.tabId >= 0)
    if (match) return { id: match.tabId, windowId: match.windowId }
  }
  // Firefox runs an event page instead of Chromium's service worker.
  for (const view of extensionAPI.extension?.getViews?.({ type: 'tab' }) ?? []) {
    if (view.location.href.split('#')[0] === studioURL) return view.browser.tabs.getCurrent()
  }
}

async function openStudio() {
  try {
    const existing = await currentStudio()
    if (existing?.id != null) {
      await extensionAPI.tabs.update(existing.id, { active: true })
      await extensionAPI.windows.update(existing.windowId, { focused: true }).catch(() => {})
      return
    }
  } catch {
    // The editor tab can close between the lookup and activation.
  }
  await extensionAPI.tabs.create({ url: studioURL, active: true })
}

let opening
extensionAPI.action.onClicked.addListener(() => {
  opening ??= openStudio().finally(() => { opening = undefined })
  return opening
})
