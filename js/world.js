// Scene construction: buildings, project, trees, ground layers, sky, sun, moon, stars, markers.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { sunPosition, moonPosition, moonIllumination, siderealAngle, dirENU, localToUTC } from './astro.js';
import { leafOn, fenceSegs, PICKET, FENCE_TYPES } from './shade.js';

const deg = Math.PI / 180;
export const W = (x, y, z = 0) => new THREE.Vector3(x, z, -y);       // local ENU -> three
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerpC = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);
const FONT = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// ------------------------------------------------------------------ geometry builder
class GeoBuilder {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.owner = []; }
  tri(a, b, c, n, ua, ub, uc, color, owner) {
    // a,b,c: THREE.Vector3; ensure CCW toward n
    const e1 = b.clone().sub(a), e2 = c.clone().sub(a), fn = e1.cross(e2);
    if (fn.dot(n) < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; }
    for (const [p, u] of [[a, ua], [b, ub], [c, uc]]) {
      this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u[0], u[1]);
      if (color) this.col.push(color.r, color.g, color.b);
    }
    this.owner.push(owner);
  }
  walls(poly, z0, z1, opts = {}) {
    const { color, owner, tileW = 12, tileH = 12, vBase = 0 } = opts;
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      if (L < 0.01) continue;
      const n = new THREE.Vector3(dy / L, 0, dx / L); // outward (dy,-dx) in EN -> three (x, 0, -y)
      const A0 = W(a[0], a[1], z0), B0 = W(b[0], b[1], z0), B1 = W(b[0], b[1], z1), A1 = W(a[0], a[1], z1);
      const u0 = s / tileW, u1 = (s + L) / tileW, v0 = (z0 - vBase) / tileH, v1 = (z1 - vBase) / tileH;
      this.tri(A0, B0, B1, n, [u0, v0], [u1, v0], [u1, v1], color, owner);
      this.tri(A0, B1, A1, n, [u0, v0], [u1, v1], [u0, v1], color, owner);
      s += L;
    }
  }
  roof(poly, z, opts = {}) {
    const { color, owner } = opts;
    const pts = poly.map((p) => new THREE.Vector2(p[0], p[1]));
    const faces = THREE.ShapeUtils.triangulateShape(pts, []);
    const up = new THREE.Vector3(0, 1, 0);
    for (const f of faces) {
      const v = f.map((i) => W(poly[i][0], poly[i][1], z));
      const u = f.map((i) => [poly[i][0] / 10, poly[i][1] / 10]);
      this.tri(v[0], v[1], v[2], up, u[0], u[1], u[2], color, owner);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere(); g.computeBoundingBox();
    g.userData.owner = this.owner;
    return g;
  }
}

// ------------------------------------------------------------------ procedural façades
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function facade({ base, brickVar = 10, floors = 4, bays = 4, winW = 0.5, winH = 0.6, balcony = false, storefront = false, frame = '#e7e3da', seed = 1, litP = 0.32, px = 512, aspectH = 1 }) {
  const Wd = px, Hd = Math.round(px * aspectH);
  const c = document.createElement('canvas'); c.width = Wd; c.height = Hd;
  const e = document.createElement('canvas'); e.width = Wd; e.height = Hd;
  const g = c.getContext('2d'), ge = e.getContext('2d');
  const r = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, Wd, Hd);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, Wd, Hd);
  // bricks
  const bc = new THREE.Color(base);
  for (let y = 0; y < Hd; y += 4) {
    const off = (y / 4) % 2 ? 6 : 0;
    for (let x = -off; x < Wd; x += 12) {
      const k = (r() - 0.5) * brickVar / 100;
      g.fillStyle = `rgb(${Math.round((bc.r + k) * 255)},${Math.round((bc.g + k * 0.9) * 255)},${Math.round((bc.b + k * 0.8) * 255)})`;
      g.fillRect(x, y, 11, 3);
    }
  }
  const fh = Hd / floors, bw = Wd / bays;
  if (storefront) {
    const top = fh * 0.22;
    g.fillStyle = '#3b3e42'; g.fillRect(0, top - fh * 0.1, Wd, fh * 0.1);
    for (let i = 0; i < bays; i++) {
      const x = i * bw + 4, w = bw - 8, y = top + 4, h = fh - top - 10;
      const gr = g.createLinearGradient(x, y, x + w, y + h);
      gr.addColorStop(0, '#5a6d7d'); gr.addColorStop(0.45, '#33414d'); gr.addColorStop(1, '#27313a');
      g.fillStyle = gr; g.fillRect(x, y, w, h);
      g.strokeStyle = '#c9ccce'; g.lineWidth = 4; g.strokeRect(x, y, w, h);
      g.beginPath(); g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h); g.stroke();
      ge.fillStyle = r() < 0.8 ? '#ffe2b0' : '#000'; ge.fillRect(x, y, w, h);
    }
  } else {
    for (let f = 0; f < floors; f++) {
      for (let i = 0; i < bays; i++) {
        const w = bw * winW, h = fh * winH;
        const x = i * bw + (bw - w) / 2, y = Hd - (f + 1) * fh + fh * 0.12;
        const gr = g.createLinearGradient(x, y, x + w, y + h);
        gr.addColorStop(0, '#8aa0b4'); gr.addColorStop(0.5, '#4d5f70'); gr.addColorStop(1, '#3a4856');
        g.fillStyle = gr; g.fillRect(x, y, w, h);
        g.strokeStyle = frame; g.lineWidth = 3; g.strokeRect(x, y, w, h);
        g.beginPath(); g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h); g.stroke();
        if (r() < litP) {
          const warm = ['#ffd7a0', '#ffcf8a', '#ffe7c2', '#fff0d8'][Math.floor(r() * 4)];
          ge.fillStyle = warm; ge.fillRect(x + 2, y + 2, w - 4, h - 4);
        }
        if (balcony && (i + f) % 2 === 0) {
          const sy = y + h + 2, sx = i * bw + bw * 0.04, sw = bw * 0.92;
          g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(sx, sy + 6, sw, 7);
          g.fillStyle = '#efede8'; g.fillRect(sx, sy, sw, 6);
          g.fillStyle = 'rgba(205,225,240,0.38)'; g.fillRect(sx, sy - h * 0.42, sw, h * 0.42);
          g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(sx, sy - h * 0.42, sw, 2);
        }
      }
    }
  }
  const mk = (cv) => {
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    t.colorSpace = cv === c ? THREE.SRGBColorSpace : THREE.SRGBColorSpace; return t;
  };
  return { map: mk(c), emissiveMap: mk(e) };
}

// ------------------------------------------------------------------ text helpers
function orientedBox(poly) {
  let best = 0, ang = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > best) { best = L; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); }
  }
  if (ang > Math.PI / 2) ang -= Math.PI; if (ang <= -Math.PI / 2) ang += Math.PI;
  const ux = Math.cos(ang), uy = Math.sin(ang);
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (const [x, y] of poly) {
    const u = x * ux + y * uy, v = -x * uy + y * ux;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  return { cx: uc * ux - vc * uy, cy: uc * uy + vc * ux, L: u1 - u0, Wd: v1 - v0, ang };
}

function quadOnRoof(box, w, h, z, uvRect) {
  // returns positions/uvs for a horizontal quad centred on box, rotated by box.ang
  const ux = Math.cos(box.ang), uy = Math.sin(box.ang), vx = -uy, vy = ux;
  const P = (su, sv) => W(box.cx + ux * su * w / 2 + vx * sv * h / 2, box.cy + uy * su * w / 2 + vy * sv * h / 2, z);
  const [a, b, c, d] = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)];
  const [u0, v0, u1, v1] = uvRect;
  return { pos: [a, b, c, a, c, d], uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v0], [u1, v1], [u0, v1]] };
}

// ------------------------------------------------------------------ the world
export class World {
  constructor(renderer, scene, site, opts = {}) {
    this.r = renderer; this.scene = scene; this.site = site; this.mobile = !!opts.mobile;
    this.lat = site.origin.lat; this.lon = site.origin.lon;
    this.pickables = [];
    this.state = { project: true, flat: false, base: 'sat', trees: true, detailTrees: true, fences: true, fenceType: 'picket', labels: true, plan: true, treeZone: true, flatShadows: true, sunPath: true };
    this._lights(); this._sky(); this._ground(); this._existing(); this._fences(); this._project(); this._trees(); this._detailTrees();
    this._planOverlay(); this._treeZone(); this._markers();
    this.lotCentroid = this.site.lot.reduce((a, p) => [a[0] + p[0] / this.site.lot.length, a[1] + p[1] / this.site.lot.length], [0, 0]);
  }

  // ---------------------------------------------------------------- lights
  _lights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xcfe0ff, 0xc9b796, 1.0); s.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); s.add(this.sun); s.add(this.sun.target);
    this.sun.castShadow = true;
    const ms = this.mobile ? 2048 : 4096;
    this.sun.shadow.mapSize.set(ms, ms);
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.12;
    const sc = this.sun.shadow.camera; sc.near = 1; sc.far = 4000;
    this.shadowHalf = 300;
  }

  fitShadow(center, half) {
    // snap to texel grid to avoid shimmering
    const sc = this.sun.shadow.camera;
    half = 10 * 2 ** (Math.round(Math.log2(Math.max(half, 10) / 10) * 4) / 4);   // ~19 % steps: fewer re-snaps while zooming
    if (half !== this.shadowHalf) { this.shadowHalf = half; }
    sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.updateProjectionMatrix();
    // Snap in the shadow camera's own axes (not world x/z): with an oblique sun, a world-space snap
    // moves the shadow map by a fraction of a texel and every shadow edge on the ground crawls as the
    // camera moves. Axes match the shadow camera's lookAt (z = towards the sun, up = world Y).
    const texel = (2 * half) / this.sun.shadow.mapSize.x;
    const L = (this.lightDir || new THREE.Vector3(0, 1, 0)).clone().normalize();
    const ax = new THREE.Vector3().crossVectors(Math.abs(L.y) > 0.9999 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0), L).normalize();
    const ay = new THREE.Vector3().crossVectors(L, ax);
    const c = center.clone(); c.y = 0;
    const u = c.dot(ax), v = c.dot(ay);
    c.addScaledVector(ax, Math.round(u / texel) * texel - u).addScaledVector(ay, Math.round(v / texel) * texel - v);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(L, 1500);
    this.sun.target.updateMatrixWorld();
  }

  // ---------------------------------------------------------------- sky, stars, moon
  _sky() {
    const sky = new Sky(); sky.scale.setScalar(9000); sky.renderOrder = -10;
    sky.material.depthWrite = false;
    const u = sky.material.uniforms;
    u.turbidity.value = 6; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
    this.sky = sky; this.scene.add(sky);

    // night gradient dome
    this.nightDome = new THREE.Mesh(new THREE.SphereGeometry(8500, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { night: { value: 0 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: `uniform float night; varying vec3 vP;
        void main(){ float h = clamp(vP.y,0.0,1.0);
          vec3 c = mix(vec3(0.075,0.11,0.21), vec3(0.012,0.02,0.05), pow(h,0.55));
          gl_FragColor = vec4(c*night,1.0);} `,
    }));
    this.nightDome.renderOrder = -9; this.scene.add(this.nightDome);

    // stars (generic, rotate with sidereal time)
    const N = this.mobile ? 2200 : 3600, pos = new Float32Array(N * 3), size = new Float32Array(N), col = new Float32Array(N * 3);
    const r = rng(7);
    for (let i = 0; i < N; i++) {
      const u1 = r() * 2 - 1, th = r() * Math.PI * 2, s = Math.sqrt(1 - u1 * u1);
      pos.set([s * Math.cos(th) * 8000, u1 * 8000, s * Math.sin(th) * 8000], i * 3);
      const m = Math.pow(r(), 6); size[i] = 0.8 + m * 3.6;
      const tint = r(); const c = tint < 0.15 ? [1, 0.82, 0.7] : tint < 0.3 ? [0.75, 0.85, 1] : [1, 1, 1];
      col.set(c.map((v) => v * (0.55 + 0.45 * m + 0.2 * r())), i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('size', new THREE.BufferAttribute(size, 1));
    sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.starMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { opacity: { value: 0 }, pr: { value: Math.min(window.devicePixelRatio, 2) }, time: { value: 0 } },
      vertexShader: `attribute float size; attribute vec3 color; varying vec3 vC; varying float vTw; uniform float pr; uniform float time;
        void main(){ vC=color; vTw = 0.75+0.25*sin(time*2.0+position.x*0.013+position.z*0.021);
          vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size*pr; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform float opacity; varying vec3 vC; varying float vTw;
        void main(){ vec2 d = gl_PointCoord-0.5; float a = smoothstep(0.5,0.0,length(d));
          gl_FragColor = vec4(vC*a*opacity*vTw, 1.0);} `,
    });
    const stars = new THREE.Points(sg, this.starMat); stars.renderOrder = -8; stars.frustumCulled = false;
    this.starSpin = new THREE.Group(); this.starSpin.add(stars);
    this.starTilt = new THREE.Group(); this.starTilt.add(this.starSpin);
    this.starTilt.rotation.x = -(Math.PI / 2 - this.lat * deg);
    this.scene.add(this.starTilt);

    // moon: sphere lit by the true sun direction -> correct phase and limb orientation
    const mc = document.createElement('canvas'); mc.width = 256; mc.height = 128;
    const g = mc.getContext('2d'); g.fillStyle = '#d9d7d2'; g.fillRect(0, 0, 256, 128);
    const rr = rng(11);
    for (let i = 0; i < 26; i++) {
      const x = rr() * 256, y = 20 + rr() * 88, rad = 6 + rr() * 26;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(120,118,115,0.55)'); gr.addColorStop(1, 'rgba(120,118,115,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
    }
    for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(255,255,255,${0.1 + rr() * 0.2})`; g.beginPath(); g.arc(rr() * 256, rr() * 128, 0.5 + rr() * 2, 0, 7); g.fill(); }
    const mt = new THREE.CanvasTexture(mc); mt.colorSpace = THREE.SRGBColorSpace;
    this.moonMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { sunDir: { value: new THREE.Vector3() }, map: { value: mt }, bright: { value: 1 } },
      vertexShader: 'varying vec3 vN; varying vec2 vUv; void main(){ vUv=uv; vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: `uniform vec3 sunDir; uniform sampler2D map; uniform float bright; varying vec3 vN; varying vec2 vUv;
        void main(){ float l = smoothstep(-0.04,0.12,dot(normalize(vN),sunDir));
          vec3 c = texture2D(map,vUv).rgb; gl_FragColor = vec4(c*(l*bright+0.015),1.0);} `,
    });
    this.moonR = 7000 * Math.tan(0.26 * deg) * 2.5; // ×2.5 for visibility
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(this.moonR, 48, 24), this.moonMat);
    this.moon.renderOrder = -7; this.scene.add(this.moon);
    const halo = document.createElement('canvas'); halo.width = halo.height = 128;
    const hg = halo.getContext('2d'), hr = hg.createRadialGradient(64, 64, 0, 64, 64, 64);
    hr.addColorStop(0, 'rgba(255,255,255,1)'); hr.addColorStop(0.2, 'rgba(255,255,255,0.35)'); hr.addColorStop(1, 'rgba(255,255,255,0)');
    hg.fillStyle = hr; hg.fillRect(0, 0, 128, 128);
    const haloTex = new THREE.CanvasTexture(halo);
    this.moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: 0xbfd0ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.moonHalo.renderOrder = -7; this.moonHalo.scale.setScalar(this.moonR * 9); this.scene.add(this.moonHalo);
    this.sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: 0xffe2b0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.sunGlow.renderOrder = -7; this.sunGlow.scale.setScalar(1500); this.scene.add(this.sunGlow);
  }

  // ---------------------------------------------------------------- ground
  _ground() {
    const big = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), new THREE.MeshStandardMaterial({ color: 0xe4ded1, roughness: 1 }));
    // 30 cm below the imagery/map layers: those don't write depth and only have to beat this plane's
    // depth; coplanar, phone GPUs (near plane 10 cm in kitchen/backyard views) let it show through.
    big.rotation.x = -Math.PI / 2; big.position.y = -0.3; big.receiveShadow = true; big.renderOrder = -5;
    this.scene.add(big); this.groundBig = big;
    // detailed map texture
    const X0 = -470, X1 = 560, Y0 = -520, Y1 = 520, PX = this.mobile ? 2048 : 4096;
    const s = PX / (X1 - X0), H = Math.round((Y1 - Y0) * s);
    const c = document.createElement('canvas'); c.width = PX; c.height = H;
    const g = c.getContext('2d');
    const T = (x, y) => [(x - X0) * s, (Y1 - y) * s];
    const path = (pts, close) => { g.beginPath(); pts.forEach((p, i) => { const [a, b] = T(p[0], p[1]); i ? g.lineTo(a, b) : g.moveTo(a, b); }); if (close) g.closePath(); };
    // soft vignette edge so the textured area blends into the plain ground
    g.fillStyle = '#e8e3d7'; g.fillRect(0, 0, PX, H);
    for (const a of this.site.areas) {
      g.fillStyle = { grass: '#d5e0c0', garden: '#d0dcb6', parking: '#dcd8cf', platform: '#d8d4cc' }[a.t] || '#e0dbcf';
      path(a.p, true); g.fill();
    }
    // project lot
    g.fillStyle = '#dbe6c9'; path(this.site.lot, true); g.fill();
    // cadastral lines
    g.strokeStyle = 'rgba(160,148,125,0.28)'; g.lineWidth = Math.max(1, 0.15 * s);
    for (const l of this.site.lots) { path(l, true); g.stroke(); }
    // roads (casing then fill)
    const order = ['footway', 'path', 'steps', 'cycleway', 'sidewalk', 'track', 'service', 'unclassified', 'residential', 'tertiary', 'secondary', 'primary'];
    const roads = [...this.site.roads].sort((a, b) => order.indexOf(a.t) - order.indexOf(b.t));
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const pass of [0, 1]) {
      for (const r of roads) {
        const minor = ['footway', 'path', 'steps', 'sidewalk', 'track'].includes(r.t);
        if (minor && pass === 0) continue;
        if (minor) { g.strokeStyle = '#efebe3'; g.lineWidth = r.w * s; }
        else if (r.t === 'cycleway') { g.strokeStyle = pass ? '#d9e3d3' : '#c9c3b7'; g.lineWidth = (r.w + (pass ? 0 : 0.6)) * s; }
        else { g.strokeStyle = pass ? '#cfcbc4' : '#bdb6aa'; g.lineWidth = (r.w + (pass ? 0 : 1.2)) * s; }
        path(r.p); g.stroke();
      }
    }
    // rail
    for (const r of this.site.rail) {
      g.strokeStyle = '#a49c90'; g.lineWidth = 1.6 * s; path(r); g.stroke();
      g.strokeStyle = '#e8e3d7'; g.lineWidth = 0.7 * s; g.setLineDash([2 * s, 2 * s]); path(r); g.stroke(); g.setLineDash([]);
    }
    // project lot outline (orange dashes, like the plan)
    g.strokeStyle = 'rgba(226,150,40,0.9)'; g.lineWidth = 0.6 * s; g.setLineDash([3 * s, 2 * s]); path(this.site.lot, true); g.stroke(); g.setLineDash([]);
    // street names (drawn on the map, and on a transparent layer for the satellite base)
    const named = {};
    for (const r of this.site.roads) if (r.n) (named[r.n] ||= []).push(r);
    const drawNames = (g, fill, stroke, halo) => {
      g.fillStyle = fill; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const [name, segs] of Object.entries(named)) {
        const pts = segs.sort((a, b) => len(b.p) - len(a.p))[0].p;
        if (len(pts) < 50) continue;
        const lbl = name.replace(/^Boulevard /, 'Boul. ').toUpperCase();
        const fs = (name.startsWith('Boulevard') ? 5.5 : 4.2) * s;
        g.font = `600 ${fs}px ${FONT}`;
        const total = len(pts), step = 260;
        for (let d = Math.min(total / 2, 90); d < total; d += step) {
          const { x, y, ang } = along(pts, d);
          const [px, py] = T(x, y);
          let a = -ang; if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
          g.save(); g.translate(px, py); g.rotate(a);
          g.letterSpacing = `${0.12 * fs}px`;
          g.strokeStyle = stroke; g.lineWidth = fs * halo; g.lineJoin = 'round'; g.strokeText(lbl, 0, 0); g.fillText(lbl, 0, 0);
          g.restore();
        }
      }
    };
    drawNames(g, 'rgba(96,88,74,0.85)', 'rgba(232,227,215,0.9)', 0.25);
    const nc = document.createElement('canvas'); nc.width = PX; nc.height = H;
    drawNames(nc.getContext('2d'), 'rgba(255,255,255,0.95)', 'rgba(20,24,30,0.55)', 0.32);
    const ntex = new THREE.CanvasTexture(nc); ntex.colorSpace = THREE.SRGBColorSpace; ntex.anisotropy = 8;
    const nm = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Y1 - Y0), new THREE.MeshBasicMaterial({ map: ntex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    nm.rotation.x = -Math.PI / 2; nm.position.set((X0 + X1) / 2, 0, -(Y0 + Y1) / 2); nm.renderOrder = 1; nm.visible = false;
    this.scene.add(nm); this.nameMesh = nm;
    // edge fade
    const fade = 40 * s;
    for (const [x0, y0, x1, y1, w, h] of [[0, 0, 0, fade, PX, fade], [0, H, 0, H - fade, PX, -fade], [0, 0, fade, 0, fade, H], [PX, 0, PX - fade, 0, -fade, H]]) {
      const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(228,222,209,1)'); gr.addColorStop(1, 'rgba(228,222,209,0)');
      g.fillStyle = gr; g.fillRect(x0, y0, w, h);
    }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const geo = new THREE.PlaneGeometry(X1 - X0, Y1 - Y0);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, depthWrite: false });
    const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.set((X0 + X1) / 2, 0, -(Y0 + Y1) / 2);
    m.receiveShadow = true; m.renderOrder = -4; this.scene.add(m); this.groundMap = m;
  }

  async loadSatellite() {
    if (this.satGroup) return this.satGroup;
    this.satGroup = new THREE.Group(); this.scene.add(this.satGroup);
    const { lat, lon } = this.site.origin;
    const kx = 111320 * Math.cos(lat * deg), ky = 110574;
    const ll2xy = (lo, la) => [(lo - lon) * kx, (la - lat) * ky];
    const xy2ll = (x, y) => [lon + x / kx, lat + y / ky];
    const tileX = (lo, z) => ((lo + 180) / 360) * 2 ** z;
    const tileY = (la, z) => (1 - Math.log(Math.tan(la * deg) + 1 / Math.cos(la * deg)) / Math.PI) / 2 * 2 ** z;
    const tile2lon = (x, z) => (x / 2 ** z) * 360 - 180;
    const tile2lat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) / deg;
    const layer = async (z, x0, y0, x1, y1, offset) => {
      const [lo0, la1] = xy2ll(x0, y1), [lo1, la0] = xy2ll(x1, y0);
      const tx0 = Math.floor(tileX(lo0, z)), tx1 = Math.floor(tileX(lo1, z)), ty0 = Math.floor(tileY(la1, z)), ty1 = Math.floor(tileY(la0, z));
      const nx = tx1 - tx0 + 1, ny = ty1 - ty0 + 1;
      const cv = document.createElement('canvas'); cv.width = nx * 256; cv.height = ny * 256;
      const g = cv.getContext('2d'); g.fillStyle = '#7d8a73'; g.fillRect(0, 0, cv.width, cv.height);
      const jobs = [];
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        jobs.push(new Promise((res) => {
          const im = new Image(); im.crossOrigin = 'anonymous';
          im.onload = () => { g.drawImage(im, (tx - tx0) * 256, (ty - ty0) * 256); res(); };
          im.onerror = () => res();
          im.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
        }));
      }
      await Promise.all(jobs);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const [ax, ay] = ll2xy(tile2lon(tx0, z), tile2lat(ty0, z)), [bx, by] = ll2xy(tile2lon(tx1 + 1, z), tile2lat(ty1 + 1, z));
      const geo = new THREE.PlaneGeometry(bx - ax, ay - by);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset, depthWrite: false });
      const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.set((ax + bx) / 2, 0, -(ay + by) / 2);
      m.receiveShadow = true; m.renderOrder = -5 - offset; this.satGroup.add(m);
    };
    // z19 is the finest Esri has here (~21 cm/px).
    // Phone: z19 only around the project and along rue Meilleur / place Fleury (both sides), z18 elsewhere,
    //   to stay well within phone GPU memory (~150 MB of imagery).
    // Desktop: z19 over the whole modelled area (~1 x 1 km), split in 2 x 2 pieces of ~2600 px so no
    //   single texture gets too large (~175 MB of imagery); z16 beyond.
    const jobs = [layer(16, -1800, -1800, 1800, 1800, -1)];
    if (this.mobile) jobs.push(layer(18, -480, -560, 560, 480, -2), layer(19, -200, -260, 240, 190, -3), layer(19, 235, -185, 580, 185, -3));
    else for (const [x0, x1] of [[-480, 40], [40, 560]]) for (const [y0, y1] of [[-560, -40], [-40, 480]]) jobs.push(layer(19, x0, y0, x1, y1, -3));
    await Promise.all(jobs);
    this.satReady = true;
    return this.satGroup;
  }

  _planOverlay() {
    const [tl, tr, br, bl] = this.site.plan.corners;
    const g = new THREE.BufferGeometry();
    const P = [W(...tl), W(...tr), W(...br), W(...bl)];
    g.setAttribute('position', new THREE.Float32BufferAttribute([...P[3].toArray(), ...P[2].toArray(), ...P[1].toArray(), ...P[3].toArray(), ...P[1].toArray(), ...P[0].toArray()], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([0, 1, 0]).flat(), 3));
    const tex = new THREE.TextureLoader().load(this.site.plan.img); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false, side: THREE.DoubleSide }));
    m.receiveShadow = true; m.renderOrder = -1; m.visible = false; this.scene.add(m); this.planMesh = m;
  }

  // ---------------------------------------------------------------- preserved-tree zone
  _treeZone() {
    const grp = new THREE.Group(); this.treeZoneGroup = grp; this.scene.add(grp);
    const tz = this.site.treeZone; if (!tz) return;
    for (const poly of tz.polys) {
      const shape = new THREE.Shape(poly.map((p) => new THREE.Vector2(p[0], p[1])));
      const g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xf2fbe6, transparent: true, opacity: 0.22, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 }));
      m.renderOrder = 1; grp.add(m);
      const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(poly.map((p) => W(p[0], p[1], 0.08))),
        new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 2.5, gapSize: 1.8, transparent: true, opacity: 0.75 }));
      line.computeLineDistances(); grp.add(line);
    }
    this.treeZoneLabels = new THREE.Group(); grp.add(this.treeZoneLabels);
  }

  setTreeZoneText(text) {
    const grp = this.treeZoneLabels; if (!grp) return;
    grp.children.forEach((o) => { o.material.map.dispose(); o.material.dispose(); o.geometry.dispose(); });
    grp.clear();
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 96;
    const g = cv.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 56px ${FONT}`; g.letterSpacing = '6px';
    g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 10;
    g.fillStyle = 'rgba(255,255,255,0.92)'; g.fillText(text.toUpperCase(), 512, 50);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    for (const l of this.site.treeZone.labels) {
      let ang = l.ang; if (ang > Math.PI / 2) ang -= Math.PI; if (ang <= -Math.PI / 2) ang += Math.PI;
      const w = Math.min(l.len, l.w * 6.5, 80), h = w * 96 / 1024;
      const q = quadOnRoof({ cx: l.x, cy: l.y, ang }, w, h, 0.1, [0, 0, 1, 1]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(q.pos.flatMap((v) => v.toArray()), 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv.flat(), 2));
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }));
      m.renderOrder = 2; grp.add(m);
    }
  }

  // ---------------------------------------------------------------- existing buildings
  _existing() {
    const gb = new GeoBuilder(), wall = new THREE.Color(0xf4f2ee), roof = new THREE.Color(0x8f959d);
    this.site.buildings.forEach((b, i) => {
      gb.walls(b.p, 0, b.h, { color: wall, owner: i });
      gb.roof(b.p, b.h, { color: roof, owner: i });
    });
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    this.existing = new THREE.Mesh(gb.geometry(), mat);
    this.existing.castShadow = this.existing.receiveShadow = true;
    this.existing.userData.kind = 'existing'; this.existing.userData.realMat = mat;
    this.scene.add(this.existing); this.pickables.push(this.existing);
    // invisible-but-shadow-casting material for flat mode
    this.ghostMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this._houseLabels();
  }

  /** 5 ft white picket fences (50 % coverage) around the backyards that touch the project lot.
   *  One double-sided plane per segment; the gaps are cut by the texture's alpha, and the shadow
   *  pass uses the same alpha, so drawn shadows match the shade calculation. */
  _fences() {
    this.fence = new THREE.Group(); this.scene.add(this.fence);
    this.setFenceType(this.state.fenceType || 'picket');
  }

  /** Draw the backyard fences as one of FENCE_TYPES (wire 5 ft, picket 5 ft, solid wood 6 ft).
   *  One double-sided plane per segment; see-through parts are cut by the texture's alpha, and the
   *  shadow pass uses the same alpha, so drawn shadows match the shade calculation. */
  setFenceType(type) {
    const F = this.site.fences; this.state.fenceType = type;
    if (this.fenceMesh) { this.fence.remove(this.fenceMesh); this.fenceMesh.geometry.dispose(); this.fenceMesh.userData.realMat.map.dispose(); this.fenceMesh = null; }
    if (!F || !F.lines.length) return;
    const T = FENCE_TYPES[type] || PICKET, H = T.h;
    const tileW = type === 'picket' ? T.period * 8 : 2.4, PXM = type === 'wire' ? 420 : 640;   // posts every 2.4 m
    const cv = document.createElement('canvas'); cv.width = Math.round(tileW * PXM); cv.height = Math.round(H * 160);
    const g = cv.getContext('2d'), sx = cv.width / tileW, sy = cv.height / H, r = rng(5);
    if (type === 'picket') {
      for (let i = 0; i < 8; i++) {
        const x0 = i * T.period * sx, w = T.width * sx, tip = T.tip * sy;
        const grad = g.createLinearGradient(x0, 0, x0 + w, 0);
        grad.addColorStop(0, '#d9d6cf'); grad.addColorStop(0.25, '#fbfaf6'); grad.addColorStop(0.8, '#f1efe9'); grad.addColorStop(1, '#cfcbc3');
        g.fillStyle = grad;
        g.beginPath(); g.moveTo(x0, tip); g.lineTo(x0 + w / 2, 0); g.lineTo(x0 + w, tip); g.lineTo(x0 + w, cv.height); g.lineTo(x0, cv.height); g.closePath(); g.fill();
        g.fillStyle = 'rgba(90,80,70,.10)'; g.fillRect(x0, cv.height - 0.12 * sy, w, 0.12 * sy);
      }
    } else if (type === 'wire') {
      // chain-link diamonds between galvanised posts, top rail
      g.strokeStyle = '#a9b1b6'; g.lineWidth = 1.6; const m = 0.06 * sx;
      for (let x = -cv.height; x < cv.width + cv.height; x += m) {
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x + cv.height, cv.height); g.stroke();
        g.beginPath(); g.moveTo(x, cv.height); g.lineTo(x + cv.height, 0); g.stroke();
      }
      g.fillStyle = '#8d969c'; g.fillRect(0, 0, 0.05 * sx, cv.height); g.fillRect(0, 0, cv.width, 0.04 * sy);
    } else {
      // horizontal cedar boards (14 cm) with thin shadow gaps, black aluminium posts and cap
      const bh = 0.14 * sy;
      for (let y = 0, k = 0; y < cv.height; y += bh, k++) {
        const t = 0.88 + r() * 0.2, c = (v) => Math.round(v * t);
        g.fillStyle = `rgb(${c(196)},${c(146)},${c(86)})`; g.fillRect(0, y, cv.width, bh);
        for (let j = 0; j < 18; j++) { g.fillStyle = `rgba(120,80,40,${0.06 + r() * 0.08})`; g.fillRect(r() * cv.width, y + r() * bh, 20 + r() * 60, 1.5); }
        g.fillStyle = 'rgba(60,38,18,.55)'; g.fillRect(0, y + bh - 2, cv.width, 2);
      }
      g.fillStyle = '#1d2024'; g.fillRect(0, 0, 0.09 * sx, cv.height); g.fillRect(0, 0, cv.width, 0.035 * sy);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const pos = [], nor = [], uv = [];
    for (const s of fenceSegs(F.lines)) {
      const a = W(s.ax, s.ay, 0), b = W(s.ax + s.ex, s.ay + s.ey, 0), a1 = W(s.ax, s.ay, H), b1 = W(s.ax + s.ex, s.ay + s.ey, H);
      const n = new THREE.Vector3(s.ey / s.L, 0, s.ex / s.L), u0 = s.u0 / tileW, u1 = (s.u0 + s.L) / tileW;
      for (const [p, u, v] of [[a, u0, 0], [b, u1, 0], [b1, u1, 1], [a, u0, 0], [b1, u1, 1], [a1, u0, 1]]) {
        pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(u, v);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    // see-through types: alpha-to-coverage keeps them visible as half-transparent when far away
    const solid = type === 'wood';
    const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: solid ? 0 : 0.2, alphaToCoverage: !solid, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide, roughness: 0.8, metalness: type === 'wire' ? 0.3 : 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.realMat = mat;
    mesh.userData.ghostMat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: solid ? 0 : 0.2, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide, colorWrite: false, depthWrite: false });
    this.fenceMesh = mesh; this.fence.add(mesh);
    if (this.detailGroup) this.apply();   // only after the scene is fully built
  }

  _houseLabels() {
    const items = [];
    this.site.buildings.forEach((b, i) => {
      if (!b.a) return;
      const nums = [...new Set(b.a.map((a) => a.split(' ')[0]))];
      const txt = nums.length > 2 ? `${nums[0]}–${nums[nums.length - 1].split('-').pop()}` : nums.join(' · ');
      items.push({ i, txt, b });
    });
    const CW = 128, CH = 32, cols = 16, rows = Math.ceil(items.length / cols);
    const cv = document.createElement('canvas'); cv.width = CW * cols; cv.height = CH * Math.max(1, 2 ** Math.ceil(Math.log2(rows)));
    const g = cv.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
    const pos = [], uv = [];
    items.forEach((it, k) => {
      const cx = (k % cols) * CW, cy = Math.floor(k / cols) * CH;
      let fs = 22; g.font = `600 ${fs}px ${FONT}`;
      const w = g.measureText(it.txt).width; if (w > CW - 8) { fs = fs * (CW - 8) / w; g.font = `600 ${fs}px ${FONT}`; }
      g.fillStyle = 'rgba(226,229,233,0.95)'; g.fillText(it.txt, cx + CW / 2, cy + CH / 2 + 1);
      const box = orientedBox(it.b.p);
      let qw = Math.min(box.L * 0.72, box.Wd * 0.45 * (CW / CH));
      qw = Math.min(qw, 11);
      if (qw < 2.5) return;
      const q = quadOnRoof(box, qw, qw * CH / CW, it.b.h + 0.05, [cx / cv.width, 1 - (cy + CH) / cv.height, (cx + CW) / cv.width, 1 - cy / cv.height]);
      q.pos.forEach((p) => pos.push(p.x, p.y, p.z)); q.uv.forEach((u) => uv.push(...u));
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    this.houseLabels = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.houseLabels.renderOrder = 2; this.scene.add(this.houseLabels);
  }

  // ---------------------------------------------------------------- project
  _project() {
    const T = {
      podium: facade({ base: '#93503b', floors: 4, bays: 4, winW: 0.52, winH: 0.58, frame: '#e9e4da', seed: 3, litP: 0.35 }),
      tower: facade({ base: '#8c8177', floors: 4, bays: 4, winW: 0.56, winH: 0.62, frame: '#dcd8d0', balcony: true, seed: 5, litP: 0.3 }),
      social: facade({ base: '#a8693f', floors: 4, bays: 5, winW: 0.5, winH: 0.56, frame: '#efe9dd', seed: 9, litP: 0.4 }),
      commercial: facade({ base: '#6e6a66', floors: 1, bays: 6, storefront: true, seed: 13, aspectH: 0.5 }),
    };
    this.facadeMats = {};
    for (const [k, v] of Object.entries(T)) {
      this.facadeMats[k] = new THREE.MeshStandardMaterial({ map: v.map, emissiveMap: v.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.85 });
    }
    this.roofMat = new THREE.MeshStandardMaterial({ color: 0x9da2a8, roughness: 0.95 });
    const B = { podium: new GeoBuilder(), tower: new GeoBuilder(), social: new GeoBuilder(), commercial: new GeoBuilder(), roof: new GeoBuilder() };
    const edges = [];
    this.site.project.forEach((b, bi) => b.parts.forEach((p, pi) => {
      const owner = { b: bi, p: pi };
      if (p.kind === 'commercial') B.commercial.walls(p.p, 0, p.h, { owner, tileW: 12, tileH: 6 });
      else if (b.social) B.social.walls(p.p, 0, p.h, { owner, tileW: 15, tileH: 12 });
      else {
        const zp = Math.min(12, p.h);
        B.podium.walls(p.p, 0, zp, { owner, tileW: 12, tileH: 12 });
        if (p.h > zp) B.tower.walls(p.p, zp, p.h, { owner, tileW: 12, tileH: 12, vBase: zp });
      }
      B.roof.roof(p.p, p.h, { owner });
      // parapet edge lines
      for (let i = 0; i < p.p.length; i++) {
        const a = p.p[i], c = p.p[(i + 1) % p.p.length];
        edges.push(W(a[0], a[1], p.h), W(c[0], c[1], p.h), W(a[0], a[1], 0), W(a[0], a[1], p.h));
      }
    }));
    this.projectGroup = new THREE.Group(); this.scene.add(this.projectGroup);
    this.projectMeshes = [];
    for (const [k, gb] of Object.entries(B)) {
      if (!gb.pos.length) continue;
      const mesh = new THREE.Mesh(gb.geometry(), k === 'roof' ? this.roofMat : this.facadeMats[k]);
      mesh.castShadow = mesh.receiveShadow = true; mesh.userData.kind = 'project';
      mesh.userData.realMat = mesh.material;
      this.projectGroup.add(mesh); this.projectMeshes.push(mesh); this.pickables.push(mesh);
    }
    const eg = new THREE.BufferGeometry().setFromPoints(edges);
    this.projectEdges = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x3a3430, transparent: true, opacity: 0.35 }));
    this.projectGroup.add(this.projectEdges);
    this._projectLabels();
  }

  _projectLabels() {
    if (this.projectLabels) { this.projectGroup.remove(this.projectLabels); this.projectLabels.traverse((o) => { o.material?.map?.dispose(); o.material?.dispose(); o.geometry?.dispose(); }); }
    const grp = new THREE.Group();
    const st = this.labelStrings || { storeys: 'ét.', commercial: 'RDC commercial' };
    this.site.project.forEach((b) => b.parts.forEach((p) => {
      const box = orientedBox(p.p);
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256;
      const g = cv.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
      const line2 = p.kind === 'commercial' ? `${st.commercial} · ${p.h} m` : `${p.h} m · ${Math.round(p.h / 3)} ${st.storeys}`;
      g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 6;
      g.fillStyle = '#ffffff'; g.font = `800 128px ${FONT}`; g.fillText(b.id, 256, 92);
      g.font = `600 52px ${FONT}`; g.fillStyle = 'rgba(255,255,255,0.92)'; g.fillText(line2, 256, 196);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      let w = Math.min(box.L * 0.85, box.Wd * 0.85 * 2, 34);
      if (p.kind === 'commercial') { w = Math.min(w, 20); box.cx += 0; }
      const q = quadOnRoof(box, w, w / 2, p.h + 0.06, [0, 0, 1, 1]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(q.pos.flatMap((v) => v.toArray()), 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv.flat(), 2));
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.renderOrder = 3; grp.add(m);
    }));
    // B2 commercial podium label sits under the tower roofs: shift it to the exposed corner
    this.projectLabels = grp; this.projectGroup.add(grp);
    grp.visible = this.state.labels && !this.state.flat;
  }

  setLabelStrings(s) { this.labelStrings = s; this._projectLabels(); }

  // ---------------------------------------------------------------- trees
  _trees() {
    const T = this.site.trees, n = T.length;
    const trunkG = new THREE.CylinderGeometry(0.12, 0.2, 1, 6); trunkG.translate(0, 0.5, 0);
    const crownG = new THREE.IcosahedronGeometry(1, 1);
    this.trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x7a5a43, roughness: 1 }), n);
    this.crownMat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
    this.crowns = new THREE.InstancedMesh(crownG, this.crownMat, n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), r = rng(21);
    this.treeHue = new Float32Array(n);
    T.forEach(([x, y, h, rad], i) => {
      m.compose(W(x, y, 0), q, new THREE.Vector3(1, h * 0.78, 1)); this.trunks.setMatrixAt(i, m);
      const e = new THREE.Euler(0, r() * 6.28, 0);
      m.compose(W(x, y, h - rad * 0.9), new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(rad, rad * 1.08, rad)); this.crowns.setMatrixAt(i, m);
      this.treeHue[i] = r();
    });
    this.trunks.castShadow = this.crowns.castShadow = true; this.crowns.receiveShadow = true;
    this.treeGroup = new THREE.Group(); this.treeGroup.add(this.trunks, this.crowns); this.scene.add(this.treeGroup);
    this.season = null;
  }

  /** Hand-placed trees (from photos): tiered spruces and leafy trees with visible trunks and branches. */
  _detailTrees() {
    const G = new THREE.Group(); this.detailGroup = G; this.scene.add(G);
    const T = this.site.detailTrees || []; if (!T.length) return;
    const r = rng(311), up = new THREE.Vector3(0, 1, 0);
    const bark = new THREE.MeshStandardMaterial({ color: 0x5b463a, roughness: 1 });
    // spruce foliage: drooping branch sprays with gaps (alpha-cut), so light shows through like the real trees
    const nc = document.createElement('canvas'); nc.width = 256; nc.height = 256;
    const ng = nc.getContext('2d'), nr = rng(97);
    for (let k = 0; k < 34; k++) {             // ~45-55 % coverage: separate sprays, each a fan of needle strokes
      const sx = nr() * 256, sy = 30 + nr() * 220, len = 30 + nr() * 50;
      ng.strokeStyle = `rgb(${38 + nr() * 14},${66 + nr() * 22},${42 + nr() * 12})`; ng.lineCap = 'round';
      for (let j = 0; j < 14; j++) {
        const a = Math.PI / 2 + (nr() - 0.5) * 1.1, l = len * (0.5 + nr() * 0.5);
        ng.lineWidth = 2 + nr() * 3; ng.beginPath(); ng.moveTo(sx, sy - len * 0.5);
        ng.quadraticCurveTo(sx + Math.cos(a) * l * 0.5, sy - len * 0.5 + Math.sin(a) * l * 0.3, sx + Math.cos(a) * l, sy - len * 0.5 + Math.sin(a) * l);
        ng.stroke();
      }
    }
    const ntex = new THREE.CanvasTexture(nc); ntex.wrapS = THREE.RepeatWrapping; ntex.repeat.set(3, 1); ntex.colorSpace = THREE.SRGBColorSpace;
    const needle = new THREE.MeshStandardMaterial({ map: ntex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 });
    this.dtLeafMat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
    const cyl = (a, b, r0, r1) => {   // tapered branch from a to b (THREE vectors)
      const dir = b.clone().sub(a), L = dir.length();
      const g = new THREE.CylinderGeometry(r1, r0, L, 6); g.translate(0, L / 2, 0);
      const m = new THREE.Mesh(g, bark); m.position.copy(a); m.quaternion.setFromUnitVectors(up, dir.normalize());
      m.castShadow = m.receiveShadow = true; G.add(m);
    };
    const lumps = [];
    for (const t of T) {
      const [x, y] = t.p, base = W(x, y, 0);
      if (t.kind === 'bush') {           // shrub: thin stems from the ground, leafy lumps (bare in winter)
        for (let k = 0; k < 7; k++) {
          const a = r() * 6.28, rr = t.r * (0.4 + r() * 0.5);
          cyl(W(x, y, 0), W(x + Math.cos(a) * rr, y + Math.sin(a) * rr, t.h * (0.6 + r() * 0.4)), 0.05, 0.015);
        }
        for (let k = 0; k < 5; k++) {
          const a = r() * 6.28, rr = t.r * (k ? 0.45 : 0);
          lumps.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr, t.h * (0.45 + r() * 0.2), t.r * (k ? 0.55 : 0.75), t.h, r()]);
        }
        continue;
      }
      if (t.kind === 'spruce') {
        cyl(base, W(x, y, t.h * 0.96), 0.22, 0.05);
        const tiers = 9, H = t.h - t.base;
        for (let i = 0; i < tiers; i++) {
          const k = i / tiers, rad = t.r * (1 - k * 0.9) * (0.85 + r() * 0.3), z0 = t.base + H * k * 0.93, hh = H * 0.2;
          const g = new THREE.ConeGeometry(rad, hh, 12, 1, true); g.translate(0, hh / 2, 0);
          const m = new THREE.Mesh(g, needle); m.position.copy(W(x, y, z0)); m.rotation.y = r() * 6.28;
          m.castShadow = m.receiveShadow = true; G.add(m);
        }
      } else {
        // a few stems from the ground to the crown base, then main branches into the crown
        const stems = t.stems || 2, cb = t.base, [cx, cy] = t.c || t.p;   // crown centre (may lean away from the trunk)
        for (let s = 0; s < stems; s++) {
          const a = (s / stems) * 6.28 + r(), lean = t.r * 0.35;
          const top = W(x + (cx - x) * 0.55 + Math.cos(a) * lean, y + (cy - y) * 0.55 + Math.sin(a) * lean, cb + 1.5);
          cyl(W(x, y, 0), top, 0.32, 0.22);
          for (let k = 0; k < 4; k++) {   // main limbs, then two levels of smaller branches (visible when bare)
            const b = a + (r() - 0.5) * 2.2, rr = t.r * (0.45 + r() * 0.35);
            const end = W(cx + Math.cos(b) * rr, cy + Math.sin(b) * rr, cb + (t.h - cb) * (0.5 + r() * 0.4));
            cyl(top, end, 0.2, 0.09);
            for (let j = 0; j < 3; j++) {
              const c2 = b + (r() - 0.5) * 2.4, r2 = t.r * (0.25 + r() * 0.3);
              const e2 = end.clone().add(W(Math.cos(c2) * r2, Math.sin(c2) * r2, (r() * 0.5 + 0.1) * (t.h - cb) * 0.4));
              cyl(end, e2, 0.08, 0.03);
              for (let i2 = 0; i2 < 2; i2++) {
                const c3 = c2 + (r() - 0.5) * 2, r3 = t.r * (0.12 + r() * 0.15);
                cyl(e2, e2.clone().add(W(Math.cos(c3) * r3, Math.sin(c3) * r3, r() * 1.5 + 0.3)), 0.035, 0.015);
              }
            }
          }
        }
        const H = t.h - cb;
        for (let k = 0; k < 9; k++) {
          const a = r() * 6.28, rr = t.r * (k ? 0.35 + r() * 0.3 : 0), zz = cb + H * (0.45 + (r() - 0.5) * 0.35) + (k ? 0 : H * 0.05);
          lumps.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, zz, t.r * (k ? 0.45 + r() * 0.15 : 0.7), H * 0.5, r()]);
        }
      }
    }
    const lg = new THREE.IcosahedronGeometry(1, 1);
    this.dtCrowns = new THREE.InstancedMesh(lg, this.dtLeafMat, Math.max(1, lumps.length)); this.dtCrowns.count = lumps.length;
    const m = new THREE.Matrix4();
    lumps.forEach(([x, y, z, s, hv], i) => { m.compose(W(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r() * 6.28, 0)), new THREE.Vector3(s, Math.min(s * 1.1, hv * 0.6), s)); this.dtCrowns.setMatrixAt(i, m); });
    this.dtHue = lumps.map((l) => l[5]);
    this.dtCrowns.castShadow = this.dtCrowns.receiveShadow = true;
    G.add(this.dtCrowns);
  }

  setSeason(m, d) {
    const doy = (m - 1) * 30.5 + d;
    let key;
    if (!leafOn(m, d)) key = 'bare';
    else if (doy < 140) key = 'spring';
    else if (doy < 262) key = 'summer';
    else key = 'autumn';
    if (key === this.season) return; this.season = key;
    const n = this.site.trees.length, c = new THREE.Color();
    const pal = {
      spring: ['#9cc46a', '#8fbf5a', '#a9cf78'], summer: ['#5f9a3e', '#4e8a35', '#6aa646', '#58933c'],
      autumn: ['#d98a2b', '#c4562a', '#e0b03a', '#9b3f24', '#7a9a3a'], bare: ['#6b5444'],
    }[key];
    for (let i = 0; i < n; i++) { c.set(pal[Math.floor(this.treeHue[i] * pal.length)]); this.crowns.setColorAt(i, c); }
    this.crowns.instanceColor.needsUpdate = true;
    if (this.dtCrowns) {
      for (let i = 0; i < this.dtHue.length; i++) { c.set(pal[Math.floor(this.dtHue[i] * pal.length)]); this.dtCrowns.setColorAt(i, c); }
      if (this.dtCrowns.instanceColor) this.dtCrowns.instanceColor.needsUpdate = true;
      this.dtCrowns.visible = key !== 'bare';          // bare season: trunks and branches only
    }
    this.crownMat.wireframe = key === 'bare';
    this.crownMat.transparent = key === 'bare'; this.crownMat.opacity = key === 'bare' ? 0.35 : 1;
    this.crownMat.needsUpdate = true;
    this.crowns.castShadow = key !== 'bare';
  }

  // ---------------------------------------------------------------- markers
  _markers() {
    this.pin = new THREE.Group();
    const head = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshStandardMaterial({ color: 0xffc533, emissive: 0xffa500, emissiveIntensity: 0.5, roughness: 0.4 }));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.2, 20), head.material);
    cone.rotation.x = Math.PI; cone.position.y = 1.1; head.position.y = 2.6;
    this.pinHead = head; this.pinBody = new THREE.Group(); this.pinBody.add(head, cone);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.15, 40), new THREE.MeshBasicMaterial({ color: 0xffc533, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    this.pinRing = ring; this.pin.add(this.pinBody, ring); this.pin.visible = false; this.scene.add(this.pin);
    const rayG = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]);
    this.rayLine = new THREE.Line(rayG, new THREE.LineDashedMaterial({ color: 0xffd54a, dashSize: 3, gapSize: 2, transparent: true, opacity: 0.9 }));
    this.rayLine.visible = false; this.scene.add(this.rayLine);
    this.sunPath = new THREE.Group(); this.scene.add(this.sunPath);
  }

  setPin(Pw, nw) {
    if (!Pw) { this.pin.visible = false; this.rayLine.visible = false; return; }
    this.pin.visible = true; this.pin.position.copy(Pw);
    const up = new THREE.Vector3(0, 1, 0);
    this.pinRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nw);
    this.pinRing.position.copy(nw).multiplyScalar(0.05);
    this.pinBody.quaternion.setFromUnitVectors(up, Math.abs(nw.y) > 0.5 ? up : nw.clone().add(up).normalize());
    this.pinN = nw.clone();
  }

  setPinState(lit, night) {
    const col = night ? 0x8090c0 : lit ? 0xffc533 : 0x5868a8;
    this.pinHead.material.color.set(col); this.pinHead.material.emissive.set(night ? 0x203060 : lit ? 0xffa500 : 0x1a2250);
    this.pinRing.material.color.set(col);
    this.rayLine.material.color.set(lit ? 0xffd54a : 0x8090b0);
    this.rayLine.material.opacity = lit ? 0.95 : 0.55;
  }

  setPinScale(s) { this.pinBody.scale.setScalar(s); this.pinRing.scale.setScalar(s); }

  buildSunPath(y, m, d, center, radius, labelFn) {
    this.sunPath.clear();
    if (!this.state.sunPath) return;
    const pts = [];
    for (let min = 0; min <= 1440; min += 4) {
      const s = sunPosition(localToUTC(y, m, d, min), this.lat, this.lon);
      if (s.alt < -1 * deg) continue;
      const v = dirENU(s.az, s.alt);
      pts.push(center.clone().add(W(v[0] * radius, v[1] * radius, v[2] * radius)));
    }
    if (pts.length < 2) return;
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(g, new THREE.LineDashedMaterial({ color: 0xffcc40, dashSize: radius * 0.02, gapSize: radius * 0.015, transparent: true, opacity: 0.85, fog: false, depthWrite: false }));
    line.computeLineDistances(); line.renderOrder = 5; this.sunPath.add(line);
    for (let h = 0; h <= 24; h++) {
      const s = sunPosition(localToUTC(y, m, d, h * 60), this.lat, this.lon);
      if (s.alt < 0) continue;
      const v = dirENU(s.az, s.alt), p = center.clone().add(W(v[0] * radius, v[1] * radius, v[2] * radius));
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
      const c = cv.getContext('2d'); c.font = `700 34px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = 'rgba(30,24,10,0.55)'; c.beginPath(); c.roundRect(14, 10, 100, 44, 22); c.fill();
      c.fillStyle = '#ffd866'; c.fillText(labelFn(h), 64, 33);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, fog: false }));
      sp.position.copy(p); sp.scale.set(radius * 0.09, radius * 0.045, 1); sp.renderOrder = 6; this.sunPath.add(sp);
    }
  }

  // ---------------------------------------------------------------- time & light
  setTime(ms, camera) {
    const s = sunPosition(ms, this.lat, this.lon), mo = moonPosition(ms, this.lat, this.lon), ill = moonIllumination(ms);
    const sv = dirENU(s.az, s.alt), mv = dirENU(mo.az, mo.alt);
    const sunW = W(...sv).normalize(), moonW = W(...mv).normalize();
    const altD = s.alt / deg;
    this.sunInfo = { alt: s.alt, az: s.az, dir: sv, moon: mo, ill };
    // sky
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(sunW);
    u.rayleigh.value = 1.2 + 2.2 * (1 - smooth(0, 25, altD));
    u.turbidity.value = 5 + 5 * (1 - smooth(0, 20, altD));
    const night = 1 - smooth(-12, -1, altD);
    this.nightDome.material.uniforms.night.value = night;
    this.starMat.uniforms.opacity.value = 1 - smooth(-14, -3, altD);
    this.starSpin.rotation.y = -siderealAngle(ms, this.lon);
    // light source: sun or moon
    const dayK = smooth(-4, 12, altD);
    let lightDir = sunW, intensity, color;
    if (altD > -0.8) {
      intensity = 4.8 * smooth(-0.8, 7, altD);
      color = altD < 3 ? lerpC(0xff7a35, 0xffb070, smooth(-0.8, 3, altD)) : lerpC(0xffb070, 0xfff5e8, smooth(3, 14, altD));
    } else if (mo.alt > 2 * deg) {
      lightDir = moonW; intensity = 0.8 * ill.fraction * smooth(2, 12, mo.alt / deg); color = new THREE.Color(0x9fb6ff);
    } else { intensity = 0; color = new THREE.Color(0x000000); }
    this.lightDir = lightDir;
    this.sun.intensity = intensity; this.sun.color.copy(color);
    this.sun.castShadow = intensity > 0.02;
    const warm = 1 - smooth(1, 8, altD);
    this.hemi.color.copy(lerpC(0x24305a, 0xc7dbff, dayK).lerp(new THREE.Color(0xf0b494), warm * dayK * 0.45));
    this.hemi.groundColor.copy(lerpC(0x15130f, 0xbdb7aa, dayK));
    this.hemi.intensity = 0.3 + 0.4 * dayK;
    this.r.toneMappingExposure = 0.45 + 0.35 * dayK;
    // windows at night
    const glow = 1.4 * (1 - smooth(-6, 4, altD));
    for (const mtl of Object.values(this.facadeMats)) mtl.emissiveIntensity = glow;
    // fog / horizon
    const fogC = lerpC(0x0b1222, 0xd3dce6, smooth(-8, 10, altD)).lerp(new THREE.Color(0xe7a77d), warm * smooth(-4, 3, altD) * 0.6);
    this.scene.fog.color.copy(fogC);
    // moon & sun glow placement happen per frame relative to camera (see follow)
    this.moonMat.uniforms.sunDir.value.copy(sunW);
    this.moonMat.uniforms.bright.value = 1.15 - 0.55 * dayK;
    this.moonW = moonW; this.sunW = sunW;
    this.moon.visible = mo.alt > -1 * deg; this.moonHalo.visible = this.moon.visible && altD < -2;
    this.moonHalo.material.opacity = 0.35 * ill.fraction;
    this.sunGlow.visible = altD > -3;
    this.sunGlow.material.color.copy(lerpC(0xff8a3c, 0xfff0d0, smooth(0, 20, altD)));
    this.sunGlow.material.opacity = 0.9 * smooth(-3, 1, altD) * (1 - 0.6 * smooth(8, 40, altD));
    return this.sunInfo;
  }

  follow(camera) {
    const p = camera.position;
    this.sky.position.copy(p); this.nightDome.position.copy(p); this.starTilt.position.copy(p);
    if (this.moonW) {
      this.moon.position.copy(p).addScaledVector(this.moonW, 7000); this.moon.lookAt(p);
      this.moonHalo.position.copy(this.moon.position);
      this.sunGlow.position.copy(p).addScaledVector(this.sunW, 7000);
    }
  }

  // ---------------------------------------------------------------- visibility
  apply() {
    const s = this.state;
    const show3d = !s.flat;
    // existing buildings
    this.existing.material = show3d ? this.existing.userData.realMat : this.ghostMat;
    this.existing.castShadow = show3d || s.flatShadows;
    this.houseLabels.visible = s.labels && show3d;
    // fences
    this.fence.visible = s.fences;
    if (this.fenceMesh) { this.fenceMesh.material = show3d ? this.fenceMesh.userData.realMat : this.fenceMesh.userData.ghostMat; this.fenceMesh.castShadow = show3d || s.flatShadows; }
    // project
    this.projectGroup.visible = s.project;
    for (const m of this.projectMeshes) { m.material = show3d ? m.userData.realMat : this.ghostMat; m.castShadow = show3d || s.flatShadows; }
    this.projectEdges.visible = show3d;
    if (this.projectLabels) this.projectLabels.visible = s.labels && show3d;
    // trees
    this.treeGroup.visible = s.trees && show3d;
    this.detailGroup.visible = s.detailTrees && show3d;
    // ground layers
    const sat = s.base === 'sat' && !!this.satReady;
    this.groundMap.visible = !sat;
    if (this.satGroup) this.satGroup.visible = sat;
    this.planMesh.visible = s.plan;
    this.nameMesh.visible = sat && s.labels;
    this.treeZoneGroup.visible = s.treeZone;
    this.groundBig.material.color.set(sat ? 0x6f7563 : 0xe4ded1);
  }

  /** Raycast pick: returns {point, normal, kind, index, part} or null */
  pick(raycaster) {
    const objs = [];
    if (!this.state.flat) { objs.push(this.existing); if (this.state.project) objs.push(...this.projectMeshes); }
    const hits = objs.length ? raycaster.intersectObjects(objs, false) : [];
    // ground: the exact plane at ground level (the drawn base plane sits slightly lower)
    const g = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    const gd = g ? g.distanceTo(raycaster.ray.origin) : Infinity;
    if (g && gd <= raycaster.far && (!hits.length || gd < hits[0].distance)) return { point: g, normal: new THREE.Vector3(0, 1, 0), kind: 'ground' };
    if (!hits.length) return null;
    const h = hits[0];
    const owner = h.object.geometry.userData.owner[h.faceIndex];
    const n = h.face.normal.clone();
    if (h.object === this.existing) return { point: h.point, normal: n, kind: 'existing', index: owner };
    return { point: h.point, normal: n, kind: 'project', index: owner.b, part: owner.p };
  }
}

function len(pts) { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; }
function along(pts, d) {
  for (let i = 1; i < pts.length; i++) {
    const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (d <= L || i === pts.length - 1) {
      const k = Math.min(1, d / L);
      return { x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, y: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k, ang: Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]) };
    }
    d -= L;
  }
  return { x: pts[0][0], y: pts[0][1], ang: 0 };
}
