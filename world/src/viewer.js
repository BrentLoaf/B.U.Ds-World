import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { REGIONS, HEMI } from '../../brain/brainmap.mjs';

// 3D brain viewer: translucent brain surface, labels, picking and camera.
// Neurons are drawn either here (small CPU brains) or by the GPU brain on a canvas on top.
// opts: { canvas, eventEl, pickPositions (xyz Float32Array), pickRegion (Uint8Array), centroids, cpuPoints?: {positions, region, act} }
export function createViewer(opts) {
  const { canvas, eventEl } = opts;
  const R = REGIONS.length;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  camera.position.set(-22, 9, 23);
  const controls = new OrbitControls(camera, eventEl);
  controls.target.set(0, -0.8, 0.3);
  controls.enableDamping = true; controls.autoRotate = true; controls.autoRotateSpeed = 0.6;
  controls.minDistance = 4; controls.maxDistance = 60;
  controls.addEventListener('start', () => { controls.autoRotate = false; });
  const vis = new Float32Array(R).fill(1);

  // optional CPU-drawn neurons
  let mat = null, actAttr = null;
  if (opts.cpuPoints) {
    const { positions, region, act } = opts.cpuPoints;
    const N = region.length;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const colors = new Float32Array(N * 3), rid = new Float32Array(N), c = new THREE.Color();
    for (let i = 0; i < N; i++) { c.set(REGIONS[region[i]].color); colors.set([c.r, c.g, c.b], i * 3); rid[i] = region[i]; }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('rid', new THREE.BufferAttribute(rid, 1));
    actAttr = new THREE.BufferAttribute(act, 1); actAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('act', actAttr);
    mat = new THREE.ShaderMaterial({
      uniforms: { uSel: { value: -1 }, uVis: { value: vis }, uScale: { value: renderer.getPixelRatio() } },
      vertexShader: `
        attribute vec3 color; attribute float act; attribute float rid;
        uniform float uSel; uniform float uVis[${R}]; uniform float uScale;
        varying vec3 vColor; varying float vAlpha;
        void main() {
          int r = int(rid + 0.5);
          float visible = uVis[r];
          float dim = (uSel >= 0.0 && abs(rid - uSel) > 0.5) ? 0.12 : 1.0;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (2.6 + act * 6.0) * uScale * (30.0 / -mv.z) * visible;
          vColor = mix(color * 0.9, vec3(1.0), act * 0.8);
          vAlpha = (0.5 + act * 0.5) * dim * visible;
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          float a = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(vColor * a, a * vAlpha);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    scene.add(new THREE.Points(geo, mat));
  }

  // picking proxy (not drawn)
  const pickGeo = new THREE.BufferGeometry();
  pickGeo.setAttribute('position', new THREE.BufferAttribute(opts.pickPositions, 3));
  const pickPts = new THREE.Points(pickGeo, new THREE.PointsMaterial());
  pickPts.visible = false;
  pickPts.updateMatrixWorld();

  // translucent surface
  const shellMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0x9fb6ff) } },
    vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uColor; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.5); gl_FragColor = vec4(uColor * f, f * 0.32); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  for (const s of [-1, 1]) {
    const g = new THREE.SphereGeometry(1, 96, 64);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const gyri = 1 + 0.025 * Math.sin(x * 19 + y * 13) * Math.sin(z * 17 - y * 7);
      p.setXYZ(i, x * HEMI.rx * gyri + s * HEMI.cx, y * (y > 0 ? HEMI.ryUp : HEMI.ryDown) * gyri + HEMI.cy, z * HEMI.rz * gyri);
    }
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, shellMat));
  }
  const cb = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), shellMat);
  cb.scale.set(4.0, 1.8, 2.3); cb.position.set(0, -3.3, -5.1); scene.add(cb);
  const bs = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.6, 5.2, 24, 1, true), shellMat);
  bs.position.set(0, -3.4, -1.3); bs.rotation.x = -0.27; scene.add(bs);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.95, 32, 24), shellMat);
    eye.position.set(s * 3.1, -1.0, 8.4); scene.add(eye);
  }

  // label for the selected region
  const label = document.createElement('div');
  label.style.cssText = 'position:absolute;transform:translate(-50%,-140%);background:rgba(0,0,0,0.6);padding:3px 8px;border-radius:8px;font-size:12px;white-space:nowrap;display:none;pointer-events:none;z-index:2;';
  canvas.parentElement.appendChild(label);

  const V = { renderer, scene, camera, controls, vis, sel: -1, onSelect: null, onVisChange: null };
  V.select = (r) => { V.sel = r; if (mat) mat.uniforms.uSel.value = r; V.onSelect?.(r); };
  V.toggleVis = (r) => { vis[r] = vis[r] ? 0 : 1; V.onVisChange?.(); return vis[r]; };

  const ray = new THREE.Raycaster(); ray.params.Points.threshold = 0.3;
  let down = null;
  eventEl.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  eventEl.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const rect = eventEl.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
    const hits = ray.intersectObject(pickPts).filter(h => vis[opts.pickRegion[h.index]] > 0);
    V.select(hits.length ? opts.pickRegion[hits[0].index] : -1);
  });

  V.resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    // keep the brain centred in the area not covered by the side panel
    if (w > 720) camera.setViewOffset(w, h, 155, 0, w, h);
    else camera.setViewOffset(w, h, 0, h * 0.2, w, h);
    camera.updateProjectionMatrix();
  };
  V.resize();
  addEventListener('resize', V.resize);

  const v3 = new THREE.Vector3();
  V.render = () => {
    controls.update();
    camera.updateMatrixWorld();
    if (actAttr) actAttr.needsUpdate = true;
    renderer.render(scene, camera);
    if (V.sel >= 0 && opts.centroids[V.sel]) {
      v3.copy(opts.centroids[V.sel]).project(camera);
      label.style.display = v3.z < 1 ? 'block' : 'none';
      label.style.left = `${(v3.x * 0.5 + 0.5) * canvas.clientWidth}px`;
      label.style.top = `${(-v3.y * 0.5 + 0.5) * canvas.clientHeight}px`;
      label.textContent = REGIONS[V.sel].name;
    } else label.style.display = 'none';
  };
  return V;
}

export function centroidsFrom(positions, region, stride = 3) {
  const R = REGIONS.length, sum = Array.from({ length: R }, () => new THREE.Vector3()), n = new Float32Array(R);
  for (let i = 0; i < region.length; i++) {
    const r = region[i];
    sum[r].x += positions[i * stride]; sum[r].y += positions[i * stride + 1]; sum[r].z += positions[i * stride + 2]; n[r]++;
  }
  return sum.map((s, r) => s.multiplyScalar(1 / Math.max(1, n[r])));
}
