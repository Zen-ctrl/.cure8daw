import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo, scales } from '../src/music.js'
import { shortcut, projectSampleSearch, browserItemRequest } from '../src/shortcuts.js'
import { stage } from '../src/control.js'

const p = demo()
const s = { p, t: 0, c: 0, n: -1, arm: -1 }
function expect(prompt, command) {
  const actual = shortcut(prompt, p)
  assert.deepEqual(actual, command, prompt)
  if (actual) assert.equal(stage(s, actual, 0).requiresReview, false, prompt)
}

test('explicit browser shortcuts retain search text and URL case and always require local review', () => {
  for (const [text, fields] of [
    ['please open the web browser.', { op: 'show' }],
    ['close browser tab', { op: 'hide' }],
    ['show browser', { op: 'show' }],
    ['browser back', { op: 'back' }],
    ['browser forward', { op: 'forward' }],
    ['reload the page', { op: 'reload' }],
    ['browser stop', { op: 'stop' }],
    ['scroll the page up 2 pages', { op: 'scroll', pages: -2 }],
    ['browser scroll down', { op: 'scroll', pages: 1 }],
    ['open link #20', { op: 'follow', index: 20 }],
    ['follow link 3', { op: 'follow', index: 3 }],
    ['download link 2', { op: 'download', index: 2 }],
    ['import download 100', { op: 'import', index: 100 }],
    ['Google Rhodes & Wurlitzer loops', { op: 'search', query: 'Rhodes & Wurlitzer loops' }],
    ['Please Google search for D♭ loops!', { op: 'search', query: 'D♭ loops' }],
    ['search the web for Rhodes chords', { op: 'search', query: 'Rhodes chords' }],
    ['browser search for dry drums', { op: 'search', query: 'dry drums' }],
    ['search Google for VST3 pads', { op: 'search', query: 'VST3 pads' }],
    ['open Google', { op: 'navigate', url: 'https://www.google.com/' }],
    [
      'go to https://example.com/Clip?ID=M&Key=X#A',
      { op: 'navigate', url: 'https://example.com/Clip?ID=M&Key=X#A' },
    ],
  ]) {
    const cmd = shortcut(text, p)
    assert.deepEqual(cmd, { action: 'browser', ...fields }, text)
    assert.equal(stage(s, cmd, 0).requiresReview, true, text)
  }
  for (const text of [
    'Google bass then open link 2',
    'search the web for sounds and import download 1',
    'open link 0',
    'open link 21',
    'import download 101',
    'download link 21',
    'open the browser and play',
    'Google search',
    'browser scroll down 6 pages',
    'open browser\nplay',
    'Google loops; play',
    'search tracks',
    'scroll up',
  ])
    expect(text, null)
  assert.throws(() => stage(s, shortcut('open https://localhost/', p), 0))
})
test('project sample matching avoids taking over playback, local searches and explicit music settings', () => {
  for (const request of [
    'Find a free loop on Freesound matching the project BPM and key',
    'Find a free audio loop that matches the BPM and key of this project',
    'Could you please look for a free guitar sample that fits my session?',
    'Search Google for royalty-free loops that match this song',
  ])
    assert.equal(projectSampleSearch(request), true, request)
  for (const request of [
    'Loop the project',
    'Set this song to 108 BPM and F minor',
    'Find a free loop in my project',
    'Find loops on disk matching the current song',
    'Find a free sample matching the project and import download 1',
    'Find a free loop for the project at 120 BPM',
    'Find a free loop matching F♯ major',
    'Google piano sheet music',
    'Open link 1',
    'Find a free loop matching the project\nand play',
  ])
    assert.equal(projectSampleSearch(request), false, request)
  assert.deepEqual(shortcut('Find a free loop at 120 BPM on Freesound', p), {
    action: 'browser',
    op: 'search',
    query: 'a free loop at 120 BPM',
    provider: 'freesound',
  })
  assert.deepEqual(shortcut('Find a free sample in D major at 90 BPM', p), {
    action: 'browser',
    op: 'search',
    query: 'a free sample in D major at 90 BPM',
  })
  assert.deepEqual(browserItemRequest('Please download link #12.'), {
    action: 'browser',
    op: 'download',
    index: 12,
  })
  for (const request of [
    'Download link 0',
    'Import link 1',
    'Open download 2',
    'Download link\n4',
    'Open result 21',
    'Import download 101',
  ])
    assert.equal(browserItemRequest(request), null)
})
test('short playback phrases, absolute bars and explicit switch states', () => {
  for (const [prompt, op] of [
    ['Play!', 'play'],
    [' Please  resume playback. ', 'play'],
    ['pause', 'pause'],
    ['stop playback', 'stop'],
    ['rewind', 'home'],
    ['go to the beginning', 'home'],
  ])
    expect(prompt, { action: 'transport', op })
  for (const [prompt, beat] of [
    ['seek to bar 1', 0],
    ['jump to measure 5', 16],
    ['go to bar 3 beat 4', 11],
    ['move the playhead to bar 24', 92],
  ])
    expect(prompt, { action: 'transport', op: 'seek', beat })
  for (const [prompt, op, enabled] of [
    ['turn off the loop', 'loop', false],
    ['enable looping', 'loop', true],
    ['loop on', 'loop', true],
    ['turn the metronome on', 'metronome', true],
    ['disable the click track', 'metronome', false],
  ])
    expect(prompt, { action: 'transport', op, enabled })
})
test('open views, score parts and theory without changing playback instruments', () => {
  for (const [prompt, tab] of [
    ['show me the mixer', 'Mix'],
    ['open the devices', 'Device'],
    ['piano roll', 'Clip'],
    ['switch to stacked view', 'Stacked'],
  ])
    expect(prompt, { action: 'view', tab })
  expect('open the score', { action: 'score' })
  for (const [prompt, part] of [
    ['open piano sheet music', 'piano'],
    ['show guitar tabs', 'guitar'],
    ['bass guitar tablature', 'bassTab'],
    ['drum notation', 'kit'],
    ['show the score for alto sax', 'altoSax'],
    ['tenor saxophone sheet', 'tenorSax'],
    ['baritone sax score', 'bariSax'],
    ['soprano sax notation', 'sopranoSax'],
    ['open treble clef', 'treble'],
    ['switch to bass clef', 'bass'],
    ['show viola score', 'viola'],
    ['score in auto', 'auto'],
  ])
    expect(prompt, { action: 'score', part })
  expect('open guitar tabs for this track', { action: 'score', scope: 'track', part: 'guitar' })
  expect('show sheet music for the clip', { action: 'score', scope: 'clip' })
  expect('show the circle of fifths', { action: 'theory' })
  expect('play the scale', { action: 'theory', op: 'scale' })
  expect('preview this chord progression', { action: 'theory', op: 'preview' })
})
test('track targets prefer an exact name, reject ambiguous aliases and use 1-based positions', () => {
  expect('select track 3', { action: 'select', track: 3 })
  expect('select the bass', { action: 'select', track: 4 })
  expect('focus on Studio Drums', { action: 'select', track: 6 })
  expect('select track #2 clip 1 note 2', { action: 'select', track: 2, clip: 1, note: 2 })
  expect('unmute track 3', { action: 'setTrack', track: 3, mute: false })
  expect('unsolo drums', { action: 'setTrack', track: 6, solo: false })
  expect('un-solo the current track', { action: 'setTrack', solo: false })
  expect('select piano', null)
  expect('unmute pad', null)
  const duplicate = demo()
  duplicate.tracks[3].name = 'Click Track'
  assert.deepEqual(shortcut('select click track', duplicate), { action: 'select', track: 4 })
  duplicate.tracks[3].name = 'Studio Drums'
  assert.equal(shortcut('select studio drums', duplicate), null)
  assert.deepEqual(shortcut('select track 6', duplicate), { action: 'select', track: 6 })
})
test('history counts and spelled key changes map to validated commands', () => {
  expect('undo', { action: 'history', op: 'undo', count: 1 })
  expect('redo the last edit', { action: 'history', op: 'redo', count: 1 })
  expect('undo 4 steps', { action: 'history', op: 'undo', count: 4 })
  expect('set the key to D harmonic minor', { action: 'setProject', root: 2, scale: 'Harmonic minor' })
  expect('change project key to E flat major', { action: 'setProject', root: 3, scale: 'Major' })
  expect('set root to F♯', { action: 'setProject', root: 6 })
  expect('set the scale to B♭ natural minor', { action: 'setProject', root: 10, scale: 'Minor' })
  for (const scale of Object.keys(scales)) expect('set scale to ' + scale, { action: 'setProject', scale })
})
test('pan positions and device controls respect units, names and ranges', () => {
  for (const [prompt, track, pan] of [
    ['pan track 2 50% left', 2, -0.5],
    ['set pan on glass lead to center', 3, 0],
    ['pan bass to hard right', 4, 1],
    ['pan drums 25% to the right', 6, 0.25],
    ['set track 1 pan to -.3', 1, -0.3],
  ])
    expect(prompt, { action: 'setTrack', track, pan })
  expect('pan hard left', { action: 'setTrack', pan: -1 })
  expect('set delay feedback to 25%', { action: 'setTrack', fx: { feedback: 0.25 } })
  expect('set filter cutoff to 12 kHz', { action: 'setTrack', fx: { cutoff: 12000 } })
  expect('set release to 0.5s on the bass', { action: 'setTrack', track: 4, fx: { release: 500 } })
  expect('set track 2 attack to 20 ms', { action: 'setTrack', track: 2, fx: { attack: 20 } })
  expect('set resonance on drums to 3.5', { action: 'setTrack', track: 6, fx: { resonance: 3.5 } })
  expect('set delay to .3', { action: 'setTrack', fx: { delay: 0.3 } })
  expect('set drive to 15 percent', { action: 'setTrack', fx: { drive: 0.15 } })
  expect('set reverb to 0.15', { action: 'setTrack', fx: { reverb: 0.15 } })
})
test('ambiguous, privileged, invalid, compound and existing exact commands fall through untouched', () => {
  for (const prompt of [
    null,
    42,
    '',
    '  ',
    'play?',
    'do not play',
    'stop recording',
    'start recording',
    'open settings',
    'scan plugins',
    'show my files',
    'remove track 1',
    'delete this clip',
    'clear notes',
    'save',
    'open project',
    'play and pause',
    'play then open mixer',
    'stop; rewind',
    'play\nstop',
    'show drums and guitar tabs',
    'show score after playing',
    'set pan to -1 and mute',
    'show my guitar tabs for track 7',
    'set key to A minor or B major',
    'select track 0',
    'focus on track 55',
    'select track 1 clip 99',
    'select track 1 clip 1 note 999',
    'undo 0',
    'redo 41',
    'go to bar 0',
    'go to bar 25',
    'go to bar 3 beat 5',
    'seek to bar -1',
    'set key to H minor',
    'change scale to C',
    'set root to major',
    'set the key to B invented',
    'pan track 2 -0.2 left',
    'pan unknown hard right',
    'set cutoff to 20 Hz',
    'set release to 5 ms',
    'set delay to 90%',
    'set feedback to 90%',
    'set drive to 5 kHz',
    'set resonance to 10%',
    'set pan for track 2 to 0.2 on track 4',
    'set delay on bass to 1 ms',
    'set reverb to 20%',
    'mute track 2',
    'solo bass',
    'turn bass down 2 dB',
    'transpose by 1 semitone',
    'tempo 120 bpm',
    'add drums',
  ])
    expect(prompt, null)
})

test('audio transcription and instrument rendering always require review', () => {
  for (const [prompt, cmd] of [
    ['Freeze the selected MIDI track', { action: 'freezeMidi', op: 'freeze' }],
    ['Unfreeze track', { action: 'freezeMidi', op: 'unfreeze' }],
    ['Convert audio to MIDI as drums', { action: 'transcribe', mode: 'drums' }],
    ['Transcribe harmony', { action: 'transcribe', mode: 'harmony' }],
  ]) {
    assert.deepEqual(shortcut(prompt, p), cmd)
    assert.equal(stage(s, cmd, 0).requiresReview, true)
  }
  assert.throws(() => stage(s, { action: 'transcribe', mode: 'other' }, 0))
  assert.throws(() => stage(s, { action: 'freezeMidi', op: 'toggle' }, 0))
})
