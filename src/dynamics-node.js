import { compressorDefaults, limiterDefaults } from './dynamics.js'

const loaded = new WeakSet()
const pending = new WeakMap()
export const needsDynamics = (p) => p.limiter || p.tracks.some((t) => t.fx?.compressor)
export const dynamicsReady = (ctx) => loaded.has(ctx)

export async function prepareDynamics(ctx) {
  if (loaded.has(ctx)) return
  if (!ctx.audioWorklet)
    throw Error('Dynamics requires AudioWorklet support. Open CURE8 in a secure context.')
  if (!pending.has(ctx)) {
    const load = ctx.loadDynamics
      ? ctx.loadDynamics()
      : ctx.audioWorklet.addModule(new URL('./dynamics-processor.js', import.meta.url))
    pending.set(
      ctx,
      load.then(() => loaded.add(ctx)).finally(() => pending.delete(ctx)),
    )
  }
  await pending.get(ctx)
}

function params(settings, master) {
  if (master) {
    const { ceiling, limiterRelease } = { ...limiterDefaults, ...settings }
    return { limiter: 1, threshold: ceiling, release: limiterRelease }
  }
  const f = { ...compressorDefaults, ...settings }
  return {
    threshold: f.threshold,
    ratio: f.ratio,
    attack: f.compAttack,
    release: f.compRelease,
    makeup: f.makeup,
    mix: f.compMix,
    external: f.sidechain ? 1 : 0,
  }
}

export function makeProcessor(ctx, settings, master = false) {
  const Node = ctx.workletNode || globalThis.AudioWorkletNode
  return new Node(ctx, 'cure8-dynamics', {
    numberOfInputs: master ? 1 : 2,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    parameterData: params(settings, master),
  })
}

export function previewProcessor(node, settings, master = false) {
  if (!node) return
  for (const [key, value] of Object.entries(params(settings, master))) {
    const param = node.parameters.get(key)
    if (param.value !== value) param.value = value
  }
}

export function disposeProcessor(node) {
  if (!node) return
  node.port.postMessage('stop')
  node.port.close()
  node.disconnect()
}
