// Worker thread: builds synapses for a range of neurons.
import { parentPort, workerData } from 'node:worker_threads';
import { buildTables, wireRange } from './wiring.mjs';
const { plan, K, seed } = workerData;
const tables = buildTables(plan, K);
parentPort.on('message', ({ first, count, id }) => {
  const out = new Uint32Array(count * K * 2);
  wireRange(plan, tables, K, seed, first, count, out);
  parentPort.postMessage({ id, first, count, out }, [out.buffer]);
});
