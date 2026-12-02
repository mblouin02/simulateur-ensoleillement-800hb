// Google-Maps-like camera controls + first-person "kitchen" look controls.
import * as THREE from 'three';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

/**
 * State: target (world point the camera orbits), distance, heading (0 = looking north, +clockwise),
 * tilt (0 = straight down, PI/2 = horizontal).
 * World axes: x = East, y = Up, z = South (-North).
 */
export class MapControls {
  constructor(camera, dom) {
    this.camera = camera; this.dom = dom;
    this.target = new THREE.Vector3(0, 0, 0);
    this.distance = 500; this.heading = 0; this.tilt = 0.8;
    this.minDist = 8; this.maxDist = 4000; this.maxTilt = THREE.MathUtils.degToRad(84);
    this.enabled = true;
    this.onTap = null; this.onHover = null; this.onChange = null; this.onUserInput = null;
    this.anim = null; this.vel = new THREE.Vector3(); this.pointers = new Map();
    this.ray = new THREE.Raycaster(); this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._bind();
    this.update();
  }

  // ---------------------------------------------------------------- camera
  update() {
    const c = this.camera, h = this.heading, tl = this.tilt;
    const fwd = new THREE.Vector3(Math.sin(h), 0, -Math.cos(h));
    c.position.copy(this.target).addScaledVector(fwd, -this.distance * Math.sin(tl));
    c.position.y += this.distance * Math.cos(tl);
    if (c.position.y < 1.2) c.position.y = 1.2;
    c.rotation.order = 'YXZ';
    c.rotation.set(-(Math.PI / 2 - tl), -h, 0);
    c.updateMatrixWorld();
    this.onChange && this.onChange();
  }

  setState(s) {
    if (s.target) this.target.copy(s.target);
    if (s.distance != null) this.distance = s.distance;
    if (s.heading != null) this.heading = s.heading;
    if (s.tilt != null) this.tilt = s.tilt;
    this.update();
  }
  getState() { return { target: this.target.clone(), distance: this.distance, heading: this.heading, tilt: this.tilt }; }

  flyTo(s, ms = 900, ease = easeInOut, done) {
    const from = this.getState();
    const to = { target: s.target ? s.target.clone() : from.target.clone(), distance: s.distance ?? from.distance,
      heading: s.heading ?? from.heading, tilt: s.tilt ?? from.tilt };
    const dh = wrapPi(to.heading - from.heading);
    this.vel.set(0, 0, 0);
    this.anim = { t0: performance.now(), ms, from, to, dh, ease, done };
  }
  stopAnim() { if (this.anim) { this.anim = null; } }

  tick(now) {
    if (this.anim) {
      const a = this.anim;
      const k = clamp((now - a.t0) / a.ms, 0, 1), e = a.ease(k);
      this.target.lerpVectors(a.from.target, a.to.target, e);
      this.distance = Math.exp(THREE.MathUtils.lerp(Math.log(a.from.distance), Math.log(a.to.distance), e));
      this.heading = a.from.heading + a.dh * e;
      this.tilt = THREE.MathUtils.lerp(a.from.tilt, a.to.tilt, e);
      this.update();
      if (k >= 1) { this.anim = null; a.done && a.done(); }
      return true;
    }
    if (this.vel.lengthSq() > 1e-4 && this.pointers.size === 0) {
      this.target.add(this.vel); this.vel.multiplyScalar(0.9); this.update();
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- helpers
  ndc(x, y) {
    const r = this.dom.getBoundingClientRect();
    return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  }
  groundAt(x, y, h = 0) {
    this.ray.setFromCamera(this.ndc(x, y), this.camera);
    this.plane.constant = -h;
    const p = new THREE.Vector3();
    const hit = this.ray.ray.intersectPlane(this.plane, p);
    if (!hit) return null;
    if (p.distanceTo(this.camera.position) > this.distance * 25) return null; // near horizon
    return p;
  }
  zoomAt(factor, x, y) {
    const nd = clamp(this.distance * factor, this.minDist, this.maxDist);
    const g = x != null ? this.groundAt(x, y, this.target.y) : null;
    if (g) {
      const k = nd / this.distance;
      this.target.x = g.x + (this.target.x - g.x) * k;
      this.target.z = g.z + (this.target.z - g.z) * k;
    }
    this.distance = nd; this.update();
  }
  panBy(dxWorld, dzWorld) { this.target.x += dxWorld; this.target.z += dzWorld; this.update(); }
  rotateBy(dh, dt) { this.heading = wrapPi(this.heading + dh); this.tilt = clamp(this.tilt + dt, 0, this.maxTilt); this.update(); }
  _user() { this.stopAnim(); this.onUserInput && this.onUserInput(); }

  // ---------------------------------------------------------------- events
  _bind() {
    const el = this.dom;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => this._down(e));
    el.addEventListener('pointermove', (e) => this._move(e));
    el.addEventListener('pointerup', (e) => this._up(e));
    el.addEventListener('pointercancel', (e) => this._up(e, true));
    el.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault(); this._user();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      this.zoomAt(Math.exp(dy * 0.0012), e.clientX, e.clientY);
    }, { passive: false });
    el.addEventListener('dblclick', (e) => {
      if (!this.enabled) return;
      const g = this.groundAt(e.clientX, e.clientY, this.target.y);
      if (!g) return;
      const nd = clamp(this.distance * 0.5, this.minDist, this.maxDist), k = nd / this.distance;
      this.flyTo({ target: new THREE.Vector3(g.x + (this.target.x - g.x) * k, this.target.y, g.z + (this.target.z - g.z) * k), distance: nd }, 350);
    });
  }

  _down(e) {
    if (!this.enabled) return;
    this.dom.setPointerCapture(e.pointerId);
    this._user(); this.vel.set(0, 0, 0);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
    const rotate = e.button === 2 || e.button === 1 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey;
    if (this.pointers.size === 1) {
      this.mode = rotate ? 'rotate' : 'pan';
      this.panAnchor = this.groundAt(e.clientX, e.clientY, this.target.y);
      this.moved = false;
    } else if (this.pointers.size === 2) {
      this.mode = 'multi'; this.gesture = null; this.moved = true;
      this._multiInit();
    }
  }

  _multiInit() {
    const [a, b] = [...this.pointers.values()];
    this.m0 = { dist: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    this.mPrev = { ...this.m0 };
    this.panAnchor = this.groundAt(this.m0.mx, this.m0.my, this.target.y);
  }

  _move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) { if (e.pointerType === 'mouse' && this.onHover) this.onHover(e.clientX, e.clientY); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (Math.hypot(p.x - p.x0, p.y - p.y0) > 5) this.moved = true;
    if (!this.moved) return;
    if (this.mode === 'pan') {
      const g = this.panAnchor && this.groundAt(e.clientX, e.clientY, this.target.y);
      if (g) {
        const d = new THREE.Vector3(this.panAnchor.x - g.x, 0, this.panAnchor.z - g.z);
        this.target.add(d); this.vel.copy(d); this.update();
      } else {
        const s = this.distance / this.dom.clientHeight * 1.2, h = this.heading;
        this.panBy((-dx * Math.cos(h) - dy * Math.sin(h)) * s, (-dx * Math.sin(h) + dy * Math.cos(h)) * s);
      }
    } else if (this.mode === 'rotate') {
      this.rotateBy(dx * 0.006, -dy * 0.005);
    } else if (this.mode === 'multi' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const cur = { dist: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      if (!this.gesture) {
        const dDist = Math.abs(cur.dist - this.m0.dist), dAng = Math.abs(wrapPi(cur.ang - this.m0.ang));
        const dMy = cur.my - this.m0.my;
        const va = [...this.pointers.values()].map((q) => q.y - q.y0);
        if (Math.abs(dMy) > 14 && va[0] * va[1] > 0 && dDist < 24 && dAng < 0.12) this.gesture = 'tilt';
        else if (dDist > 10 || dAng > 0.08 || Math.hypot(cur.mx - this.m0.mx, cur.my - this.m0.my) > 10) this.gesture = 'pinch';
      }
      if (this.gesture === 'tilt') {
        this.rotateBy(0, -(cur.my - this.mPrev.my) * 0.006);
      } else if (this.gesture === 'pinch') {
        const f = this.mPrev.dist / Math.max(cur.dist, 1);
        this.heading = wrapPi(this.heading - wrapPi(cur.ang - this.mPrev.ang));
        this.zoomAt(f, cur.mx, cur.my);
        const g = this.panAnchor && this.groundAt(cur.mx, cur.my, this.target.y);
        if (g) { this.target.x += this.panAnchor.x - g.x; this.target.z += this.panAnchor.z - g.z; this.update(); }
      }
      this.mPrev = cur;
    }
  }

  _up(e, cancel) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    const quick = performance.now() - p.t0 < 600;
    if (!cancel && !this.moved && this.pointers.size === 0 && quick && e.button !== 2 && this.onTap) this.onTap(e.clientX, e.clientY);
    if (this.pointers.size === 1 && this.mode === 'multi') {
      const q = [...this.pointers.values()][0];
      q.x0 = q.x; q.y0 = q.y; this.mode = 'pan'; this.moved = true;
      this.panAnchor = this.groundAt(q.x, q.y, this.target.y);
    }
    if (this.mode !== 'pan' || this.vel.length() < 0.05) this.vel.set(0, 0, 0);
  }

  key(e) {
    if (!this.enabled) return false;
    const s = this.distance * 0.08, h = this.heading, step = e.shiftKey;
    const fwd = [Math.sin(h), -Math.cos(h)], right = [Math.cos(h), Math.sin(h)];
    let used = true;
    switch (e.key) {
      case 'ArrowUp': step ? this.rotateBy(0, 0.06) : this.panBy(fwd[0] * s, fwd[1] * s); break;
      case 'ArrowDown': step ? this.rotateBy(0, -0.06) : this.panBy(-fwd[0] * s, -fwd[1] * s); break;
      case 'ArrowLeft': step ? this.rotateBy(-0.08, 0) : this.panBy(-right[0] * s, -right[1] * s); break;
      case 'ArrowRight': step ? this.rotateBy(0.08, 0) : this.panBy(right[0] * s, right[1] * s); break;
      case '+': case '=': this.flyTo({ distance: clamp(this.distance / 1.6, this.minDist, this.maxDist) }, 250); break;
      case '-': case '_': this.flyTo({ distance: clamp(this.distance * 1.6, this.minDist, this.maxDist) }, 250); break;
      case 'n': case 'N': this.flyTo({ heading: 0 }, 600); break;
      case 'u': case 'U': this.flyTo({ tilt: this.tilt > 0.15 ? 0 : 0.95 }, 700); break;
      default: used = false;
    }
    if (used) this._user();
    return used;
  }
}

/** First-person look-around (kitchen view). Drag = grab the world (Street-View style). */
export class LookControls {
  constructor(camera, dom) {
    this.camera = camera; this.dom = dom; this.enabled = false;
    this.yaw = 0; this.pitch = 0; this.fov = 62; this.position = new THREE.Vector3();
    this.pointers = new Map(); this.hold = { yaw: 0, pitch: 0 }; this.anim = null;
    dom.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      dom.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2) { const [a, b] = [...this.pointers.values()]; this.pd = Math.hypot(a.x - b.x, a.y - b.y); }
      this.anim = null;
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this.enabled) return;
      const p = this.pointers.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size === 1) {
        const k = THREE.MathUtils.degToRad(this.fov) / (this.viewH || dom.clientHeight);
        this.yaw += dx * k; this.pitch = clamp(this.pitch + dy * k, -1.2, 1.35);
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pd) this.fov = clamp(this.fov * this.pd / d, 20, 90); this.pd = d;
      }
      this.update();
    });
    const up = (e) => { this.pointers.delete(e.pointerId); this.pd = null; };
    dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up);
    dom.addEventListener('wheel', (e) => {
      if (!this.enabled) return; e.preventDefault();
      this.fov = clamp(this.fov * Math.exp(e.deltaY * 0.001), 20, 90); this.update();
    }, { passive: false });
  }
  set(pos, yaw, pitch = 0.05) { this.position.copy(pos); this.yaw = yaw; this.pitch = pitch; this.update(); }
  update() {
    const c = this.camera;
    c.position.copy(this.position);
    c.rotation.order = 'YXZ'; c.rotation.set(this.pitch, this.yaw, 0);
    if (this.applyFov) this.applyFov(this.fov);
    else if (Math.abs(c.fov - this.fov) > 0.01) { c.fov = this.fov; c.updateProjectionMatrix(); }
    c.updateMatrixWorld();
  }
  tick(dt) {
    if (!this.enabled) return false;
    if (this.hold.yaw || this.hold.pitch) {
      this.yaw += this.hold.yaw * dt * 0.9; this.pitch = clamp(this.pitch + this.hold.pitch * dt * 0.7, -1.2, 1.35);
      this.update(); return true;
    }
    return false;
  }
  key(e, down) {
    if (!this.enabled) return false;
    const map = { ArrowLeft: ['yaw', 1], ArrowRight: ['yaw', -1], ArrowUp: ['pitch', 1], ArrowDown: ['pitch', -1] };
    if (map[e.key]) { this.hold[map[e.key][0]] = down ? map[e.key][1] : 0; return true; }
    if (down && (e.key === '+' || e.key === '=')) { this.fov = clamp(this.fov / 1.2, 20, 90); this.update(); return true; }
    if (down && (e.key === '-' || e.key === '_')) { this.fov = clamp(this.fov * 1.2, 20, 90); this.update(); return true; }
    return false;
  }
}

export { easeInOut, clamp, wrapPi };
