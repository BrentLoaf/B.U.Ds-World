// One backup, never more. The new backup is written to a temporary file next to it,
// checked, and only then swapped in, so a crash while saving can never leave you
// without a good copy.
import fs from 'node:fs';
import path from 'node:path';

const MAGIC = 'BUDBRAIN1\n';
const SLICE = 64 * 1024 * 1024;

export function backupPath(dataDir) { return path.join(dataDir, 'brain.bud'); }

export function readHeader(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(14);
    fs.readSync(fd, head, 0, 14, 0);
    if (head.toString('latin1', 0, 10) !== MAGIC) throw new Error('not a B.U.D brain file');
    const len = head.readUInt32LE(10);
    const j = Buffer.alloc(len);
    fs.readSync(fd, j, 0, len, 14);
    const header = JSON.parse(j.toString('utf8'));
    header.dataOffset = 14 + len;
    return header;
  } finally { fs.closeSync(fd); }
}

async function readGpu(device, buf, offset, size) {
  const S = globalThis.GPUBufferUsage;
  const rb = device.createBuffer({ size, usage: S.MAP_READ | S.COPY_DST });
  const enc = device.createCommandEncoder();
  enc.copyBufferToBuffer(buf, offset, rb, 0, size);
  device.queue.submit([enc.finish()]);
  await rb.mapAsync(globalThis.GPUMapMode.READ);
  const out = Buffer.from(rb.getMappedRange().slice(0));
  rb.unmap(); rb.destroy();
  return out;
}

// Streams GPU memory to disk in slices while B.U.D keeps running.
export async function writeBackup(dataDir, store, meta, onProgress) {
  const file = backupPath(dataDir), tmp = file + '.saving';
  const { device } = store;
  const parts = [{ name: 'state', buf: store.state, size: store.plan.N * 16 }, ...store.chunks.map((c, i) => ({ name: `syn${i}`, buf: c.buf, size: c.count * store.K * 8 }))];
  const header = { ...meta, plan: { ...meta.plan, start: Array.from(meta.plan.start) }, savedAt: new Date().toISOString(), parts: parts.map(p => ({ name: p.name, size: p.size })) };
  const hj = Buffer.from(JSON.stringify(header), 'utf8');
  const head = Buffer.alloc(14); head.write(MAGIC, 0, 'latin1'); head.writeUInt32LE(hj.length, 10);
  const fd = fs.openSync(tmp, 'w');
  let written = 0;
  const total = parts.reduce((a, p) => a + p.size, 0);
  try {
    fs.writeSync(fd, head); fs.writeSync(fd, hj);
    for (const p of parts) {
      for (let o = 0; o < p.size; o += SLICE) {
        const n = Math.min(SLICE, p.size - o);
        const data = await readGpu(device, p.buf, o, n);
        fs.writeSync(fd, data);
        written += n; onProgress?.(written / total);
        await new Promise(r => setImmediate(r)); // let the brain keep stepping
      }
    }
    fs.fsyncSync(fd);
  } catch (e) {
    fs.closeSync(fd); try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
  fs.closeSync(fd);
  const st = fs.statSync(tmp);
  if (st.size !== 14 + hj.length + total) { fs.unlinkSync(tmp); throw new Error('backup size mismatch'); }
  fs.renameSync(tmp, file); // atomic swap: still exactly one backup
  return { file, bytes: st.size };
}

export async function loadBackup(file, header, store, onProgress) {
  const { device } = store;
  const fd = fs.openSync(file, 'r');
  let pos = header.dataOffset, done = 0;
  const total = header.parts.reduce((a, p) => a + p.size, 0);
  const target = (name) => name === 'state' ? store.state : store.chunks[+name.slice(3)].buf;
  try {
    for (const p of header.parts) {
      const buf = target(p.name);
      for (let o = 0; o < p.size; o += SLICE) {
        const n = Math.min(SLICE, p.size - o), data = Buffer.alloc(n);
        fs.readSync(fd, data, 0, n, pos); pos += n;
        device.queue.writeBuffer(buf, o, data);
        done += n; onProgress?.(done / total);
        if ((done / SLICE) % 8 === 0) await device.queue.onSubmittedWorkDone();
      }
    }
    await device.queue.onSubmittedWorkDone();
  } finally { fs.closeSync(fd); }
}

// Remove any half-written backup left by a crash (never touches the real one).
export function cleanPartial(dataDir) { try { fs.unlinkSync(backupPath(dataDir) + '.saving'); } catch {} }
