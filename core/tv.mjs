// YouTube (and other sites) for the TV: yt-dlp fetches the video to a local file,
// so the TV can play it as a normal video that B.U.D can see and hear.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

const isWin = process.platform === 'win32';
const YTDLP_URL = isWin ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
  : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';

export function createTv(dataDir, send) {
  const tools = path.join(dataDir, 'tools'), cache = path.join(dataDir, 'tv');
  fs.mkdirSync(tools, { recursive: true }); fs.mkdirSync(cache, { recursive: true });
  const bin = path.join(tools, isWin ? 'yt-dlp.exe' : 'yt-dlp');
  let busy = null;

  async function ensureTool() {
    if (fs.existsSync(bin)) return;
    send({ t: 'tvStatus', text: 'Getting the video tool (first time only)…' });
    const r = await fetch(YTDLP_URL, { redirect: 'follow' });
    if (!r.ok) throw new Error('could not download yt-dlp');
    fs.writeFileSync(bin + '.part', Buffer.from(await r.arrayBuffer()));
    fs.renameSync(bin + '.part', bin);
    if (!isWin) fs.chmodSync(bin, 0o755);
  }

  // keep the cache small: newest 5 videos
  function tidy() {
    const files = fs.readdirSync(cache).filter(f => f.endsWith('.mp4')).map(f => ({ f, t: fs.statSync(path.join(cache, f)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const x of files.slice(5)) fs.rmSync(path.join(cache, x.f), { force: true });
  }

  async function play(url) {
    if (!/^https?:\/\//i.test(url)) return send({ t: 'tvStatus', error: true, text: 'That doesn\'t look like a link.' });
    if (busy) busy.kill();
    const id = crypto.createHash('sha1').update(url).digest('hex').slice(0, 12);
    const file = path.join(cache, `${id}.mp4`);
    if (fs.existsSync(file)) { fs.utimesSync(file, new Date(), new Date()); return send({ t: 'tvPlay', src: `/tv/${id}.mp4` }); }
    try { await ensureTool(); } catch (e) { return send({ t: 'tvStatus', error: true, text: e.message }); }
    send({ t: 'tvStatus', text: 'Loading video… 0%' });
    // single-file mp4 so no extra tools are needed; up to 720p
    const args = ['-f', 'best[ext=mp4][height<=720]/best[ext=mp4]/best', '--no-playlist', '--newline', '-o', file, url];
    const p = spawn(bin, args, { windowsHide: true });
    busy = p;
    let err = '';
    p.stdout.on('data', (d) => { const m = String(d).match(/(\d+(?:\.\d+)?)%/); if (m) send({ t: 'tvStatus', text: `Loading video… ${Math.round(+m[1])}%` }); });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => {
      if (busy === p) busy = null;
      if (code === 0 && fs.existsSync(file)) { tidy(); send({ t: 'tvPlay', src: `/tv/${id}.mp4` }); }
      else if (code !== null) send({ t: 'tvStatus', error: true, text: `Couldn't load that video. ${(err.split('\n').find(l => l.includes('ERROR')) || '').replace('ERROR:', '').trim().slice(0, 140)}` });
    });
  }
  return { play, cacheDir: cache };
}
