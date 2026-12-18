import { tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'

// Legacy packager helpers use glob 7. Keep ignore patterns reliable even if
// a build path is a symlink. Check directories only, never user projects.
export function checkPackPaths(paths = [process.cwd(), tmpdir()]) {
  for (const path of paths) {
    if (/[{}]/.test(path) || /[{}]/.test(realpathSync(path)))
      throw Error('Choose build and temporary directories without braces before packaging CURE8.')
  }
}
