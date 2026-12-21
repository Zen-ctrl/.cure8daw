import { validateExtension } from './sdk.js'

// Only the reviewed, data-only tools shipped with the app are eligible.
// Pin the parsed package so browser and desktop use the same allowlist.
// Neither catalog metadata nor a matching author or ID is sufficient.
const pins = {
  'answer-back': '02d17929261007e91d537e5dd0b75db3119c011bd66cb11bfaf3029f5bb6418c',
  'break-builder': 'c53b802d60313dc5863dd827b2bc21b5d6d24dc2a511b0ccc7114c732150a4b4',
  'echo-lane': 'e5760ea293a41f112028146adc08a3ea7faa083a423a3e39efd0124392eba1b5',
  'glass-steps': '44934b01a508c89412004305a08bac39f0b7759c29218b9e6dc3fe82ae05090d',
  'midnight-changes': '0f5d68a230b669fd22379a6a51f0cda8ea9f4851e3ee30eabdd0175583c9faa2',
  'pocket-reset': 'b277b3a7f7bdff989d32f9adb22f2dd54d200c71cd55b1a4cddc28e49f7129b5',
  'side-light': '715122923c6bb07d7d76c6f641bee72f67b799815d27bfbbb5af858cfaac9f17',
  'velvet-room': '291718681525d7b96cb6da5cd6b57e7d39381a9d4bf9f4aee77e64fd09ce17dc',
}
export const includedIds = Object.freeze(Object.keys(pins))

export async function includedPackages(loadLocal, hash) {
  return Promise.all(
    includedIds.map(async (id) => {
      const pkg = validateExtension(await loadLocal(id))
      if (pkg.id !== id || (await hash(JSON.stringify(pkg))) !== pins[id])
        throw Error('Included tool differs from this version of CURE8. Reinstall the app to restore it.')
      return pkg
    }),
  )
}

// Never update a package or change its enabled state during migration or
// restore. At capacity, keep the user's entire library and offer restore later.
export function addMissing(rows, packages, digest) {
  const present = new Set(rows.map(({ pkg }) => pkg.id))
  const missing = packages.filter((pkg) => !present.has(pkg.id)).slice(0, Math.max(0, 128 - rows.length))
  return rows.concat(missing.map((pkg) => ({ pkg, enabled: true, digest: digest(pkg) })))
}
