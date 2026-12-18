// Updates from GitHub releases. Nothing installs without the user clicking Install.
// A release carries one asset, bud-app.tar.gz, with world/, brain/, core/ and version.json.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

export const REPO = process.env.BUD_REPO || 'BrentLoaf/B.U.Ds-World';

function token(dataDir) {
  try { return fs.readFileSync(path.join(dataDir, 'github-token.txt'), 'utf8').trim(); } catch { return ''; }
}
function headers(dataDir, accept = 'application/vnd.github+json') {
  const h = { 'User-Agent': 'BUD-updater', Accept: accept };
  const t = token(dataDir); if (t) h.Authorization = `Bearer ${t}`;
  return h;
}

export async function latestRelease(dataDir) {
  const API = process.env.BUD_GITHUB_API || 'https://api.github.com';
  const r = await fetch(`${API}/repos/${REPO}/releases/latest`, { headers: headers(dataDir) });
  if (r.status === 404) return { error: token(dataDir) ? 'No releases yet' : 'Repository is private: add a read-only key (see the guide)' };
  if (!r.ok) return { error: `GitHub said ${r.status}` };
  const j = await r.json();
  const asset = j.assets?.find(a => a.name === 'bud-app.tar.gz');
  return { tag: j.tag_name, name: j.name || j.tag_name, notes: j.body || '', asset };
}

// minimal tar reader (ustar)
function untar(buf, dest) {
  let o = 0;
  while (o + 512 <= buf.length) {
    const h = buf.subarray(o, o + 512);
    if (h.every(b => b === 0)) break;
    const str = (a, b) => h.subarray(a, b).toString('utf8').replace(/\0.*$/s, '');
    let name = str(0, 100); const prefix = str(345, 500);
    if (prefix) name = prefix + '/' + name;
    const size = parseInt(str(124, 136).trim() || '0', 8), type = String.fromCharCode(h[156] || 48);
    o += 512;
    const safe = path.normalize(name).replace(/^(\.\.[/\\])+/, '');
    const out = path.join(dest, safe);
    if (!out.startsWith(dest)) throw new Error('bad path in update');
    if (type === '5') fs.mkdirSync(out, { recursive: true });
    else if (type === '0' || type === '\0') { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, buf.subarray(o, o + size)); }
    o += Math.ceil(size / 512) * 512;
  }
}

function hashDir(dir) {
  const h = crypto.createHash('sha256');
  const walk = (d) => { if (!fs.existsSync(d)) return; for (const f of fs.readdirSync(d).sort()) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else { h.update(path.relative(dir, p)); h.update(fs.readFileSync(p)); } } };
  walk(dir);
  return h.digest('hex');
}
export function partHashes(appDir) {
  return { world: hashDir(path.join(appDir, 'world', 'dist')), brain: hashDir(path.join(appDir, 'brain')), core: hashDir(path.join(appDir, 'core')) + hashDir(path.join(appDir, 'node_modules')) };
}

// Downloads and unpacks a release into dataDir/versions/<tag>. Returns the new app dir.
export async function download(dataDir, rel, onProgress) {
  const dest = path.join(dataDir, 'versions', rel.tag.replace(/[^\w.-]/g, '_'));
  if (fs.existsSync(path.join(dest, 'version.json'))) return dest;
  const r = await fetch(rel.asset.url, { headers: headers(dataDir, 'application/octet-stream'), redirect: 'follow' });
  if (!r.ok) throw new Error(`download failed (${r.status})`);
  const total = +r.headers.get('content-length') || rel.asset.size || 0;
  const chunks = []; let got = 0;
  for await (const c of r.body) { chunks.push(c); got += c.length; onProgress?.(total ? got / total : 0); }
  const tmp = dest + '.part';
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  untar(zlib.gunzipSync(Buffer.concat(chunks)), tmp);
  if (!fs.existsSync(path.join(tmp, 'version.json'))) throw new Error('update is missing version.json');
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(tmp, dest);
  return dest;
}

// keep only the running version and the new one
export function tidyVersions(dataDir, keep) {
  const vdir = path.join(dataDir, 'versions');
  if (!fs.existsSync(vdir)) return;
  for (const d of fs.readdirSync(vdir)) {
    const p = path.join(vdir, d);
    if (!keep.some(k => path.resolve(k) === path.resolve(p))) fs.rmSync(p, { recursive: true, force: true });
  }
}
