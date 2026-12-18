import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import * as T from './textures.js';

export const ROOM = { minX: -3, maxX: 3, minZ: -2.5, maxZ: 2.5, h: 2.8 };

export function buildRoom(scene, world) {
  const toys = [];
  const interactables = []; // { object3d, kind, name, data }
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });

  const mats = {
    ground: new CANNON.Material('ground'),
    toy: new CANNON.Material('toy'),
    bouncy: new CANNON.Material('bouncy'),
    soft: new CANNON.Material('soft'),
    player: new CANNON.Material('player'),
  };
  // your body glides: the walking code controls your speed, so the floor must not grip you
  for (const m of ['ground', 'toy', 'bouncy', 'soft']) world.addContactMaterial(new CANNON.ContactMaterial(mats.player, mats[m], { friction: 0, restitution: 0 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mats.ground, mats.toy, { friction: 0.5, restitution: 0.2 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mats.ground, mats.bouncy, { friction: 0.4, restitution: 0.75 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mats.toy, mats.bouncy, { friction: 0.3, restitution: 0.6 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mats.ground, mats.soft, { friction: 0.9, restitution: 0.05 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mats.toy, mats.toy, { friction: 0.6, restitution: 0.15 }));

  function staticBox(w, h, d, x, y, z, material, opts = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = opts.cast ?? true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    if (opts.physics !== false) {
      const body = new CANNON.Body({ mass: 0, material: mats.ground });
      body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)));
      body.position.set(x, y, z);
      world.addBody(body);
    }
    return mesh;
  }

  // ---------- shell ----------
  const W = ROOM.maxX - ROOM.minX, D = ROOM.maxZ - ROOM.minZ, H = ROOM.h;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), std(0xffffff, { map: T.woodFloor(), roughness: 0.55 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const fb = new CANNON.Body({ mass: 0, material: mats.ground });
  fb.addShape(new CANNON.Plane()); fb.quaternion.setFromEuler(-Math.PI / 2, 0, 0); world.addBody(fb);

  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), std(0xf7f4ee));
  ceil.rotation.x = Math.PI / 2; ceil.position.y = H; scene.add(ceil);
  const cb = new CANNON.Body({ mass: 0, material: mats.ground });
  cb.addShape(new CANNON.Plane()); cb.quaternion.setFromEuler(Math.PI / 2, 0, 0); cb.position.y = H; world.addBody(cb);

  const wallMat = std(0xffffff, { map: T.wallpaper('#cfe6f3', '#ffffff') });
  const wallMat2 = std(0xffffff, { map: T.wallpaper('#fde7c8', '#fff7e8') });
  const walls = [
    { pos: [0, H / 2, ROOM.minZ], rot: 0, w: W, m: wallMat },
    { pos: [0, H / 2, ROOM.maxZ], rot: Math.PI, w: W, m: wallMat },
    { pos: [ROOM.minX, H / 2, 0], rot: Math.PI / 2, w: D, m: wallMat2 },
    { pos: [ROOM.maxX, H / 2, 0], rot: -Math.PI / 2, w: D, m: wallMat2 },
  ];
  for (const w of walls) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w.w, H), w.m);
    m.position.set(...w.pos); m.rotation.y = w.rot; m.receiveShadow = true; scene.add(m);
    const b = new CANNON.Body({ mass: 0, material: mats.ground });
    b.addShape(new CANNON.Plane());
    b.quaternion.setFromEuler(0, w.rot, 0);
    b.position.set(...w.pos);
    world.addBody(b);
    // baseboard
    const bb = new THREE.Mesh(new THREE.BoxGeometry(w.w, 0.1, 0.02), std(0xffffff));
    bb.position.set(w.pos[0], 0.05, w.pos[2]); bb.rotation.y = w.rot;
    bb.translateZ(0.01); scene.add(bb);
  }

  // ---------- window (east wall) ----------
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.1), new THREE.MeshBasicMaterial({ color: 0x9fd4ff }));
  sky.position.set(ROOM.maxX - 0.005, 1.6, -0.6); sky.rotation.y = -Math.PI / 2; scene.add(sky);
  const frameMat = std(0xffffff, { roughness: 0.5 });
  const fx = ROOM.maxX - 0.03;
  staticBox(0.06, 1.22, 0.06, fx, 1.6, -0.6 - 0.68, frameMat, { physics: false });
  staticBox(0.06, 1.22, 0.06, fx, 1.6, -0.6 + 0.68, frameMat, { physics: false });
  staticBox(0.06, 0.06, 1.42, fx, 1.6 + 0.58, -0.6, frameMat, { physics: false });
  staticBox(0.14, 0.05, 1.5, fx - 0.04, 1.6 - 0.58, -0.6, frameMat, { physics: false });
  staticBox(0.03, 1.1, 0.03, fx, 1.6, -0.6, frameMat, { physics: false });
  staticBox(0.03, 0.03, 1.3, fx, 1.6, -0.6, frameMat, { physics: false });
  const curtainMat = std(0xffffff, { map: T.fabric('#ffd7a8', '#ffc48a') });
  staticBox(0.05, 1.7, 0.35, fx - 0.06, 1.75, -0.6 - 0.9, curtainMat, { physics: false });
  staticBox(0.05, 1.7, 0.35, fx - 0.06, 1.75, -0.6 + 0.9, curtainMat, { physics: false });
  // moon & sun disc behind window
  const celestial = new THREE.Mesh(new THREE.CircleGeometry(0.09, 24), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  celestial.position.set(ROOM.maxX - 0.004, 1.9, -0.3); celestial.rotation.y = -Math.PI / 2; scene.add(celestial);

  // ---------- door + light switch (south wall) ----------
  staticBox(0.9, 2.05, 0.05, -2.0, 1.025, ROOM.maxZ - 0.025, std(0xf3e6d3, { roughness: 0.6 }), { physics: false });
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), std(0xd4b25a, { metalness: 0.7, roughness: 0.3 }));
  knob.position.set(-1.65, 1.0, ROOM.maxZ - 0.07); scene.add(knob);
  const switchPlate = staticBox(0.09, 0.13, 0.02, -1.3, 1.25, ROOM.maxZ - 0.01, std(0xffffff), { physics: false, cast: false });
  const switchToggle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.02), std(0xeeeeee));
  switchToggle.position.set(-1.3, 1.26, ROOM.maxZ - 0.025); scene.add(switchToggle);
  interactables.push({ object3d: switchPlate, kind: 'switch', name: 'Light switch' });
  interactables.push({ object3d: switchToggle, kind: 'switch', name: 'Light switch' });

  // ---------- TV (north wall) ----------
  const tvY = 1.5, tvZ = ROOM.minZ + 0.04;
  staticBox(1.72, 1.0, 0.06, 0, tvY, tvZ, std(0x15161c, { roughness: 0.4 }), { physics: false });
  const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.9), new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false }));
  tvScreen.position.set(0, tvY, tvZ + 0.032); scene.add(tvScreen);
  interactables.push({ object3d: tvScreen, kind: 'tv', name: 'TV' });
  const tvLed = new THREE.Mesh(new THREE.CircleGeometry(0.008, 8), new THREE.MeshBasicMaterial({ color: 0x44ff88 }));
  tvLed.position.set(0.8, tvY - 0.47, tvZ + 0.032); scene.add(tvLed);
  // dresser under TV
  const dresserMat = std(0xf8f1e5, { roughness: 0.6 });
  staticBox(1.8, 0.62, 0.45, 0, 0.31, ROOM.minZ + 0.23, dresserMat);
  for (let i = 0; i < 3; i++) {
    staticBox(0.54, 0.22, 0.01, -0.6 + i * 0.6, 0.38, ROOM.minZ + 0.455, std(['#ffb4b4', '#b9e3ff', '#c8f2c0'][i]), { physics: false });
    const k = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), std(0xffffff));
    k.position.set(-0.6 + i * 0.6, 0.38, ROOM.minZ + 0.47); scene.add(k);
  }

  // ---------- wall clock ----------
  const cf = T.clockFace();
  const clock = new THREE.Mesh(new THREE.CircleGeometry(0.2, 40), new THREE.MeshBasicMaterial({ map: cf.texture }));
  clock.position.set(-1.6, 2.15, ROOM.minZ + 0.01); scene.add(clock);
  function drawClock(hours) {
    const g = cf.ctx;
    g.clearRect(0, 0, 256, 256);
    g.fillStyle = '#fff9ef'; g.beginPath(); g.arc(128, 128, 124, 0, 7); g.fill();
    g.lineWidth = 10; g.strokeStyle = '#ff8fa3'; g.stroke();
    g.fillStyle = '#334';
    g.font = 'bold 26px ui-rounded, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 1; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      g.fillText(String(i), 128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96);
    }
    const hand = (a, len, w, col) => {
      g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round';
      g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * len, 128 + Math.sin(a) * len); g.stroke();
    };
    const h12 = hours % 12, mins = (hours % 1) * 60;
    hand((h12 / 12) * Math.PI * 2 - Math.PI / 2, 55, 9, '#334');
    hand((mins / 60) * Math.PI * 2 - Math.PI / 2, 80, 5, '#5a6b8c');
    g.fillStyle = '#ff8fa3'; g.beginPath(); g.arc(128, 128, 8, 0, 7); g.fill();
    cf.texture.needsUpdate = true;
  }

  // ---------- bed (west wall) ----------
  const bedX = ROOM.minX + 1.0, bedZ = 1.2;
  staticBox(2.0, 0.32, 1.05, bedX, 0.16, bedZ, std(0xf2dcc0, { roughness: 0.7 }));
  staticBox(0.08, 1.0, 1.1, ROOM.minX + 0.04, 0.5, bedZ, std(0xf2dcc0, { roughness: 0.7 }));
  staticBox(0.06, 0.55, 1.1, ROOM.minX + 2.0, 0.27, bedZ, std(0xf2dcc0, { roughness: 0.7 }));
  staticBox(1.9, 0.16, 0.98, bedX, 0.4, bedZ, std(0xffffff, { roughness: 0.95 }));
  staticBox(1.25, 0.06, 1.02, bedX + 0.33, 0.5, bedZ, std(0xffffff, { map: T.fabric('#a8d8ff', '#c9e7ff'), roughness: 1 }), { physics: false });
  interactables.push({ object3d: scene.children[scene.children.length - 1], kind: 'bed', name: 'Bed' });

  // ---------- nightstand + lamp ----------
  staticBox(0.42, 0.5, 0.42, ROOM.minX + 0.25, 0.25, 0.35, std(0xf8f1e5, { roughness: 0.6 }));
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.22, 20), std(0x9ad0c2));
  lampBase.position.set(ROOM.minX + 0.25, 0.61, 0.35); scene.add(lampBase);
  const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 0.16, 24, 1, true), std(0xfff1c9, { side: THREE.DoubleSide, emissive: 0xffd27a, emissiveIntensity: 0.6 }));
  lampShade.position.set(ROOM.minX + 0.25, 0.79, 0.35); scene.add(lampShade);
  interactables.push({ object3d: lampShade, kind: 'lamp', name: 'Lamp' });
  interactables.push({ object3d: lampBase, kind: 'lamp', name: 'Lamp' });
  const lampLight = new THREE.PointLight(0xffc77a, 1.6, 4, 1.6);
  lampLight.position.set(ROOM.minX + 0.25, 0.8, 0.35); scene.add(lampLight);

  // ---------- playmat ----------
  const matMesh = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.014, 2.2), std(0xffffff, { map: T.playmat(), roughness: 0.9 }));
  matMesh.position.set(0.5, 0.007, -0.3); matMesh.receiveShadow = true; scene.add(matMesh);

  // ---------- toy box ----------
  const tbMat = std(0x8fd3a8, { roughness: 0.6 });
  const tbx = 2.2, tbz = -1.8;
  staticBox(0.8, 0.04, 0.5, tbx, 0.02, tbz, tbMat);
  staticBox(0.8, 0.42, 0.04, tbx, 0.21, tbz - 0.23, tbMat);
  staticBox(0.8, 0.42, 0.04, tbx, 0.21, tbz + 0.23, tbMat);
  staticBox(0.04, 0.42, 0.5, tbx - 0.38, 0.21, tbz, tbMat);
  staticBox(0.04, 0.42, 0.5, tbx + 0.38, 0.21, tbz, tbMat);

  // ---------- bookshelf (east wall) ----------
  const shelfMat = std(0xf8f1e5, { roughness: 0.6 });
  const sx = ROOM.maxX - 0.2, sz = 1.4;
  staticBox(0.38, 1.4, 0.04, sx, 0.7, sz - 0.5, shelfMat);
  staticBox(0.38, 1.4, 0.04, sx, 0.7, sz + 0.5, shelfMat);
  staticBox(0.04, 1.4, 1.0, ROOM.maxX - 0.02, 0.7, sz, shelfMat, { physics: false });
  for (let i = 0; i < 4; i++) staticBox(0.38, 0.03, 1.0, sx, 0.02 + i * 0.46, sz, shelfMat);
  for (let i = 0; i < 3; i++) {
    const books = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.3), new THREE.MeshStandardMaterial({ map: T.bookSpines(), transparent: true, alphaTest: 0.1 }));
    const spinesCanvas = books.material.map.image; // keep transparent background
    books.position.set(sx - 0.05, 0.04 + i * 0.46 + 0.15, sz); books.rotation.y = -Math.PI / 2;
    scene.add(books);
    void spinesCanvas;
  }

  // ---------- ceiling light ----------
  const ceilLamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), std(0xffffff, { emissive: 0xfff3d6, emissiveIntensity: 1, side: THREE.DoubleSide }));
  ceilLamp.rotation.x = Math.PI; ceilLamp.position.set(0, H - 0.01, 0); scene.add(ceilLamp);

  // ---------- toys ----------
  function addToy({ mesh, shape, shapes, mass = 0.3, pos, name, sound = 'plastic', material = mats.toy, rot }) {
    mesh.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(mesh);
    const body = new CANNON.Body({ mass, material, linearDamping: 0.05, angularDamping: 0.15 });
    if (shape) body.addShape(shape);
    if (shapes) for (const s of shapes) body.addShape(s.shape, s.offset ? new CANNON.Vec3(...s.offset) : undefined);
    body.position.set(...pos);
    if (rot) body.quaternion.setFromEuler(...rot);
    body.allowSleep = true; body.sleepSpeedLimit = 0.08; body.sleepTimeLimit = 0.6;
    world.addBody(body);
    const toy = { mesh, body, name, sound };
    body.toy = toy;
    toys.push(toy);
    interactables.push({ object3d: mesh, kind: 'toy', name, data: toy });
    return toy;
  }

  const blockColors = ['#ff6b6b', '#ffb84d', '#4cc38a', '#4da3ff', '#a77bff', '#ff7fbf', '#ffd94d', '#3fc7c7'];
  const blockLetters = ['B', 'U', 'D', 'A', 'C', '1', '2', '3'];
  blockLetters.forEach((L, i) => {
    const s = 0.12;
    const mat = new THREE.MeshStandardMaterial({ map: T.letterBlock(L, blockColors[i]), roughness: 0.6 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), mat);
    const stack = i < 3;
    const pos = stack ? [1.2, 0.07 + i * 0.125, -0.9] : [0.1 + (i - 3) * 0.22, 0.07, 0.35 + (i % 2) * 0.12];
    addToy({ mesh, shape: new CANNON.Box(new CANNON.Vec3(s / 2, s / 2, s / 2)), mass: 0.15, pos, name: `Block ${L}`, sound: 'wood', rot: [0, stack ? 0 : Math.random() * 1.5, 0] });
  });

  // balls
  const ballSpec = [
    { r: 0.13, color: '#ff4d5e', pos: [-0.4, 0.3, -0.6], name: 'Red ball' },
    { r: 0.07, color: '#ffd23f', pos: [1.5, 0.3, 0.4], name: 'Yellow ball' },
    { r: 0.17, color: '#3d8bff', pos: [-1.0, 0.3, 0.2], name: 'Big blue ball' },
  ];
  for (const b of ballSpec) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(b.r, 32, 20), std(b.color, { roughness: 0.35 }));
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(b.r * 1.0, b.r * 0.08, 8, 40), std(0xffffff, { roughness: 0.35 }));
    mesh.add(stripe);
    addToy({ mesh, shape: new CANNON.Sphere(b.r), mass: 0.12 + b.r, pos: b.pos, name: b.name, sound: 'rubber', material: mats.bouncy });
  }

  // rubber duck
  {
    const g = new THREE.Group();
    const yellow = std(0xffd02e, { roughness: 0.4 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.08, 24, 16), yellow); body.scale.set(1.25, 0.85, 1); g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 16), yellow); head.position.set(0.06, 0.08, 0); g.add(head);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.05, 12), std(0xff8a1f)); beak.rotation.z = -Math.PI / 2; beak.position.set(0.115, 0.075, 0); g.add(beak);
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), std(0x111111)); e.position.set(0.095, 0.1, s * 0.025); g.add(e); }
    addToy({ mesh: g, shapes: [{ shape: new CANNON.Sphere(0.075) }, { shape: new CANNON.Sphere(0.05), offset: [0.06, 0.08, 0] }], mass: 0.08, pos: [0.9, 0.2, 0.2], name: 'Rubber duck', sound: 'squeak' });
  }

  // teddy bear (on bed)
  {
    const g = new THREE.Group();
    const fur = std(0xb07a4f, { roughness: 1 });
    const light = std(0xe2bc94, { roughness: 1 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 16), fur); body.scale.set(1, 1.1, 0.9); g.add(body);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), light); belly.position.set(0, -0.01, 0.07); belly.scale.set(1, 1.1, 0.6); g.add(belly);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 16), fur); head.position.y = 0.19; g.add(head);
    const snout = new THREE.Mesh(new THREE.SphereGeometry(0.04, 16, 12), light); snout.position.set(0, 0.17, 0.085); g.add(snout);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), std(0x221111)); nose.position.set(0, 0.185, 0.123); g.add(nose);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), fur); ear.position.set(s * 0.07, 0.27, 0); g.add(ear);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), std(0x111111)); eye.position.set(s * 0.035, 0.215, 0.088); g.add(eye);
      const arm = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), fur); arm.scale.set(1, 1.6, 1); arm.position.set(s * 0.13, 0.02, 0.03); g.add(arm);
      const leg = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), fur); leg.position.set(s * 0.07, -0.13, 0.06); g.add(leg);
    }
    addToy({ mesh: g, shapes: [{ shape: new CANNON.Sphere(0.12) }, { shape: new CANNON.Sphere(0.09), offset: [0, 0.19, 0] }], mass: 0.25, pos: [ROOM.minX + 0.45, 0.75, bedZ + 0.2], name: 'Teddy bear', sound: 'soft', material: mats.soft, rot: [0, Math.PI / 2, 0] });
  }

  // pillow
  {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.1, 0.6), std(0xffffff, { roughness: 1 }));
    addToy({ mesh, shape: new CANNON.Box(new CANNON.Vec3(0.175, 0.05, 0.3)), mass: 0.3, pos: [ROOM.minX + 0.3, 0.55, bedZ - 0.2], name: 'Pillow', sound: 'soft', material: mats.soft });
  }

  // toy car
  {
    const g = new THREE.Group();
    const red = std(0xe63946, { roughness: 0.3, metalness: 0.1 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.12), red); base.position.y = 0.035; g.add(base);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.1), std(0xbfe6ff, { roughness: 0.1 })); cab.position.set(-0.02, 0.09, 0); g.add(cab);
    for (const [x, z] of [[0.08, 0.065], [-0.08, 0.065], [0.08, -0.065], [-0.08, -0.065]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 16), std(0x222222)); w.rotation.x = Math.PI / 2; w.position.set(x, 0.03, z); g.add(w);
    }
    addToy({ mesh: g, shapes: [{ shape: new CANNON.Box(new CANNON.Vec3(0.12, 0.045, 0.07)), offset: [0, 0.045, 0] }], mass: 0.2, pos: [-0.3, 0.1, 0.5], name: 'Toy car', sound: 'plastic', rot: [0, 0.6, 0] });
  }

  // drum
  {
    const g = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.14, 28), std(0xff6fb1, { roughness: 0.5 })); g.add(shell);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.121, 0.121, 0.01, 28), std(0xfdf6e8)); top.position.y = 0.072; g.add(top);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.121, 0.008, 8, 32), std(0xffd23f)); rim.rotation.x = Math.PI / 2; rim.position.y = 0.072; g.add(rim);
    addToy({ mesh: g, shape: new CANNON.Cylinder(0.12, 0.12, 0.14, 16), mass: 0.3, pos: [1.6, 0.1, -0.2], name: 'Drum', sound: 'drum' });
  }

  // stacking rings
  ['#ff6b6b', '#ffb84d', '#4cc38a', '#4da3ff'].forEach((c, i) => {
    const r = 0.1 - i * 0.015;
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 12, 32), std(c, { roughness: 0.4 }));
    mesh.rotation.x = Math.PI / 2;
    const g = new THREE.Group(); g.add(mesh);
    addToy({ mesh: g, shape: new CANNON.Cylinder(r + 0.025, r + 0.025, 0.05, 12), mass: 0.06, pos: [-0.2 + i * 0.03, 0.05 + i * 0.06, -1.0], name: 'Stacking ring', sound: 'plastic' });
  });

  // a few toys in the toy box
  for (let i = 0; i < 4; i++) {
    const s = 0.1;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), std(blockColors[(i + 3) % 8], { roughness: 0.6 }));
    addToy({ mesh, shape: new CANNON.Box(new CANNON.Vec3(s / 2, s / 2, s / 2)), mass: 0.12, pos: [tbx - 0.2 + i * 0.13, 0.15 + i * 0.1, tbz], name: 'Block', sound: 'wood' });
  }

  // ---------- lighting ----------
  const hemi = new THREE.HemisphereLight(0xfff6ea, 0xbfa58a, 0.5);
  scene.add(hemi);
  const ceilLight = new THREE.PointLight(0xfff1dc, 7, 12, 1.4);
  ceilLight.position.set(0, H - 0.25, 0);
  scene.add(ceilLight);
  // shadows come from a downward spotlight (cheaper and cleaner than point-light cube shadows)
  const shadowLight = new THREE.SpotLight(0xfff1dc, 9, 10, 1.25, 0.9, 1.2);
  shadowLight.position.set(0, H - 0.3, 0); shadowLight.target.position.set(0, 0, 0);
  shadowLight.castShadow = true; shadowLight.shadow.mapSize.set(2048, 2048); shadowLight.shadow.bias = -0.0005; shadowLight.shadow.radius = 3;
  scene.add(shadowLight); scene.add(shadowLight.target);
  const sun = new THREE.DirectionalLight(0xfff4d6, 1.0);
  sun.position.set(6, 3.2, -0.6);
  sun.target.position.set(-1, 0, 0);
  scene.add(sun); scene.add(sun.target);
  const tvGlow = new THREE.PointLight(0x99bbff, 0, 3.5, 2);
  tvGlow.position.set(0, tvY, tvZ + 0.5); scene.add(tvGlow);

  const state = { ceilingOn: true, lampOn: true };
  function setCeiling(on) {
    state.ceilingOn = on;
    ceilLight.intensity = on ? 7 : 0; shadowLight.intensity = on ? 9 : 0;
    ceilLamp.material.emissiveIntensity = on ? 1 : 0.05;
    switchToggle.position.y = on ? 1.26 : 1.24;
  }
  function setLamp(on) {
    state.lampOn = on;
    lampLight.intensity = on ? 1.6 : 0;
    lampShade.material.emissiveIntensity = on ? 0.6 : 0;
  }

  // Daylight: 0 (night) .. 1 (noon)
  const skyDay = new THREE.Color(0x9fd4ff), skyDusk = new THREE.Color(0xffa36b), skyNight = new THREE.Color(0x0c1433);
  function setTimeOfDay(hours) {
    const sunH = Math.sin(((hours - 6) / 12) * Math.PI); // >0 day
    const day = THREE.MathUtils.clamp(sunH * 1.6, 0, 1);
    const dusk = THREE.MathUtils.clamp(1 - Math.abs(sunH) * 4, 0, 1);
    const c = skyNight.clone().lerp(skyDay, day).lerp(skyDusk, dusk * 0.6);
    sky.material.color.copy(c);
    sun.intensity = day * 1.6;
    sun.color.set(0xfff4d6).lerp(new THREE.Color(0xff9b5c), dusk);
    hemi.intensity = 0.06 + day * 0.45;
    const isDay = sunH > 0;
    celestial.material.color.set(isDay ? 0xfff0a0 : 0xe8eeff);
    const arc = isDay ? (hours - 6) / 12 : ((hours + 6) % 24) / 12;
    celestial.position.z = -0.6 + 0.5 * Math.cos(arc * Math.PI);
    celestial.position.y = 1.25 + 0.6 * Math.sin(arc * Math.PI);
    drawClock(hours);
    return day;
  }

  return {
    toys, interactables, mats, tvScreen, tvGlow, tvLed, state, setCeiling, setLamp, setTimeOfDay,
    lightLevelAt(p) {
      // rough light level 0..1 at a point, used by B.U.D's eyes & hormones
      let l = 0;
      if (state.ceilingOn) l += 0.75;
      if (state.lampOn) l += 0.25 * Math.max(0, 1 - p.distanceTo(lampLight.position) / 4);
      l += sun.intensity * 0.35;
      l += tvGlow.intensity * 0.1;
      return Math.min(1, l);
    },
  };
}
