import * as THREE from 'three';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function tex(c, repeat = [1, 1]) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}

export function woodFloor() {
  const [c, g] = canvas(512, 512);
  const planks = 6;
  for (let i = 0; i < planks; i++) {
    const h = 512 / planks;
    const base = 30 + Math.random() * 8;
    g.fillStyle = `hsl(${base}, 45%, ${58 + Math.random() * 8}%)`;
    g.fillRect(0, i * h, 512, h);
    for (let k = 0; k < 40; k++) {
      g.strokeStyle = `hsla(${base}, 40%, ${40 + Math.random() * 20}%, 0.18)`;
      g.lineWidth = 1 + Math.random() * 2;
      g.beginPath();
      const y = i * h + Math.random() * h;
      g.moveTo(0, y);
      g.bezierCurveTo(170, y + Math.random() * 6 - 3, 340, y + Math.random() * 6 - 3, 512, y);
      g.stroke();
    }
    g.fillStyle = 'rgba(60,35,20,0.5)';
    g.fillRect(0, i * h, 512, 2);
    const off = (i % 2) * 256 + Math.random() * 100;
    g.fillRect(off % 512, i * h, 2, h);
  }
  return tex(c, [3, 3]);
}

export function wallpaper(color = '#cfe6f3', star = '#ffffff') {
  const [c, g] = canvas(256, 256);
  g.fillStyle = color; g.fillRect(0, 0, 256, 256);
  const drawStar = (x, y, r) => {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const rr = i % 2 ? r * 0.45 : r;
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath(); g.fill();
  };
  g.fillStyle = star;
  g.globalAlpha = 0.55;
  drawStar(64, 64, 14); drawStar(192, 192, 14);
  g.globalAlpha = 0.35;
  g.beginPath(); g.arc(192, 70, 7, 0, 7); g.fill();
  g.beginPath(); g.arc(64, 190, 7, 0, 7); g.fill();
  return tex(c, [6, 3]);
}

export function playmat() {
  const [c, g] = canvas(1024, 1024);
  const cols = ['#ff7b7b', '#ffc65c', '#7fd88f', '#6cb8ff', '#c49bff', '#ff9fd2'];
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890';
  const n = 6, s = 1024 / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    g.fillStyle = cols[(x + y * 2) % cols.length];
    g.fillRect(x * s, y * s, s, s);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.font = `bold ${s * 0.62}px ui-rounded, Arial Rounded MT Bold, Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(letters[(y * n + x) % letters.length], x * s + s / 2, y * s + s / 2 + 6);
    g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 4;
    g.strokeRect(x * s, y * s, s, s);
  }
  return tex(c);
}

export function letterBlock(letter, color) {
  const [c, g] = canvas(128, 128);
  g.fillStyle = color; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 8; g.strokeRect(8, 8, 112, 112);
  g.fillStyle = '#fff';
  g.font = 'bold 80px ui-rounded, Arial Rounded MT Bold, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(letter, 64, 70);
  const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function fabric(color, stripe) {
  const [c, g] = canvas(256, 256);
  g.fillStyle = color; g.fillRect(0, 0, 256, 256);
  if (stripe) {
    g.fillStyle = stripe;
    for (let i = 0; i < 8; i++) g.fillRect(i * 32, 0, 12, 256);
  }
  for (let i = 0; i < 3000; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},0.04)`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  return tex(c, [2, 2]);
}

export function bookSpines() {
  const [c, g] = canvas(512, 128);
  let x = 0;
  while (x < 512) {
    const w = 18 + Math.random() * 26;
    g.fillStyle = `hsl(${Math.random() * 360}, 55%, ${45 + Math.random() * 20}%)`;
    const h = 90 + Math.random() * 38;
    g.fillRect(x, 128 - h, w - 2, h);
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(x + 3, 128 - h + 10, w - 8, 3);
    x += w;
  }
  const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function clockFace() {
  const [c, g] = canvas(256, 256);
  return { canvas: c, ctx: g, texture: (() => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })() };
}
