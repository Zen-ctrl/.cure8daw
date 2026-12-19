import { validateExtension } from './sdk.js'

const patterns = ['melody', 'chords', 'pad', 'drums', 'bass', 'arpeggio']
// Keep the catalog independent of the studio's broader assistant permissions.
// The bundled model tends to copy numeric examples, so leave bounds to the SDK.
const tools = {
  transpose: 'value is a signed count of semitones. Up is positive.',
  volume: 'value is a relative gain change in dB.',
  setVolume: 'value is the new volume in dB.',
  reverb: 'value is the reverb percentage, as a whole number.',
  move: 'value is a signed number of bars. Earlier is negative.',
  quantize: 'Quantize to sixteenth notes.',
  reverse: 'Reverse MIDI timing.',
  humanize: 'Vary timing and velocity.',
  duplicate: 'Copy after the original.',
  ...Object.fromEntries(patterns.map((a) => [a, 'bars is the length in measures.'])),
  progression:
    'degrees is a list of one-based scale steps. Optional beats per chord, optional seventh boolean.',
}

const numbers =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen'.split(
    ' ',
  )
const examples =
  'Try “transpose up 7 semitones and add 20% reverb”, “create four bars of drums” or “humanize then duplicate”.'

function parseStep(text) {
  const words = text
    .replace(/\b[a-z]+\b/g, (word) => (numbers.includes(word) ? String(numbers.indexOf(word)) : word))
    .replace(/(\d)-(bars?|semitones?)\b/g, '$1 $2')
  if (/\b(?:clip|track|note)\s*#?\s*\d|\d+\s*(?:clips?|tracks?|notes?)\b/.test(words))
    throw Error('Extensions use the current selection. Leave out track, clip and note numbers.')
  const s = words
    .replace(/\b(?:(?:the|this|my) )?(?:selected |current )?(?:midi )?(?:clip|track|notes?|it)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const edit = /^(quantize|quantise|reverse|humanize|humanise|duplicate|copy)$/.exec(s)
  if (edit) return { action: s === 'copy' ? 'duplicate' : s.replace(/ise$/, 'ize') }

  const shift =
    /^(?:transpose|pitch|shift|raise|lower) (?:(?:up|down) )?(?:by )?([+-]?\d+|an?)(?: (?:semitones?|half steps?|octaves?))?(?: up| down)?$/.exec(
      s,
    )
  if (shift && (/\d/.test(shift[1]) || s.includes('octave'))) {
    const amount = (/^a/.test(shift[1]) ? 1 : Number(shift[1])) * (s.includes('octave') ? 12 : 1)
    return { action: 'transpose', value: /\b(?:down|lower)\b/.test(s) ? -Math.abs(amount) : amount }
  }
  const move =
    /^move (?:(?:forwards?|back(?:wards?)?|earlier|later) )?(?:by )?([+-]?\d+) bars?(?: forwards?| back(?:wards?)?| earlier| later)?$/.exec(
      s,
    )
  if (move) return { action: 'move', value: /back|earlier/.test(s) ? -Math.abs(move[1]) : Number(move[1]) }

  const mix =
    /^(?:add |set |apply )?(?:the )?(?:reverb (?:to )?(\d+(?:\.\d+)?)(?:%| percent)?|(\d+(?:\.\d+)?)(?:%| percent) (?:of )?reverb)$/.exec(
      s,
    )
  if (mix) return { action: 'reverb', value: Number(mix[1] ?? mix[2]) }
  const gain =
    /^(?:(?:set|change|raise|boost|increase|lower|reduce|cut|turn) )?(?:(?:the )?(?:volume|gain) )?(?:(?:up|down) )?(?:(?:to|by) )?([+-]?\d+(?:\.\d+)?) *db$/.exec(
      s,
    )
  if (gain) {
    const absolute = /\b(?:to|set)\b/.test(s)
    const value = Number(gain[1])
    return {
      action: absolute ? 'setVolume' : 'volume',
      value: !absolute && /lower|down|reduce|cut/.test(s) ? -Math.abs(value) : value,
    }
  }

  const writing = s
    .replace(/^(?:compose|generate|create|write|add|make|build) /, '')
    .replace(/^(?:a|an) /, '')
  const pattern =
    /^(?:(\d+) bars? (?:of )?)?(melody|chords?|pad|drums?|bass|arpeggio)(?: line| pattern| beat| groove| loop)?(?: for (\d+) bars?)?$/.exec(
      writing,
    )
  if (pattern && !(pattern[1] && pattern[3])) {
    const action = ['chord', 'drum'].includes(pattern[2]) ? pattern[2] + 's' : pattern[2]
    return { action, bars: Number(pattern[1] ?? pattern[3] ?? 4) }
  }
  const progression =
    /^(?:(?:chord )?progression )?([1-7iv]+(?: *- *[1-7iv]+)+)(?: (?:chord )?progression)?$/.exec(writing)
  if (progression) {
    const roman = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii']
    const degrees = progression[1].split(/ *- */).map((d) => Number(d) || roman.indexOf(d))
    return { action: 'progression', degrees }
  }
  throw Error('Unrecognized extension step. ' + examples)
}

function localSteps(prompt) {
  const steps = prompt
    .toLowerCase()
    .replace(/^please\s+/, '')
    .replace(/[.!]+$/, '')
    .split(/\b(?:and then|and|then|also|followed by)\b|[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (!steps.length) throw Error(examples)
  return steps.map(parseStep)
}

function title(action) {
  return action === 'setVolume' ? 'Set volume' : action[0].toUpperCase() + action.slice(1)
}

function category(action) {
  if (patterns.includes(action) || action === 'progression') return 'Writing'
  if (['reverb', 'volume', 'setVolume'].includes(action)) return 'Mixing'
  if (action === 'move' || action === 'duplicate') return 'Arrangement'
  return 'MIDI'
}

function describe({ action, value, bars = 4, degrees, seventh }) {
  if (patterns.includes(action)) return title(action) + ' for ' + bars + (bars === 1 ? ' bar' : ' bars')
  if (action === 'progression') return (seventh ? 'Seventh chords' : 'Chords') + ' on ' + degrees.join('–')
  if (action === 'reverb') return 'Reverb at ' + value + '%'
  if (action === 'volume') return 'Change gain by ' + value + ' dB'
  if (action === 'setVolume') return 'Set volume to ' + value + ' dB'
  if (action === 'transpose')
    return 'Transpose by ' + value + (Math.abs(value) === 1 ? ' semitone' : ' semitones')
  if (action === 'move') return 'Move by ' + value + (Math.abs(value) === 1 ? ' bar' : ' bars')
  if (action === 'quantize') return 'Snap to sixteenths'
  if (action === 'humanize') return 'Vary note timing and velocity'
  if (action === 'reverse') return 'Reverse MIDI timing'
  return 'Duplicate the clip'
}

const knobs = {
  transpose: ['Semitones', -36, 36, 1],
  volume: ['Gain change (dB)', -72, 72, 0.1],
  setVolume: ['Volume (dB)', -60, 12, 0.1],
  reverb: ['Reverb (%)', 0, 100, 1],
  move: ['Move (bars)', -128, 128, 1],
  progression: ['Beats per chord', 0.125, 128, 0.125],
  ...Object.fromEntries(patterns.map((a) => [a, [title(a) + ' (bars)', 1, 16, 1]])),
}

function addControls(pkg) {
  const controls = []
  const commands = pkg.commands.map((cmd) => {
    const { action } = cmd
    if (!Object.hasOwn(knobs, action) || controls.length === 6) return cmd
    const field = patterns.includes(action) ? 'bars' : action === 'progression' ? 'beats' : 'value'
    const value = cmd[field] ?? 4
    const [label, min, max, step] = knobs[action]
    // Retain exact literal values that cannot sit on this slider's grid.
    const ticks = (value - min) / step
    if (Math.abs(ticks - Math.round(ticks)) > 1e-8) return cmd
    const base = action === 'setVolume' ? 'level' : action
    const index = controls.filter((c) => c.id === base || c.id.startsWith(base + '-')).length + 1
    const id = index === 1 ? base : base + '-' + index
    controls.push({ id, label: index === 1 ? label : label + ' ' + index, min, max, step, default: value })
    return { ...cmd, [field]: '$' + id }
  })
  return validateExtension({ ...pkg, controls, commands })
}

export async function buildExtension(prompt, { ask, name } = {}) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw Error(examples)
  prompt = prompt.trim()
  if (prompt.length > 1200) throw Error('Use up to 1,200 characters for the extension request.')
  const reply = ask
    ? await ask({ prompt, edit: true, context: { extension: true }, tools: { ...tools } })
    : { commands: localSteps(prompt) }
  const batch = reply && Object.hasOwn(reply, 'commands')
  if (batch && Object.keys(reply).length !== 1) throw Error('Return only music commands.')
  // Validate literal commands before interpreting them or introducing any control references.
  const pkg = validateExtension({
    schema: 1,
    id: 'draft',
    name: 'Draft',
    author: 'Local creator',
    description: 'Draft',
    version: '1.0.0',
    category: 'MIDI',
    controls: [],
    commands: batch ? reply.commands : [reply],
  })
  const { commands } = pkg
  if (commands.some((c) => !Object.hasOwn(tools, c.action)))
    throw Error('Use only actions in the builder catalog.')

  // Build shareable metadata from the steps, never the prompt or agent account.
  const titles = commands.map((c) => title(c.action))
  pkg.name = name?.trim() || titles.slice(0, 3).join(' + ') + (titles.length > 3 ? ' + more' : '')
  const slug = pkg.name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, 48)
    .replace(/-$/, '')
  pkg.id = slug || 'my-' + commands[0].action.toLowerCase()
  pkg.category = category(commands[0].action)
  const details = commands.map(describe).join(' → ')
  pkg.description = details.length <= 200 ? details : titles.join(' → ')
  return addControls(pkg)
}
