import { askAI, stopAI } from '../src/assistant.js'
import path from 'node:path'
try {
  for (const [prompt, edit] of [
    ['Add four bars of drums', true],
    ['What chords work in F minor?', false],
    ['Compose a wistful 4 bar melody', true],
  ]) {
    console.log(
      prompt,
      await askAI(
        path.resolve('runtime'),
        { mode: 'bundled' },
        { prompt, context: { key: 'F minor', tracks: ['1 Piano', '2 Bass'] }, edit },
      ),
    )
  }
} finally {
  stopAI()
}
