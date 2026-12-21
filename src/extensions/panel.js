import { validateExtension, permissionsFor, resolveCommands } from './sdk.js'
import { buildExtension } from './builder.js'
import { keyHint } from '../key-hints.js'
import { includedIds } from './included.js'

const categories = ['All', 'MIDI', 'Writing', 'Mixing', 'Arrangement']
const tabs = { installed: 'Installed', discover: 'Discover', create: 'Create', developer: 'Developer' }
const prompts = [
  'Transpose up 7 semitones and add 20% reverb',
  'Create four bars of drums',
  'Humanize then duplicate',
]
const sample = {
  schema: 1,
  id: 'upper-octave',
  name: 'Upper Octave',
  author: 'Local creator',
  version: '1.0.0',
  category: 'MIDI',
  description: 'Repeat the selected phrase in a higher register.',
  controls: [{ id: 'shift', label: 'Semitones', min: 1, max: 24, step: 1, default: 12 }],
  commands: [{ action: 'duplicate' }, { action: 'transpose', value: '$shift' }],
}
const versionNumber = (v) => v.split('.').map(Number)
function newer(a, b) {
  const first = versionNumber(a),
    second = versionNumber(b)
  const i = first.findIndex((n, i) => n !== second[i])
  return i >= 0 && first[i] > second[i]
}
function badge(item) {
  const key = item.category
  const n = Array.from(item.id).reduce((sum, c) => sum + c.charCodeAt(0), 0)
  const marks = Array.from({ length: 10 }, (_, i) => {
    const x = 4 + 4 * i
    const a = Math.round(12 * Math.sin(i * 0.81 + n) * Math.cos(i * 0.39))
    if (key === 'MIDI' || key === 'Writing') return `<path d="M${x} ${22 + a}h3"/>`
    if (key === 'Mixing') return `<path d="M${x} ${36 - Math.abs(a) * 2}V38"/>`
    return `<path d="M${x} ${14 + a / 2}v16"/>`
  }).join('')
  return `<svg aria-hidden="true" class="exBadge" data-category="${key}" viewBox="0 0 48 48"><g>${marks}</g></svg>`
}

export function createExtensions({
  api,
  dialog,
  modal,
  icon,
  esc,
  toast,
  model,
  ask,
  preview,
  openAtelier,
  openCircuit,
  canOpenCircuit,
}) {
  let installed = [],
    catalog = { entries: [], online: false },
    session
  const find = (id) => installed.find((row) => row.pkg.id === id)
  async function init() {
    try {
      installed = await api.extensions('list')
    } catch {
      installed = []
    }
  }
  const search = () =>
    installed
      .filter((x) => x.enabled)
      .map(({ pkg }) => ({
        title: pkg.name,
        kind: 'Command',
        detail: 'Extension · ' + pkg.category,
        keywords: pkg.description + ' ' + pkg.id,
        action: 'extensions:run:' + pkg.id,
      }))

  async function open(initial = 'installed', id) {
    if (dialog.open) return
    modal(
      'Extensions',
      '<section id="extensionStudio"><nav aria-label="Extensions"></nav><div class="exPage"></div><div role="status" class="exStatus"></div></section>',
    )
    const root = dialog.querySelector('#extensionStudio')
    session = root
    const active = () => dialog.open && root.isConnected && session === root
    const q = (sel) => root.querySelector(sel)
    const page = q('.exPage')
    const status = q('.exStatus')
    let tab = 'installed',
      category = 'All',
      term = '',
      draft = JSON.stringify(sample, null, 2),
      prompt = '',
      name = '',
      engine = model() ? 'ai' : 'local'
    let plan,
      tool,
      values,
      reviewing,
      loading = false
    function message(text, error = false) {
      status.textContent = text
      status.classList.toggle('exError', error)
    }
    function draw(content, notice = '') {
      plan = null
      page.innerHTML = content
      page.scrollTop = 0
      const instruments =
        (openCircuit && canOpenCircuit?.()
          ? button(
              'circuit',
              'Circuit · 20 panels',
              'SlidersHorizontal',
              'title="Use your own recordings or compatible desktop plug-ins."',
            )
          : '') + (openAtelier ? button('atelier', 'Atelier', 'Piano') : '')
      q('nav').innerHTML =
        Object.entries(tabs)
          .map(
            ([key, label]) =>
              `<button data-ex="tab" data-id="${key}" aria-pressed="${key === tab}">${label}${key === 'installed' ? ' <span>' + installed.length + '</span>' : ''}</button>`,
          )
          .join('') + (instruments ? '<div class="exInstruments">' + instruments + '</div>' : '')
      message(notice)
    }
    function button(action, text, symbol = '', extra = '') {
      return `<button data-ex="${action}" ${extra}>${symbol ? icon(symbol) : ''}${esc(text)}</button>`
    }
    function list() {
      const visible = tab === 'discover' ? catalog.entries : installed.map((x) => x.pkg)
      const filtered = visible.filter(
        (item) =>
          (category === 'All' || category === item.category) &&
          [item.name, item.id, item.description, item.category, item.author]
            .join(' ')
            .toLowerCase()
            .includes(term.toLowerCase().trim()),
      )
      q('.exGrid').innerHTML =
        filtered
          .map((item) => {
            const row = find(item.id)
            const update = row && newer(item.version, row.pkg.version)
            const reviewing = tab === 'discover'
            const action = reviewing ? 'review' : 'run'
            const state = reviewing
              ? update
                ? 'Review update'
                : row
                  ? 'Compare installed'
                  : 'Review'
              : row.enabled
                ? 'Open'
                : 'Disabled'
            return `<button class="exCard" data-ex="${action}" data-id="${item.id}">
          ${badge(item)}
          <span class="exCardBody"><strong>${esc(item.name)}</strong>
          <small>${item.category} · ${esc(item.author)} · v${item.version}</small>
          <span class="exDesc">${esc(item.description)}</span></span>
          <span class="exCorner">${state} ${icon('ArrowRight')}</span></button>`
          })
          .join('') ||
        `<div class="exEmpty">${visible.length ? 'No matches. Try another name or category.' : 'No installed tools yet. Choose one in Discover or import a .cure8ext file.'}</div>`
    }
    function gallery() {
      const discover = tab === 'discover'
      draw(
        `<div class="exTools"><input type="search" id="exSearch" placeholder="Search extensions" aria-label="Search extensions" maxlength="90" value="${esc(term)}">
      <select id="exFilter" aria-label="Category">${categories.map((x) => `<option ${x === category ? 'selected' : ''}>${x}</option>`).join('')}</select>
      ${discover && !api.browser ? button('refresh', 'Refresh from GitHub', 'RefreshCw') : ''}
      ${discover && catalog.online ? button('bundled', 'Use included tools') : ''}
      ${!discover && includedIds.some((id) => !find(id)) ? button('restore', 'Restore included tools', 'RefreshCw') : ''}
      ${button('import', 'Import file', 'Download')}</div>
      ${!discover && openCircuit && canOpenCircuit?.() ? '<div class="exCircuitInfo">Circuit plays your recordings. On Windows and macOS, the desktop app can also use compatible installed plug-ins.</div>' : ''}
      <div class="exGrid"></div>`,
        discover
          ? catalog.online
            ? 'GitHub catalog · Packages are checked against the selected listing.'
            : api.browser
              ? 'Included with CURE8 · Review a tool or import a local .cure8ext file.'
              : 'Included with CURE8 · Refresh to check GitHub for new tools.'
          : api.browser
            ? 'Use Find anything to locate an enabled tool.'
            : keyHint('Press Ctrl+K anywhere in your project to find an enabled tool.'),
      )
      list()
    }
    function create() {
      const provider = model()
      if (!provider) engine = 'local'
      draw(`<div class="exForm">
      <h3>Build a reusable tool</h3>
      <p>Describe the edits you want to repeat on a track or clip. You can adjust the controls before you run it.</p>
      <label for="exName">Name</label><input id="exName" placeholder="My tool" maxlength="56" value="${esc(name)}">
      <label for="exPrompt">What should it do?</label>
      <textarea id="exPrompt" rows="3" maxlength="1200" placeholder="${prompts[0]}">${esc(prompt)}</textarea>
      <div class="exExamples">${prompts.map((text, i) => button('example', text, '', `data-id="${i}"`)).join('')}</div>
      <label for="exEngine">Builder</label>
      <div class="exTools"><select id="exEngine"><option value="local">Local phrases · offline</option>${provider ? `<option value="ai">${esc(provider)}</option>` : ''}</select>
      ${button('generate', 'Create draft', 'Sparkles', 'class="exPrimary"')}</div>
      <p id="exPolicy"></p></div>`)
      q('#exEngine').value = engine
      policy()
    }
    function policy() {
      q('#exPolicy').textContent =
        engine === 'ai'
          ? 'Only the request and available commands go to your connected model. Project data stays in CURE8.'
          : 'Use the examples above, or join steps with “then”.' +
            (api.browser ? '' : ' Choose a model in Connect AI for free-form prompts.')
    }
    function developer() {
      draw(
        `<div class="exForm"><h3>Package editor</h3><p>Schema 1 · Up to six controls and twelve music commands. Reference a control with $ followed by its ID.</p>
       <textarea id="exJson" rows="14" maxlength="32768" spellcheck="false" aria-label="Extension JSON">${esc(draft)}</textarea>
       <div class="exTools">${button('import', 'Import file', 'Download')}${button('validate', 'Validate & review', 'Check', 'class="exPrimary"')}</div>
       </div>`,
        'Packages contain data only. Scripts, network and file commands are unavailable.',
      )
    }
    function go(to) {
      if (!Object.hasOwn(tabs, to)) return
      tab = to
      if (to === 'developer') return developer()
      if (to === 'create') return create()
      gallery()
    }
    function showTool(pkg, review) {
      tool = validateExtension(pkg)
      const { id, name, description, category, version, controls, author } = tool
      const prior = find(id)
      if (review && prior && JSON.stringify(prior.pkg) === JSON.stringify(tool)) review = false
      reviewing = review
      const enabled = !review && prior?.enabled
      values = Object.fromEntries(controls.map((c) => [c.id, c.default]))
      const action = prior ? 'Replace installed version' : 'Install'
      const access = permissionsFor(tool).join(' · ')
      draw(
        `<div class="exForm">
        <div class="exTools">${button('back', tabs[tab], 'ChevronLeft')}<span class="push"></span>
        ${button('edit', 'Edit JSON')}${button('export', review && prior ? 'Export new copy' : 'Export', 'Download')}</div>
        <div class="exIdentity">${badge(tool)}<div><h3>${esc(name)}</h3><small>${category} · ${esc(author)} · v${version} · ${esc(id)}</small></div></div>
        <p>${esc(description)}</p>
        <div class="exAccess"><b>Access</b> ${esc(access)}</div>
        ${
          review && prior
            ? `<p class="exWarning">The same ID is in use. Installing will replace ${esc(prior.pkg.name)} v${prior.pkg.version} by ${esc(prior.pkg.author)}.</p>
         <div class="exTools">${button('run', 'Open installed copy', '', `data-id="${id}"`)}${button('backup', 'Export installed copy', 'Download')}</div>`
            : ''
        }
        ${
          review
            ? `<h4>Commands</h4><pre>${esc(
                resolveCommands(tool)
                  .map((cmd) => JSON.stringify(cmd))
                  .join('\n'),
              )}</pre>`
            : ''
        }
        ${controls.length ? `<h4>${review ? 'Default settings' : 'Controls'}</h4>` : ''}
        ${controls
          .map(
            (c) => `<label class="exControl">${esc(c.label)}
          <input type="range" min="${c.min}" max="${c.max}" step="${c.step}" data-control="${c.id}" value="${c.default}" ${enabled ? '' : 'disabled'}>
          <output>${c.default}</output></label>`,
          )
          .join('')}
        <div id="exPreview"></div><div class="exTools exConfirm" hidden></div>
        <div class="exTools exFooter">${
          review
            ? button('install', action, 'Plus', 'class="exPrimary"')
            : button('toggle', enabled ? 'Disable' : 'Enable') +
              button('remove', 'Remove') +
              (enabled
                ? button('preview', 'Preview', 'SlidersHorizontal') +
                  button('apply', 'Apply', 'Check', 'class="exPrimary" disabled')
                : '')
        }
        </div></div>`,
        review
          ? 'Installation adds this tool to your library. Only Apply changes the project.'
          : enabled
            ? keyHint('Preview shows the exact edit. Ctrl+Z undoes all steps together.')
            : 'Enable this tool to use it in a project.',
      )
    }
    async function run(action, id) {
      if (loading || !active()) return
      if (action === 'atelier' || action === 'circuit') {
        const launch = action === 'atelier' ? openAtelier : canOpenCircuit?.() && openCircuit
        if (!launch) return
        dialog.close()
        try {
          await launch()
        } catch (error) {
          toast(error.message)
        }
        return
      }
      if (action === 'tab') {
        term = ''
        category = 'All'
        return go(id)
      }
      if (action === 'back') return go(tab)
      if (action === 'example') {
        q('#exPrompt').value = prompt = prompts[Number(id)]
        q('#exPrompt').focus()
        return
      }
      if (action === 'edit') {
        draft = JSON.stringify(tool, null, 2)
        return go('developer')
      }
      loading = true
      root.inert = true
      try {
        if (action === 'restore') {
          installed = await api.extensions('restore')
          if (!active()) return
          term = ''
          category = 'All'
          go('installed')
          if (includedIds.some((key) => !find(key)))
            return message('Library full. Export and remove an older tool, then restore again.', true)
          return message('Missing tools restored. Existing tools and disabled settings are unchanged.')
        }
        if (action === 'validate') {
          let pkg
          try {
            pkg = JSON.parse(draft)
          } catch (error) {
            throw Error('Invalid JSON. ' + error.message)
          }
          return showTool(pkg, true)
        }
        if (action === 'generate') {
          message(engine === 'ai' ? 'Waiting for your model…' : 'Building draft…')
          const pkg = await buildExtension(prompt, { name, ask: engine === 'ai' ? ask : undefined })
          if (active()) showTool(pkg, true)
          return
        }
        if (action === 'refresh' || action === 'bundled') {
          message('Reading the catalog…')
          catalog = await api.extensions(action)
          if (active()) gallery()
          return
        }
        if (action === 'import' || action === 'review') {
          const entry = catalog.entries.find((e) => e.id === id)
          message(action === 'import' ? 'Choose a .cure8ext file…' : 'Checking package…')
          const pkg =
            action === 'import'
              ? await api.extensions('import')
              : await api.extensions('get', { id, sha256: entry.sha256 })
          if (active() && pkg) showTool(pkg, true)
          else if (active()) message('')
          return
        }
        if (action === 'run') {
          const row = find(id)
          if (!row) throw Error('This tool is no longer installed.')
          return showTool(row.pkg, false)
        }
        if (action === 'export' || action === 'backup') {
          const pkg = action === 'backup' ? find(tool.id).pkg : tool
          if (await api.extensions('export', { pkg })) message('Exported ' + pkg.name + ' v' + pkg.version)
          return
        }
        const prior = find(tool.id)
        if (action === 'remove' || action === 'keep') {
          const confirm = action === 'remove'
          q('.exFooter').hidden = confirm
          q('.exConfirm').hidden = !confirm
          q('.exConfirm').innerHTML = confirm
            ? button('keep', 'Cancel') + button('confirm', 'Remove from library', '', 'class="exDanger"')
            : ''
          for (const field of page.querySelectorAll('[data-control]'))
            field.disabled = confirm || !prior.enabled
          return message(
            confirm
              ? 'Saved projects keep their edits. Export a copy to keep this tool.'
              : 'Removal canceled.',
          )
        }
        if (['install', 'toggle', 'confirm'].includes(action)) {
          const op = action === 'confirm' ? 'remove' : action
          installed = await api.extensions(op, { pkg: tool, id: tool.id, expected: prior?.digest ?? null })
          if (!active()) return
          if (op === 'remove') {
            term = ''
            category = 'All'
            return go('installed')
          }
          tab = 'installed'
          showTool(tool, false)
          return
        }
        if (reviewing || !prior?.enabled) throw Error('Install and enable the tool first.')
        if (action === 'preview') {
          invalidate()
          plan = preview(tool, values)
          q('#exPreview').innerHTML =
            '<h4>Changes</h4><ol>' +
            plan.labels.map((label) => '<li>' + esc(label) + '</li>').join('') +
            '</ol>'
          q('[data-ex="apply"]').disabled = false
          q('.exFooter').scrollIntoView({ block: 'nearest' })
          return message('Ready to apply as one undo step.')
        }
        if (action === 'apply' && plan) {
          plan.apply()
          plan = null
          dialog.close()
          toast(tool.name + keyHint(' applied · Ctrl+Z to undo'))
        }
      } catch (error) {
        if (active()) message(error.message.replace(/^Error invoking remote method [^:]+: Error: /, ''), true)
      } finally {
        root.inert = false
        loading = false
      }
    }
    function invalidate() {
      plan = null
      q('#exPreview').replaceChildren()
      q('[data-ex="apply"]').disabled = true
      message('Preview the changes before applying.')
    }
    root.addEventListener('input', ({ target: t }) => {
      if (t.id === 'exSearch') {
        term = t.value
        list()
      }
      if (t.id === 'exFilter') {
        category = t.value
        list()
      }
      if (t.id === 'exName') name = t.value
      if (t.id === 'exPrompt') prompt = t.value
      if (t.id === 'exEngine') {
        engine = t.value
        policy()
      }
      if (t.id === 'exJson') draft = t.value
      if (t.dataset.control) {
        values[t.dataset.control] = t.valueAsNumber
        t.nextElementSibling.textContent = t.value
        invalidate()
      }
    })
    root.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-ex]')
      if (btn) run(btn.dataset.ex, btn.dataset.id)
    })
    try {
      message('Opening library…')
      installed = await api.extensions('list')
      if (!active()) return
      let failure
      try {
        catalog = await api.extensions('catalog')
      } catch (error) {
        failure = error.message
      }
      if (!active()) return
      if (initial === 'run' && find(id)?.enabled) {
        tab = 'installed'
        showTool(find(id).pkg, false)
      } else go(Object.hasOwn(tabs, initial) ? initial : 'installed')
      if (failure) message(failure, true)
    } catch (error) {
      if (active()) message(error.message, true)
    }
  }
  return { init, open, search }
}
