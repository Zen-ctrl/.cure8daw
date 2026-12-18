import { workerData, parentPort } from 'node:worker_threads'
import { matchPitch } from './pitch.js'
try {
  const report = matchPitch(workerData)
  parentPort.postMessage(report, [report.bytes.buffer])
} catch (e) {
  parentPort.postMessage({ error: e.message })
}
