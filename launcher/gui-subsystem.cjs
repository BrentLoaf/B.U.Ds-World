// Marks an .exe as a Windows GUI program so no black console window flashes up.
const fs = require('node:fs');
const f = process.argv[2];
const b = fs.readFileSync(f);
const pe = b.readUInt32LE(0x3c);
if (b.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('not a PE file');
const opt = pe + 24;
b.writeUInt16LE(2, opt + 68); // IMAGE_SUBSYSTEM_WINDOWS_GUI
fs.writeFileSync(f, b);
console.log('GUI subsystem set on', f);
