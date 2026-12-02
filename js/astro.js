// Solar & lunar ephemeris (after SunCalc, V. Agafonkin, BSD-2) + America/Toronto time helpers.
// Accuracy: ~0.1-0.3° for the sun, ~0.5° for the moon — far below shadow-edge uncertainty.

const PI = Math.PI, rad = PI / 180, dayMs = 86400000, J1970 = 2440588, J2000 = 2451545;
const e = rad * 23.4397;

const toDays = (ms) => ms / dayMs - 0.5 + J1970 - J2000;
const rightAscension = (l, b) => Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));
const declination = (l, b) => Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
const azimuthS = (H, phi, dec) => Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
const altitude = (H, phi, dec) => Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
const siderealTime = (d, lw) => rad * (280.16 + 360.9856235 * d) - lw;

export function refraction(h) { // h in radians (true altitude) -> correction in radians
  if (h < -0.0305) h = -0.0305; // clamp ~ -1.75°
  return 0.0002967 / Math.tan(h + 0.00312536 / (h + 0.08901179));
}

function sunCoords(d) {
  const M = rad * (357.5291 + 0.98560028 * d);
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad * 102.9372 + PI;
  return { dec: declination(L, 0), ra: rightAscension(L, 0) };
}

function moonCoords(d) {
  const L = rad * (218.316 + 13.176396 * d), M = rad * (134.963 + 13.064993 * d), F = rad * (93.272 + 13.22935 * d);
  const l = L + rad * 6.289 * Math.sin(M), b = rad * 5.128 * Math.sin(F), dt = 385001 - 20905 * Math.cos(M);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: dt };
}

/** Sun position. Returns {alt, az} in radians; az measured clockwise from north. alt is apparent (refracted). */
export function sunPosition(ms, lat, lon) {
  const lw = rad * -lon, phi = rad * lat, d = toDays(ms);
  const c = sunCoords(d), H = siderealTime(d, lw) - c.ra;
  const h = altitude(H, phi, c.dec);
  return { alt: h + refraction(h), trueAlt: h, az: azimuthS(H, phi, c.dec) + PI };
}

export function moonPosition(ms, lat, lon) {
  const lw = rad * -lon, phi = rad * lat, d = toDays(ms);
  const c = moonCoords(d), H = siderealTime(d, lw) - c.ra;
  let h = altitude(H, phi, c.dec);
  h += refraction(h);
  return { alt: h, az: azimuthS(H, phi, c.dec) + PI, dist: c.dist };
}

export function moonIllumination(ms) {
  const d = toDays(ms), s = sunCoords(d), m = moonCoords(d), sdist = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
  const angle = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra),
    Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
  return { fraction: (1 + Math.cos(inc)) / 2, phase: 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / PI };
}

/** Local sidereal angle (radians) — used to turn the star dome. */
export function siderealAngle(ms, lon) { return siderealTime(toDays(ms), rad * -lon); }

/** Unit vector (E, N, Up) for an az/alt pair. */
export function dirENU(az, alt) {
  const c = Math.cos(alt);
  return [Math.sin(az) * c, Math.cos(az) * c, Math.sin(alt)];
}

// ------------------------------------------------------------------ time zone helpers
export const TZ = 'America/Toronto'; // Montréal follows Eastern Time
const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric',
});
const offCache = new Map();
/** Offset of Eastern time vs UTC in minutes at instant ms (e.g. -300 in winter). */
export function tzOffset(ms) {
  const key = Math.floor(ms / 900000);
  if (offCache.has(key)) return offCache.get(key);
  const p = {};
  for (const x of fmt.formatToParts(new Date(ms))) p[x.type] = x.value;
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  const off = Math.round((asUTC - Math.floor(ms / 1000) * 1000) / 60000);
  offCache.set(key, off);
  return off;
}

/** Local wall-clock (y, m 1-12, d, minutes since midnight) -> UTC ms. */
export function localToUTC(y, m, d, minutes) {
  const guess = Date.UTC(y, m - 1, d, 0, 0) + minutes * 60000;
  let utc = guess - tzOffset(guess) * 60000;
  const off2 = tzOffset(utc);
  utc = guess - off2 * 60000;
  return utc;
}

/** UTC ms -> {y, m, d, minutes} local. */
export function utcToLocal(ms) {
  const t = new Date(ms + tzOffset(ms) * 60000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), minutes: t.getUTCHours() * 60 + t.getUTCMinutes() };
}

export const isDST = (ms) => tzOffset(ms) === -240;

/** Sunrise / sunset (local minutes, fractional) for a local date. Uses standard -0.833° apparent horizon. */
export function sunTimes(y, m, d, lat, lon) {
  let prev = null, rise = null, set = null, noon = 0, noonAlt = -9;
  const H0 = -0.833 * rad;
  for (let min = 0; min <= 1440; min += 2) {
    const p = sunPosition(localToUTC(y, m, d, min), lat, lon);
    const a = p.trueAlt;
    if (a > noonAlt) { noonAlt = a; noon = min; }
    if (prev !== null) {
      if (prev < H0 && a >= H0 && rise === null) rise = min - 2 + 2 * (H0 - prev) / (a - prev);
      if (prev >= H0 && a < H0) set = min - 2 + 2 * (prev - H0) / (prev - a);
    }
    prev = a;
  }
  return { rise, set, noon, noonAlt };
}

/** Day of the June / December solstice (local) for a year — date with extreme solar declination. */
export function solstice(year, month) {
  // Meeus, Astronomical Algorithms ch. 27 (mean solstice, years 2000-3000; error ~ minutes)
  const Y = (year - 2000) / 1000;
  const jde = month === 6
    ? 2451716.56767 + 365241.62603 * Y + 0.00325 * Y * Y + 0.00888 * Y ** 3 - 0.0003 * Y ** 4
    : 2451900.05952 + 365242.74049 * Y - 0.06223 * Y * Y - 0.00823 * Y ** 3 + 0.00032 * Y ** 4;
  return utcToLocal((jde - 2440587.5) * dayMs).d;
}
