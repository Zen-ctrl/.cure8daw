// Schema 1 is data only. Keep validation independent of the filesystem, DOM and DAW engine.
const metadata = ['id', 'name', 'version', 'author', 'description', 'category']
const categories = ['MIDI', 'Mixing', 'Writing', 'Arrangement']
const version = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/
const reserved = /^(?:constructor|prototype|con|prn|aux|nul|com[0-9]|lpt[0-9])$/

function check(ok, message) {
  if (!ok) throw Error(message)
}

// Read only enumerable data properties. Return detached records and reject inherited input.
function record(value, label) {
  const plain =
    value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value))
  check(plain && !Array.isArray(value), 'Expected a plain ' + label + ' object.')
  return Object.fromEntries(
    Reflect.ownKeys(value).map((key) => {
      const d = Object.getOwnPropertyDescriptor(value, key)
      check(
        typeof key === 'string' && d.enumerable && Object.hasOwn(d, 'value'),
        'Invalid ' + label + ' property.',
      )
      return [key, d.value]
    }),
  )
}

function fields(obj, required, optional = []) {
  check(
    required.every((key) => Object.hasOwn(obj, key)),
    'Missing required field.',
  )
  check(
    Object.keys(obj).every((key) => required.includes(key) || optional.includes(key)),
    'Unexpected field.',
  )
}

function list(value, label, min, max) {
  check(
    Array.isArray(value) &&
      Object.getPrototypeOf(value) === Array.prototype &&
      value.length >= min &&
      value.length <= max &&
      Reflect.ownKeys(value).length === value.length + 1,
    label + ' must be an array with ' + min + ' to ' + max + ' items.',
  )
  return Array.from({ length: value.length }, (_, i) => {
    const d = Object.getOwnPropertyDescriptor(value, i)
    check(d?.enumerable && Object.hasOwn(d, 'value'), 'Invalid ' + label + ' item.')
    return d.value
  })
}

function slug(id) {
  check(
    typeof id === 'string' && id.length <= 48 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) && !reserved.test(id),
    'Use a short, unique ID with lowercase letters, numbers and single hyphens.',
  )
}

function text(value, label, max) {
  check(
    typeof value === 'string' &&
      value.length > 0 &&
      value.length <= max &&
      value === value.trim() &&
      !/[\p{C}\p{Zl}\p{Zp}<>\x60]|(?:javascript|vbscript|file|data):|:\/\//iu.test(value),
    'Use plain text for ' + label + ' (1–' + max + ' characters).',
  )
}

function validateMetadata(item) {
  slug(item.id)
  text(item.name, 'name', 56)
  text(item.author, 'author', 48)
  text(item.description, 'description', 200)
  check(typeof item.version === 'string' && version.test(item.version), 'Use a version like 1.0.0.')
  check(categories.includes(item.category), 'Unknown extension category.')
}

export function validateCatalog(value) {
  const catalog = record(value, 'catalog')
  fields(catalog, ['schema', 'extensions'])
  check(catalog.schema === 1, 'Unsupported catalog schema.')
  const ids = new Set()
  catalog.extensions = list(catalog.extensions, 'Extensions', 0, 256).map((raw) => {
    const item = record(raw, 'catalog entry')
    fields(item, [...metadata, 'sha256'])
    validateMetadata(item)
    check(!ids.has(item.id), 'Duplicate catalog ID.')
    ids.add(item.id)
    check(typeof item.sha256 === 'string' && /^[0-9a-f]{64}$/.test(item.sha256), 'Invalid SHA-256 digest.')
    return item
  })
  return catalog
}

function aligned({ min, max, step }, n) {
  if (!Number.isFinite(n) || n < min || n > max) return false
  const index = (n - min) / step
  return Math.abs(index - Math.round(index)) < 1e-8
}

function control(raw) {
  const c = record(raw, 'control')
  fields(c, ['id', 'label', 'min', 'max', 'step', 'default'])
  slug(c.id)
  text(c.label, 'control label', 48)
  const { min, max, step } = c
  check([min, max, step].every(Number.isFinite), 'Use numeric settings for ' + c.id + '.')
  const stops = Math.round((max - min) / step)
  check(
    min < max &&
      step >= 0.000001 &&
      stops >= 1 &&
      stops <= 100000 &&
      aligned(c, max) &&
      aligned(c, c.default),
    'Check the range, step and default for ' + c.id + '.',
  )
  return c
}

const amounts = {
  volume: [-72, 72],
  setVolume: [-60, 12],
  reverb: [0, 100],
  move: [-128, 128, true],
  transpose: [-36, 36, true],
}
const track = { pan: [-1, 1], volume: amounts.setVolume }
const fx = { reverb: [0, 1], attack: [1, 500], release: [10, 2000], cutoff: [80, 20000] }
const generators = ['melody', 'chords', 'pad', 'drums', 'bass', 'arpeggio']
const midi = ['quantize', 'reverse', 'humanize', 'transpose']

function command(raw, number) {
  const cmd = record(raw, 'command')
  const { action } = cmd
  check(Object.hasOwn(cmd, 'action') && typeof action === 'string', 'Specify a music action.')
  if (Object.hasOwn(amounts, action)) {
    fields(cmd, ['action', 'value'])
    cmd.value = number(cmd.value, action, ...amounts[action])
  } else if (midi.includes(action) || action === 'duplicate') {
    fields(cmd, ['action'])
  } else if (generators.includes(action)) {
    fields(cmd, ['action'], action === 'melody' ? ['bars', 'degrees', 'rhythm'] : ['bars'])
    if (Object.hasOwn(cmd, 'bars')) cmd.bars = number(cmd.bars, 'bars', 1, 16, true)
    if (Object.hasOwn(cmd, 'degrees'))
      cmd.degrees = list(cmd.degrees, 'Melody degrees', 8, 8).map((v) => number(v, 'degree', 0, 13, true))
    if (Object.hasOwn(cmd, 'rhythm'))
      check(
        Object.hasOwn(cmd, 'degrees') && ['sparse', 'straight', 'syncopated', 'flowing'].includes(cmd.rhythm),
        'Use a supported melody rhythm with eight motif steps.',
      )
  } else if (action === 'progression') {
    fields(cmd, ['action', 'degrees'], ['beats', 'seventh'])
    cmd.degrees = list(cmd.degrees, 'Progression degrees', 1, 16).map((v) => number(v, 'degree', 1, 7, true))
    if (Object.hasOwn(cmd, 'beats')) cmd.beats = number(cmd.beats, 'beats', 0.125, 128)
    if (Object.hasOwn(cmd, 'seventh'))
      check(typeof cmd.seventh === 'boolean', 'Use true or false for seventh.')
  } else if (action === 'setTrack') {
    fields(cmd, ['action'], [...Object.keys(track), 'fx'])
    check(Object.keys(cmd).length > 1, 'Choose a track setting.')
    for (const [key, bounds] of Object.entries(track))
      if (Object.hasOwn(cmd, key)) cmd[key] = number(cmd[key], key, ...bounds)
    if (Object.hasOwn(cmd, 'fx')) {
      cmd.fx = record(cmd.fx, 'fx')
      fields(cmd.fx, [], Object.keys(fx))
      check(Object.keys(cmd.fx).length, 'Choose an effect setting.')
      for (const key of Object.keys(cmd.fx)) cmd.fx[key] = number(cmd.fx[key], key, ...fx[key])
    }
  } else throw Error('Unsupported extension action.')
  return cmd
}

function read(value, values) {
  const pkg = record(value, 'package')
  fields(pkg, ['schema', ...metadata, 'controls', 'commands'])
  check(pkg.schema === 1, 'Unsupported extension schema.')
  validateMetadata(pkg)
  pkg.controls = list(pkg.controls, 'Controls', 0, 6).map(control)
  const controls = new Map(pkg.controls.map((c) => [c.id, c]))
  check(controls.size === pkg.controls.length, 'Duplicate control ID.')
  if (values) {
    for (const [id, n] of Object.entries(values))
      check(controls.has(id) && aligned(controls.get(id), n), 'Unknown control or invalid setting.')
  }
  const used = new Set()
  function number(v, label, min, max, integer = false) {
    const ok = (n) => Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n))
    const message =
      label + ' requires ' + (integer ? 'integers' : 'numbers') + ' from ' + min + ' to ' + max + '.'
    if (typeof v === 'string' && v.startsWith('$')) {
      const c = controls.get(v.slice(1))
      check(c, 'Unknown control reference.')
      // The endpoints bound every setting. Integer fields also need an integer stride.
      check(ok(c.min) && ok(c.max) && ok(c.default) && (!integer || Number.isInteger(c.step)), message)
      used.add(c.id)
      if (!values) return v
      const n = Object.hasOwn(values, c.id) ? values[c.id] : c.default
      check(ok(n), message)
      return n
    }
    check(ok(v), message)
    return v
  }
  pkg.commands = list(pkg.commands, 'Commands', 1, 12).map((raw, index) => {
    try {
      return command(raw, number)
    } catch (error) {
      throw Error('Command ' + (index + 1) + ' · ' + error.message)
    }
  })
  check(used.size === controls.size, 'Each control must be used by a command.')
  return pkg
}

export function validateExtension(value) {
  return read(value)
}

export function resolveCommands(pkg, values = {}) {
  return read(pkg, record(values, 'settings')).commands
}

export function permissionsFor(pkg) {
  const permissions = new Set()
  for (const { action } of validateExtension(pkg).commands) {
    if (generators.includes(action) || action === 'progression') permissions.add('Add MIDI tracks')
    else if (midi.includes(action)) permissions.add('Edit MIDI notes')
    else if (action === 'duplicate') permissions.add('Duplicate clips')
    else if (action === 'move') permissions.add('Move clips')
    else permissions.add('Adjust track mix and effects')
  }
  return [...permissions]
}
