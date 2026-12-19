// Desktop readers are the source of truth. Adapt only their module boundaries
// during packaging. No Node built-ins, file paths or source evaluation at runtime.
import { readFile } from 'node:fs/promises'

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8')
const vendor = async (path) => {
  const source = await read('node_modules/' + path + '.js')
  return source.replace(/^\/\/# sourceMappingURL=.*$/gm, '')
}

export async function prepareImports() {
  const out = new Map()
  function emit(name, code) {
    if (/\brequire\(|\bnode:|\beval\(/.test(code)) throw Error('Unexpected module dependency in ' + name)
    out.set('browser-studio/files-' + name + '.js', code)
  }

  // saxes is a streaming, non-DOM XML reader. Keep the same pinned code and
  // entity/complexity restrictions for Ableton and LMMS as in the desktop app.
  let saxes = await vendor('saxes/saxes')
  for (const path of ['xml/1.0/ed5', 'xml/1.1/ed2', 'xmlns/1.0/ed3']) {
    const src = await vendor('xmlchars/' + path)
    const name = path.split('/').pop()
    emit(name, 'const exports = {}\n' + src + '\nexport default exports\n')
    saxes = saxes.replace(`require("xmlchars/${path}")`, 'chars_' + name)
    saxes = `import chars_${name} from './files-${name}.js'\n` + saxes
  }
  emit('saxes', 'const exports = {}\n' + saxes + '\nexport { SaxesParser }\n')
  const common = await read('src/imports/common.js')
  emit('common', common.replace("from 'saxes'", "from './files-saxes.js'"))
  for (const name of ['midi', 'ableton', 'lmms', 'flp']) {
    const source = await read('src/imports/' + name + '.js')
    const adapter = name === 'midi' ? "import { FileBytes as Buffer } from './files-bytes.js'\n" : ''
    emit(name, adapter + source.replace("from './common.js'", "from './files-common.js'"))
  }
  return out
}
