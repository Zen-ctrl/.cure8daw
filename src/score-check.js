// Exercise the same staff gestures as the desktop UI, including a drag
// cancellation and history traversal. Run on the Glass Lead demo clip.
export async function testStaffEditor({ s, act, assert, paintScore }) {
  const notes = () => s.p.tracks[s.t].clips[s.c].notes
  const before = JSON.stringify(notes())
  const size = notes().length
  const refresh = () => paintScore(s)
  const svg = () => document.querySelector('.musicSystem svg')
  function gesture(index, offset = 0, delta = 0, type = 'pointerup', shiftKey = false) {
    const image = svg()
    const text = image?.querySelector('[data-score-index="' + index + '"] text')
    assert(text, 'No engraved head at ' + index)
    const transform = image.getScreenCTM()
    const x = Number(text.getAttribute('x')) + 5
    const y = Number(text.getAttribute('y')) + offset
    const at = (dy) => {
      const point = new DOMPoint(x, y + dy).matrixTransform(transform)
      return { bubbles: true, clientX: point.x, clientY: point.y, shiftKey }
    }
    if (type === 'contextmenu') {
      image.dispatchEvent(new MouseEvent(type, at(0)))
      return
    }
    image.dispatchEvent(new PointerEvent('pointerdown', at(0)))
    if (delta) window.dispatchEvent(new PointerEvent('pointermove', at(delta)))
    window.dispatchEvent(new PointerEvent(type, at(delta)))
  }
  await act('scoreWrite')
  await refresh()
  assert(document.querySelector('#scoreLength'), 'Missing Write controls')
  gesture(0, 20)
  await refresh()
  assert(notes().length === size + 1 && s.n === size, 'Write a new head on the staff')
  const inserted = notes()[size]
  assert(inserted.start === 0 && inserted.duration === 1, 'Written quarter note timing')
  gesture(size, 0, -10, 'pointercancel')
  assert(notes()[size] === inserted, 'Canceled drag left the original note')
  gesture(size, 0, -10)
  await refresh()
  const moved = notes()[size]
  assert(
    moved.pitch > inserted.pitch && moved.start === inserted.start,
    'Vertical staff drag changed pitch only',
  )
  gesture(size)
  assert(s.n === size, 'Select an individual chord member')
  gesture(size, 0, 0, 'contextmenu')
  await refresh()
  assert(JSON.stringify(notes()) === before, 'Right-click erased only the inserted note')
  await act('undo')
  assert(notes()[size].pitch === moved.pitch, 'Undo staff erase')
  await act('undo')
  assert(notes()[size].pitch === inserted.pitch, 'Undo staff move')
  await act('undo')
  assert(JSON.stringify(notes()) === before, 'Undo staff entry')
  await act('scoreWrite')
  await refresh()
}
