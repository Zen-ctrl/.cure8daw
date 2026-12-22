import { packProject, unpackProject, importExternal } from './files-codec.js'

self.onmessage = async ({ data }) => {
  try {
    if (data.op === 'midi') {
      const { exportMidi } = await import('./files-midi.js')
      const bytes = exportMidi(data.project)
      self.postMessage({ result: bytes }, [bytes.buffer])
    } else if (data.op === 'organize' || data.op === 'audio-batch') {
      const { organizedZip } = await import('./library-zip.js')
      self.postMessage({ result: await organizedZip(data.files, data.op === 'audio-batch') })
    } else if (data.op === 'pack') {
      self.postMessage({ result: await packProject(data.project, data.bank) })
    } else if (data.op === 'open') {
      const result =
        data.suffix === 'cure8'
          ? await unpackProject(data.file)
          : await importExternal(data.file, data.suffix)
      self.postMessage({ result })
    } else throw Error('Unknown file operation.')
  } catch (e) {
    self.postMessage({ error: String(e.message || 'Could not read this file.').slice(0, 360) })
  }
}
