import { audioExporter, numbered } from '../src/audio-exports.js'

// Chromium and Firefox both use a single download per batch, with no host,
// downloads or directory permissions. The file worker calculates CRCs.
export function browserAudioExporter({ download, run }) {
  return audioExporter({
    single: ({ leaf, format, bytes, mime }) => download(leaf, format, bytes, mime),
    begin() {
      const files = []
      const names = new Set()
      let size = 0
      return {
        kind: 'zip',
        add({ leaf, bytes, mime }) {
          if (size + bytes.byteLength > 256 * 1024 ** 2)
            throw Error('The converted files exceed 256 MiB. Try a smaller batch.')
          let name = leaf
          for (let i = 2; names.has(name.toUpperCase().normalize('NFC')); i++) name = numbered(leaf, i)
          files.push(new File([bytes], name, { type: mime }))
          names.add(name.toUpperCase().normalize('NFC'))
          size += bytes.byteLength
          return name
        },
        async finish() {
          const zip = await run({ op: 'audio-batch', files })
          return download('CURE8 Converted', 'zip', zip, 'application/zip')
        },
      }
    },
  })
}
