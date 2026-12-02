import * as THREE from 'three';
import { World, W } from './world.js';
import { ShadeEngine } from './shade.js';
import { MapControls, LookControls, easeInOut, clamp } from './controls.js';
import * as A from './astro.js';
import { exportVRImage, exportVRVideo, vrVideoSupported } from './vr.js';
import { t, getLang, setLang, applyI18n, fmtDur, fmtClock, fmtDate } from './i18n.js';

const $ = (id) => document.getElementById(id);
const deg = Math.PI / 180;
const mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
const SPEEDS = [15, 30, 60, 120, 240];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const S = {
  y: 2026, m: 1, d: 1, minutes: 720, playing: false, speed: 60, full24: false,
  sel: null, kitchen: null, analysis: null, year: null, times: null,
};
let site, renderer, scene, camera, world, engine, controls, look, raycaster;
let kTween = null, hashTimer = null, analysisTimer = null, hoverT = 0, introRunning = false;

// ---------------------------------------------------------------- boot
const bar = (p) => { $('ldbar').style.width = `${p}%`; };
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

async function boot() {
  document.documentElement.lang = getLang();
  applyI18n(); $('btnLang').textContent = getLang() === 'fr' ? 'EN' : 'FR';
  bar(10);
  const res = await fetch('data/site.json');
  site = await res.json();
  bar(35);
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
  await nextFrame();

  renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.75 : 2));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xd3dce6, 1600, 9500);
  camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.5, 12000);
  raycaster = new THREE.Raycaster();
  bar(55); await nextFrame();

  world = new World(renderer, scene, site, { mobile });
  world.setLabelStrings({ storeys: t('storeys'), commercial: t('commercial') });
  world.setTreeZoneText(t('treeZoneLabel'));
  bar(80); await nextFrame();
  engine = new ShadeEngine(site);
  controls = new MapControls(camera, renderer.domElement);
  look = new LookControls(camera, renderer.domElement);
  controls.onTap = onTap; controls.onHover = onHover;
  controls.onUserInput = () => { if (introRunning) endIntro(); hideTooltip(); closePopovers(); };
  controls.onChange = () => { updateCompass(); scheduleHash(); };
  bar(92);

  wireUI();
  addEventListener('resize', onResize);
  const fromHash = readHash();
  if (!fromHash) {
    const now = A.utcToLocal(Date.now());
    S.y = now.y; S.m = now.m; S.d = now.d; S.minutes = now.minutes;
    const sp = A.sunPosition(Date.now(), site.origin.lat, site.origin.lon);
    setDate(S.y, S.m, S.d, true);
    if (sp.alt < 3 * deg) { S.minutes = 14 * 60; setTimeout(() => toast(getLang() === 'fr' ? 'Il fait nuit en ce moment : affichage à 14 h. Touchez « Maintenant » pour voir le ciel étoilé.' : 'It is night right now: showing 2 pm. Tap “Now” to see the night sky.', 5200), 3600); }
    updateTime();
  }
  world.apply();
  if (world.state.base === 'sat') setBase('sat');
  bar(100);
  // preview deployments (repo name ending in -dev) get a visible badge
  if (/-dev\//.test(location.pathname)) {
    const bd = document.createElement('div'); bd.textContent = getLang() === 'fr' ? 'APERÇU — version de test' : 'PREVIEW — test version';
    bd.style.cssText = 'position:fixed;left:50%;top:calc(4px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:60;background:#e5484d;color:#fff;font:700 11px Inter,system-ui,sans-serif;letter-spacing:.06em;padding:3px 10px;border-radius:10px;pointer-events:none';
    document.body.appendChild(bd);
  }
  // scripted demos / recordings only (page opened with ?demo): expose a handle to drive the app
  if (new URLSearchParams(location.search).has('demo')) {
    window.__sim = { S, A, site, world, controls, look, camera, engine, W, deg, speedLabel, setDate, setMinutes, setPlaying, setFlat, setBase,
      enterKitchen, exitKitchen, clearSelection, facadeFor, kitchenPose, rebuildSunPath,
      replayIntro: () => { const f = $('fade'); f.style.transition = 'none'; f.classList.remove('out'); void f.offsetWidth; f.style.transition = ''; intro(); },
      project: (x, y, z = 0) => { const v = W(x, y, z).project(camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight, v.z < 1]; } };
  }
  requestAnimationFrame(frame);
  await nextFrame(); await nextFrame();
  $('loader').classList.add('gone');
  if (fromHash) { $('fade').classList.add('out'); } else intro();
}

// ---------------------------------------------------------------- intro
function overviewState() {
  return { target: W(0, -45, 0), distance: mobile ? 720 : 560, heading: 0, tilt: 0.72 };
}
function intro() {
  // street-level view on rue Meilleur, looking across the houses toward the project
  const [sx, sy] = site.intro.street, C = world.lotCentroid;
  const dx = C[0] - sx, dy = C[1] - sy, L = Math.hypot(dx, dy);
  const heading = Math.atan2(dx, dy);
  controls.setState({ target: W(sx + dx / L * 16, sy + dy / L * 16, 3), distance: 20, heading, tilt: 1.45 });
  introRunning = true;
  $('fade').classList.add('out');
  $('skip').classList.add('show');
  setTimeout(() => {
    if (!introRunning) return;
    controls.flyTo(overviewState(), 2000, easeInOut, () => endIntro(true));
  }, 1000);
}
function endIntro(natural) {
  if (!introRunning) return;
  introRunning = false; $('skip').classList.remove('show');
  if (!natural) { controls.stopAnim(); controls.setState(overviewState()); }
  $('fade').classList.add('out');
}

// ---------------------------------------------------------------- frame loop
let last = performance.now();
function frame(now) {
  if (S.exporting) { requestAnimationFrame(frame); return; }
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (S.playing) advance(dt);
  if (S.kitchen) syncKitchenRect();
  if (S.kitchen) updateFrameShade();
  if (kTween) stepKTween(now);
  else if (S.kitchen) look.tick(dt);
  else controls.tick(now);
  world.follow(camera);
  if (S.kitchen || kTween) {
    const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
    world.fitShadow(camera.position.clone().addScaledVector(fwd, 140), 300);
  } else {
    const half = clamp(controls.distance * (0.55 + 1.1 * Math.sin(controls.tilt)), 45, 700);
    world.fitShadow(controls.target, half);
  }
  world.starMat.uniforms.time.value = now / 1000;
  if (world.pin.visible) {
    const s = S.kitchen ? 0.4 : clamp(controls.distance / 160, 0.5, 5);
    world.setPinScale(s);
    world.pinRing.scale.setScalar(s * (1 + 0.25 * Math.sin(now / 280)));
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

function onResize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  kRectKey = '';
  if (S.analysis) { drawTimeline(); drawAnnual(); }
}

// ---------------------------------------------------------------- time
const msNow = () => A.localToUTC(S.y, S.m, S.d, S.minutes);
function range() {
  if (S.full24 || !S.times.rise) return [0, 1439];
  return [Math.max(0, Math.floor(S.times.rise) - 20), Math.min(1439, Math.ceil(S.times.set) + 20)];
}
function setDate(y, m, d, silent) {
  S.y = y; S.m = m; S.d = d;
  S.times = A.sunTimes(y, m, d, site.origin.lat, site.origin.lon);
  world.setSeason(m, d);
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  $('dateInput').value = iso;
  $('dateLabel').textContent = `${fmtDate(m, d, true)} ${y}`;
  const doy = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 864e5);
  const ylen = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 864e5;
  $('dslider').max = ylen - 1; $('dslider').value = doy;
  updateRange();
  rebuildSunPath();
  if (!silent) { updateTime(); scheduleAnalysis(); }
}
function updateRange() {
  const [a, b] = range();
  const ts = $('tslider'); ts.min = a; ts.max = b;
  if (S.full24) { $('tMin').textContent = '0 h'; $('tMax').textContent = '24 h'; }
  else { $('tMin').textContent = fmtClock(S.times.rise); $('tMax').textContent = fmtClock(S.times.set); }
  $('btn24').classList.toggle('on', S.full24);
}
function setMinutes(min) {
  const [a, b] = range();
  if (!S.full24 && (min < a || min > b)) { S.full24 = true; updateRange(); }
  S.minutes = clamp(min, 0, 1439.9);
  updateTime();
}
function advance(dt) {
  const [a, b] = range();
  let m = S.minutes + S.speed * dt;
  if (m > b) m = a + (m - b);
  S.minutes = m; updateTime();
}
function updateTime() {
  const ms = msNow();
  const info = world.setTime(ms);
  const lt = A.utcToLocal(ms);
  $('clock').textContent = fmtClock(S.minutes).replace(' h ', ':');
  const dst = A.isDST(ms);
  $('tz').textContent = getLang() === 'fr' ? (dst ? 'HAE' : 'HNE') : (dst ? 'EDT' : 'EST');
  if (document.activeElement !== $('tslider')) $('tslider').value = Math.round(S.minutes);
  const altD = info.alt / deg, azD = (info.az / deg + 360) % 360;
  $('sunTxt').textContent = altD > -0.83 ? `${Math.round(altD)}° · ${cardinal(azD)}` : t('night');
  const ill = info.ill, malt = info.moon.alt / deg;
  $('moonTxt').textContent = `${Math.round(ill.fraction * 100)} %${malt > 0 ? ` · ${Math.round(malt)}°` : ''}`;
  drawMoonIcon(ill);
  updatePinState();
  drawTimelineCursor();
  void lt;
  scheduleHash();
}
function cardinal(az) {
  const fr = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'], en = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return (getLang() === 'fr' ? fr : en)[Math.round(az / 45) % 8];
}
function drawMoonIcon(ill) {
  // waxing (phase<.5): lit on the right in the northern hemisphere
  const p = ill.phase, f = ill.fraction, el = $('moonIcon');
  const lit = '#f4f1e6', dark = '#2a3142';
  const pct = Math.round(f * 100);
  el.style.background = p < 0.5
    ? `linear-gradient(90deg, ${dark} ${100 - pct}%, ${lit} ${100 - pct}%)`
    : `linear-gradient(90deg, ${lit} ${pct}%, ${dark} ${pct}%)`;
  el.style.boxShadow = '0 0 6px rgba(255,255,240,.35)';
}

// ---------------------------------------------------------------- selection & analysis
function toENU(v) { return [v.x, -v.z, v.y]; }
function onTap(x, y) {
  if (S.kitchen || introRunning) return;
  raycaster.setFromCamera(controls.ndc(x, y), camera);
  const hit = world.pick(raycaster);
  if (!hit) return;
  selectHit(hit);
}
function selectHit(hit) {
  const n = toENU(hit.normal).map((v) => v);
  const p = toENU(hit.point);
  const P = [p[0] + n[0] * 0.05, p[1] + n[1] * 0.05, Math.max(0.05, p[2] + n[2] * 0.05)];
  let title, sub, bi = null;
  const zTxt = `${t('height')} ${p[2].toFixed(1).replace('.', getLang() === 'fr' ? ',' : '.')} m`;
  if (hit.kind === 'existing') {
    const b = site.buildings[hit.index]; bi = hit.index;
    title = b.a ? b.a[0] : (getLang() === 'fr' ? 'Bâtiment' : 'Building');
    sub = `${Math.abs(n[2]) > 0.5 ? t('pointRoof') : t('pointWall')} · ${zTxt}`;
  } else if (hit.kind === 'project') {
    const b = site.project[hit.index]; title = `${b.id} · ${b.parts[hit.part].h} m`; sub = t('pointProject');
  } else {
    title = t('pointGround');
    const near = nearestAddress(p);
    sub = near ? (getLang() === 'fr' ? `près du ${near}` : `near ${near}`) : `${p[0].toFixed(0)}, ${p[1].toFixed(0)}`;
  }
  S.sel = { P, n, Pw: hit.point.clone(), nw: hit.normal.clone(), title, sub, bi, kind: hit.kind };
  world.setPin(hit.point, hit.normal);
  document.body.classList.add('has-point');
  rebuildSunPath();
  updatePinState();
  runAnalysis();
  setSheet(false);
  scheduleHash();
}
function nearestAddress(p) {
  let best = null, bd = 30;
  for (const b of site.buildings) {
    if (!b.a) continue;
    const c = b.p[0], d0 = Math.hypot(c[0] - p[0], c[1] - p[1]);
    if (d0 > 60) continue;
    const d = distPoly(p, b.p);
    if (d < bd) { bd = d; best = b.a[0]; }
  }
  return best;
}
function distPoly(p, poly) {
  let m = 1e9;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dy = b[1] - a[1];
    const L = dx * dx + dy * dy, k = L ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L, 0, 1) : 0;
    m = Math.min(m, Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy));
  }
  return m;
}
function clearSelection() {
  S.sel = null; S.analysis = null; S.year = null; world.setPin(null);
  document.body.classList.remove('has-point');
  setSheet(false);
  rebuildSunPath(); renderPanel(); scheduleHash();
}
// ---- mobile bottom sheet: open/close, with the phone's Back button collapsing it
const sheetMQ = matchMedia('(max-width: 760px)');
function setSheet(open) {
  const panel = $('panel'), isOpen = panel.classList.contains('open');
  if (open && (!sheetMQ.matches || panel.classList.contains('empty'))) return;
  if (open === isOpen) return;
  if (open) {
    panel.classList.add('open'); document.body.classList.add('sheet-open');
    history.pushState({ sheet: 1 }, '');
  } else if (history.state && history.state.sheet) history.back(); // popstate collapses it
  else collapseSheet();
}
function collapseSheet() { $('panel').classList.remove('open'); document.body.classList.remove('sheet-open'); }
function updateSheetTop() {
  const r = $('top').getBoundingClientRect();
  document.documentElement.style.setProperty('--sheet-top', `${Math.round(r.bottom + 8)}px`);
}
function updatePinState() {
  if (!S.sel || !world.sunInfo) return;
  const info = world.sunInfo, night = info.alt < 0;
  const dir = A.dirENU(info.az, Math.max(info.alt, 0.002));
  let lit = false;
  if (!night) {
    const r = engine.test(S.sel.P, dir, S.sel.n, { trees: $('tgTreesCalc').checked, leaf: world.season !== 'bare', detailTrees: world.state.detailTrees, fences: $('tgTreesCalc').checked && world.state.fences, fenceType: world.state.fenceType });
    lit = world.state.project ? r === 0 : r !== 1;
  }
  world.setPinState(lit, night);
  const el = $('pStatus');
  if (el) { el.className = `status ${night ? 'night' : lit ? 'lit' : 'shade'}`; el.textContent = night ? t('night') : lit ? `☀ ${t('lit')}` : t('shaded'); }
  // sun ray
  if (!night && !S.kitchen) {
    const sw = W(...dir).normalize();
    const g = world.rayLine.geometry, pos = g.attributes.position;
    pos.setXYZ(0, S.sel.Pw.x, S.sel.Pw.y, S.sel.Pw.z);
    const e = S.sel.Pw.clone().addScaledVector(sw, 400);
    pos.setXYZ(1, e.x, e.y, e.z); pos.needsUpdate = true; g.computeBoundingSphere();
    world.rayLine.computeLineDistances(); world.rayLine.visible = true;
  } else world.rayLine.visible = false;
}
function scheduleAnalysis() {
  if (!S.sel) return;
  clearTimeout(analysisTimer); analysisTimer = setTimeout(runAnalysis, 120);
}
function runAnalysis() {
  if (!S.sel) { renderPanel(); return; }
  const opts = { trees: $('tgTreesCalc').checked, detailTrees: world.state.detailTrees, fences: $('tgTreesCalc').checked && world.state.fences, fenceType: world.state.fenceType };
  const { P, n } = S.sel;
  const day = engine.day(P, n, S.y, S.m, S.d, opts, 1);
  const table = engine.table(P, n, S.y, S.m, S.d, opts);
  S.analysis = { day, table };
  renderPanel();
  const key = `${P.join()}|${S.y}|${opts.trees}|${opts.fences}|${opts.fenceType}|${opts.detailTrees}`;
  if (S.year && S.year.key === key) { drawAnnual(); return; }
  S.year = null;
  const token = (S.yearToken = (S.yearToken || 0) + 1);
  engine.yearAsync(P, n, S.y, opts, 6, () => token !== S.yearToken).then((data) => {
    if (!data || token !== S.yearToken || !S.sel) return;
    S.year = { key, data };
    drawAnnual();
  });
}

function renderPanel() {
  const panel = $('panel'), body = $('pbody');
  if (!S.sel || !S.analysis) {
    panel.classList.add('empty');
    body.innerHTML = `<div class="hint"><div class="dot"><svg class="i" viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg></div><div>${t('hintTap')}</div></div>`;
    return;
  }
  panel.classList.remove('empty');
  const { day, table } = S.analysis, sel = S.sel;
  const added = (day.shadeWith ?? 0) - (day.shadeWithout ?? 0);
  const iv = day.intervalsWith || [];
  const start = iv.length ? iv[0][0] : null, end = iv.length ? iv[iv.length - 1][1] : null;
  const ivTxt = iv.length ? iv.map(([a, b]) => `${fmtClock(a)}–${fmtClock(b)}`).join(' · ') : t('none');
  const addTxt = added > 0 ? `+${fmtDur(added)} ${t('addedByProject')}` : (getLang() === 'fr' ? 'Aucune ombre ajoutée par le projet ce jour' : 'No shade added by the project this day');
  const rows = table.map((r) => {
    const x = r.res, a = (x.shadeWith ?? 0) - (x.shadeWithout ?? 0);
    const ivs = x.intervalsWith || [];
    const tag = r.kind === 'summer' ? `<span class="tag sun">${getLang() === 'fr' ? 'été' : 'sum.'}</span>` : r.kind === 'winter' ? `<span class="tag">${getLang() === 'fr' ? 'hiver' : 'win.'}</span>` : r.kind === 'selected' ? '<span class="tag sun">★</span>' : '';
    return `<tr class="${r.kind === 'selected' ? 'sel' : ''}" data-m="${r.m}" data-d="${r.d}">
      <td>${fmtDate(r.m, r.d)}${tag}</td><td>${fmtDur(x.shadeWith)}</td>
      <td>${ivs.length ? fmtClock(ivs[0][0]) : '—'}</td><td>${ivs.length ? fmtClock(ivs[ivs.length - 1][1]) : '—'}</td>
      <td>${fmtDur(x.shadeWithout)}</td><td class="add ${a > 0 ? '' : 'zero'}">${a > 0 ? '+' + fmtDur(a) : '—'}</td></tr>`;
  }).join('');
  const canKitchen = sel.kind === 'existing' && sel.bi != null && site.buildings[sel.bi].a;
  body.innerHTML = `
    <div class="ph"><div><h2>${esc(sel.title)}</h2><div class="sub">${esc(sel.sub)}</div></div><span class="status" id="pStatus"></span><button class="pclose" id="pClose" title="${t('close')}" aria-label="${t('close')}"><svg class="i" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
    <div class="big"><span class="v">${fmtDur(day.shadeWith)}</span><span class="k">${t('shadeToday')} · ${fmtDate(S.m, S.d, true)}</span></div>
    <div class="addedline ${added > 0 ? '' : 'zero'}">${addTxt}</div>
    <div class="stats">
      <div class="stat"><div class="k">${t('start')}</div><div class="v">${start != null ? fmtClock(start) : '—'}</div></div>
      <div class="stat"><div class="k">${t('end')}</div><div class="v">${end != null ? fmtClock(end) : '—'}</div></div>
      <div class="stat"><div class="k">${t('daylight')}</div><div class="v">${fmtDur(day.daylight)}</div></div>
      <div class="stat"><div class="k">${t('shadeWithout')}</div><div class="v">${fmtDur(day.shadeWithout)}</div></div>
    </div>
    <canvas class="timeline" id="tl"></canvas>
    <div class="legend"><span><i style="background:var(--lit)"></i>${t('legendLit')}</span><span><i style="background:var(--existing)"></i>${t('legendExisting')}</span><span><i style="background:var(--added)"></i>${t('legendAdded')}</span></div>
    <div class="ivl"><b>${t('intervals')} :</b> ${ivTxt}</div>
    <h3 class="sec">${t('table')}</h3>
    <table class="tbl"><thead><tr><th>${t('date')}</th><th>${getLang() === 'fr' ? 'Ombre' : 'Shade'}</th><th>${t('start')}</th><th>${t('end')}</th><th>${getLang() === 'fr' ? 'Sans' : 'W/o'}</th><th>${t('added')}</th></tr></thead><tbody>${rows}</tbody></table>
    <h3 class="sec">${t('annual')}</h3>
    <canvas class="annual" id="yr"></canvas>
    <div class="actions">
      ${canKitchen ? `<button class="btn primary" id="aKitchen"><svg class="i" viewBox="0 0 24 24"><rect x="4" y="3.5" width="16" height="17" rx="1.5"/><path d="M12 3.5v17M4 12h16"/></svg>${t('openKitchen')}</button>` : ''}
      <button class="btn" id="aShare"><svg class="i" viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg>${t('share')}</button>
      ${S.kitchen ? '' : `<button class="btn" id="aClear">${t('clear')}</button>`}
    </div>`;
  body.querySelectorAll('tbody tr').forEach((tr) => tr.addEventListener('click', () => setDate(S.y, +tr.dataset.m, +tr.dataset.d)));
  $('aKitchen')?.addEventListener('click', () => enterKitchen(sel.bi, 0));
  $('aShare').addEventListener('click', share);
  $('aClear')?.addEventListener('click', clearSelection);
  const tl = $('tl');
  tl.addEventListener('click', (e) => {
    const r = tl.getBoundingClientRect(), k = (e.clientX - r.left) / r.width, d = S.analysis.day;
    setMinutes(d.rise + k * (d.set - d.rise));
  });
  $('yr').addEventListener('click', (e) => {
    const r = e.target.getBoundingClientRect(), k = (e.clientX - r.left) / r.width;
    const n = S.year ? S.year.data.length : 365, i = clamp(Math.floor(k * n), 0, n - 1);
    const dt = new Date(Date.UTC(S.y, 0, 1) + i * 864e5);
    setDate(S.y, dt.getUTCMonth() + 1, dt.getUTCDate());
  });
  drawTimeline(); drawAnnual(); updatePinState();
}

function canvasCtx(cv) {
  const dpr = Math.min(devicePixelRatio, 2), w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  return { g, w, h };
}
function drawTimeline() {
  const cv = $('tl'); if (!cv || !S.analysis) return;
  const { g, w, h } = canvasCtx(cv), d = S.analysis.day;
  g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(0, 0, w, h);
  if (!d.samples.length) return;
  const x = (min) => ((min - d.rise) / (d.set - d.rise)) * w;
  const top = 6, bh = h - 26;
  const cols = ['#ffd23f', '#5b6b8c', '#ff7a45'];
  for (let i = 0; i < d.samples.length; i++) {
    const m = d.t0 + i * d.step;
    g.fillStyle = cols[d.samples[i]];
    g.fillRect(x(m), top, Math.max(1, x(m + d.step) - x(m)) + 0.5, bh);
  }
  // hatch the added shade
  g.save(); g.beginPath();
  for (const [a, b] of d.intervalsAdded) g.rect(x(a), top, x(b) - x(a), bh);
  g.clip(); g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1;
  for (let k = -h; k < w; k += 6) { g.beginPath(); g.moveTo(k, top + bh); g.lineTo(k + bh, top); g.stroke(); }
  g.restore();
  g.fillStyle = 'rgba(200,210,225,0.75)'; g.font = '600 10px Inter, system-ui'; g.textAlign = 'center';
  for (let hr = Math.ceil(d.rise / 60); hr * 60 <= d.set; hr++) {
    const xx = x(hr * 60);
    g.fillRect(xx, top + bh, 1, 4);
    if (hr % 2 === 0 || w > 420) g.fillText(getLang() === 'fr' ? `${hr} h` : `${hr}`, xx, h - 6);
  }
  drawTimelineCursor();
}
function drawTimelineCursor() {
  const cv = $('tl'); if (!cv || !S.analysis) return;
  const d = S.analysis.day; if (!d.rise) return;
  let cur = cv.parentElement.querySelector('.tlcur');
  if (!cur) {
    cur = document.createElement('div'); cur.className = 'tlcur';
    Object.assign(cur.style, { position: 'absolute', width: '2px', background: '#fff', boxShadow: '0 0 6px #fff', borderRadius: '2px', pointerEvents: 'none' });
    cv.parentElement.style.position = 'relative'; cv.parentElement.appendChild(cur);
  }
  const k = (S.minutes - d.rise) / (d.set - d.rise);
  cur.style.display = k < 0 || k > 1 ? 'none' : 'block';
  cur.style.left = `${cv.offsetLeft + k * cv.clientWidth - 1}px`;
  cur.style.top = `${cv.offsetTop + 2}px`; cur.style.height = `${cv.clientHeight - 22}px`;
}
function drawAnnual() {
  const cv = $('yr'); if (!cv) return;
  const { g, w, h } = canvasCtx(cv);
  const padB = 16, ch = h - padB, maxH = 16 * 60;
  if (!S.year) { g.fillStyle = 'rgba(200,210,225,0.6)'; g.font = '12px Inter, system-ui'; g.fillText(t('computing'), 8, 20); return; }
  const data = S.year.data, n = data.length, bw = w / n;
  const y = (v) => ch - (v / maxH) * (ch - 4);
  for (let i = 0; i < n; i++) {
    const r = data[i], x0 = i * bw;
    g.fillStyle = 'rgba(255,210,63,0.16)'; g.fillRect(x0, y(r.daylight), bw + 0.3, ch - y(r.daylight));
    g.fillStyle = '#5b6b8c'; g.fillRect(x0, y(r.without), bw + 0.3, ch - y(r.without));
    if (r.with > r.without) { g.fillStyle = '#ff7a45'; g.fillRect(x0, y(r.with), bw + 0.3, y(r.without) - y(r.with)); }
  }
  // grid
  g.strokeStyle = 'rgba(255,255,255,0.08)'; g.fillStyle = 'rgba(200,210,225,0.6)'; g.font = '600 9px Inter, system-ui';
  for (const hh of [4, 8, 12, 16]) { const yy = y(hh * 60); g.beginPath(); g.moveTo(0, yy); g.lineTo(w, yy); g.stroke(); g.fillText(`${hh} h`, 2, yy - 2); }
  g.textAlign = 'center';
  let idx = 0;
  for (let m = 0; m < 12; m++) {
    const days = new Date(Date.UTC(S.y, m + 1, 0)).getUTCDate();
    g.fillText(t('months')[m].replace('.', '').slice(0, 3), (idx + days / 2) * bw, h - 3);
    idx += days;
  }
  const sel = Math.round((Date.UTC(S.y, S.m - 1, S.d) - Date.UTC(S.y, 0, 1)) / 864e5);
  g.fillStyle = '#fff'; g.fillRect(sel * bw, 0, 1.5, ch);
}

// ---------------------------------------------------------------- kitchen view
function facadeFor(bi) {
  const poly = site.buildings[bi].p, C = world.lotCentroid;
  let best = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (L < 2) continue;
    const n = [dy / L, -dx / L], M = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const tx = C[0] - M[0], ty = C[1] - M[1], tl = Math.hypot(tx, ty);
    const score = (n[0] * tx + n[1] * ty) / tl * Math.sqrt(Math.min(L, 12));
    if (!best || score > best.score) best = { score, n, M, L };
  }
  return best;
}
function kitchenPose(bi, floor, mode = 'kitchen') {
  const b = site.buildings[bi], f = facadeFor(bi);
  if (mode === 'yard') {   // backyard view: eyes at 5 ft 8 in, centre of the backyard, looking away from the house
    const yd = b.yd || [f.M[0] + f.n[0] * 5, f.M[1] + f.n[1] * 5, Math.atan2(f.n[0], f.n[1]) / deg];
    return { f, eye: 68 * 0.0254, pos: W(yd[0], yd[1], 68 * 0.0254), yaw: -yd[2] * deg, pitch: 0.02, floors: 1, yd };
  }
  const eye = 8.5 * 0.3048 + floor * 2.9;   // 8.5 ft (2.59 m) above ground; +2.9 m per floor
  const pos = W(f.M[0] - f.n[0] * 0.35, f.M[1] - f.n[1] * 0.35, eye);
  const yaw = Math.atan2(-f.n[0], f.n[1]);
  return { f, eye, pos, yaw, pitch: 0.05, floors: Math.max(1, Math.round(b.s || 1)) };
}
function enterKitchen(bi, floor = 0, mode) {
  closePopovers(); hideTooltip();
  if (introRunning) endIntro();
  mode = mode || (S.kitchen && S.kitchen.mode) || 'kitchen';
  const k = kitchenPose(bi, floor, mode);
  const b = site.buildings[bi];
  const wasKitchen = !!S.kitchen && !kTween;
  if (!S.kitchen) S.kitchen = { saved: controls.getState() };
  S.kitchen.bi = bi; S.kitchen.floor = floor; S.kitchen.mode = mode;
  document.body.classList.toggle('yard', mode === 'yard');
  if (mode === 'yard') $('frame').classList.remove('show');
  $('kMode').textContent = t(mode === 'yard' ? 'yardView' : 'kitchen');
  controls.enabled = false; controls.stopAnim(); controls.vel.set(0, 0, 0);
  document.body.classList.add('kitchen');
  $('kitchenbar').classList.remove('hidden');
  look.applyFov = null;
  if (!mobile) $('dpad').classList.remove('hidden');
  $('kAddr').textContent = b.a ? b.a[0] : '';
  if (!wasKitchen) setTimeout(() => S.kitchen && toast(t('kitchenHint'), 3600), 1800);
  $('floorSeg').classList.toggle('hidden', k.floors < 2 || mode === 'yard');
  $('floorSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', +x.dataset.v === floor));
  camera.near = 0.1; camera.updateProjectionMatrix();
  scene.fog.near = 900; scene.fog.far = 8000;
  // analysis point: bottom of the window, 7 ft above ground (+2.9 m per floor), centre of the
  // façade wall facing the project, 5 cm outside it
  // (backyard view: analysis on the ground at the centre of the yard)
  const sill = 7 * 0.3048 + floor * 2.9;
  const P = mode === 'yard' ? [k.yd[0], k.yd[1], 0.05] : [k.f.M[0] + k.f.n[0] * 0.05, k.f.M[1] + k.f.n[1] * 0.05, sill];
  const n = mode === 'yard' ? [0, 0, 1] : [k.f.n[0], k.f.n[1], 0];
  S.sel = { P, n, Pw: W(...P), nw: W(n[0], n[1], n[2]), bi, kind: mode === 'yard' ? 'ground' : 'existing',
    title: b.a ? b.a[0] : '', sub: mode === 'yard' ? `${t('yardView')} · ${t('yardPoint')}` : `${t('kitchen')} · ${floor ? t('floorUp') : t('floorGround')} · ${t('sillPoint')}` };
  world.setPin(null);
  // tween camera
  const qTo = new THREE.Quaternion().setFromEuler(new THREE.Euler(k.pitch, k.yaw, 0, 'YXZ'));
  const full = { l: 0, t: 0, w: innerWidth, h: innerHeight };
  kTween = { t0: performance.now(), ms: 1700, from: { p: camera.position.clone(), q: camera.quaternion.clone(), fov: wasKitchen ? look.fov : camera.fov, rect: wasKitchen ? { ...kRect } : full },
    to: { p: k.pos, q: qTo, fov: look.fov },
    done: () => { look.enabled = true; look.applyFov = (f) => applyKitchenProjection(kRect, f); look.set(k.pos, k.yaw, k.pitch); if (mode === 'kitchen' && $('btnFrame').classList.contains('on')) $('frame').classList.add('show'); } };
  rebuildSunPath(); runAnalysis(); scheduleHash();
}
// The kitchen "window" is the screen area left clear by the UI cards. The 3D view is
// re-centred on it (off-axis projection) and the window frame is fitted to it, so
// the frame edges and the sill are never hidden behind a panel.
let kRect = { l: 0, t: 0, w: 1, h: 1 }, kRectKey = '';
function computeKitchenRect() {
  const Wv = innerWidth, Hv = innerHeight, small = sheetMQ.matches, g = small ? 10 : 18;
  let l = g, r = Wv - g, t = g, b = Hv - g;
  const box = (id) => { const el = $(id); if (!el || el.classList.contains('hidden')) return null; const q = el.getBoundingClientRect(); return q.width && q.height ? q : null; };
  if (small) b = Math.min(b, Hv - 132 - g);
  else {
    const pn = box('panel'); if (pn) l = Math.max(l, pn.right + g);
    const dp = box('dpad'); if (dp) b = Math.min(b, dp.top - g);
    const mc = box('mapctl'); if (mc) r = Math.min(r, mc.left - g);
  }
  // top cards only matter if they sit above the window's columns
  for (const el of $('top').children) {
    const q = el.getBoundingClientRect();
    if (q.width && q.height && q.right > l + 4 && q.left < r - 4) t = Math.max(t, q.bottom + g);
  }
  const kb = box('kitchenbar'); if (kb && kb.right > l + 4 && kb.left < r - 4) b = Math.min(b, kb.top - g);
  if (r - l < 140) { l = g; r = Wv - g; }
  if (b - t < 120) { t = g; b = Hv - g; }
  return { l: Math.round(l), t: Math.round(t), w: Math.round(r - l), h: Math.round(b - t) };
}
function syncKitchenRect() {
  const R = computeKitchenRect(), key = `${R.l},${R.t},${R.w},${R.h},${innerWidth},${innerHeight}`;
  if (key === kRectKey) return;
  kRectKey = key; kRect = R;
  const st = $('frame').style;
  st.setProperty('--wl', `${R.l}px`); st.setProperty('--wt', `${R.t}px`);
  st.setProperty('--ww', `${R.w}px`); st.setProperty('--wh', `${R.h}px`);
  look.viewH = R.h;
  if (!kTween && look.applyFov) look.update();
}
function applyKitchenProjection(R, fovLook) {
  const Wv = innerWidth, Hv = innerHeight, cx = R.l + R.w / 2, cy = R.t + R.h / 2;
  const fw = 2 * Math.max(cx, Wv - cx), fh = 2 * Math.max(cy, Hv - cy);
  camera.aspect = fw / fh;
  camera.fov = 2 * Math.atan(Math.tan(fovLook * deg / 2) * fh / R.h) / deg;
  camera.setViewOffset(fw, fh, fw / 2 - cx, fh / 2 - cy, Wv, Hv);
  camera.updateProjectionMatrix();
}
// ---- kitchen view: sun and shade on the window frame
// The window is a 1.5 m tall opening whose bottom is the analysis point (7 ft above ground, centre
// of the façade facing the project); its width follows the on-screen window's proportions. A grid
// of points on that opening (extended over the trim and sill) is tested against the current sun with
// the same exact shade test as the analysis; shaded cells darken the frame, lit cells leave it bright.
const FS = { nx: 16, ny: 22, key: '', winH: 1.5 };
function updateFrameShade() {
  const frame = $('frame'), cv = frame.querySelector('.fshade');
  if (!S.kitchen || kTween || !frame.classList.contains('show') || !world.sunInfo) { cv.classList.remove('on'); FS.key = ''; return; }
  const info = world.sunInfo, k = clamp(Math.sin(info.alt) / Math.sin(8 * deg), 0, 1);   // fades in after sunrise
  const opts = { trees: $('tgTreesCalc').checked, leaf: world.season !== 'bare', detailTrees: world.state.detailTrees, fences: $('tgTreesCalc').checked && world.state.fences, fenceType: world.state.fenceType };
  const key = [Math.round(S.minutes), S.y, S.m, S.d, kRectKey, S.kitchen.bi, S.kitchen.floor, world.state.project, opts.trees, opts.fences, opts.fenceType, opts.detailTrees, opts.leaf].join('|');
  if (key === FS.key) return;
  FS.key = key;
  if (k <= 0) { cv.classList.remove('on'); setObjShade(frame, 0); return; }
  // layout (px, relative to .win): overlay box = union of trim and sill; glass = inside the frame border
  const win = frame.querySelector('.win').getBoundingClientRect();
  const rel = (el) => { const q = frame.querySelector(el).getBoundingClientRect(); return { l: q.left - win.left, t: q.top - win.top, r: q.right - win.left, b: q.bottom - win.top }; };
  const tr = rel('.trim'), si = rel('.sill'), fr = rel('.f'), mv = rel('.mv');
  const bd = parseFloat(getComputedStyle(frame.querySelector('.f')).borderTopWidth) || 0;
  const box = { l: Math.min(tr.l, si.l), t: tr.t, r: Math.max(tr.r, si.r), b: Math.max(tr.b, si.b) };
  const gl = { l: fr.l + bd, t: fr.t + bd, r: fr.r - bd, b: fr.b - bd };
  Object.assign(cv.style, { left: `${box.l}px`, top: `${box.t}px`, width: `${box.r - box.l}px`, height: `${box.b - box.t}px` });
  // clip = trim ∪ sill (clockwise) minus the two glass panes (counter-clockwise), nonzero rule
  const W0 = box.r - box.l, H0 = box.b - box.t, X = (v) => (v - box.l).toFixed(1), Y = (v) => (v - box.t).toFixed(1);
  const cw = (q) => `M${X(q.l)} ${Y(q.t)}H${X(q.r)}V${Y(q.b)}H${X(q.l)}Z`, ccw = (q) => `M${X(q.l)} ${Y(q.t)}V${Y(q.b)}H${X(q.r)}V${Y(q.t)}Z`;
  cv.style.clipPath = `path(nonzero, '${cw(tr)} ${cw(si)} ${ccw({ l: gl.l, t: gl.t, r: mv.l, b: gl.b })} ${ccw({ l: mv.r, t: gl.t, r: gl.r, b: gl.b })}')`;
  // physical window: bottom of the glass = analysis point height, 1.5 m tall, width from the aspect
  const f = facadeFor(S.kitchen.bi), z0 = S.sel ? S.sel.P[2] : 7 * 0.3048;
  const mpp = FS.winH / Math.max(1, gl.b - gl.t);                       // metres per screen px
  const gcx = (gl.l + gl.r) / 2, right = [f.n[1], -f.n[0]];             // looking out along n, "right" on screen
  const dir = A.dirENU(info.az, Math.max(info.alt, 0.002)), n3 = [f.n[0], f.n[1], 0];
  const g = cv.getContext('2d'), img = g.createImageData(FS.nx, FS.ny);
  const shadeAt = new Float32Array(FS.nx * FS.ny);
  for (let j = 0; j < FS.ny; j++) for (let i = 0; i < FS.nx; i++) {
    const x = box.l + (i + 0.5) / FS.nx * W0, y = box.t + (j + 0.5) / FS.ny * H0;
    const u = (x - gcx) * mpp, z = z0 + (gl.b - y) * mpp;
    const P = [f.M[0] + f.n[0] * 0.05 + right[0] * u, f.M[1] + f.n[1] * 0.05 + right[1] * u, Math.max(0.05, z)];
    const r = engine.test(P, dir, n3, opts);
    const sh = (world.state.project ? r !== 0 : r === 1) ? 1 : 0;
    shadeAt[j * FS.nx + i] = sh;
    const a = sh * k, p = (j * FS.nx + i) * 4;                          // multiply colour: white = untouched
    img.data[p] = 255 - (255 - 118) * a; img.data[p + 1] = 255 - (255 - 128) * a; img.data[p + 2] = 255 - (255 - 160) * a; img.data[p + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  cv.classList.add('on');
  // plant and mug sit in front of the glass: dim them by the shade where they stand
  const at = (el) => {
    const q = rel(el), cx = (q.l + q.r) / 2, cy = q.t + (q.b - q.t) * 0.6;
    const i = clamp(Math.floor((cx - box.l) / W0 * FS.nx), 0, FS.nx - 1), j = clamp(Math.floor((cy - box.t) / H0 * FS.ny), 0, FS.ny - 1);
    return shadeAt[j * FS.nx + i] * k;
  };
  setObjShade(frame, at('.plant'), at('.mug'));
}
function setObjShade(frame, plant, mug = plant) {
  frame.querySelector('.plant').style.filter = `drop-shadow(0 6px 8px rgba(0,0,0,.35)) brightness(${(1 - 0.42 * plant).toFixed(3)}) saturate(${(1 - 0.25 * plant).toFixed(3)})`;
  frame.querySelector('.mug').style.filter = `drop-shadow(0 4px 6px rgba(0,0,0,.35)) brightness(${(1 - 0.4 * mug).toFixed(3)})`;
}
function stepKTween(now) {
  const a = kTween, k = clamp((now - a.t0) / a.ms, 0, 1), e = easeInOut(k);
  camera.position.lerpVectors(a.from.p, a.to.p, e);
  if (a.arc) camera.position.y += Math.sin(e * Math.PI) * a.arc;
  camera.quaternion.slerpQuaternions(a.from.q, a.to.q, e);
  const r0 = a.from.rect, r1 = kRect, L = (u, v) => u + (v - u) * e;
  applyKitchenProjection({ l: L(r0.l, r1.l), t: L(r0.t, r1.t), w: L(r0.w, r1.w), h: L(r0.h, r1.h) }, L(a.from.fov, a.to.fov));
  camera.updateMatrixWorld();
  if (k >= 1) { kTween = null; a.done && a.done(); }
}
function exitKitchen() {
  if (!S.kitchen) return;
  const saved = S.kitchen.saved, bi = S.kitchen.bi;
  look.enabled = false; $('frame').classList.remove('show');
  document.body.classList.remove('kitchen', 'yard');
  $('kitchenbar').classList.add('hidden'); $('dpad').classList.add('hidden');
  S.kitchen = null; kTween = null;
  look.applyFov = null; camera.clearViewOffset(); camera.aspect = innerWidth / innerHeight;
  camera.fov = 45; camera.near = 0.5; camera.updateProjectionMatrix();
  scene.fog.near = 1600; scene.fog.far = 9500;
  controls.enabled = true;
  const f = facadeFor(bi);
  controls.setState({ target: W(f.M[0], f.M[1], 2), distance: 25, heading: Math.atan2(f.n[0], f.n[1]), tilt: 1.25 });
  controls.flyTo(saved, 1400);
  // keep the window point selected on the map
  if (S.sel) { world.setPin(S.sel.Pw, S.sel.nw); }
  rebuildSunPath(); renderPanel(); updatePinState(); scheduleHash();
}

function buildKitchenList(q = '') {
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const qq = norm(q.trim());
  if (!S.addrIndex) {
    const C = world.lotCentroid;
    S.addrIndex = [];
    site.buildings.forEach((b, i) => {
      if (!b.a) return;
      const c = b.p.reduce((s, p) => [s[0] + p[0] / b.p.length, s[1] + p[1] / b.p.length], [0, 0]);
      const dist = distPoly(c, site.lot);
      for (const a of b.a) S.addrIndex.push({ a, i, dist, key: norm(a), s: b.s, h: b.h });
    });
    S.addrIndex.sort((x, y) => x.dist - y.dist);
  }
  // the two most recently opened addresses go first (only when not searching)
  const okMode = (x) => S.pickMode !== 'yard' || !!site.buildings[x.i].yd;
  const recent = qq ? [] : recentKitchen().map((a) => S.addrIndex.find((x) => x.a === a)).filter((x) => x && okMode(x));
  const rest = (qq ? S.addrIndex.filter((x) => qq.split(/\s+/).every((w) => x.key.includes(w))) : S.addrIndex.filter((x) => x.dist < 120 && !recent.includes(x))).filter(okMode).slice(0, 60);
  const item = (x, k, cls = '') => `<button data-i="${x.i}" data-a="${esc(x.a)}" class="${[cls, k === 0 ? 'hl' : ''].join(' ').trim()}"><span>${cls ? '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>' : ''}${esc(x.a)}</span><small>${x.s ? `${x.s} ${t('storeys')} · ` : ''}${Math.round(x.dist)} m</small></button>`;
  $('klist').innerHTML = (recent.length ? `<div class="ksec">${t('recent')}</div>${recent.map((x, k) => item(x, k, 'recent')).join('')}<div class="ksec">${t('kitchenNearby')}</div>` : '')
    + (rest.map((x, k) => item(x, recent.length ? -1 : k)).join('') || `<div class="muted" style="padding:8px">—</div>`);
  $('klist').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { pushRecentKitchen(b.dataset.a); enterKitchen(+b.dataset.i, 0, S.pickMode || 'kitchen'); }));
}
function recentKitchen() {
  try { const v = JSON.parse(localStorage.getItem('kitchenRecent') || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 2) : []; } catch (e) { return []; }
}
function pushRecentKitchen(a) {
  if (!a) return;
  try { localStorage.setItem('kitchenRecent', JSON.stringify([a, ...recentKitchen().filter((x) => x !== a)].slice(0, 2))); } catch (e) { /* private mode: no history */ }
}

// ---------------------------------------------------------------- sun path
function rebuildSunPath() {
  if (!world) return;
  world.state.sunPath = $('tgSunPath').checked;
  let center, radius;
  if (S.kitchen) { const k = kitchenPose(S.kitchen.bi, S.kitchen.floor, S.kitchen.mode); center = k.pos; radius = 2500; }
  else if (S.sel) { center = S.sel.Pw.clone(); radius = 170; }
  else { center = W(world.lotCentroid[0], world.lotCentroid[1], 0); radius = 230; }
  world.buildSunPath(S.y, S.m, S.d, center, radius, (h) => (getLang() === 'fr' ? `${h} h` : `${h}:00`));
}

// ---------------------------------------------------------------- hover tooltip
function onHover(x, y) {
  const now = performance.now();
  if (now - hoverT < 60 || S.kitchen || introRunning) return; hoverT = now;
  raycaster.setFromCamera(controls.ndc(x, y), camera);
  const hit = world.pick(raycaster), tt = $('tooltip');
  if (!hit || hit.kind === 'ground') { hideTooltip(); return; }
  let html;
  if (hit.kind === 'existing') {
    const b = site.buildings[hit.index];
    html = `<b>${esc(b.a ? b.a.join(', ') : (getLang() === 'fr' ? 'Bâtiment' : 'Building'))}</b><br><span class="muted">${b.s ? `${b.s} ${b.s > 1 ? t('storeysLong') : t('storeysLong').replace(/s$/, '')} · ` : ''}≈ ${String(b.h).replace('.', getLang() === 'fr' ? ',' : '.')} m${b.y ? ` · ${t('builtIn')} ${b.y}` : ''}${b.e ? `<br>${t('estFootprint')}` : ''}</span>`;
  } else {
    const b = site.project[hit.index], p = b.parts[hit.part];
    html = `<b>${getLang() === 'fr' ? 'Bâtiment' : 'Building'} ${b.id}</b>${b.social ? ` · ${t('social')}` : ''}<br><span class="muted">${p.kind === 'commercial' ? t('commercial') + ' · ' : ''}${p.h} m · ${Math.round(p.h / 3)} ${t('storeysLong')}</span>`;
  }
  tt.innerHTML = html; tt.classList.add('show');
  tt.style.left = `${Math.min(x + 14, innerWidth - tt.offsetWidth - 8)}px`; tt.style.top = `${y + 14}px`;
}
function hideTooltip() { $('tooltip').classList.remove('show'); }

// ---------------------------------------------------------------- misc UI
function toast(msg, ms = 2400) {
  const el = $('toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), ms);
}
function modal(title, html) {
  const m = document.createElement('div'); m.id = 'modal';
  m.innerHTML = `<div class="card"><button class="iconbtn close" aria-label="close"><svg class="i" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button><h2>${title}</h2>${html}</div>`;
  const close = () => m.remove();
  m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('.close')) close(); });
  document.body.appendChild(m);
}
function closePopovers() { if (S.exporting) return; $('layers').classList.add('hidden'); $('kpick').classList.add('hidden'); $('vrpop').classList.add('hidden'); $('btnLayers2').classList.remove('on'); $('btnLayers').classList.remove('on'); }
function updateCompass() {
  $('compassNeedle').style.transform = `rotate(${-controls.heading / deg}deg)`;
  $('btnTilt').textContent = controls.tilt > 0.15 ? '2D' : '3D';
}
function setPlaying(p) {
  S.playing = p;
  $('playIcon').innerHTML = p ? '<rect x="7" y="5.5" width="3.5" height="13" rx="1"/><rect x="13.5" y="5.5" width="3.5" height="13" rx="1"/>' : '<path d="M8 5.5v13l10-6.5z"/>';
  $('btnPlay').title = t(p ? 'pause' : 'play');
}
function speedLabel(v) { return v < 60 ? `${v} min/s` : `${v / 60} h/s`; }
function updateAttrib() {
  $('attrib').innerHTML = `© OpenStreetMap · Ville de Montréal${world.state.base === 'sat' ? ` · ${t('satAttrib')}` : ''}${world.state.plan ? ' · Plan : Atelier Chaloub' : ''}`;
}
async function share() {
  writeHash();
  const url = location.href;
  if (navigator.share && mobile) { try { await navigator.share({ title: t('title'), url }); return; } catch (e) { /* cancelled */ } }
  try { await navigator.clipboard.writeText(url); toast(t('copied')); } catch (e) { prompt('URL', url); }
}

async function setBase(v) {
  world.state.base = v;
  $('baseSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
  world.apply(); updateAttrib();
  if (v === 'sat') { await world.loadSatellite(); world.apply(); updateAttrib(); }
}
// ---------------------------------------------------------------- VR (360°) exports
function toggleVR() {
  if (S.exporting) return;
  const h = $('vrpop').classList.toggle('hidden'); $('layers').classList.add('hidden'); $('kpick').classList.add('hidden');
  if (!h) { $('vrVid').disabled = !vrVideoSupported(); $('vrNoVid').classList.toggle('hidden', vrVideoSupported()); $('vrProg').classList.add('hidden'); }
}
function vrViewpoint() {
  // kitchen: just outside the window (inside the wall the house would be see-through); otherwise the camera
  let pos = camera.position.clone();
  if (S.kitchen && S.kitchen.mode !== 'yard') {
    const k = kitchenPose(S.kitchen.bi, S.kitchen.floor);
    pos = W(k.f.M[0] + k.f.n[0] * 0.3, k.f.M[1] + k.f.n[1] * 0.3, k.eye);
  }
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  return { pos, yaw: Math.atan2(-dir.x, -dir.z) };
}
function vrName() {
  const where = S.kitchen ? (site.buildings[S.kitchen.bi].a?.[0] || 'vue').split(' ')[0] + (S.kitchen.mode === 'yard' ? '_cour' : '_cuisine') : 'vue';
  return `800HB_${where}_${S.y}-${String(S.m).padStart(2, '0')}-${String(S.d).padStart(2, '0')}`;
}
async function runVR(kind) {
  if (S.exporting) return;
  const { pos, yaw } = vrViewpoint();
  const wasPlaying = S.playing; setPlaying(false);
  S.exporting = true; S.vrCancel = false;
  $('vrProg').classList.remove('hidden'); $('vrBar').style.width = '0%';
  $('vrMsg').textContent = t(kind === 'image' ? 'vrRenderingImg' : 'vrRenderingVid');
  $('vrImg').disabled = $('vrVid').disabled = true; $('vrCancel').classList.toggle('hidden', kind === 'image');
  await new Promise((r) => setTimeout(r, 60));
  const ctx = { renderer, scene, world, pos, yaw, mobile, name: vrName() + (kind === 'image' ? `_${fmtClock(S.minutes).replace(/[: h]+/g, 'h')}` : '_24h'),
    setMinutes: (m) => world.setTime(A.localToUTC(S.y, S.m, S.d, m)),
    onProgress: (f) => { $('vrBar').style.width = `${Math.round(f * 100)}%`; $('vrMsg').textContent = `${t('vrRenderingVid')} ${Math.round(f * 100)} %`; },
    cancelled: () => S.vrCancel };
  try {
    if (kind === 'image') await exportVRImage(ctx); else await exportVRVideo(ctx);
    $('vrBar').style.width = '100%'; $('vrMsg').textContent = t('vrDone');
  } catch (e) {
    $('vrMsg').textContent = e.message === 'cancelled' ? t('vrCancelled') : `${t('vrFailed')} (${e.message})`;
  } finally {
    S.exporting = false;
    $('vrImg').disabled = false; $('vrVid').disabled = !vrVideoSupported(); $('vrCancel').classList.add('hidden');
    updateTime(); onResize();
    if (wasPlaying) setPlaying(true);
  }
}

function setFenceType(v) {
  world.setFenceType(v);
  $('fenceSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
  S.year = null; runAnalysis(); updatePinState(); scheduleHash();
}
function setFlat(flat) {
  world.state.flat = flat;
  $('cmpSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', (x.dataset.v === 'hide') === flat));
  world.apply(); hideTooltip(); scheduleHash();
}

function wireUI() {
  $('btnLang').addEventListener('click', () => {
    setLang(getLang() === 'fr' ? 'en' : 'fr');
    $('btnLang').textContent = getLang() === 'fr' ? 'EN' : 'FR';
    world.setLabelStrings({ storeys: t('storeys'), commercial: t('commercial') });
    world.setTreeZoneText(t('treeZoneLabel'));
    world.apply();
    setDate(S.y, S.m, S.d, true); updateTime(); renderPanel(); updateAttrib();
    $('btnSpeed').textContent = speedLabel(S.speed);
    if (S.kitchen) { $('kAddr').textContent = site.buildings[S.kitchen.bi].a?.[0] || ''; $('kMode').textContent = t(S.kitchen.mode === 'yard' ? 'yardView' : 'kitchen'); }
    if (!$('kpick').classList.contains('hidden')) buildKitchenList($('ksearch').value);
  });
  $('btnAbout').addEventListener('click', () => modal(t('aboutTitle'), t('aboutHtml')));
  $('btnHelp').addEventListener('click', () => modal(t('helpTitle'), t('helpHtml')));
  $('btnPlay').addEventListener('click', () => setPlaying(!S.playing));
  $('btnNow').addEventListener('click', () => {
    const n = A.utcToLocal(Date.now());
    setDate(n.y, n.m, n.d, true); setMinutes(n.minutes); scheduleAnalysis();
  });
  $('btn24').addEventListener('click', () => { S.full24 = !S.full24; updateRange(); setMinutes(S.minutes); });
  $('btnSpeed').textContent = speedLabel(S.speed);
  $('btnSpeed').addEventListener('click', () => {
    S.speed = SPEEDS[(SPEEDS.indexOf(S.speed) + 1) % SPEEDS.length];
    $('btnSpeed').textContent = speedLabel(S.speed);
  });
  $('tslider').addEventListener('input', (e) => { S.minutes = +e.target.value; updateTime(); });
  $('dslider').addEventListener('input', (e) => {
    const dt = new Date(Date.UTC(S.y, 0, 1) + +e.target.value * 864e5);
    setDate(S.y, dt.getUTCMonth() + 1, dt.getUTCDate());
  });
  $('dateInput').addEventListener('change', (e) => {
    const [y, m, d] = e.target.value.split('-').map(Number);
    if (y && m && d) { S.year = null; setDate(y, m, d); }
  });
  // show / hide buildings (flat plan mode)
  $('cmpSeg').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setFlat(b.dataset.v === 'hide')));
  // map controls
  $('btnZin').addEventListener('click', () => controls.flyTo({ distance: clamp(controls.distance / 1.7, controls.minDist, controls.maxDist) }, 300));
  $('btnZout').addEventListener('click', () => controls.flyTo({ distance: clamp(controls.distance * 1.7, controls.minDist, controls.maxDist) }, 300));
  $('btnCompass').addEventListener('click', () => controls.flyTo({ heading: 0 }, 600));
  $('btnTilt').addEventListener('click', () => controls.flyTo({ tilt: controls.tilt > 0.15 ? 0 : 0.95 }, 700));
  $('btnLayers').addEventListener('click', () => { const h = $('layers').classList.toggle('hidden'); $('kpick').classList.add('hidden'); $('btnLayers').classList.toggle('on', !h); });
  const openPicker = (mode) => {
    if (S.kitchen) {
      // same mode's button leaves the view; the other mode's button switches to it for the same house
      if (S.kitchen.mode === mode) { exitKitchen(); return; }
      if (mode === 'kitchen' || site.buildings[S.kitchen.bi].yd) { enterKitchen(S.kitchen.bi, 0, mode); return; }
    }
    const same = S.pickMode === mode && !$('kpick').classList.contains('hidden');
    S.pickMode = mode;
    $('kpick').querySelector('[data-i18n="kitchenModeTitle"]').textContent = t(mode === 'yard' ? 'yardModeTitle' : 'kitchenModeTitle');
    $('kpick').querySelector('[data-i18n="kitchenModeDesc"]').textContent = t(mode === 'yard' ? 'yardModeDesc' : 'kitchenModeDesc');
    $('kpick').classList.toggle('hidden', same); $('layers').classList.add('hidden'); $('vrpop').classList.add('hidden');
    if (!same) { buildKitchenList($('ksearch').value); if (!mobile) $('ksearch').focus(); }
  };
  $('btnKitchen').addEventListener('click', () => openPicker('kitchen'));
  $('btnYard').addEventListener('click', () => openPicker('yard'));
  $('btnToYard').addEventListener('click', () => openPicker('yard'));
  $('btnToKitchen').addEventListener('click', () => openPicker('kitchen'));
  $('btnVR').addEventListener('click', () => toggleVR());
  $('btnLayers2').addEventListener('click', () => { const h = $('layers').classList.toggle('hidden'); $('kpick').classList.add('hidden'); $('vrpop').classList.add('hidden'); $('btnLayers2').classList.toggle('on', !h); });
  $('btnVR2').addEventListener('click', () => toggleVR());
  $('vrImg').addEventListener('click', () => runVR('image'));
  $('vrVid').addEventListener('click', () => runVR('video'));
  $('vrCancel').addEventListener('click', () => { S.vrCancel = true; });
  $('ksearch').addEventListener('input', (e) => buildKitchenList(e.target.value));
  $('ksearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = $('klist').querySelector('button'); b && b.click(); } });
  // layers
  const segWire = (id, fn) => $(id).querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    $(id).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); fn(b.dataset.v);
  }));
  segWire('baseSeg', (v) => { setBase(v); scheduleHash(); });
  const tog = (id, fn) => $(id).addEventListener('change', (e) => { fn(e.target.checked); world.apply(); scheduleHash(); });
  tog('tgPlan', (v) => { world.state.plan = v; updateAttrib(); });
  tog('tgProject', (v) => { world.state.project = v; updatePinState(); });
  tog('tgTreeZone', (v) => { world.state.treeZone = v; });
  tog('tgTrees', (v) => { world.state.trees = v; });
  $('fenceSeg').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setFenceType(b.dataset.v)));
  tog('tgDetailTrees', (v) => { world.state.detailTrees = v; S.year = null; runAnalysis(); updatePinState(); });
  tog('tgFences', (v) => { world.state.fences = v; S.year = null; runAnalysis(); updatePinState(); });
  tog('tgTreesCalc', () => { S.year = null; runAnalysis(); updatePinState(); });
  tog('tgLabels', (v) => { world.state.labels = v; });
  tog('tgSunPath', () => rebuildSunPath());
  tog('tgFlatShadows', (v) => { world.state.flatShadows = v; });
  // kitchen bar
  $('btnExit').addEventListener('click', exitKitchen);
  $('floorSeg').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { if (S.kitchen) enterKitchen(S.kitchen.bi, +b.dataset.v); }));
  $('btnFrame').addEventListener('click', () => { const on = $('btnFrame').classList.toggle('on'); $('frame').classList.toggle('show', on && !!S.kitchen && !kTween); });
  $('dpad').querySelectorAll('button').forEach((b) => {
    const k = { up: ['pitch', 1], down: ['pitch', -1], left: ['yaw', 1], right: ['yaw', -1] }[b.dataset.k];
    const on = (e) => { e.preventDefault(); look.hold[k[0]] = k[1]; }, off = () => { look.hold[k[0]] = 0; };
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
  });
  // panel handle (mobile sheet)
  $('handle').addEventListener('click', () => setSheet(!$('panel').classList.contains('open')));
  $('pbody').addEventListener('click', (e) => { if (e.target.closest('#pClose')) clearSelection(); });
  addEventListener('popstate', collapseSheet);
  sheetMQ.addEventListener('change', (e) => { if (!e.matches) setSheet(false); });
  new ResizeObserver(updateSheetTop).observe($('top')); addEventListener('resize', updateSheetTop); updateSheetTop();
  $('skip').addEventListener('click', () => endIntro());
  // keyboard
  addEventListener('keydown', (e) => {
    if (e.target.matches('input[type=search], input[type=date]')) { if (e.key === 'Escape') closePopovers(); return; }
    if (document.getElementById('modal')) { if (e.key === 'Escape') document.getElementById('modal').remove(); return; }
    if (introRunning) endIntro();
    if (e.key === ' ') { e.preventDefault(); setPlaying(!S.playing); return; }
    if (e.key === '[' || e.key === ']') { setMinutes(S.minutes + (e.key === ']' ? 15 : -15)); return; }
    if (e.key === 'Escape') { if (S.kitchen) exitKitchen(); else closePopovers(); return; }
    if (e.key === '?') { modal(t('helpTitle'), t('helpHtml')); return; }
    if (e.target.matches('input[type=range]')) return;
    const used = S.kitchen ? look.key(e, true) : controls.key(e);
    if (used) e.preventDefault();
  });
  addEventListener('keyup', (e) => { if (S.kitchen) look.key(e, false); });
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.popover, #btnLayers, #btnLayers2, #btnKitchen, #btnYard, #btnToYard, #btnToKitchen, #btnVR, #btnVR2')) closePopovers();
  });
  renderPanel(); updateAttrib();
}

// ---------------------------------------------------------------- URL state
function scheduleHash() { clearTimeout(hashTimer); hashTimer = setTimeout(writeHash, 400); }
function writeHash() {
  if (!controls || introRunning) return;
  const p = new URLSearchParams();
  p.set('d', `${S.y}-${String(S.m).padStart(2, '0')}-${String(S.d).padStart(2, '0')}`);
  p.set('t', Math.round(S.minutes));
  const st = S.kitchen ? S.kitchen.saved : controls.getState();
  p.set('v', [st.target.x, -st.target.z, st.distance, st.heading / deg, st.tilt / deg].map((v) => Math.round(v * 10) / 10).join(','));
  if (S.sel && !S.kitchen) p.set('p', [...S.sel.P, ...S.sel.n].map((v) => Math.round(v * 100) / 100).join(',') + `,${S.sel.kind[0]},${S.sel.bi ?? ''}`);
  if (S.kitchen) p.set('k', `${S.kitchen.bi},${S.kitchen.floor}${S.kitchen.mode === 'yard' ? ',y' : ''}`);
  if (!world.state.project) p.set('np', '1');
  if (world.state.flat) p.set('m', 'flat');
  if (world.state.base === 'map') p.set('b', 'map');
  if (world.state.fenceType !== 'picket') p.set('f', world.state.fenceType);
  history.replaceState(history.state, '', `#${p.toString()}`);
}
function readHash() {
  if (!location.hash || location.hash.length < 3) return false;
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.get('d')) return false;
  const [y, m, d] = p.get('d').split('-').map(Number);
  S.minutes = +p.get('t') || 720;
  setDate(y, m, d, true);
  if (p.get('v')) {
    const [x, yy, dist, h, tl] = p.get('v').split(',').map(Number);
    controls.setState({ target: W(x, yy, 0), distance: dist, heading: h * deg, tilt: tl * deg });
  } else controls.setState(overviewState());
  if (['wire', 'wood'].includes(p.get('f'))) setFenceType(p.get('f'));
  if (p.get('np')) { world.state.project = false; $('tgProject').checked = false; }
  if (p.get('b') === 'map') world.state.base = 'map';
  $('baseSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === world.state.base));
  if (p.get('m') === 'flat') setFlat(true);
  updateTime();
  if (p.get('p')) {
    const v = p.get('p').split(',');
    const P = v.slice(0, 3).map(Number), n = v.slice(3, 6).map(Number), kind = { g: 'ground', e: 'existing', p: 'project' }[v[6]] || 'ground';
    const bi = v[7] !== '' && v[7] != null ? +v[7] : null;
    const hit = { point: W(P[0] - n[0] * 0.05, P[1] - n[1] * 0.05, P[2] - n[2] * 0.05), normal: W(n[0], n[1], n[2]).normalize(), kind, index: bi, part: 0 };
    if (kind === 'project') hit.kind = 'ground';
    selectHit(hit);
  }
  if (p.get('k')) { const k = p.get('k').split(','); setTimeout(() => enterKitchen(+k[0], +k[1] || 0, k[2] === 'y' ? 'yard' : 'kitchen'), 300); }
  return true;
}

boot().catch((e) => {
  console.error(e);
  document.querySelector('#loader .ld p.muted').textContent = `Erreur / Error: ${e.message}`;
});
