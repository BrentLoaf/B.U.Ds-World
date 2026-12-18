// Builds the release files into out/:
//   out/BUD/            the folder people unzip (BUD.exe and runtime/node.exe are added by the Windows build)
//   out/bud-app.tar.gz  the update package the app downloads (world, brain, core, node_modules, version.json)
// Usage: node scripts/package.mjs <tag>
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const tag = process.argv[2] || JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8')).tag;
const out = path.join(root, 'out'), app = path.join(out, 'BUD', 'app');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(app, { recursive: true });

execSync('npx vite build', { cwd: path.join(root, 'world'), stdio: 'inherit' });

const copy = (from, to, filter = () => true) => fs.cpSync(path.join(root, from), path.join(app, to), { recursive: true, filter: (src) => filter(src) });
copy('core', 'core');
copy('brain', 'brain');
copy('world/dist', 'world/dist');
fs.writeFileSync(path.join(app, 'version.json'), JSON.stringify({ tag, builtAt: new Date().toISOString() }, null, 2));
fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'bud-app', private: true, type: 'module' }));
// runtime packages only; for webgpu keep just the Windows parts
copy('node_modules/ws', 'node_modules/ws');
copy('node_modules/webgpu', 'node_modules/webgpu', (src) => !/(darwin|linux)[^/\\]*\.dawn\.node$/.test(src) && !/[/\\](build|test|third_party)([/\\]|$)/.test(src.slice(src.indexOf('webgpu'))));

// tar.gz (ustar) of the app folder
function tarDir(dir) {
  const blocks = [];
  const walk = (d, rel) => {
    for (const f of fs.readdirSync(d).sort()) {
      const p = path.join(d, f), r = rel ? `${rel}/${f}` : f, st = fs.statSync(p);
      const h = Buffer.alloc(512);
      let name = r, prefix = '';
      if (Buffer.byteLength(name) > 99) { const i = r.lastIndexOf('/', 154); prefix = r.slice(0, i); name = r.slice(i + 1); }
      h.write(name + (st.isDirectory() ? '/' : ''), 0, 100);
      h.write((st.isDirectory() ? '0000755' : '0000644') + '\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
      h.write((st.isDirectory() ? 0 : st.size).toString(8).padStart(11, '0') + '\0', 124);
      h.write(Math.floor(st.mtimeMs / 1000).toString(8).padStart(11, '0') + '\0', 136);
      h.write('        ', 148); h.write(st.isDirectory() ? '5' : '0', 156);
      h.write('ustar\0', 257); h.write('00', 263); h.write(prefix, 345, 155);
      let sum = 0; for (const b of h) sum += b; h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
      blocks.push(h);
      if (st.isDirectory()) walk(p, r);
      else { const data = fs.readFileSync(p); blocks.push(data); const pad = (512 - (data.length % 512)) % 512; if (pad) blocks.push(Buffer.alloc(pad)); }
    }
  };
  walk(dir, '');
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}
fs.writeFileSync(path.join(out, 'bud-app.tar.gz'), zlib.gzipSync(tarDir(app), { level: 9 }));
fs.copyFileSync(path.join(root, 'launcher', 'README.txt'), path.join(out, 'BUD', 'README.txt'));
console.log(`Packaged ${tag}: ${(fs.statSync(path.join(out, 'bud-app.tar.gz')).size / 1e6).toFixed(1)} MB update package`);
