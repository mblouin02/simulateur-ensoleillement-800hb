// Exact shade analysis: rays from a point toward the sun, tested against extruded footprints
// (prisms) and tree canopies (spheres). Independent of the GPU shadow map, so results do not
// depend on screen resolution.
import { sunPosition, localToUTC, sunTimes, solstice, dirENU } from './astro.js';

export class ShadeEngine {
  constructor(site) {
    this.lat = site.origin.lat; this.lon = site.origin.lon;
    this.existing = site.buildings.map((b, i) => makePrism(b.p, b.h, 'e' + i));
    this.project = [];
    for (const b of site.project) for (const p of b.parts) this.project.push(makePrism(p.p, p.h, b.id));
    const F = site.fences;
    this.fences = F ? { h: F.h, segs: fenceSegs(F.lines) } : null;
    this.trees = site.trees.map(([x, y, h, r]) => ({ x, y, z: h - r * 0.9, r: r * 0.92 }));
    // hand-placed detailed trees: spruces = 3 stacked spheres along the cone (evergreen), leafy = 3 spheres
    this.dtEver = []; this.dtLeafy = [];
    for (const t of site.detailTrees || []) {
      const [x, y] = t.p, H = t.h - t.base;
      if (t.kind === 'bush') { for (const [dz, s] of [[0.4, 0.9], [0.7, 0.7]]) this.dtLeafy.push({ x, y, z: t.base + H * dz, r: t.r * s }); continue; }
      if (t.kind === 'spruce') for (const [k, s] of [[0.22, 0.85], [0.5, 0.6], [0.75, 0.35]]) this.dtEver.push({ x, y, z: t.base + H * k, r: t.r * s });
      else { const [cx, cy] = t.c || t.p; for (const [dz, s] of [[0.35, 0.8], [0.6, 0.85], [0.82, 0.6]]) this.dtLeafy.push({ x: cx, y: cy, z: t.base + H * dz, r: t.r * s }); }
    }
  }

  /** Is point P (x,y,z) shaded for unit direction d (E,N,U)? returns 0 lit, 1 by existing/self, 2 by project only */
  test(P, d, n, opts) {
    if (d[2] <= 0) return 1;
    if (n && n[0] * d[0] + n[1] * d[1] + n[2] * d[2] <= 0.0) return 1; // surface faces away from the sun
    if (hitAny(this.existing, P, d)) return 1;
    if (opts.fences !== false && hitFences(this.fences, P, d, opts.fenceType)) return 1;
    if (opts.trees && opts.leaf !== false && hitTrees(this.trees, P, d)) return 1;
    if (opts.trees && opts.detailTrees !== false) {
      if (hitSparse(this.dtEver, P, d, 0.5)) return 1;
      if (opts.leaf !== false && hitTrees(this.dtLeafy, P, d)) return 1;
    }
    if (hitAny(this.project, P, d)) return 2;
    return 0;
  }

  /** Analyse one local date. step = minutes. */
  day(P, n, y, m, d, opts, step = 1) {
    const st = sunTimes(y, m, d, this.lat, this.lon);
    const res = { y, m, d, rise: st.rise, set: st.set, step, samples: [] };
    if (st.rise === null || st.set === null) return res;
    const t0 = Math.ceil(st.rise), t1 = Math.floor(st.set);
    const tOpts = { ...opts, leaf: leafOn(m, d) };
    let withMin = 0, woMin = 0;
    const samples = new Uint8Array(Math.max(0, Math.floor((t1 - t0) / step) + 1));
    for (let i = 0; i < samples.length; i++) {
      const min = t0 + i * step;
      const s = sunPosition(localToUTC(y, m, d, min), this.lat, this.lon);
      const dir = dirENU(s.az, Math.max(s.alt, 0.0015));
      const r = this.test(P, dir, n, tOpts);
      samples[i] = r;
      if (r) withMin += step;
      if (r === 1) woMin += step;
    }
    res.t0 = t0; res.samples = samples;
    res.daylight = st.set - st.rise;
    res.shadeWith = withMin; res.shadeWithout = woMin;
    res.intervalsWith = intervals(samples, t0, step, (v) => v > 0);
    res.intervalsWithout = intervals(samples, t0, step, (v) => v === 1);
    res.intervalsAdded = intervals(samples, t0, step, (v) => v === 2);
    return res;
  }

  /** 15-row table: 1st of each month, both solstices, selected day. */
  table(P, n, y, m, d, opts) {
    const rows = [];
    for (let mo = 1; mo <= 12; mo++) rows.push({ kind: 'month', y, m: mo, d: 1 });
    rows.push({ kind: 'summer', y, m: 6, d: solstice(y, 6) });
    rows.push({ kind: 'winter', y, m: 12, d: solstice(y, 12) });
    rows.push({ kind: 'selected', y, m, d });
    rows.sort((a, b) => (a.m - b.m) || (a.d - b.d) || (a.kind === 'selected' ? 1 : -1));
    return rows.map((r) => ({ ...r, res: this.day(P, n, r.y, r.m, r.d, opts, 1) }));
  }

  /** Whole-year daily totals at coarser step (for the annual chart). */
  year(P, n, y, opts, step = 6) {
    const out = [];
    for (const r of this.yearIter(P, n, y, opts, step)) out.push(r);
    return out;
  }

  *yearIter(P, n, y, opts, step = 6) {
    const start = Date.UTC(y, 0, 1);
    for (let i = 0; i < 366; i++) {
      const dt = new Date(start + i * 864e5);
      if (dt.getUTCFullYear() !== y) break;
      const r = this.day(P, n, y, dt.getUTCMonth() + 1, dt.getUTCDate(), opts, step);
      yield { m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), daylight: r.daylight || 0, with: r.shadeWith || 0, without: r.shadeWithout || 0 };
    }
  }

  /** Same as year() but yields to the browser every few days so the UI stays fluid. */
  async yearAsync(P, n, y, opts, step = 6, isStale = () => false) {
    const out = [], it = this.yearIter(P, n, y, opts, step);
    for (;;) {
      for (let k = 0; k < 20; k++) { const r = it.next(); if (r.done) return out; out.push(r.value); }
      await new Promise((res) => setTimeout(res, 0));
      if (isStale()) return null;
    }
  }
}

/** Deciduous foliage present? (Montréal: ~May 1 → ~Nov 1) */
export function leafOn(m, d) {
  const doy = m * 31 + d;
  return doy >= 5 * 31 + 1 && doy < 11 * 31 + 1;
}

function intervals(samples, t0, step, pred) {
  const out = []; let s = null;
  for (let i = 0; i < samples.length; i++) {
    const on = pred(samples[i]);
    if (on && s === null) s = t0 + i * step;
    if (!on && s !== null) { out.push([s, t0 + i * step]); s = null; }
  }
  if (s !== null) out.push([s, t0 + samples.length * step]);
  return out;
}

/** Backyard fence types, shared by the renderer and the shade test so both agree exactly.
 *  Along the fence, a repeating pattern of solid parts (`width`) every `period` metres.
 *  wire: 5 ft chain-link, vertical wires ~15 % coverage; picket: 5 ft, 9 cm pickets / 9 cm gaps (50 %),
 *  pointed tops; wood: 6 ft solid boards (100 %). */
export const FENCE_TYPES = {
  wire: { h: 1.52, period: 0.06, width: 0.009, tip: 0 },
  picket: { h: 1.52, period: 0.18, width: 0.09, tip: 0.06 },
  wood: { h: 1.83, period: 1, width: 1, tip: 0 },
};
export const PICKET = FENCE_TYPES.picket;

/** Fence polylines -> straight segments, each with its distance along the line (u0) for picket phase. */
export function fenceSegs(lines) {
  const out = [];
  for (const l of lines) {
    let u = 0;
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1], b = l[i], ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey);
      if (L < 0.05) continue;
      out.push({ ax: a[0], ay: a[1], ex, ey, L, u0: u, cx: a[0] + ex / 2, cy: a[1] + ey / 2, R: L / 2 });
      u += L;
    }
  }
  return out;
}

/** Does the ray from P toward d hit a picket (not a gap)? */
function hitFences(F, P, d, type) {
  const T = FENCE_TYPES[type] || PICKET, FH = T.h;
  if (!F || P[2] >= FH) return false;
  const hl = Math.hypot(d[0], d[1]);
  if (hl < 1e-9) return false;
  const ux = d[0] / hl, uy = d[1] / hl, slope = d[2] / hl, Lmax = (FH - P[2]) / slope;
  const { period, width, tip } = T;
  for (const s of F.segs) {
    const vx = s.cx - P[0], vy = s.cy - P[1], tc = vx * ux + vy * uy;
    if (tc < -s.R || tc > Lmax + s.R || Math.abs(vx * uy - vy * ux) > s.R) continue;
    const den = ux * s.ey - uy * s.ex;
    if (Math.abs(den) < 1e-12) continue;
    const wx = s.ax - P[0], wy = s.ay - P[1];
    const t = (wx * s.ey - wy * s.ex) / den, k = (wx * uy - wy * ux) / den;
    if (t <= 1e-4 || t > Lmax || k < 0 || k > 1) continue;
    const ph = (s.u0 + k * s.L) % period;
    if (ph > width) continue;                                        // through a gap
    const top = FH - (tip ? tip * Math.abs(ph - width / 2) / (width / 2) : 0);  // pointed top (pickets)
    if (P[2] + t * slope <= top) return true;
  }
  return false;
}

function makePrism(poly, h, id) {
  const n = poly.length, xs = new Float64Array(n), ys = new Float64Array(n);
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { xs[i] = poly[i][0]; ys[i] = poly[i][1]; cx += xs[i]; cy += ys[i]; }
  cx /= n; cy /= n;
  let R = 0;
  for (let i = 0; i < n; i++) R = Math.max(R, Math.hypot(xs[i] - cx, ys[i] - cy));
  return { xs, ys, n, h, cx, cy, R, id };
}

function hitAny(list, P, d) {
  const hl = Math.hypot(d[0], d[1]);
  if (hl < 1e-9) return false; // sun at zenith: nothing above us in our model
  const ux = d[0] / hl, uy = d[1] / hl, slope = d[2] / hl;
  for (let k = 0; k < list.length; k++) {
    const b = list[k];
    if (P[2] >= b.h) continue;
    const L = (b.h - P[2]) / slope;            // horizontal distance where the ray clears the roof
    const vx = b.cx - P[0], vy = b.cy - P[1];
    const t = vx * ux + vy * uy;
    if (t < -b.R || t > L + b.R) continue;
    if (Math.abs(vx * uy - vy * ux) > b.R) continue;
    if (rayPrism(b, P[0], P[1], ux, uy, L)) return true;
  }
  return false;
}

function rayPrism(b, px, py, ux, uy, L) {
  const { xs, ys, n } = b;
  // inside footprint (below roof)?
  let ins = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    if ((ys[i] > py) !== (ys[j] > py) && px < (xs[j] - xs[i]) * (py - ys[i]) / (ys[j] - ys[i]) + xs[i]) ins = !ins;
  }
  if (ins) return true;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = xs[j], ay = ys[j], ex = xs[i] - ax, ey = ys[i] - ay;
    const den = ux * ey - uy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const wx = ax - px, wy = ay - py;
    const t = (wx * ey - wy * ex) / den;
    const s = (wx * uy - wy * ux) / den;
    if (t > 1e-4 && t <= L && s >= 0 && s <= 1) return true;
  }
  return false;
}

/** Like hitTrees but each crown only blocks `cover` of the rays: pass/block is decided by a hash of the
 *  0.35 m cell where the ray crosses the crown centre plane, so the shade is dappled and stable over time. */
function hitSparse(list, P, d, cover) {
  for (let k = 0; k < list.length; k++) {
    const c = list[k];
    const mx = P[0] - c.x, my = P[1] - c.y, mz = P[2] - c.z;
    const bq = mx * d[0] + my * d[1] + mz * d[2];
    const cq = mx * mx + my * my + mz * mz - c.r * c.r;
    if (cq > 0 && bq > 0) continue;
    if (bq * bq - cq < 0) continue;
    const t = -bq, qx = Math.floor((P[0] + d[0] * t) / 0.35), qy = Math.floor((P[1] + d[1] * t) / 0.35), qz = Math.floor((P[2] + d[2] * t) / 0.35);
    let h = (qx * 73856093) ^ (qy * 19349663) ^ (qz * 83492791) ^ (k * 2654435761);
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    if ((h >>> 0) / 4294967296 < cover) return true;
  }
  return false;
}

function hitTrees(list, P, d) {
  for (let k = 0; k < list.length; k++) {
    const c = list[k];
    const mx = P[0] - c.x, my = P[1] - c.y, mz = P[2] - c.z;
    const bq = mx * d[0] + my * d[1] + mz * d[2];
    const cq = mx * mx + my * my + mz * mz - c.r * c.r;
    if (cq > 0 && bq > 0) continue;
    if (bq * bq - cq >= 0) return true;
  }
  return false;
}
