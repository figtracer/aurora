// Sky tonight: planets, Moon, bright deep-sky objects, ISS passes, meteor showers and a live sky map
// for the location picked in the header. Times are UTC, which is Iceland's local time all year.
// Astronomy Engine computes positions, rise/set and phases; satellite.js runs SGP4 for the ISS.
(() => {
'use strict';

const A = window.Astronomy, SAT = window.satellite, D = window.SKY_DATA;
const $ = id => document.getElementById(id);
const MIN = 60e3, HOUR = 3600e3, DAY = 864e5, RAD = Math.PI / 180, DEG = 180 / Math.PI;
const MINUS = '−', SVGNS = 'xmlns="http://www.w3.org/2000/svg"';
const DARK_ALT = -12; // Same darkness threshold as the checklist above.
const HEIGHT_M = 30;
const fin = Number.isFinite;
const pad = n => String(n).padStart(2, '0');
const hhmm = t => { const d = new Date(t); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); };
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = t => { const d = new Date(t); return DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mag = v => (v < 0 ? MINUS : '') + Math.abs(v).toFixed(1);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const dir = az => COMPASS[Math.round((((az % 360) + 360) % 360) / 22.5) % 16];
const where = (alt, az) => Math.round(alt) + '° ' + dir(az);
function dur(ms) {
  const m = Math.round(Math.abs(ms) / MIN);
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 36) return h + ' h' + (r ? ' ' + r + ' min' : '');
  return Math.round(m / 1440) + ' days';
}
const rel = (t, now) => (t >= now ? 'in ' + dur(t - now) : dur(now - t) + ' ago');
const fmtLat = v => Math.abs(v).toFixed(1) + '°' + (v >= 0 ? 'N' : 'S');
const fmtLon = v => Math.abs(v).toFixed(1) + '°' + (v >= 0 ? 'E' : 'W');
function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch {} }

if (!A || !D) {
  const el = $('sky-high');
  if (el) el.innerHTML = '<div class="empty">Sky data unavailable: the astronomy library did not load.</div>';
  return;
}

/* ---------- catalogues ---------- */

const PLANETS = [
  { id: 'Mercury', col: '#d8c3ae', look: 'A small pinkish star, only ever low in twilight.' },
  { id: 'Venus',   col: '#fffbe6', look: 'The dazzling “evening/morning star”: brighter than anything except the Moon.' },
  { id: 'Mars',    col: '#ff8a5c', look: 'A steady orange-red star.' },
  { id: 'Jupiter', col: '#ffe9bf', look: 'A brilliant cream-white star that does not twinkle. Binoculars show up to 4 moons.' },
  { id: 'Saturn',  col: '#f2d48a', look: 'A steady golden star. Any small telescope shows the rings.' },
  { id: 'Uranus',  col: '#9fe3dc', look: 'At the limit of the naked eye: find it with binoculars from a dark site.', faint: true },
];
const PCOL = Object.fromEntries(PLANETS.map(p => [p.id, p.col]));
const MOON_COL = '#e9edf5';

const DSO = [
  { id: 'M45',    name: 'Pleiades',         ra: 56.75,  dec: 24.12, mag: 1.6, note: 'The Seven Sisters: a tiny misty dipper of stars, 444 light-years away.' },
  { id: 'M31',    name: 'Andromeda Galaxy', ra: 10.68,  dec: 41.27, mag: 3.4, note: 'A faint oval smudge 2.5 million light-years away: the farthest thing your eyes can see.' },
  { id: 'M42',    name: 'Orion Nebula',     ra: 83.82,  dec: -5.39, mag: 4.0, note: 'A glowing star nursery in Orion’s sword, 1,340 light-years away.' },
  { id: 'NGC869', name: 'Double Cluster',   ra: 35.0,   dec: 57.13, mag: 3.7, note: 'Two star clusters side by side in Perseus. Stunning in binoculars.' },
  { id: 'M44',    name: 'Beehive Cluster',  ra: 130.1,  dec: 19.67, mag: 3.7, note: 'A hazy patch in Cancer that binoculars split into dozens of stars.' },
];

// Meteor showers (IMO working list). from/to are [month, day]; lmax is the solar longitude of the peak;
// b sets how fast the rate falls away from the peak, per degree of solar longitude.
const SHOWERS = [
  { id: 'QUA', name: 'Quadrantids',   from: [12, 28], to: [1, 12],  lmax: 283.15, ra: 230, dec: 49, zhr: 80,  v: 41, r: 2.1, b: 0.8,  parent: 'asteroid 2003 EH1' },
  { id: 'LYR', name: 'Lyrids',        from: [4, 14],  to: [4, 30],  lmax: 32.32,  ra: 271, dec: 34, zhr: 18,  v: 49, r: 2.1, b: 0.25, parent: 'comet Thatcher' },
  { id: 'ETA', name: 'Eta Aquariids', from: [4, 19],  to: [5, 28],  lmax: 45.5,   ra: 338, dec: -1, zhr: 50,  v: 66, r: 2.4, b: 0.08, parent: 'Halley’s Comet' },
  { id: 'PER', name: 'Perseids',      from: [7, 17],  to: [8, 24],  lmax: 140.0,  ra: 48,  dec: 58, zhr: 100, v: 59, r: 2.2, b: 0.15, parent: 'comet Swift–Tuttle' },
  { id: 'DRA', name: 'Draconids',     from: [10, 6],  to: [10, 10], lmax: 195.4,  ra: 262, dec: 54, zhr: 10,  v: 20, r: 2.6, b: 0.5,  parent: 'comet Giacobini–Zinner' },
  { id: 'ORI', name: 'Orionids',      from: [10, 2],  to: [11, 7],  lmax: 208.0,  ra: 95,  dec: 16, zhr: 20,  v: 66, r: 2.5, b: 0.12, parent: 'Halley’s Comet' },
  { id: 'LEO', name: 'Leonids',       from: [11, 6],  to: [11, 30], lmax: 235.27, ra: 152, dec: 22, zhr: 15,  v: 71, r: 2.5, b: 0.3,  parent: 'comet Tempel–Tuttle' },
  { id: 'GEM', name: 'Geminids',      from: [12, 4],  to: [12, 20], lmax: 262.2,  ra: 112, dec: 33, zhr: 150, v: 35, r: 2.6, b: 0.2,  parent: 'asteroid 3200 Phaethon' },
  { id: 'URS', name: 'Ursids',        from: [12, 17], to: [12, 26], lmax: 270.7,  ra: 217, dec: 76, zhr: 10,  v: 33, r: 3.0, b: 0.6,  parent: 'comet 8P/Tuttle' },
];

// Stars: unpack once and precess J2000 to the current epoch (first-order, good to well under 0.1° here).
const YEARS = (Date.now() - Date.UTC(2000, 0, 1, 12)) / (365.25 * DAY);
function precess(ra, dec) {
  const a = ra * RAD, d = clamp(dec, -89.9, 89.9) * RAD;
  const da = (3.075 + 1.336 * Math.sin(a) * Math.tan(d)) * 15 / 3600 * YEARS;
  const dd = 20.04 / 3600 * Math.cos(a) * YEARS;
  return [(ra + da + 360) % 360, dec + dd];
}
const STARS = [];
for (let i = 0; i < D.stars.length; i += 4) {
  const [ra, dec] = precess(D.stars[i] / 10, D.stars[i + 1] / 10);
  STARS.push({ ra, dec, mag: D.stars[i + 2] / 10, bv: D.stars[i + 3] / 10 });
}
const LINES = D.lines.map(l => { const o = []; for (let i = 0; i < l.length; i += 2) o.push(precess(l[i] / 10, l[i + 1] / 10)); return o; });
const NAMED = D.names.map(([ra, dec, name, m]) => { const p = precess(ra, dec); return { id: 'star:' + name, name, ra: p[0], dec: p[1], mag: m }; });
const CONS = D.cons.map(([ra, dec, name, rank]) => { const p = precess(ra, dec); return { name, ra: p[0], dec: p[1], rank }; });
const DSOP = DSO.map(o => { const p = precess(o.ra, o.dec); return { ...o, ra: p[0], dec: p[1] }; });

/* ---------- astronomy helpers ---------- */

const S = {
  t: null,            // Selected time in ms, or null to follow the clock.
  view: lsGet('aurora.skyview') || 'dome',
  lines: lsGet('aurora.skylines') !== '0',
  names: lsGet('aurora.skynames') !== '0',
  sel: null,
  locKey: null, obs: null, loc: null,
  night: null,
  iss: { rec: null, epoch: NaN, src: '', err: null, passes: null, passesAt: 0, passesLoc: null },
  ext: {},            // Live values from the aurora page: kp, chance, cloud hours.
  objs: new Map(),    // What the map drew last, for tap info.
};

function bodyHor(body, t, obs) {
  const d = new Date(t);
  const eq = A.Equator(body, d, obs, true, true);
  const h = A.Horizon(d, obs, eq.ra, eq.dec, 'normal');
  return { alt: h.altitude, az: h.azimuth, ra: eq.ra * 15, dec: eq.dec };
}
const lstDeg = (t, lon) => (((A.SiderealTime(new Date(t)) * 15 + lon) % 360) + 360) % 360;
// Fast alt/az for fixed RA/Dec (degrees); no refraction, which only matters within a degree of the horizon.
function hor(ra, dec, lst, lat) {
  const H = (lst - ra) * RAD, d = dec * RAD, p = lat * RAD;
  const alt = Math.asin(Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(H));
  const az = Math.atan2(-Math.cos(d) * Math.sin(H), Math.sin(d) * Math.cos(p) - Math.cos(d) * Math.sin(p) * Math.cos(H));
  return { alt: alt * DEG, az: (az * DEG + 360) % 360 };
}
// Low-precision solar altitude (about 0.1°), for tight loops.
function sunAltFast(t, lat, lon) {
  const d = (t - 946728000000) / DAY;
  const g = (357.529 + 0.98560028 * d) * RAD;
  const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ha = (18.697374558 + 24.06570982441908 * d) * 15 * RAD + lon * RAD - ra;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(ha)) / RAD;
}
function sep(ra1, d1, ra2, d2) {
  const c = Math.sin(d1 * RAD) * Math.sin(d2 * RAD) + Math.cos(d1 * RAD) * Math.cos(d2 * RAD) * Math.cos((ra1 - ra2) * RAD);
  return Math.acos(clamp(c, -1, 1)) * DEG;
}
const conName = (ra, dec) => { try { return A.Constellation(ra / 15, dec).name; } catch { return ''; } };
const tms = at => (at ? at.date.getTime() : NaN);
function riseSet(body, obs, dirn, from, days) {
  try { return tms(A.SearchRiseSet(body, obs, dirn, new Date(from), days)); } catch { return NaN; }
}
function sunCross(obs, dirn, from, days, alt) {
  try { return tms(A.SearchAltitude('Sun', obs, dirn, new Date(from), days, alt)); } catch { return NaN; }
}
function moonPhaseName(p) {
  if (p < 6 || p > 354) return 'New Moon';
  if (p < 84) return 'Waxing crescent';
  if (p < 96) return 'First quarter';
  if (p < 174) return 'Waxing gibbous';
  if (p < 186) return 'Full Moon';
  if (p < 264) return 'Waning gibbous';
  if (p < 276) return 'Last quarter';
  return 'Waning crescent';
}
function cloudAt(t) {
  const hs = S.ext.cloud;
  if (!hs) return NaN;
  const h = hs.find(x => t >= x.t && t < x.t + HOUR);
  return h ? h.v : NaN;
}

/* ---------- tonight ---------- */

const STEP = 5 * MIN;

function computeNight(now) {
  const obs = S.obs, lat = S.loc.lat, lon = S.loc.lon;
  const isNight = sunAltFast(now, lat, lon) < -0.833;
  let start, end;
  if (isNight) {
    start = riseSet('Sun', obs, -1, now - DAY, 1);
    end = riseSet('Sun', obs, +1, now, 1);
  } else {
    start = riseSet('Sun', obs, -1, now, 1);
    end = riseSet('Sun', obs, +1, start, 1);
  }
  if (!fin(start)) start = now;
  if (!fin(end)) end = start + 12 * HOUR;
  const span = (end - start) / DAY;
  const tw = {};
  for (const a of [-6, -12, -18]) tw[a] = { dusk: sunCross(obs, -1, start, span, a), dawn: sunCross(obs, +1, start, span, a) };

  const times = [];
  for (let t = Math.floor(start / STEP) * STEP; t <= end + STEP; t += STEP) times.push(t);
  const sun = times.map(t => sunAltFast(t, lat, lon));
  const bodies = {};
  for (const id of ['Moon', ...PLANETS.map(p => p.id)]) bodies[id] = times.map(t => bodyHor(id, t, obs));

  const mid = (start + end) / 2;
  const night = { start, end, times, sun, bodies, tw, at: now, isNight, locKey: S.locKey };
  night.dark = { from: tw[DARK_ALT].dusk, to: tw[DARK_ALT].dawn };

  // Moon.
  const ill = A.Illumination('Moon', new Date(mid));
  const phase = A.MoonPhase(new Date(mid));
  night.moon = {
    frac: ill.phase_fraction, phase, name: moonPhaseName(phase),
    rise: riseSet('Moon', obs, +1, start - 6 * HOUR, 1.5), set: riseSet('Moon', obs, -1, start - 6 * HOUR, 1.5),
    full: tms(A.SearchMoonPhase(180, new Date(now), 40)), newm: tms(A.SearchMoonPhase(0, new Date(now), 40)),
    vis: visWindow(bodies.Moon, sun, 0, -6, times),
  };

  // Planets.
  night.planets = PLANETS.map(p => {
    const il = A.Illumination(p.id, new Date(mid));
    const bright = il.mag < -1;
    const vis = visWindow(bodies[p.id], sun, p.faint ? 15 : 5, p.faint ? -15 : bright ? -4 : -7, times);
    const upAtStart = bodies[p.id][0].alt > 0;
    const rise = riseSet(p.id, obs, +1, start, 1);
    const set = riseSet(p.id, obs, -1, start, 1);
    const eq = bodies[p.id][Math.floor(times.length / 2)];
    return {
      ...p, mag: il.mag, vis, upAtStart, rise, set,
      elong: A.AngleFromSun(p.id, new Date(mid)), con: conName(eq.ra, eq.dec),
    };
  });
  night.cons = conjunctions(night);
  return night;
}

// When an object is usefully visible: high enough while the sky is dark enough.
function visWindow(track, sun, minAlt, maxSun, times) {
  let from = NaN, to = NaN, best = null;
  for (let i = 0; i < times.length; i++) {
    if (track[i].alt >= minAlt && sun[i] <= maxSun) {
      if (!fin(from)) from = times[i];
      to = times[i];
      if (!best || track[i].alt > best.alt) best = { t: times[i], alt: track[i].alt, az: track[i].az };
    }
  }
  return best ? { from, to, best } : null;
}

function conjunctions(night) {
  const list = [];
  const pts = [
    { id: 'Moon', name: 'the Moon', lim: 6, track: night.bodies.Moon },
    ...PLANETS.filter(p => !p.faint).map(p => ({ id: p.id, name: p.id, lim: 4.5, track: night.bodies[p.id] })),
  ];
  const fixed = [...NAMED.filter(s => s.mag < 1.6), ...DSOP.filter(o => o.id === 'M45' || o.id === 'M44')];
  const best = new Map();
  const consider = (key, a, b, s, i, lim) => {
    if (s > lim) return;
    const cur = best.get(key);
    if (!cur || s < cur.s) best.set(key, { a, b, s, t: night.times[i], alt: Math.min(a.alt, b.alt), az: a.az });
  };
  for (let i = 0; i < night.times.length; i += 6) {
    if (night.sun[i] > -6) continue;
    for (let x = 0; x < pts.length; x++) {
      const p = pts[x], pp = p.track[i];
      if (pp.alt < 8) continue;
      for (let y = x + 1; y < pts.length; y++) {
        const q = pts[y], qq = q.track[i];
        if (qq.alt < 8) continue;
        consider(p.id + q.id, { name: p.name, alt: pp.alt, az: pp.az }, { name: q.name, alt: qq.alt }, sep(pp.ra, pp.dec, qq.ra, qq.dec), i, Math.max(p.lim, q.lim));
      }
      const lst = lstDeg(night.times[i], S.loc.lon);
      for (const f of fixed) {
        const h = hor(f.ra, f.dec, lst, S.loc.lat);
        if (h.alt < 8) continue;
        consider(p.id + f.name, { name: p.name, alt: pp.alt, az: pp.az }, { name: f.name, alt: h.alt }, sep(pp.ra, pp.dec, f.ra, f.dec), i, p.id === 'Moon' ? 5 : 3);
      }
    }
  }
  for (const v of best.values()) list.push(v);
  return list.sort((a, b) => a.s - b.s).slice(0, 3);
}

/* ---------- meteor showers ---------- */

function showerTimes(now) {
  const y = new Date(now).getUTCFullYear(), out = [];
  for (const sh of SHOWERS) {
    for (const yr of [y - 1, y, y + 1]) {
      const from = Date.UTC(yr, sh.from[0] - 1, sh.from[1]);
      const to = Date.UTC(yr + (sh.to[0] < sh.from[0] ? 1 : 0), sh.to[0] - 1, sh.to[1], 23, 59);
      if (to < now - DAY) continue;
      let peak = NaN;
      try { peak = tms(A.SearchSunLongitude(sh.lmax, new Date(from - 5 * DAY), 60)); } catch {}
      out.push({ ...sh, start: from, end: to, peak, active: now >= from && now <= to });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
function sunLon(t) { return A.SunPosition(new Date(t)).elon; }
function zhrAt(sh, t) {
  let dl = sunLon(t) - sh.lmax;
  dl = ((dl + 540) % 360) - 180;
  return Math.max(2, sh.zhr * Math.pow(10, -sh.b * Math.abs(dl)));
}
// Hourly rate a single observer might see: ZHR scaled by radiant height, sky darkness and clouds.
function meteorRate(sh, t) {
  const lst = lstDeg(t, S.loc.lon);
  const h = hor(sh.ra, sh.dec, lst, S.loc.lat);
  const sunA = sunAltFast(t, S.loc.lat, S.loc.lon);
  if (h.alt <= 0 || sunA > -12) return { rate: 0, alt: h.alt, az: h.az };
  let lm = sunA < -18 ? 6.5 : 6.0;
  const m = bodyHor('Moon', t, S.obs);
  if (m.alt > 0 && S.night) lm -= 1.6 * S.night.moon.frac;
  const c = cloudAt(t);
  const cf = fin(c) ? 1 - c / 100 : 1;
  return { rate: zhrAt(sh, t) * Math.sin(h.alt * RAD) / Math.pow(sh.r, 6.5 - lm) * cf, alt: h.alt, az: h.az, cloud: c };
}

/* ---------- ISS ---------- */

const TLE_KEY = 'aurora.tle', TLE_MAX_AGE = 6 * HOUR;

async function fetchWithTimeout(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20e3);
  try {
    const r = await fetch(url, { cache: 'no-cache', signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r;
  } finally {
    clearTimeout(timer);
  }
}
async function loadTLE() {
  let c = null;
  try { c = JSON.parse(lsGet(TLE_KEY)); } catch {}
  if (c && c.l1 && Date.now() - c.at < TLE_MAX_AGE) return c;
  const tries = [
    async () => {
      const txt = await (await fetchWithTimeout('https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE')).text();
      const ls = txt.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const l1 = ls.find(s => s.startsWith('1 25544')), l2 = ls.find(s => s.startsWith('2 25544'));
      if (!l1 || !l2) throw new Error('no TLE in response');
      return { l1, l2, src: 'CelesTrak' };
    },
    async () => {
      const j = await (await fetchWithTimeout('https://tle.ivanstanojevic.me/api/tle/25544')).json();
      if (!j.line1 || !j.line2) throw new Error('no TLE in response');
      return { l1: j.line1, l2: j.line2, src: 'TLE API' };
    },
  ];
  for (const f of tries) {
    try {
      const v = await f();
      v.at = Date.now();
      lsSet(TLE_KEY, JSON.stringify(v));
      return v;
    } catch (e) {
      console.warn('aurora sky: TLE source failed:', e && e.message);
    }
  }
  if (c && c.l1) return c;
  throw new Error('could not load ISS orbit');
}

const RE = 6371;
function issAt(t) {
  const rec = S.iss.rec, d = new Date(t);
  const pv = SAT.propagate(rec, d);
  if (!pv || !pv.position) return null;
  const g = SAT.gstime(d);
  const gd = { longitude: S.loc.lon * RAD, latitude: S.loc.lat * RAD, height: HEIGHT_M / 1000 };
  const la = SAT.ecfToLookAngles(gd, SAT.eciToEcf(pv.position, g));
  return { t, el: la.elevation * DEG, az: la.azimuth * DEG, range: la.rangeSat, eci: pv.position, vel: pv.velocity, gmst: g, gd };
}
function sunDir(t) {
  const s = A.GeoVector('Sun', new Date(t), false), n = Math.hypot(s.x, s.y, s.z);
  return { x: s.x / n, y: s.y / n, z: s.z / n };
}
// Cylindrical Earth shadow; ignores the penumbra (a few seconds at the edges).
function issLit(p, sd) {
  const r = p.eci, dot = r.x * sd.x + r.y * sd.y + r.z * sd.z;
  if (dot > 0) return true;
  return Math.hypot(r.x - dot * sd.x, r.y - dot * sd.y, r.z - dot * sd.z) > RE;
}
// Rough visual magnitude: standard -1.8 at 1000 km and half phase, diffuse-sphere phase law.
function issMag(p, sd) {
  const o = SAT.ecfToEci(SAT.geodeticToEcf(p.gd), p.gmst);
  const vx = o.x - p.eci.x, vy = o.y - p.eci.y, vz = o.z - p.eci.z, vn = Math.hypot(vx, vy, vz);
  const ph = Math.acos(clamp((vx * sd.x + vy * sd.y + vz * sd.z) / vn, -1, 1));
  const F = Math.sin(ph) + (Math.PI - ph) * Math.cos(ph);
  return -1.8 + 5 * Math.log10(p.range / 1000) - 2.5 * Math.log10(Math.max(F, 0.05));
}
function findPasses(from, days) {
  const step = 20e3, out = [];
  const el = t => { const p = issAt(t); return p ? p.el : -90; };
  const edge = (a, b, up) => {
    for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if ((el(m) > 0) === up) b = m; else a = m; }
    return b;
  };
  let prev = el(from), rise = prev > 0 ? from : NaN;
  for (let t = from + step; t <= from + days * DAY; t += step) {
    const e = el(t);
    if (prev <= 0 && e > 0) rise = edge(t - step, t, true);
    else if (prev > 0 && e <= 0 && fin(rise)) { out.push(passDetail(rise, edge(t - step, t, false), rise === from)); rise = NaN; }
    prev = e;
  }
  return out;
}
function passDetail(rise, set, ongoing) {
  const pts = [], sd = sunDir((rise + set) / 2);
  const sunObs = sunAltFast((rise + set) / 2, S.loc.lat, S.loc.lon);
  for (let t = rise; t <= set; t += 5e3) {
    const p = issAt(t);
    if (!p) continue;
    p.lit = issLit(p, sd);
    p.vis = p.el > 0 && p.lit && sunObs < -6;
    pts.push(p);
  }
  const max = pts.reduce((a, b) => (b.el > a.el ? b : a), pts[0]);
  const vis = pts.filter(p => p.vis);
  let kind = 'shadow';
  if (sunObs >= -6) kind = 'day';
  else if (vis.length) { const top = Math.max(...vis.map(p => p.el)); kind = top >= 10 ? 'good' : top >= 4 ? 'low' : 'graze'; }
  let bright = NaN;
  if (vis.length) {
    const top = vis.reduce((a, b) => (b.el > a.el ? b : a), vis[0]);
    bright = issMag(top, sd);
  }
  return {
    rise, set, ongoing, max, pts, kind, sunObs, bright,
    vfrom: vis.length ? vis[0] : null, vto: vis.length ? vis[vis.length - 1] : null,
    from: pts[0], to: pts[pts.length - 1],
  };
}
async function initISS() {
  if (!SAT) { S.iss.err = 'orbit library did not load'; renderISS(); return; }
  try {
    const tle = await loadTLE();
    S.iss.rec = SAT.twoline2satrec(tle.l1, tle.l2);
    S.iss.epoch = (S.iss.rec.jdsatepoch - 2440587.5) * DAY;
    S.iss.src = tle.src;
    S.iss.err = null;
  } catch (e) {
    S.iss.err = (e && e.message) || String(e);
  }
  S.iss.passes = null;
  renderAll();
}
function ensurePasses(now) {
  const I = S.iss;
  if (!I.rec) return;
  if (I.passes && I.passesLoc === S.locKey && now - I.passesAt < 30 * MIN) return;
  I.passes = findPasses(now - 15 * MIN, 7).filter(p => p.set > now - 10 * MIN);
  I.passesAt = now;
  I.passesLoc = S.locKey;
}

/* ---------- aurora oval guess ---------- */

// Distance (km) of the oval's equatorward edge north of SW Iceland by Kp; negative means south of you.
const KP_EDGE = [500, 300, 120, -50, -250, -450, -650, -900, -1150, -1400];
const MAG_NORTH = 350; // Magnetic declination in Iceland is about 10° west.
function ovalEdges(kp) {
  if (!fin(kp)) return null;
  const k = clamp(kp, 0, 9), i = Math.min(8, Math.floor(k)), f = k - i;
  const de = KP_EDGE[i] + (KP_EDGE[i + 1] - KP_EDGE[i]) * f;
  return [de, de + 450 + 60 * k];
}
// Elevation of aurora at height H (km) seen at ground distance x (km), with Earth's curvature.
const elAt = (x, H) => (x <= 0 ? 90 : Math.max(0, Math.atan2(H - x * x / (2 * RE), x) * DEG));
// For each compass direction, the altitude range covered by an east-west band of aurora lying between
// de and dp km north of you (negative = south). Returns [{az, lo, hi}] with null where the band is not seen.
function ovalSky(edges, H) {
  const [de, dp] = edges, out = [];
  for (let az = 0; az <= 360; az += 3) {
    const c = Math.cos((az - MAG_NORTH) * RAD);
    let near = NaN, far = NaN;
    if (c > 0.02 && dp > 0) { near = Math.max(de, 0) / c; far = dp / c; }
    else if (c < -0.02 && de < 0) { near = -Math.min(dp, 0) / -c; far = -de / -c; }
    else if (Math.abs(c) <= 0.02 && de <= 0 && dp >= 0) { near = 0; far = 4000; }
    out.push(fin(near) ? { az, lo: elAt(far, H), hi: elAt(near, H) } : { az, lo: NaN, hi: NaN });
  }
  return out;
}

/* ---------- projections ---------- */

function domeProj(size) {
  const R = size / 2 - 20, cx = size / 2, cy = size / 2;
  return {
    kind: 'dome', w: size, h: size, R, cx, cy,
    p(alt, az) {
      if (alt < -0.3) return null;
      const r = R * (90 - Math.max(0, alt)) / 90;
      return [cx - r * Math.sin(az * RAD), cy - r * Math.cos(az * RAD)];
    },
  };
}
const FACING = { N: 0, E: 90, S: 180, W: 270 };
function panoProj(w, center) {
  const span = 180, top = 70, H0 = Math.round(w * top / span) + 8;
  return {
    kind: 'pano', w, h: H0 + 34, H0, center,
    p(alt, az) {
      const dx = ((az - center + 540) % 360) - 180;
      if (alt < -0.3 || alt > top + 4 || Math.abs(dx) > span / 2 + 3) return null;
      return [w / 2 + dx * w / span, H0 - Math.max(0, alt) * (H0 - 8) / top];
    },
  };
}
// In a facing view, points behind you are dropped, so only a segment that wraps around the back jumps this far.
const jump = (P, a, b) => P.kind === 'pano' && Math.abs(a[0] - b[0]) > P.w * 0.75;

/* ---------- sky map ---------- */

function skyColor(sunA) {
  if (sunA > 0) return ['#2d4f86', '#4a73b0'];
  if (sunA > -6) return ['#14254a', '#2e4a7c'];
  if (sunA > -12) return ['#0b1530', '#1b2b52'];
  if (sunA > -18) return ['#070d20', '#111c38'];
  return ['#04070f', '#0c1428'];
}
function starCol(bv) {
  if (bv < 0) return '#cfe0ff';
  if (bv < 0.5) return '#f4f7ff';
  if (bv < 1.0) return '#fff1d6';
  return '#ffd2a1';
}
function moonPath(cx, cy, r, frac, waxing) {
  // Lit part of the disc: half the limb plus the terminator ellipse. Waxing is lit on the right as seen from the north.
  const k = clamp(frac, 0, 1), rx = Math.abs(1 - 2 * k) * r, s = waxing ? 1 : 0;
  const top = `${cx.toFixed(1)} ${(cy - r).toFixed(1)}`, bot = `${cx.toFixed(1)} ${(cy + r).toFixed(1)}`;
  return `M${top}A${r} ${r} 0 0 ${s} ${bot}A${rx.toFixed(2)} ${r} 0 0 ${k > 0.5 ? s : 1 - s} ${top}Z`;
}

function drawMap(el, t) {
  const W = Math.max(280, el.clientWidth);
  const P = S.view === 'dome' ? domeProj(Math.min(W, 560)) : panoProj(W, FACING[S.view] ?? 0);
  const lat = S.loc.lat, lon = S.loc.lon, lst = lstDeg(t, lon);
  const sunH = bodyHor('Sun', t, S.obs);
  const moonH = bodyHor('Moon', t, S.obs);
  const moonIll = A.Illumination('Moon', new Date(t)).phase_fraction;
  // Naked-eye limit for drawing stars: twilight and moonlight hide the faint ones.
  let lm = sunH.alt < -18 ? 5 : sunH.alt < -12 ? 4.6 : sunH.alt < -9 ? 3.6 : sunH.alt < -6 ? 2.6 : sunH.alt < -3 ? 1.2 : sunH.alt < 0 ? -0.5 : -5;
  if (moonH.alt > 0) lm -= 1.2 * moonIll;
  const objs = new Map();
  const [c1, c2] = skyColor(sunH.alt);
  let s = `<svg ${SVGNS} viewBox="0 0 ${P.w} ${P.h}" role="img" aria-label="Sky map at ${hhmm(t)}">`;
  s += `<defs><radialGradient id="skyg" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient>` +
    `<linearGradient id="skyl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>` +
    `<clipPath id="skyc">${P.kind === 'dome' ? `<circle cx="${P.cx}" cy="${P.cy}" r="${P.R}"/>` : `<rect x="0" y="0" width="${P.w}" height="${P.H0}"/>`}</clipPath></defs>`;
  if (P.kind === 'dome') s += `<circle cx="${P.cx}" cy="${P.cy}" r="${P.R}" fill="url(#skyg)" stroke="#2a3654"/>`;
  else s += `<rect x="0" y="0" width="${P.w}" height="${P.H0}" fill="url(#skyl)"/>`;
  s += '<g clip-path="url(#skyc)">';

  // Altitude grid.
  if (P.kind === 'dome') {
    for (const a of [30, 60]) s += `<circle cx="${P.cx}" cy="${P.cy}" r="${(P.R * (90 - a) / 90).toFixed(1)}" fill="none" stroke="#ffffff" stroke-opacity=".07" stroke-dasharray="2 4"/>`;
    for (let az = 0; az < 360; az += 45) { const q = P.p(0, az); s += `<line x1="${P.cx}" y1="${P.cy}" x2="${q[0].toFixed(1)}" y2="${q[1].toFixed(1)}" stroke="#ffffff" stroke-opacity=".04"/>`; }
  } else {
    for (const a of [30, 60]) { const q = P.p(a, P.center); s += `<line x1="0" x2="${P.w}" y1="${q[1].toFixed(1)}" y2="${q[1].toFixed(1)}" stroke="#ffffff" stroke-opacity=".07" stroke-dasharray="2 4"/><text class="ax" x="4" y="${(q[1] - 3).toFixed(1)}" fill-opacity=".6">${a}°</text>`; }
  }

  // Aurora oval guess.
  const edges = ovalEdges(S.ext.kp);
  if (edges && sunH.alt < -6) {
    let d = '';
    const col = ovalSky(edges, 120), cap = a => (P.kind === 'pano' ? Math.min(a, 70) : a);
    for (let i = 0; i + 1 < col.length; i++) {
      const a = col[i], b = col[i + 1];
      if (!fin(a.lo) || !fin(b.lo) || a.hi - a.lo < 0.3) continue;
      const q = [P.p(cap(a.lo), a.az), P.p(cap(b.lo), b.az), P.p(cap(b.hi), b.az), P.p(cap(a.hi), a.az)];
      if (q.some(v => !v) || jump(P, q[0], q[1])) continue;
      d += 'M' + q.map(v => v[0].toFixed(1) + ' ' + v[1].toFixed(1)).join('L') + 'Z';
    }
    const ch = fin(S.ext.chance) ? S.ext.chance : 10;
    if (d) s += `<path d="${d}" fill="#5ce1a6" fill-opacity="${(0.08 + clamp(ch / 100, 0, 1) * 0.3).toFixed(2)}"/>`;
  }

  // Constellation lines.
  if (S.lines && lm > 2) {
    let d = '';
    for (const l of LINES) {
      let prev = null;
      for (const [ra, dec] of l) {
        const h = hor(ra, dec, lst, lat), q = P.p(h.alt, h.az);
        if (q && prev && !jump(P, prev, q)) d += `L${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
        else if (q) d += `M${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
        prev = q;
      }
    }
    s += `<path d="${d}" fill="none" stroke="#8fb1ff" stroke-opacity=".22" stroke-width=".8"/>`;
  }
  if (S.names && lm > 2) {
    for (const c of CONS) {
      if (c.rank > 1) continue;
      const h = hor(c.ra, c.dec, lst, lat), q = P.p(h.alt, h.az);
      if (!q || h.alt < 4) continue;
      s += `<text x="${q[0].toFixed(1)}" y="${q[1].toFixed(1)}" text-anchor="middle" class="sk-con">${esc(c.name.toUpperCase())}</text>`;
    }
  }

  // Stars.
  let st = '';
  for (const o of STARS) {
    if (o.mag > lm) continue;
    const h = hor(o.ra, o.dec, lst, lat);
    if (h.alt < 0) continue;
    const q = P.p(h.alt, h.az);
    if (!q) continue;
    const r = clamp(2.5 - 0.42 * o.mag, 0.45, 3.1), op = clamp(1.05 - 0.13 * o.mag + (lm - 5) * 0.05, 0.3, 1);
    st += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="${r.toFixed(2)}" fill="${starCol(o.bv)}" fill-opacity="${op.toFixed(2)}"/>`;
  }
  s += st;
  for (const n of NAMED) {
    if (n.mag > lm) continue;
    const h = hor(n.ra, n.dec, lst, lat), q = P.p(h.alt, h.az);
    if (!q || h.alt < 0) continue;
    objs.set(n.id, { kind: 'star', name: n.name, alt: h.alt, az: h.az, mag: n.mag, ra: n.ra, dec: n.dec, q });
    if (S.names && (n.mag < 1.3 || n.name === 'Polaris')) s += `<text x="${(q[0] + 5).toFixed(1)}" y="${(q[1] + 3).toFixed(1)}" class="sk-star">${esc(n.name)}</text>`;
  }

  // Deep-sky objects.
  for (const o of DSOP) {
    if (o.mag > lm + 0.5) continue;
    const h = hor(o.ra, o.dec, lst, lat), q = P.p(h.alt, h.az);
    if (!q || h.alt < 0) continue;
    objs.set(o.id, { kind: 'dso', name: o.name, alt: h.alt, az: h.az, mag: o.mag, ra: o.ra, dec: o.dec, note: o.note, q });
    s += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="3.2" fill="none" stroke="#b9c9ff" stroke-opacity=".75" stroke-dasharray="1.5 1.5"/>`;
    if (S.names) s += `<text x="${(q[0] + 6).toFixed(1)}" y="${(q[1] + 3).toFixed(1)}" class="sk-dso">${esc(o.name)}</text>`;
  }

  // Active meteor radiants.
  for (const sh of S.showers || []) {
    if (!sh.active) continue;
    const h = hor(sh.ra, sh.dec, lst, lat), q = P.p(h.alt, h.az);
    if (!q || h.alt < 0) continue;
    objs.set('met:' + sh.id, { kind: 'radiant', name: sh.name + ' radiant', alt: h.alt, az: h.az, sh, q });
    let rays = '';
    for (let a = 0; a < 360; a += 45) rays += `M${(q[0] + 4 * Math.cos(a * RAD)).toFixed(1)} ${(q[1] + 4 * Math.sin(a * RAD)).toFixed(1)}l${(5 * Math.cos(a * RAD)).toFixed(1)} ${(5 * Math.sin(a * RAD)).toFixed(1)}`;
    s += `<path d="${rays}" stroke="#ffc65c" stroke-width="1.2" stroke-linecap="round"/>`;
    s += `<text x="${(q[0] + 10).toFixed(1)}" y="${(q[1] - 6).toFixed(1)}" class="sk-met">${esc(sh.name)}</text>`;
  }

  // ISS track for a pass within 20 minutes of the selected time.
  const I = S.iss;
  if (I.passes) {
    for (const ps of I.passes) {
      if (ps.set < t - 20 * MIN || ps.rise > t + 20 * MIN) continue;
      let lit = '', dim = '', prevQ = null, prevV = null;
      for (const p of ps.pts) {
        const q = P.p(p.el, p.az);
        if (!q) { prevQ = null; continue; }
        const seg = prevQ && !jump(P, prevQ, q) ? `M${prevQ[0].toFixed(1)} ${prevQ[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}` : '';
        if (prevV) lit += seg; else dim += seg;
        prevQ = q; prevV = p.vis;
      }
      s += `<path d="${dim}" stroke="#ffffff" stroke-opacity=".25" stroke-dasharray="2 3" fill="none"/><path d="${lit}" stroke="#ffffff" stroke-opacity=".85" stroke-width="1.6" fill="none"/>`;
      if (t >= ps.rise && t <= ps.set) {
        const p = issAt(t);
        const q = p && P.p(p.el, p.az);
        if (q) {
          const litNow = issLit(p, sunDir(t)) && sunH.alt < -6;
          objs.set('iss', { kind: 'iss', name: 'ISS', alt: p.el, az: p.az, range: p.range, lit: litNow, q });
          s += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="4" fill="${litNow ? '#ffffff' : '#56627a'}" stroke="#070a12"/>`;
          s += `<text x="${(q[0] + 7).toFixed(1)}" y="${(q[1] - 5).toFixed(1)}" class="sk-iss">ISS</text>`;
        }
      }
    }
  }

  // Planets.
  for (const p of PLANETS) {
    const h = bodyHor(p.id, t, S.obs);
    const il = A.Illumination(p.id, new Date(t));
    if (h.alt < 0 || (p.faint && lm < 5)) continue;
    const q = P.p(h.alt, h.az);
    if (!q) continue;
    objs.set(p.id, { kind: 'planet', name: p.id, alt: h.alt, az: h.az, mag: il.mag, ra: h.ra, dec: h.dec, q });
    const r = p.faint ? 1.6 : clamp(3.6 - 0.45 * il.mag, 2.2, 5.5);
    if (!p.faint) s += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="${(r + 3).toFixed(1)}" fill="${p.col}" fill-opacity=".14"/>`;
    s += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="${r.toFixed(1)}" fill="${p.col}"/>`;
    if (!p.faint || S.names) s += `<text x="${(q[0] + r + 4).toFixed(1)}" y="${(q[1] + 4).toFixed(1)}" class="${p.faint ? 'sk-dso' : 'sk-pl'}" fill="${p.col}">${p.id}</text>`;
  }

  // Moon.
  if (moonH.alt >= 0) {
    const q = P.p(moonH.alt, moonH.az);
    if (q) {
      const ph = A.MoonPhase(new Date(t));
      objs.set('Moon', { kind: 'moon', name: 'Moon', alt: moonH.alt, az: moonH.az, ra: moonH.ra, dec: moonH.dec, frac: moonIll, q });
      s += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="11" fill="${MOON_COL}" fill-opacity=".1"/>`;
      s += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="6.5" fill="#2a3245"/>`;
      s += `<path d="${moonPath(q[0], q[1], 6.5, moonIll, ph < 180)}" fill="${MOON_COL}"/>`;
      s += `<text x="${(q[0] + 10).toFixed(1)}" y="${(q[1] + 4).toFixed(1)}" class="sk-pl" fill="${MOON_COL}">Moon ${Math.round(moonIll * 100)}%</text>`;
    }
  }

  // Sun, when up.
  if (sunH.alt > -1) {
    const q = P.p(Math.max(0, sunH.alt), sunH.az);
    if (q) s += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="8" fill="#ffd36b"/><text x="${(q[0] + 11).toFixed(1)}" y="${(q[1] + 4).toFixed(1)}" class="sk-pl" fill="#ffd36b">Sun</text>`;
  }

  // Selection ring.
  const sel = S.sel && objs.get(S.sel);
  if (sel) s += `<circle cx="${sel.q[0].toFixed(1)}" cy="${sel.q[1].toFixed(1)}" r="11" fill="none" stroke="#5ce1a6" stroke-width="1.6"/>`;
  s += '</g>';

  // Horizon, ground and compass labels.
  if (P.kind === 'dome') {
    for (const [lab, az] of [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]]) {
      const r = P.R + 11, x = P.cx - r * Math.sin(az * RAD), y = P.cy - r * Math.cos(az * RAD) + 4;
      s += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" class="${lab.length === 1 ? 'sk-card' : 'ax'}">${lab}</text>`;
    }
    s += `<text x="${P.cx + 3}" y="${(P.cy - P.R * 2 / 3 - 3).toFixed(1)}" class="ax" fill-opacity=".5">30°</text>`;
    s += `<text x="${P.cx + 3}" y="${(P.cy - P.R / 3 - 3).toFixed(1)}" class="ax" fill-opacity=".5">60°</text>`;
  } else {
    s += `<rect x="0" y="${P.H0}" width="${P.w}" height="12" fill="#0b1019"/><line x1="0" x2="${P.w}" y1="${P.H0}" y2="${P.H0}" stroke="#2a3654"/>`;
    for (let k = -90; k <= 90; k += 15) {
      const az = (P.center + k + 360) % 360, x = P.w / 2 + k * P.w / 180;
      const lab = az % 45 === 0 ? COMPASS[az / 22.5] : '';
      s += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${P.H0}" y2="${P.H0 + (lab ? 6 : 3)}" stroke="#56627a"/>`;
      if (lab) s += `<text x="${clamp(x, 10, P.w - 10).toFixed(1)}" y="${P.H0 + 24}" text-anchor="middle" class="${lab.length === 1 ? 'sk-card' : 'ax'}">${lab}</text>`;
    }
  }

  // Tap targets on top.
  for (const [id, o] of objs) s += `<circle cx="${o.q[0].toFixed(1)}" cy="${o.q[1].toFixed(1)}" r="12" fill="transparent" data-id="${esc(id)}" style="cursor:pointer"/>`;
  s += '</svg>';
  el.innerHTML = s;
  S.objs = objs;
  S.mapSun = sunH.alt;
}

function infoText(id, t) {
  const o = S.objs.get(id);
  if (!o) return '';
  const pos = `${Math.round(o.alt)}° high, ${dir(o.az)} (${Math.round(o.az)}°)`;
  const con = o.ra != null ? conName(o.ra, o.dec) : '';
  switch (o.kind) {
    case 'planet': {
      const p = S.night && S.night.planets.find(x => x.id === o.name);
      return `<b>${o.name}</b> · mag ${mag(o.mag)} · ${pos}${con ? ' · in ' + con : ''}<br>${esc(p ? p.look : '')}`;
    }
    case 'moon': return `<b>Moon</b> · ${Math.round(o.frac * 100)}% lit · ${pos}${con ? ' · in ' + con : ''}`;
    case 'star': return `<b>${esc(o.name)}</b> · star, mag ${mag(o.mag)} · ${pos}${con ? ' · in ' + con : ''}${o.name === 'Polaris' ? '<br>The North Star: it barely moves, and due north is straight below it.' : ''}`;
    case 'dso': return `<b>${esc(o.name)}</b> · mag ${mag(o.mag)} · ${pos}<br>${esc(o.note)}`;
    case 'radiant': {
      const r = meteorRate(o.sh, t);
      return `<b>${esc(o.name)}</b> · ${pos}<br>Meteors fly away from this point, across the whole sky. ≈${Math.round(r.rate)} per hour right now from a dark site.`;
    }
    case 'iss': return `<b>ISS</b> · ${pos} · ${Math.round(o.range).toLocaleString('en')} km away · ${o.lit ? 'sunlit: look for a steady moving star' : 'in Earth’s shadow or a bright sky: not visible'}`;
    default: return '';
  }
}

/* ---------- night planner ---------- */

function nightChart(el, n, t, now) {
  const W = Math.max(280, el.clientWidth - 16), L = 66, R = 8, top = 22, rowH = 14, gap = 6;
  const x0 = n.start, x1 = n.end, x = v => L + (v - x0) / (x1 - x0) * (W - L - R);
  const rows = [];
  rows.push({ name: 'Sky', kind: 'sky' });
  if (n.moon.vis || n.bodies.Moon.some(b => b.alt > 0)) rows.push({ name: 'Moon', kind: 'body', id: 'Moon', col: MOON_COL, frac: n.moon.frac });
  for (const p of n.planets) if (p.vis && !p.faint) rows.push({ name: p.id, kind: 'body', id: p.id, col: p.col });
  rows.push({ name: 'Clouds', kind: 'cloud' });
  rows.push({ name: 'Aurora time', kind: 'aurora' });
  for (const sh of S.showers || []) if (sh.active) rows.push({ name: sh.name, kind: 'met', sh });
  const passes = (S.iss.passes || []).filter(p => p.set > x0 && p.rise < x1);
  if (passes.length) rows.push({ name: 'ISS', kind: 'iss' });
  const H = top + rows.length * (rowH + gap) + 4;
  let s = `<svg ${SVGNS} viewBox="0 0 ${W} ${H}" role="img" aria-label="Tonight from sunset to sunrise">`;
  // Hour ticks.
  const every = (W - L) / ((x1 - x0) / HOUR) > 34 ? 1 : 2;
  for (let h = Math.ceil(x0 / HOUR) * HOUR; h <= x1; h += HOUR) {
    const hr = new Date(h).getUTCHours();
    if (hr % every) continue;
    s += `<line x1="${x(h).toFixed(1)}" x2="${x(h).toFixed(1)}" y1="${top - 4}" y2="${H}" stroke="#141b2a"/>`;
    s += `<text class="ax" x="${x(h).toFixed(1)}" y="${top - 8}" text-anchor="middle">${pad(hr)}</text>`;
  }
  rows.forEach((r, i) => {
    const y = top + i * (rowH + gap);
    s += `<text class="ax" x="0" y="${y + rowH - 3}" fill="${r.col || ''}">${esc(r.name)}</text>`;
    const cells = [];
    if (r.kind === 'sky') {
      n.times.forEach((tt, k) => {
        const a = n.sun[k], c = a > 0 ? '#4a73b0' : a > -6 ? '#2e4a7c' : a > -12 ? '#1b2b52' : a > -18 ? '#111c38' : '#0a1020';
        cells.push(`<rect x="${x(tt).toFixed(1)}" y="${y}" width="${(x(tt + STEP) - x(tt) + 0.6).toFixed(1)}" height="${rowH}" fill="${c}"/>`);
      });
    } else if (r.kind === 'body') {
      const tr = n.bodies[r.id];
      n.times.forEach((tt, k) => {
        if (tr[k].alt <= 0) return;
        let op = clamp(tr[k].alt / 35, 0.18, 1) * (n.sun[k] < -6 ? 1 : 0.45);
        if (r.id === 'Moon') op *= 0.35 + 0.65 * r.frac;
        cells.push(`<rect x="${x(tt).toFixed(1)}" y="${y + 2}" width="${(x(tt + STEP) - x(tt) + 0.6).toFixed(1)}" height="${rowH - 4}" fill="${r.col}" fill-opacity="${op.toFixed(2)}"/>`);
      });
    } else if (r.kind === 'cloud') {
      const hs = (S.ext.cloud || []).filter(h => h.t + HOUR > x0 && h.t < x1);
      if (!hs.length) s += `<text class="ax" x="${L + 4}" y="${y + rowH - 3}" fill-opacity=".6">no forecast</text>`;
      for (const h of hs) {
        const a = Math.max(x0, h.t), b = Math.min(x1, h.t + HOUR);
        cells.push(`<rect x="${x(a).toFixed(1)}" y="${y + 1}" width="${Math.max(0, x(b) - x(a) - 1).toFixed(1)}" height="${rowH - 2}" rx="2" fill="#a9b8d0" fill-opacity="${(0.06 + 0.8 * h.v / 100).toFixed(2)}"/>`);
        if (x(b) - x(a) > 20) cells.push(`<text class="ax" x="${((x(a) + x(b)) / 2).toFixed(1)}" y="${y + rowH - 3}" text-anchor="middle" fill="${h.v > 55 ? '#070a12' : ''}">${Math.round(h.v)}</text>`);
      }
    } else if (r.kind === 'aurora') {
      const d0 = Math.floor(x0 / DAY) * DAY;
      for (const base of [d0, d0 + DAY]) {
        const a = Math.max(x0, base + 22 * HOUR), b = Math.min(x1, base + 26 * HOUR);
        if (b > a) cells.push(`<rect x="${x(a).toFixed(1)}" y="${y + 2}" width="${(x(b) - x(a)).toFixed(1)}" height="${rowH - 4}" rx="3" fill="#5ce1a6" fill-opacity=".55"/>`);
      }
    } else if (r.kind === 'met') {
      n.times.forEach((tt, k) => {
        if (k % 2) return;
        const lst = lstDeg(tt, S.loc.lon), h = hor(r.sh.ra, r.sh.dec, lst, S.loc.lat);
        if (h.alt <= 5 || n.sun[k] > -12) return;
        cells.push(`<rect x="${x(tt).toFixed(1)}" y="${y + 2}" width="${(x(tt + 2 * STEP) - x(tt) + 0.6).toFixed(1)}" height="${rowH - 4}" fill="#ffc65c" fill-opacity="${clamp(Math.sin(h.alt * RAD), 0.15, 1).toFixed(2)}"/>`);
      });
    } else if (r.kind === 'iss') {
      for (const p of passes) {
        const a = x(Math.max(x0, p.rise)), b = Math.max(a + 3, x(Math.min(x1, p.set)));
        cells.push(`<rect x="${a.toFixed(1)}" y="${y + 1}" width="${(b - a).toFixed(1)}" height="${rowH - 2}" rx="2" fill="${p.kind === 'good' || p.kind === 'low' ? '#ffffff' : '#56627a'}"/>`);
      }
    }
    s += cells.join('');
  });
  // Now and selected-time markers.
  if (now >= x0 && now <= x1) s += `<path d="M${x(now).toFixed(1)} ${top - 2}l-4 -5h8z" fill="#dfe6f3"/>`;
  if (t >= x0 && t <= x1) s += `<line x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="${top - 2}" y2="${H}" stroke="#5ce1a6" stroke-width="1.5"/>`;
  s += '</svg>';
  el.innerHTML = s;
  el.dataset.x0 = x0; el.dataset.x1 = x1; el.dataset.l = L; el.dataset.r = R; el.dataset.w = W;
}

/* ---------- text panels ---------- */

function twilightRow(n) {
  const tw = n.tw, f = v => (fin(v) ? hhmm(v) : '—');
  const parts = [
    ['Sunset', f(n.start)],
    ['Dark', fin(n.dark.from) ? f(n.dark.from) + '–' + f(n.dark.to) : 'not tonight'],
    ['Astro dark', fin(tw[-18].dusk) ? f(tw[-18].dusk) + '–' + f(tw[-18].dawn) : 'not tonight'],
    ['Sunrise', f(n.end)],
  ];
  return parts.map(([k, v]) => `<span><em>${k}</em> ${v}</span>`).join('');
}

function highlights(n, now) {
  const out = [];
  const darkLen = fin(n.dark.from) ? n.dark.to - n.dark.from : 0;
  if (darkLen > 0) out.push(`<b>Dark ${hhmm(n.dark.from)}–${hhmm(n.dark.to)}</b> (${dur(darkLen)}).`);
  else out.push('<b>No real darkness tonight</b>: the Sun stays too close below the horizon.');

  const m = n.moon, pct = Math.round(m.frac * 100);
  const upDark = n.times.some((tt, k) => n.bodies.Moon[k].alt > 0 && n.sun[k] < DARK_ALT);
  let mt = `<b>Moon ${pct}%</b> (${m.name.toLowerCase()})`;
  if (!upDark) mt += ', below the horizon during darkness: the darkest sky you can get.';
  else if (m.frac < 0.25) mt += m.vis ? `, up ${hhmm(m.vis.from)}–${hhmm(m.vis.to)}, too thin to matter.` : ', too thin to matter.';
  else if (m.frac < 0.6) mt += `, up ${hhmm(m.vis.from)}–${hhmm(m.vis.to)}: it washes out faint aurora.`;
  else mt += `, up ${m.vis ? hhmm(m.vis.from) + '–' + hhmm(m.vis.to) : 'tonight'}: bright. Only strong aurora stands out, but it lights the landscape for photos.`;
  out.push(mt);

  const vis = n.planets.filter(p => p.vis && !p.faint).sort((a, b) => a.mag - b.mag);
  for (const p of vis) {
    const v = p.vis, startsUp = v.from <= n.times[0] + 30 * MIN || (fin(n.dark.from) && v.from <= n.dark.from);
    const when = startsUp ? `up from dusk until ${hhmm(v.to)}` : `rises ${fin(p.rise) ? hhmm(p.rise) : hhmm(v.from)} in the ${dir(n.bodies[p.id][n.times.indexOf(v.from)].az)}, visible until ${hhmm(v.to)}`;
    out.push(`<b style="color:${p.col}">${p.id}</b> (mag ${mag(p.mag)}): ${when}, highest ${where(v.best.alt, v.best.az)} at ${hhmm(v.best.t)}.`);
  }
  for (const c of n.cons) out.push(`<b>Close pair:</b> ${esc(c.a.name[0].toUpperCase() + c.a.name.slice(1))} and ${esc(c.b.name)}, ${c.s.toFixed(1)}° apart around ${hhmm(c.t)} (${dir(c.a.az)}).`);

  for (const sh of S.showers || []) {
    if (!sh.active) continue;
    let best = { rate: 0 }, bestT = NaN;
    for (let k = 0; k < n.times.length; k += 3) { const r = meteorRate(sh, n.times[k]); if (r.rate > best.rate) { best = r; bestT = n.times[k]; } }
    const pk = fin(sh.peak) ? (sh.peak > now ? `peak ${dayLabel(sh.peak)} (${rel(sh.peak, now)})` : `peaked ${dayLabel(sh.peak)}`) : '';
    out.push(`<b style="color:var(--amber)">${sh.name}</b> active: ${best.rate >= 1 ? `≈${Math.round(best.rate)} meteors/h around ${hhmm(bestT)} from a dark site` : 'radiant too low for many meteors tonight'}; ${pk}.`);
  }

  // Clearest dark stretch from the cloud forecast.
  const hs = (S.ext.cloud || []).filter(h => fin(n.dark.from) && h.t >= Math.floor(n.dark.from / HOUR) * HOUR && h.t < n.dark.to);
  if (hs.length) {
    let run = [], bestRun = [];
    for (const h of hs) { if (h.v < 40) { run.push(h); if (run.length > bestRun.length) bestRun = [...run]; } else run = []; }
    if (bestRun.length) {
      const avg = bestRun.reduce((a, h) => a + h.v, 0) / bestRun.length;
      out.push(`<b>Clearest dark hours:</b> ${hhmm(Math.max(bestRun[0].t, n.dark.from))}–${hhmm(Math.min(bestRun[bestRun.length - 1].t + HOUR, n.dark.to))}, about ${Math.round(avg)}% cloud.`);
    } else out.push('<b>Clouds:</b> no dark hour under 40% cloud in the forecast.');
  }

  const I = S.iss;
  if (I.passes) {
    const v = I.passes.find(p => p.kind === 'good' || p.kind === 'low');
    out.push(v ? `<b>ISS:</b> next visible pass ${dayLabel(v.vfrom.t)} ${hhmm(v.vfrom.t)}, up to ${where(v.max.el, v.max.az)} (${rel(v.vfrom.t, now)}).`
      : '<b>ISS:</b> no visible passes this week. From 64°N it only skims the southern horizon.');
  }
  return '<ul class="hl">' + out.map(x => `<li>${x}</li>`).join('') + '</ul>';
}

function objList(n, t) {
  const lst = lstDeg(t, S.loc.lon);
  const rows = [];
  // Moon first.
  {
    const h = bodyHor('Moon', t, S.obs), m = n.moon;
    const status = h.alt > 0 ? `<em class="up">${where(h.alt, h.az)}</em>` : '<em>below</em>';
    const rs = [fin(m.rise) ? 'rises ' + hhmm(m.rise) : '', fin(m.set) ? 'sets ' + hhmm(m.set) : ''].filter(Boolean).join(' · ');
    rows.push(`<li data-id="Moon"><i style="background:${MOON_COL}"></i><div><b>Moon</b><span>${Math.round(m.frac * 100)}% · ${m.name}</span>` +
      `<p>${rs}${rs ? ' · ' : ''}full ${dayLabel(m.full)} · new ${dayLabel(m.newm)}</p></div>${status}</li>`);
  }
  for (const p of n.planets) {
    const h = bodyHor(p.id, t, S.obs);
    let status, line;
    if (p.vis) {
      line = `visible ${hhmm(p.vis.from)}–${hhmm(p.vis.to)} · highest ${where(p.vis.best.alt, p.vis.best.az)} at ${hhmm(p.vis.best.t)}`;
      status = h.alt > 0 ? `<em class="up">${where(h.alt, h.az)}</em>` : `<em>${fin(p.rise) && p.rise > t ? 'rises ' + hhmm(p.rise) : 'below'}</em>`;
    } else {
      line = p.elong < 20 ? `too close to the Sun (${Math.round(p.elong)}° away)` : p.faint ? 'too low for binoculars tonight' : 'only up in daylight tonight';
      status = '<em>not tonight</em>';
    }
    rows.push(`<li data-id="${p.id}" class="${p.vis ? '' : 'off'}"><i style="background:${p.col}"></i><div><b>${p.id}</b><span>mag ${mag(p.mag)} · ${esc(p.con)}</span>` +
      `<p>${line}</p>${p.vis ? `<p class="lk">${esc(p.look)}</p>` : ''}</div>${status}</li>`);
  }
  const sunNow = sunAltFast(t, S.loc.lat, S.loc.lon);
  const dsos = DSOP.map(o => ({ o, h: hor(o.ra, o.dec, lst, S.loc.lat) })).sort((a, b) => b.h.alt - a.h.alt);
  const drows = dsos.map(({ o, h }) => {
    const status = h.alt > 0 ? `<em class="${h.alt > 15 && sunNow < -12 ? 'up' : ''}">${where(h.alt, h.az)}</em>` : '<em>below</em>';
    return `<li data-id="${o.id}" class="${h.alt > 10 ? '' : 'off'}"><i class="ring"></i><div><b>${esc(o.name)}</b><span>mag ${mag(o.mag)}</span><p>${esc(o.note)}</p></div>${status}</li>`;
  });
  return `<ul class="objs">${rows.join('')}</ul><div class="sub">Naked-eye wonders</div><ul class="objs">${drows.join('')}</ul>`;
}

function issPanel(now) {
  const I = S.iss;
  if (I.err) return `<div class="empty">ISS data unavailable: ${esc(I.err)}</div>`;
  if (!I.rec || !I.passes) return '<div class="empty">Loading ISS orbit…</div>';
  let s = '<div class="iss-now" id="iss-now"></div>';
  const vis = I.passes.filter(p => p.kind === 'good' || p.kind === 'low');
  if (vis.length) {
    const v = vis[0];
    s += `<div class="iss-next"><b>Next visible pass</b> ${dayLabel(v.vfrom.t)}, ${hhmm(v.vfrom.t)}–${hhmm(v.vto.t)} · up to ${where(v.max.el, v.max.az)} · ${fin(v.bright) ? 'mag ' + mag(v.bright) : ''} · ${rel(v.vfrom.t, now)}<br>` +
      `Appears ${dir(v.vfrom.az)}, ${v.vto.el > 1 ? 'fades into Earth’s shadow ' + where(v.vto.el, v.vto.az) : 'sets ' + dir(v.vto.az)}. Looks like a bright, steady star sliding across the sky in a few minutes.</div>`;
  } else {
    s += '<div class="iss-next"><b>No visible passes in the next 7 days.</b> The ISS orbit only reaches 51.6°N, so from Iceland it stays within about 10–20° of the southern horizon, and in winter those low passes happen while it is in Earth’s shadow or in daylight here.</div>';
  }
  const label = { good: 'Visible', low: 'Visible, low', graze: 'Too low', day: 'Daylight', shadow: 'In shadow' };
  const rows = I.passes.slice(0, 14).map(p => `<li data-k="${p.kind}"><span>${dayLabel(p.rise).slice(0, 6)}</span><span>${hhmm(p.rise)}–${hhmm(p.set)}</span>` +
    `<span>${where(p.max.el, p.max.az)}</span><span>${dir(p.from.az)} → ${dir(p.to.az)}</span><b>${label[p.kind]}${p.ongoing ? ' · now' : ''}</b></li>`).join('');
  s += `<details class="passes"><summary>All passes above your horizon (${I.passes.length} in 7 days)</summary><ul>${rows}</ul></details>`;
  s += `<div class="src2">Orbit: ${esc(I.src)}, epoch ${dur(now - I.epoch)} old · SGP4 · visible = sunlit ISS above the horizon while the Sun is 6°+ below yours</div>`;
  return s;
}

function issLive() {
  const el = $('iss-now');
  if (!el || !S.iss.rec) return;
  const now = Date.now(), p = issAt(now);
  if (!p) { el.textContent = 'ISS position unavailable'; return; }
  const g = SAT.eciToGeodetic(p.eci, p.gmst);
  const la = g.latitude * DEG, lo = ((g.longitude * DEG + 540) % 360) - 180;
  const v = Math.hypot(p.vel.x, p.vel.y, p.vel.z) * 3600;
  const dLat = (la - S.loc.lat) * RAD, dLon = (lo - S.loc.lon) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(la * RAD) * Math.cos(S.loc.lat * RAD) * Math.sin(dLon / 2) ** 2;
  const ground = 2 * RE * Math.asin(Math.sqrt(a));
  const lit = issLit(p, sunDir(now));
  el.innerHTML = `<b>Right now</b> over ${fmtLat(la)} ${fmtLon(lo)} · ${Math.round(g.height)} km up · ${Math.round(v).toLocaleString('en')} km/h · ${lit ? 'in sunlight' : 'in Earth’s shadow'}<br>` +
    (p.el > 0 ? `<span class="go">Above your horizon: ${where(p.el, p.az)}, ${Math.round(p.range).toLocaleString('en')} km away</span>`
      : `${Math.round(ground).toLocaleString('en')} km from you over the ground · ${Math.abs(Math.round(p.el))}° below your horizon`);
}

function meteorPanel(now) {
  const sh = S.showers || [];
  const act = sh.filter(x => x.active);
  const next = sh.filter(x => !x.active && x.start > now).slice(0, 4);
  let s = '';
  for (const a of act) {
    const r = meteorRate(a, now);
    const frac = clamp((now - a.start) / (a.end - a.start), 0, 1), pf = fin(a.peak) ? clamp((a.peak - a.start) / (a.end - a.start), 0, 1) : NaN;
    const moonPk = fin(a.peak) ? Math.round(A.Illumination('Moon', new Date(a.peak)).phase_fraction * 100) : NaN;
    s += `<div class="met"><div class="mh"><b>${a.name}</b><span>active ${a.from[1]} ${MONTHS[a.from[0] - 1]} – ${a.to[1]} ${MONTHS[a.to[0] - 1]}</span></div>` +
      `<div class="bar"><i style="width:${(frac * 100).toFixed(1)}%"></i>${fin(pf) ? `<b style="left:${(pf * 100).toFixed(1)}%"></b>` : ''}</div>` +
      `<p>Peak <b>${fin(a.peak) ? dayLabel(a.peak) + ' ' + hhmm(a.peak) : '—'}</b>${fin(a.peak) ? ' (' + rel(a.peak, now) + ')' : ''} · up to ${a.zhr}/h in a perfect sky · Moon ${fin(moonPk) ? moonPk + '%' : '—'} at peak</p>` +
      `<p>Radiant in ${esc(conName(a.ra, a.dec))}, now ${where(r.alt, r.az)} · ${r.rate >= 0.5 ? '≈' + Math.round(r.rate) + ' meteors/h right now' : 'not many right now (radiant low or sky too bright)'} · ${a.v} km/s · debris of ${esc(a.parent)}</p></div>`;
  }
  if (!act.length) s += '<p class="none">No major shower active right now.</p>';
  s += '<div class="sub">Coming up</div><ul class="metl">' + next.map(x => {
    const mp = fin(x.peak) ? Math.round(A.Illumination('Moon', new Date(x.peak)).phase_fraction * 100) : NaN;
    const maxAlt = 90 - Math.abs(S.loc.lat - x.dec);
    return `<li><b>${x.name}</b><span>${fin(x.peak) ? dayLabel(x.peak) : '—'}</span><span>${x.zhr}/h</span><span>Moon ${fin(mp) ? mp + '%' : '—'}</span>${maxAlt < 25 ? '<em>low from here</em>' : ''}</li>`;
  }).join('') + '</ul>';
  return s;
}

/* ---------- controls ---------- */

function selTime(now) {
  const n = S.night;
  if (S.t == null) return now;
  return clamp(S.t, Math.min(now, n.start), n.end);
}
function syncSlider(now, t) {
  const n = S.night, sl = $('sky-t');
  const lo = Math.min(now, n.start), hi = n.end;
  sl.min = 0; sl.max = Math.round((hi - lo) / MIN); sl.step = 5;
  sl.value = Math.round((t - lo) / MIN);
  sl.dataset.lo = lo;
  $('sky-tl').textContent = S.t == null ? `Now · ${hhmm(t)}` : `${hhmm(t)} · ${rel(t, now)}`;
  $('sky-now').setAttribute('aria-pressed', String(S.t == null));
}

function renderMapOnly() {
  const now = Date.now(), t = selTime(now);
  drawMap($('sky-map'), t);
  syncSlider(now, t);
  nightChart($('sky-night'), S.night, t, now);
  $('sky-objs').innerHTML = objList(S.night, t);
  $('sky-info').innerHTML = S.sel && S.objs.has(S.sel) ? infoText(S.sel, t) : (S.sel ? (S.view === 'dome' ? 'Below the horizon at this time.' : 'Not in this view at this time: try Dome or another direction.') : 'Tap a planet, star or the Moon on the map.');
  markSel();
}
function markSel() {
  document.querySelectorAll('#sky-objs li').forEach(li => li.classList.toggle('sel', li.dataset.id === S.sel));
}

function renderISS() {
  const el = $('sky-iss');
  if (!el) return;
  el.innerHTML = issPanel(Date.now());
  issLive();
}

function renderAll() {
  if (!S.loc) return;
  const now = Date.now();
  if (!S.night || S.night.locKey !== S.locKey || now > S.night.end || now - S.night.at > HOUR) S.night = computeNight(now);
  S.showers = showerTimes(now);
  ensurePasses(now);
  $('sky-high').innerHTML = highlights(S.night, now);
  $('sky-twl').innerHTML = twilightRow(S.night);
  $('sky-met').innerHTML = meteorPanel(now);
  renderISS();
  renderMapOnly();
}

function readExt() {
  const a = window.auroraNow || {};
  S.ext = { kp: a.kp, chance: a.chance, cloud: a.cloud };
  const key = a.locKey || 'cabin', loc = a.loc || { name: 'Cabin', lat: 64.105, lon: -21.62 };
  if (key !== S.locKey) {
    S.locKey = key; S.loc = loc;
    S.obs = new A.Observer(loc.lat, loc.lon, HEIGHT_M);
  }
}

function setView(v) {
  S.view = v;
  lsSet('aurora.skyview', v);
  document.querySelectorAll('#sky-view button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  renderMapOnly();
}

document.querySelectorAll('#sky-view button').forEach(b => {
  b.setAttribute('aria-pressed', String(b.dataset.v === S.view));
  b.addEventListener('click', () => setView(b.dataset.v));
});
const tgl = (id, k, key) => {
  const b = $(id);
  b.setAttribute('aria-pressed', String(S[k]));
  b.addEventListener('click', () => { S[k] = !S[k]; lsSet(key, S[k] ? '1' : '0'); b.setAttribute('aria-pressed', String(S[k])); renderMapOnly(); });
};
tgl('sky-lines', 'lines', 'aurora.skylines');
tgl('sky-names', 'names', 'aurora.skynames');
$('sky-t').addEventListener('input', e => {
  const lo = Number(e.target.dataset.lo);
  S.t = lo + Number(e.target.value) * MIN;
  if (Math.abs(S.t - Date.now()) < 3 * MIN) S.t = null;
  renderMapOnly();
});
$('sky-now').addEventListener('click', () => { S.t = null; renderMapOnly(); });
$('sky-map').addEventListener('click', e => {
  const g = e.target.closest('[data-id]');
  S.sel = g ? (S.sel === g.dataset.id ? null : g.dataset.id) : null;
  renderMapOnly();
});
$('sky-objs').addEventListener('click', e => {
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  S.sel = S.sel === li.dataset.id ? null : li.dataset.id;
  renderMapOnly();
});
$('sky-night').addEventListener('click', e => {
  const el = $('sky-night'), svg = el.querySelector('svg');
  if (!svg) return;
  const r = svg.getBoundingClientRect(), W = Number(el.dataset.w), L = Number(el.dataset.l), R = Number(el.dataset.r);
  const px = (e.clientX - r.left) * W / r.width;
  if (px < L) return;
  const x0 = Number(el.dataset.x0), x1 = Number(el.dataset.x1);
  S.t = clamp(x0 + (px - L) / (W - L - R) * (x1 - x0), x0, x1);
  if (Math.abs(S.t - Date.now()) < 3 * MIN) S.t = null;
  renderMapOnly();
});

document.addEventListener('aurora:update', () => {
  const prevLoc = S.locKey;
  readExt();
  if (prevLoc !== S.locKey) S.iss.passes = null;
  renderAll();
});
let lastW = 0;
addEventListener('resize', () => {
  const w = $('sky-map').clientWidth;
  if (w !== lastW) { lastW = w; renderMapOnly(); }
});
// Follow the clock: redraw the map each 30 s, and every 2 s while the ISS is above the horizon.
setInterval(() => {
  if (document.hidden) return;
  issLive();
  const now = Date.now();
  const issUp = (S.iss.passes || []).some(p => now >= p.rise && now <= p.set);
  if (S.t == null && (issUp || now % 30e3 < 2e3)) renderMapOnly();
}, 2e3);

readExt();
renderAll();
lastW = $('sky-map').clientWidth;
initISS();
})();
