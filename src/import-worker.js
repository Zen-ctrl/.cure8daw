import { parentPort, workerData } from 'node:worker_threads'
import { importProject } from './imports/index.js'
try {
  parentPort.postMessage({ data: await importProject(...workerData) })
} catch (e) {
  parentPort.postMessage({ error: e.message })
}
