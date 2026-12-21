import { book, platform, reference, safeActions, findGuides, wantsHelp } from './index.js'

const get = (sel) => document.querySelector(sel)
const profile = (config, api) => platform(config, !!api.browser, /Firefox\//.test(navigator.userAgent))
export const lookup = (config, api, query) => reference(book(profile(config, api)), query)
export { wantsHelp }
const steps = (g, esc) =>
  `<ol>${g.steps.map((t) => '<li>' + esc(t) + '</li>').join('')}</ol>${g.tips.map((t) => '<p>' + esc(t) + '</p>').join('')}`
const clear = () => get('#manualCoach')?.remove()

export function updates({ config, api, modal, esc, btn }) {
  const manual = book(profile(config, api))
  clear()
  modal(
    'Update CURE8',
    `<div class="manualText"><h3>${esc(manual.label)} · ${esc(config.version)}</h3>${steps(
      manual.guides.find((g) => g.id === 'update'),
      esc,
    )}</div>
    <div class="row">${btn('dismiss', null, '', 'Done')}<span class="push"></span>${btn('releaseDownloads', 'ExternalLink', '', 'Find my update', 'primary')}</div>`,
  )
}

export function open({ config, api, modal, esc, act, reviewAgent, fail }, topic) {
  clear()
  const manual = book(profile(config, api))
  const dlg = get('#dialog')
  modal(
    'CURE8 manual',
    `<div id="manualPanel">
    <div class="row"><input id="manualQuery" aria-label="Search this manual" type="search" placeholder="Search a task or shortcut" maxlength="160" autocomplete="off">
    <span id="manualEdition">${esc(manual.label)}</span></div>
    <div class="manualColumns"><div id="manualList" aria-label="Topics"></div><article id="manualPage" class="manualText" translate="no"></article></div>
  </div>`,
  )
  const query = get('#manualQuery'),
    list = get('#manualList'),
    page = get('#manualPage')
  let choice = topic
  function read(g) {
    choice = g?.id
    for (const el of list.querySelectorAll('button'))
      el.setAttribute('aria-current', String(el.dataset.topic === choice))
    page.innerHTML = g
      ? `<span>${esc(g.section)}</span><h3>${esc(g.title)}</h3>${steps(g, esc)}
       <button class="primary" id="manualFollow">Show me</button>`
      : '<h3>No matching guides</h3><p>Try a shorter search like “record” or “snap”.</p>'
    page.scrollTop = 0
    if (g)
      get('#manualFollow').onclick = (e) => {
        e.stopPropagation()
        follow(g).catch(fail)
      }
  }
  function search() {
    const result = findGuides(manual, query.value)
    let heading = ''
    list.innerHTML = result
      .map((g) => {
        const h = !query.value && heading !== g.section ? `<strong>${esc(g.section)}</strong>` : ''
        heading = g.section
        return h + `<button data-topic="${esc(g.id)}">${esc(g.title)}</button>`
      })
      .join('')
    list.scrollTop = 0
    read(result.find((g) => g.id === choice) ?? result[0])
    list.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
  }
  list.onclick = (e) => {
    const id = e.target.closest('[data-topic]')?.dataset.topic
    if (id) read(manual.guides.find((g) => g.id === id))
  }
  query.oninput = () => {
    choice = null
    search()
  }
  query.onkeydown = (e) => {
    if (['Enter', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      list.querySelector('button')?.focus()
    }
  }
  search()
  query.focus()
  async function follow(g) {
    // Only the packaged manual can choose a destination. Model output is text.
    const nav = safeActions.has(g.action) ? g.action : null
    const button = get('#manualFollow')
    button.disabled = true
    const decision = nav && !api.browser ? await reviewAgent({ action: 'view' }, [g.title], g.title) : null
    if (!button.isConnected || !dlg.open) return
    button.disabled = false
    if (decision?.review) {
      button.textContent = 'Confirm and open panel'
      button.onclick = (e) => {
        e.stopPropagation()
        start().catch(fail)
      }
      return
    }
    await start()
    async function start() {
      dlg.close()
      if (nav) await act(nav, get('#pickButton'))
      clear()
      const card = document.createElement('aside')
      card.id = 'manualCoach'
      card.setAttribute('aria-live', 'polite')
      let i = 0
      function draw() {
        card.innerHTML = `<strong>${esc(g.title)}</strong><p>${esc(g.steps[i])}</p><div class="row">
          <button id="coachClose">Close</button><button id="coachManual">Manual</button>
          <button id="coachMove" title="Move the guide to the opposite corner">Move</button>
          <span class="push"></span>${i + 1} / ${g.steps.length}
          <button id="coachPrev" ${i ? '' : 'disabled'}>Back</button><button class="primary" id="coachNext">${i === g.steps.length - 1 ? 'Done' : 'Next'}</button></div>`
        card.querySelector('#coachClose').onclick = () => card.remove()
        card.querySelector('#coachMove').onclick = () => card.classList.toggle('opposite')
        card.querySelector('#coachManual').onclick = () => act('manual:' + g.id).catch(fail)
        card.querySelector('#coachPrev').onclick = () => {
          if (i) {
            i--
            draw()
          }
        }
        card.querySelector('#coachNext').onclick = () => {
          if (++i === g.steps.length) card.remove()
          else draw()
        }
      }
      draw()
      ;(dlg.open ? dlg : document.body).append(card)
      // A close event from Manual may still be queued when the next panel opens.
      function leavePanel() {
        if (dlg.open && card.isConnected) return
        dlg.removeEventListener('close', leavePanel)
        if (card.isConnected) document.body.append(card)
      }
      if (dlg.open) dlg.addEventListener('close', leavePanel)
    }
  }
}
