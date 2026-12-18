import * as THREE from 'three';
import * as CANNON from 'cannon-es';

// First-person caregiver: walk, look, pick up and throw things.
export function createPlayer(camera, world, canvas, mats) {
  const P = {
    yaw: Math.PI * 0.08, pitch: -0.12,
    keys: new Set(), move: new THREE.Vector2(), held: null, holdDist: 0.9,
    eyeHeight: 1.55, onInteract: null, onHover: null, touch: false,
  };
  const body = new CANNON.Body({ mass: 70, material: mats.player, fixedRotation: true, linearDamping: 0.0, allowSleep: false }); // you never fall asleep, or the keys stop moving you
  body.addShape(new CANNON.Sphere(0.25), new CANNON.Vec3(0, 0.25, 0));
  body.addShape(new CANNON.Sphere(0.25), new CANNON.Vec3(0, 0.75, 0));
  body.position.set(-0.3, 0.02, 1.9);
  world.addBody(body);
  P.body = body;

  // ----- look: pointer lock on desktop (Esc releases), drag on touch or if lock is blocked -----
  let drag = null, moved = 0;
  P.locked = false; P.lockBlocked = false;
  const look = (dx, dy, s) => { P.yaw -= dx * s; P.pitch = THREE.MathUtils.clamp(P.pitch - dy * s, -1.45, 1.45); };
  document.addEventListener('pointerlockchange', () => { P.locked = document.pointerLockElement === canvas; P.onLockChange?.(P.locked); });
  document.addEventListener('pointerlockerror', () => { P.lockBlocked = true; P.onLockChange?.(false); });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') P.touch = true;
    if (e.pointerType === 'mouse') {
      P.touch = false;
      if (e.button === 2) { P.rotating = true; return; }
      if (P.locked) { if (e.button === 0) P.click({}); return; }
      if (!P.lockBlocked && canvas.requestPointerLock) {
        try { const r = canvas.requestPointerLock(); r?.catch?.(() => { P.lockBlocked = true; }); } catch { P.lockBlocked = true; }
        return;
      }
    }
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; moved = 0;
    canvas.setPointerCapture(e.pointerId);
  });
  addEventListener('pointerup', (e) => { if (e.button === 2) P.rotating = false; });
  addEventListener('mouseup', (e) => { if (e.button === 2) P.rotating = false; });
  canvas.addEventListener('mousedown', (e) => { if (e.button === 2) P.rotating = true; });
  canvas.addEventListener('pointermove', (e) => {
    if (P.rotating && P.held) { P.turnHeld(e.movementX, e.movementY); return; }
    if (P.locked) { look(e.movementX, e.movementY, 0.0022); return; }
    if (!drag || drag.id !== e.pointerId) {
      if (e.pointerType === 'mouse') P.pointer = [e.clientX, e.clientY];
      return;
    }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    look(dx, dy, e.pointerType === 'touch' ? 0.006 : 0.004);
  });
  const end = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (moved < 6) P.click(e);
    drag = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => { if (P.held || P.carrying) P.holdDist = THREE.MathUtils.clamp(P.holdDist - e.deltaY * 0.001, 0.4, 1.6); }, { passive: true });

  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    P.keys.add(e.code);
    if (e.code === 'Space' && !e.repeat) P.jump();
    if (e.code === 'KeyE' && !e.repeat) P.use();
    if (e.code === 'KeyQ' && !e.repeat && P.held) { P.charge = 0.0001; P.onCharge?.(0); }
  });
  addEventListener('keyup', (e) => {
    P.keys.delete(e.code);
    if (e.code === 'KeyQ' && P.charge > 0) { const c = Math.min(1, P.charge); P.charge = 0; P.onCharge?.(-1); P.drop(true, c); }
  });
  addEventListener('blur', () => { P.keys.clear(); P.rotating = false; if (P.charge) { P.charge = 0; P.onCharge?.(-1); } });

  // ----- touch joystick -----
  const joy = document.getElementById('joystick'), stick = document.getElementById('stick');
  let joyId = null;
  const joyMove = (e) => {
    const r = joy.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    P.move.set(x, -y);
    stick.style.transform = `translate(${x * 35}px, ${y * 35}px)`;
  };
  joy.addEventListener('pointerdown', (e) => { joyId = e.pointerId; joy.setPointerCapture(e.pointerId); joyMove(e); e.stopPropagation(); });
  joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) joyMove(e); });
  const joyEnd = () => { joyId = null; P.move.set(0, 0); stick.style.transform = ''; };
  joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd);

  // ----- interaction -----
  const ray = new THREE.Raycaster(); ray.far = 3.2;
  P.interactables = [];
  P.pickAt = (clientX, clientY) => {
    const ndc = new THREE.Vector2();
    if (clientX == null || !P.touch) ndc.set(0, 0);
    else ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const objs = P.interactables.map(i => i.object3d);
    const hits = ray.intersectObjects(objs, true);
    for (const h of hits) {
      let o = h.object;
      while (o) { const it = P.interactables.find(i => i.object3d === o); if (it) return { ...it, point: h.point, distance: h.distance }; o = o.parent; }
    }
    return null;
  };
  // E: pick up what you're looking at (a toy, or B.U.D); E again puts it down gently
  P.use = () => {
    if (P.held) return P.drop(false);
    if (P.carrying) return P.putDown();
    const it = P.pickAt();
    if (it?.kind === 'toy' && it.distance < 2.6) return P.grab(it.data);
    if (it?.kind === 'toy') return P.onHint?.('Walk closer to pick that up');
    return P.toggleCarry();
  };
  // click: pat B.U.D, use the TV and switches. Toys are picked up with E (on touch screens: tap)
  P.click = (e) => {
    if (P.held || P.carrying) return;
    const it = P.pickAt(e.clientX, e.clientY);
    if (!it) return;
    if (it.kind === 'toy') { if (P.touch && it.distance < 2.6) P.grab(it.data); else if (!P.touch) P.onHint?.('Press E to pick that up'); return; }
    P.onInteract?.(it);
  };
  const yawQ = new THREE.Quaternion(), upV = new THREE.Vector3(0, 1, 0), tq = new THREE.Quaternion(), cq = new THREE.Quaternion(), rq = new THREE.Quaternion(), axV = new THREE.Vector3();
  P.holdRel = new THREE.Quaternion(); // held toy's orientation relative to the way you face
  P.charge = 0; P.rotating = false;
  P.turnHeld = (dx, dy) => {
    yawQ.setFromAxisAngle(upV, P.yaw);
    // turn around your up axis (left/right) and your sideways axis (up/down)
    rq.setFromAxisAngle(upV, dx * 0.01); P.holdRel.premultiply(rq);
    rq.setFromAxisAngle(axV.set(1, 0, 0), dy * 0.01); P.holdRel.premultiply(rq);
  };
  P.grab = (toy) => {
    P.held = toy; toy.body.wakeUp(); toy.body.angularDamping = 0.9;
    yawQ.setFromAxisAngle(upV, P.yaw);
    const q = toy.body.quaternion; P.holdRel.set(q.x, q.y, q.z, q.w).premultiply(yawQ.clone().invert());
    P.holdDist = THREE.MathUtils.clamp(toy.mesh.position.distanceTo(camera.position), 0.6, 1.0);
    document.getElementById('btnDrop').classList.remove('hidden'); document.getElementById('btnThrow').classList.remove('hidden');
  };
  // throwIt: power 0..1 (from how long Q was held). Otherwise it's let go gently, with no spin.
  P.drop = (throwIt, power = 0.4) => {
    if (!P.held) return;
    const b = P.held.body; b.angularDamping = 0.15;
    if (throwIt) {
      const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
      const sp = 1.5 + power * 6;
      b.velocity.set(dir.x * sp, dir.y * sp + 0.6 + power * 0.8, dir.z * sp);
      b.angularVelocity.set(Math.random() * 4 - 2, Math.random() * 4 - 2, Math.random() * 4 - 2);
    } else {
      b.velocity.scale(0.2, b.velocity); b.angularVelocity.set(0, 0, 0);
    }
    P.held = null;
    document.getElementById('btnDrop').classList.add('hidden'); document.getElementById('btnThrow').classList.add('hidden');
  };
  // ----- carrying B.U.D (gently; he is never thrown) -----
  P.bud = null; P.carrying = false;
  P.canCarry = () => P.bud && !P.held && camera.position.distanceTo(P.bud.headPosition()) < 2.4;
  P.toggleCarry = () => {
    if (P.carrying) return P.putDown();
    if (!P.canCarry()) { if (P.bud && !P.held) P.onTooFar?.(); return; }
    P.carrying = true; P.holdDist = 0.6; P.bud.setCarried(true); P.onCarry?.(true);
  };
  P.putDown = () => {
    if (!P.carrying) return;
    P.carrying = false; P.bud.setCarried(false); P.onCarry?.(false);
  };
  P.jump = () => { if (body.position.y < 0.08) body.velocity.y = 3.6; };

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), tgt = new THREE.Vector3(), dir = new THREE.Vector3();
  let hoverT = 0;
  P.update = (dt) => {
    // movement
    let mx = P.move.x, mz = P.move.y;
    const k = P.keys;
    if (k.has('KeyW') || k.has('ArrowUp')) mz += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) mz -= 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    const len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; }
    const speed = k.has('ShiftLeft') || k.has('ShiftRight') ? 3.2 : 1.8;
    fwd.set(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); right.set(-fwd.z, 0, fwd.x);
    const vx = (fwd.x * mz + right.x * mx) * speed, vz = (fwd.z * mz + right.z * mx) * speed;
    body.velocity.x += (vx - body.velocity.x) * Math.min(1, dt * 12);
    body.velocity.z += (vz - body.velocity.z) * Math.min(1, dt * 12);

    camera.position.set(body.position.x, body.position.y + P.eyeHeight, body.position.z);
    camera.rotation.set(P.pitch, P.yaw, 0, 'YXZ');

    // carry held object with a spring so it still collides
    if (P.held) {
      camera.getWorldDirection(dir);
      tgt.copy(camera.position).addScaledVector(dir, P.holdDist);
      const b = P.held.body;
      b.velocity.set((tgt.x - b.position.x) * 14, (tgt.y - b.position.y) * 14, (tgt.z - b.position.z) * 14);
      yawQ.setFromAxisAngle(upV, P.yaw);
      tq.copy(P.holdRel).premultiply(yawQ);
      cq.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      rq.copy(tq).multiply(cq.invert()); if (rq.w < 0) { rq.x = -rq.x; rq.y = -rq.y; rq.z = -rq.z; rq.w = -rq.w; }
      const ang = 2 * Math.acos(Math.min(1, rq.w)), sn = Math.sqrt(Math.max(1e-9, 1 - rq.w * rq.w));
      b.angularVelocity.set(rq.x / sn * ang * 10, rq.y / sn * ang * 10, rq.z / sn * ang * 10);
      if (P.charge > 0) { P.charge += dt; P.onCharge?.(Math.min(1, P.charge)); }
      if (b.position.distanceTo(new CANNON.Vec3(tgt.x, tgt.y, tgt.z)) > 1.5) P.drop(false);
    }

    if (P.carrying) {
      camera.getWorldDirection(dir);
      tgt.copy(camera.position).addScaledVector(dir, P.holdDist);
      tgt.y = Math.max(0.03, tgt.y - 0.45);
      P.bud.carryTo(tgt, P.yaw); // facing you
    }

    // hover highlight (desktop: centre of view)
    hoverT -= dt;
    if (hoverT < 0 && !P.touch) {
      hoverT = 0.1;
      const it = P.held || P.carrying ? null : P.pickAt();
      P.onHover?.(it && (it.kind !== 'toy' || it.distance < 2.6) ? it : null);
    }
  };
  return P;
}
