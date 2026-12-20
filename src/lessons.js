import { clip, track, note, step, trackUnits } from './music.js'
import { singleReply, lessonTopics } from './writing-model.js'

const topics = {
  melody: [
    'Write a melody',
    'A four-note question and a short answer.',
    'Clip',
    'Look at the gaps between notes. Drag one note up and watch how the shape changes.',
    'Theory',
    'Check which notes fit your key. Turn on Scale lock if you want help staying in key.',
  ],
  harmony: [
    'Build a harmony',
    'Hear the difference between a melody and stacked thirds.',
    'Clip',
    'Each stack starts together. Move just the top note to change the color.',
    'Score',
    'Read those stacks as chords on the staff. Try moving one pitch by a scale step.',
  ],
  drums: [
    'Program drums',
    'Layer a kick, snare and offbeat hat.',
    'Clip',
    'The lowest row is the kick. The snare answers on beats two and four.',
    'Mix',
    'Balance the new rhythm against your original tracks with the drum fader.',
  ],
  mix: [
    'Balance a mix',
    'Start with a quiet bass pulse.',
    'Mix',
    'Raise the new bass slowly. Leave space for the loudest part of the song.',
    'Device',
    'Try the low-pass filter. Lowering the cutoff takes brightness out of the bass.',
  ],
  score: [
    'Read a score',
    'Follow one phrase between piano roll and score.',
    'Score',
    'Choose a note length. Place a note on the staff to hear how the phrase changes.',
    'Clip',
    'The staff and the piano roll edit the same MIDI. Move a note here and switch back to Score.',
  ],
}
export function lessonTrack(p, topic) {
  if (!lessonTopics.includes(topic)) throw Error('Choose a lesson topic.')
  const notes = []
  const bass = topic === 'mix'
  const kit = topic === 'drums'
  if (kit) {
    for (let i = 0; i < 8; i++) {
      notes.push(note(i % 2 ? 38 : 36, i, 0.2, 0.84))
      notes.push(note(42, i + 0.5, 0.16, i % 2 ? 0.55 : 0.68))
    }
  } else if (topic === 'harmony') {
    for (const [i, root] of [0, 3, 4, 0].entries())
      for (const offset of [0, 2, 4]) notes.push(note(step(p, root + offset, 3), i * 2, 1.75, 0.66))
  } else {
    for (const [i, degree] of (bass ? [0, 0, 3, 3, 4, 4, 0, 0] : [0, 2, 4, 2, 1, 3, 2, 0]).entries())
      notes.push(note(step(p, degree, bass ? 2 : 4), i, i % 4 === 3 ? 0.88 : 0.55, 0.68))
  }
  if (p.tracks.length >= 256 || p.tracks.reduce((a, t) => a + trackUnits(t), 0) + notes.length + 2 > 1500000)
    throw Error('Open a smaller project to start this lesson.')
  const lane = track('Practice · ' + topic, kit ? 'drums' : bass ? 'bass' : 'piano', p.tracks.length, [
    clip('Practice', 0, 8, notes),
  ])
  lane.volume = -12
  return lane
}

// No arbitrary selectors, OS clicks or executable plans. The model selects a
// topic. Each permitted operation is bound here and tied to one practice tab.
export function setupLessons({
  api,
  workspace,
  modal,
  toast,
  fail,
  reviewAgent,
  edit,
  select,
  activate,
  redraw,
  state,
  ready,
  practice,
  save,
  close,
  model,
}) {
  let active,
    running = false
  const dialog = () => document.getElementById('dialog')
  const view = document.createElement('aside')
  view.id = 'practiceGuide'
  view.setAttribute('aria-label', 'Guided lesson')
  document.body.append(view)
  const pointer = document.createElement('div')
  pointer.id = 'lessonPointer'
  pointer.setAttribute('aria-hidden', 'true')
  pointer.innerHTML =
    '<svg width="26" height="30" viewBox="0 0 26 30"><path d="M2 2L23 16L13 17L8 26Z" stroke="#111" stroke-width="2" fill="currentColor"/></svg>'
  document.body.append(pointer)
  function clear() {
    active = null
    view.replaceChildren()
    pointer.hidden = view.hidden = true
  }
  clear()
  function open(topic) {
    if (active && !active.tab.closed) {
      dialog().close()
      workspace.focus(active.tab.id)
      return draw()
    }
    clear()
    const pick = lessonTopics.includes(topic) ? topic : 'melody'
    modal(
      'Guided lessons',
      `<section id="lessonMenu">
      <p>Practice on a copy in a new tab. The pointer stays inside CURE8. You choose when to advance and whether to save.</p>
      <div class="writingCards">${lessonTopics.map((k) => `<button data-lesson="${k}">${topics[k][0]}</button>`).join('')}</div>
      ${api.browser ? '' : '<div class="row"><input maxlength="440" id="lessonPrompt" placeholder="What would you like to learn?"><button id="lessonAsk">Ask model</button></div>'}
      <p id="lessonText" role="status"></p>
      <div class="row"><button data-do="dismiss">Cancel</button><span class="push"></span><button id="lessonBegin" class="primary">Start lesson</button></div>
    </section>`,
    )
    const menu = document.getElementById('lessonMenu')
    const line = menu.querySelector('#lessonText')
    let choice,
      reviewed = false
    function choose(topic) {
      if (!lessonTopics.includes(topic)) throw Error('Choose one of the listed lessons.')
      choice = topic
      reviewed = false
      for (const btn of menu.querySelectorAll('[data-lesson]'))
        btn.setAttribute('aria-pressed', String(btn.dataset.lesson === topic))
      line.textContent = topics[choice][1]
    }
    choose(pick)
    menu.onclick = async (e) => {
      const button = e.target.closest('button')
      if (!button || running) return
      if (button.dataset.lesson) return choose(button.dataset.lesson)
      if (!['lessonAsk', 'lessonBegin'].includes(button.id)) return
      running = true
      menu.inert = true
      const owner = workspace.active
      try {
        if (button.id === 'lessonAsk') {
          const prompt = menu.querySelector('#lessonPrompt').value.trim()
          if (!prompt) throw Error('Describe what you want to learn first.')
          line.textContent = 'Choosing a lesson…'
          const result = await model({ topics: lessonTopics }, prompt)
          if (menu.isConnected && dialog().open) choose(singleReply(result, 'lesson').topic)
          return
        }
        const lane = lessonTrack(owner.state.p, choice)
        if (!reviewed) {
          const decision = await reviewAgent(
            { commands: [{ action: 'addTrack' }, { action: 'view' }] },
            [topics[choice][0], 'Add one MIDI track to a practice copy'],
            topics[choice][0],
          )
          if (decision?.review) {
            line.textContent = decision.message + ' · Start again to confirm the practice copy.'
            reviewed = true
            return
          }
        }
        if (!menu.isConnected || !dialog().open || owner !== workspace.active) return
        dialog().close()
        if (!ready()) throw Error('Finish the current edit first.')
        const session = await practice()
        if (session.tab !== workspace.active || session.tab === owner) throw Error('Practice tab changed.')
        const s = state()
        edit('Practice · ' + choice, () => {
          s.p.tracks.push(lane)
          select(s.p.tracks.length - 1, 0)
        })
        active = { ...session, choice, index: 0 }
        activate(topics[choice][2])
        document.getElementById('arrange')?.revealTrack?.(s.t, 0)
        draw()
      } catch (err) {
        if (menu.isConnected && dialog().open) line.textContent = err.message
        else fail(err)
      } finally {
        running = false
        menu.inert = false
      }
    }
  }
  function draw() {
    if (!active || active.tab.closed) return clear()
    const { choice, index, tab } = active
    const [title, , first, a, second, b] = topics[choice]
    const away = tab !== workspace.active
    const end = index === 2
    view.hidden = false
    view.innerHTML = `<div class="row"><b>${title}</b><span class="push"></span><small>${index + 1} / 3</small><button data-guide="end" aria-label="End lesson">×</button></div>
    <p>${away ? 'Return to the practice copy to continue.' : end ? 'Your original project is unchanged. Save this copy or keep exploring.' : index === 0 ? a : b}</p>
    <div class="row">${away ? '<button data-guide="resume">Practice copy</button>' : end ? '<button data-guide="close">Close copy</button><button data-guide="end">Keep editing</button><button data-guide="save" class="primary">Save copy</button>' : `<button data-guide="source">Back to project</button><span class="push"></span><button class="primary" data-guide="next">${index ? 'Finish' : 'Next step'}</button>`}</div>`
    pointer.hidden = away || end
    const dest = index ? second : first
    const target = document.querySelector('[data-do="tab' + dest + '"]')
    if (!target || !target.getClientRects().length) {
      pointer.hidden = true
      return
    }
    const r = target.getBoundingClientRect()
    pointer.style.transform =
      'translate(' + Math.round(r.left + r.width / 2) + 'px,' + Math.round(r.top + 14) + 'px)'
  }
  view.onclick = async (e) => {
    const op = e.target.closest('[data-guide]')?.dataset.guide
    if (!active || !op || running) return
    if (op === 'end') return clear()
    if (active.tab.closed) return clear()
    if (!ready()) return toast('Finish the current edit first.')
    running = true
    try {
      if (op === 'resume') workspace.focus(active.tab.id)
      else if (active.tab !== workspace.active) return draw()
      else if (op === 'source' && !active.original.closed) workspace.focus(active.original.id)
      else if (op === 'next') {
        active.index++
        if (active.index === 1) activate(topics[active.choice][4])
      } else if (op === 'save') {
        await save()
        if (!active.tab.state.dirty) return clear()
      } else if (op === 'close') {
        await close(active.tab.id)
        if (active.tab.closed) {
          if (!active.original.closed) workspace.focus(active.original.id)
          return clear()
        }
      }
      draw()
    } catch (err) {
      fail(err)
    } finally {
      running = false
    }
  }
  const refresh = () => {
    if (active) draw()
  }
  window.addEventListener('resize', refresh)
  return { open, refresh }
}
