// Aurora phone alerts for the cabin in southwest Iceland.
// Fetches space weather and cloud data, applies the website verdict rules and pushes to an ntfy topic.
// Env: NTFY_TOPIC, NTFY_SERVER (default https://ntfy.sh), DRY_RUN=1, TEST=1. Flag: --selftest.

const CABIN = { lat: 64.105, lon: -21.62 };
const NOAA = 'https://services.swpc.noaa.gov';
const SITE = 'https://figtracer.github.io/aurora/';
const UA = 'aurora-monitor github.com/figtracer/aurora';
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const MINUS = '−';
const DARK_ALT = -12, CLOUD_MAX = 80, SOLAR_MAX_AGE = 30 * MIN, KP_MAX_AGE = 2 * HOUR;
// A kind is blocked while any message tagged with one of `blocks` is newer than `cooldown`.
const KINDS = {
  go: { title: 'Aurora: go outside', priority: 5, blocks: ['aurora-go'], cooldown: 60 * MIN },
  look: { title: 'Aurora: worth a look', priority: 3, blocks: ['aurora-go', 'aurora-look'], cooldown: 180 * MIN },
  tonight: { title: 'Aurora tonight?', priority: 3, blocks: ['aurora-tonight'], cooldown: 20 * HOUR },
};

/* ---------- helpers and parsers (pure) ---------- */

const num = v => (v == null || v === '' ? NaN : Number(v));
const fin = Number.isFinite;
const pad = n => String(n).padStart(2, '0');
const iso = t => new Date(t).toISOString().slice(0, 19) + 'Z';
const round = (v, d = 1) => (fin(v) ? Number(v.toFixed(d)) : null);
function fmt(v, d = 1) {
  if (!fin(v)) return '–';
  const r = Number(v.toFixed(d));
  return (r < 0 ? MINUS : '') + Math.abs(r).toFixed(d);
}
function median(a) {
  const s = a.filter(fin).sort((x, y) => x - y), m = s.length >> 1;
  return !s.length ? NaN : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function lastWhere(a, f) {
  for (let i = a.length - 1; i >= 0; i--) if (f(a[i])) return a[i];
  return null;
}
// NOAA and Open-Meteo send UTC times without a zone suffix.
function parseUTC(s) {
  if (s == null) return NaN;
  s = String(s).trim().replace(' ', 'T');
  if (!/(Z|[+-]\d\d:?\d\d)$/i.test(s)) s += 'Z';
  return Date.parse(s);
}
// RTSW feeds list every spacecraft (newest first). Keep the active one, one row per minute, oldest first.
function parseSolar(data, fields) {
  if (!Array.isArray(data)) throw new Error('unexpected response');
  const byMin = new Map();
  for (const r of data) {
    const t = parseUTC(r?.time_tag);
    if (r?.active !== true || !fin(t)) continue;
    const m = Math.floor(t / MIN) * MIN;
    if (byMin.has(m)) continue;
    const o = { t: m };
    for (const f of fields) o[f] = num(r[f]);
    byMin.set(m, o);
  }
  const rows = [...byMin.values()].sort((a, b) => a.t - b.t);
  if (!rows.length) throw new Error('no active rows');
  return rows;
}
// NOAA products: array of arrays with a header row (old) or array of objects (2026+). Keys are case-insensitive.
function table(data) {
  if (!Array.isArray(data) || !data.length) throw new Error('empty response');
  if (Array.isArray(data[0])) {
    const head = data[0].map(h => String(h).trim().toLowerCase());
    return data.slice(1).filter(Array.isArray).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  }
  return data.filter(o => o && typeof o === 'object')
    .map(o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.trim().toLowerCase(), v])));
}
function kpRows(rows, field) {
  const out = rows.map(r => ({ t: parseUTC(r.time_tag), kp: num(r[field]) }))
    .filter(r => fin(r.t) && fin(r.kp)).sort((a, b) => a.t - b.t);
  if (!out.length) throw new Error('no Kp rows');
  return out;
}
const parseKp = d => kpRows(table(d), 'kp');
// Forecast rows keep their kind: observed, estimated or predicted.
function parseKpf(d) {
  const out = table(d).map(r => ({ t: parseUTC(r.time_tag), kp: num(r.kp), kind: String(r.observed ?? 'predicted').trim().toLowerCase() }))
    .filter(r => fin(r.t) && fin(r.kp)).sort((a, b) => a.t - b.t);
  if (!out.length) throw new Error('no Kp rows');
  return out;
}
const parseKp1m = d => kpRows(table(d), 'estimated_kp').at(-1);
function parseHp30(d) {
  if (!Array.isArray(d?.Hp30) || !Array.isArray(d?.datetime)) throw new Error('unexpected response');
  return kpRows(d.datetime.map((time_tag, i) => ({ time_tag, kp: d.Hp30[i] })), 'kp').at(-1);
}
function ovationAt(d, { lat, lon }) {
  const x = Math.round((lon + 360) % 360) % 360, y = Math.round(lat);
  const c = (d?.coordinates || []).find(c => c[0] === x && c[1] === y);
  if (!c || !fin(num(c[2]))) throw new Error('cabin not in grid');
  return { t: parseUTC(d['Observation Time']), chance: num(c[2]) };
}
// Geomagnetic K-index warnings and alerts (K04W..K09A) and G-storm watches (A20F..A90F). Cancellations are skipped.
function parseAlerts(d) {
  if (!Array.isArray(d)) throw new Error('unexpected response');
  const out = [];
  for (const a of d) {
    const id = String(a?.product_id ?? ''), msg = String(a?.message ?? ''), t = parseUTC(a?.issue_datetime);
    if (!fin(t) || /CANCEL/i.test(msg)) continue;
    if (/^K0[4-9][WA]$/.test(id)) {
      const k = Number(/K-index of (\d)/i.exec(msg)?.[1] ?? id[2]);
      out.push({ t, kind: 'K', level: k, label: `K${k} ${id[3] === 'A' ? 'alert' : 'warning'}` });
    } else if (/^A[2-9]0F$/.test(id)) {
      out.push({ t, kind: 'G', level: Number(id[1]), label: (/Category (G\d)/i.exec(msg)?.[1] ?? 'storm') + ' watch' });
    }
  }
  return out;
}
function parseMeteo(d) {
  const h = d?.hourly;
  if (!h || !Array.isArray(h.time)) throw new Error('unexpected response');
  const keys = Object.keys(h).filter(k => k.startsWith('cloud_cover'));
  return { now: num(d.current?.cloud_cover), hours: h.time.map((s, i) => ({ t: parseUTC(s), v: keys.map(k => num(h[k][i])) })) };
}
function parseMetno(d) {
  const ts = d?.properties?.timeseries;
  if (!Array.isArray(ts)) throw new Error('unexpected response');
  return { hours: ts.map(x => ({ t: parseUTC(x.time), v: [num(x.data?.instant?.details?.cloud_area_fraction)] })) };
}
// Low-precision solar altitude in degrees (good to about 0.1 degree). Copied from index.html.
function sunAlt(t, lat, lon) {
  const RAD = Math.PI / 180, d = (t - 946728000000) / 864e5;
  const g = (357.529 + 0.98560028 * d) * RAD;
  const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ha = (18.697374558 + 24.06570982441908 * d) * 15 * RAD + lon * RAD - ra;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(ha)) / RAD;
}

/* ---------- rules (pure) ---------- */

function derive(D, now) {
  const fresh = r => (r && now - r.t <= SOLAR_MAX_AGE ? r : null);
  const mag = D.mag || [], wind = D.wind || [];
  const bzRow = fresh(lastWhere(mag, r => fin(r.bz_gsm)));
  const btRow = fresh(lastWhere(mag, r => fin(r.bt)));
  const vRow = fresh(lastWhere(wind, r => fin(r.proton_speed)));
  const win = bzRow ? mag.filter(r => r.t > bzRow.t - 15 * MIN && fin(r.bz_gsm)) : [];
  // Kp now: the largest of the current 3-hour block (observed or estimated), the 1-min estimate and Hp30.
  // This matches the website, which shows the block and uses the larger value for the verdict.
  const kpNow = [D.kp1m, D.hp30].filter(r => r && now - r.t < KP_MAX_AGE).map(r => r.kp);
  const block = lastWhere([...(D.kp || []), ...(D.kpf || []).filter(r => r.kind !== 'predicted')].sort((a, b) => a.t - b.t),
    r => r.t <= now && now - r.t < 6 * HOUR);
  if (block) kpNow.push(block.kp);
  // Cloud: median over the Open-Meteo models per UTC hour. They include MET Norway, so api.met.no only fills hours they lack.
  const clouds = new Map();
  for (const src of [D.meteo, D.metno]) for (const h of src?.hours || []) {
    const v = h.v.filter(fin);
    if (v.length && !clouds.has(h.t)) clouds.set(h.t, v);
  }
  const h0 = Math.floor(now / HOUR) * HOUR, d0 = Math.floor(now / DAY) * DAY, night = [d0 + 18 * HOUR, d0 + 30 * HOUR];
  const cloudVals = clouds.get(h0) || [];
  const recent = (kind, ms) => (D.alerts || []).filter(a => a.kind === kind && a.level >= (kind === 'K' ? 4 : 0) && now - a.t <= ms)
    .sort((a, b) => b.level - a.level || b.t - a.t)[0] || null;
  const sun = sunAlt(now, CABIN.lat, CABIN.lon);
  return {
    hour: new Date(now).getUTCHours(),
    bz15: win.length ? win.reduce((a, r) => a + r.bz_gsm, 0) / win.length : NaN,
    bt: btRow ? btRow.bt : NaN, speed: vRow ? vRow.proton_speed : NaN,
    kpNow: kpNow.length ? Math.max(...kpNow) : NaN,
    chance: D.ovation ? D.ovation.chance : NaN,
    kAlert: recent('K', 3 * HOUR), gWatch: recent('G', DAY),
    cloud: cloudVals.length ? median(cloudVals) : D.meteo ? D.meteo.now : NaN, cloudVals,
    kpTonight: (D.kpf || []).filter(r => r.t >= night[0] && r.t < night[1]).reduce((m, r) => (m && m.kp >= r.kp ? m : r), null),
    clearHours: Array.from({ length: 12 }, (_, i) => median(clouds.get(night[0] + i * HOUR) || [])).filter(v => v < CLOUD_MAX).length,
    sun, dark: sun < DARK_ALT,
  };
}

function level(x) {
  const t = [];
  if (fin(x.bz15) && x.bz15 <= -2) t.push(`Bz ${fmt(x.bz15)} nT`);
  if (fin(x.speed) && x.speed >= 550) t.push(`speed ${Math.round(x.speed)} km/s`);
  if (fin(x.bt) && x.bt >= 10) t.push(`Bt ${fmt(x.bt)} nT`);
  if (fin(x.kpNow) && x.kpNow >= 4) t.push(`Kp ${fmt(x.kpNow)}`);
  if (fin(x.chance) && x.chance >= 25) t.push(`chance ${Math.round(x.chance)}%`);
  if (x.kAlert) t.push(x.kAlert.label);
  return { level: fin(x.bz15) && x.bz15 <= -5 ? 'go' : t.length ? 'look' : 'quiet', triggers: t };
}

const push = (kind, parts) => ({ kind, ...KINDS[kind], body: parts.filter(Boolean).join(' · ') });

// Returns the pushes the rules allow now (live first) and why each kind is not due.
function candidates(x) {
  const { level: lv, triggers } = level(x), out = [], why = {};
  const cloud = fin(x.cloud) ? `cloud ${Math.round(x.cloud)}%` : 'cloud unknown';
  if (lv === 'quiet') why.live = 'quiet';
  else if (!x.dark) why.live = `not dark (sun ${fmt(x.sun, 0)}°)`;
  else if (fin(x.cloud) && x.cloud >= CLOUD_MAX) why.live = `cloudy (${Math.round(x.cloud)}%)`;
  else out.push(push(lv, lv === 'go' ? [`Bz ${fmt(x.bz15)} nT`, cloud, fin(x.chance) && `chance ${Math.round(x.chance)}%`] : [...triggers, cloud]));
  const kp = x.kpTonight && x.kpTonight.kp >= 4 ? x.kpTonight : null;
  if (x.hour < 14 || x.hour >= 20) why.tonight = 'outside 14–20 UTC';
  else if (!kp && !x.gWatch) why.tonight = 'no Kp 4+ forecast or G watch';
  else if (x.clearHours < 2) why.tonight = `clouds (${x.clearHours} h under ${CLOUD_MAX}%)`;
  else {
    const h = new Date(kp?.t ?? 0).getUTCHours();
    out.push(push('tonight', [kp && `Kp ${fmt(kp.kp)} forecast ${pad(h)}–${pad(h + 3)} UTC`, x.gWatch?.label, 'clouds OK']));
  }
  return { level: lv, triggers, out, why };
}

function cooldownOK(kind, msgs, now) {
  const { blocks, cooldown } = KINDS[kind];
  return !msgs.some(m => now - m.time * 1000 < cooldown && (m.tags || []).some(t => blocks.includes(t)));
}

// Picks at most one push per run. `msgs` is null when the dedupe poll failed and undefined when it was not run.
function choose(out, msgs, now) {
  if (!out.length) return { push: null, reason: 'nothing due' };
  if (msgs === null) return { push: null, reason: 'dedupe poll failed' };
  const p = out.find(c => !msgs || cooldownOK(c.kind, msgs, now));
  return p ? { push: p, reason: msgs ? 'cooldown clear' : 'dedupe not checked' } : { push: null, reason: 'cooldown' };
}

/* ---------- I/O ---------- */

const SOURCES = {
  mag: [NOAA + '/json/rtsw/rtsw_mag_1m.json', d => parseSolar(d, ['bz_gsm', 'bt'])],
  wind: [NOAA + '/json/rtsw/rtsw_wind_1m.json', d => parseSolar(d, ['proton_speed', 'proton_density'])],
  kp: [NOAA + '/products/noaa-planetary-k-index.json', parseKp],
  kpf: [NOAA + '/products/noaa-planetary-k-index-forecast.json', parseKpf],
  kp1m: [NOAA + '/json/planetary_k_index_1m.json', parseKp1m],
  hp30: [now => `https://kp.gfz.de/app/json/?start=${iso(now - 6 * HOUR)}&end=${iso(now)}&index=Hp30`, parseHp30],
  ovation: [NOAA + '/json/ovation_aurora_latest.json', d => ovationAt(d, CABIN)],
  alerts: [NOAA + '/products/alerts.json', parseAlerts],
  meteo: [`https://api.open-meteo.com/v1/forecast?latitude=${CABIN.lat}&longitude=${CABIN.lon}&hourly=cloud_cover` +
    '&current=cloud_cover&timezone=GMT&forecast_days=2&models=ecmwf_ifs025,icon_seamless,metno_seamless,gfs_seamless', parseMeteo],
  metno: [`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${CABIN.lat}&lon=${CABIN.lon}`, parseMetno],
};

async function http(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...opts.headers }, signal: AbortSignal.timeout(25e3) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}

async function fetchAll(now) {
  const keys = Object.keys(SOURCES), data = {}, errors = {};
  const res = await Promise.allSettled(keys.map(async k => {
    const [url, parse] = SOURCES[k];
    return parse(JSON.parse(await http(typeof url === 'function' ? url(now) : url)));
  }));
  res.forEach((r, i) => { if (r.status === 'fulfilled') data[keys[i]] = r.value; else errors[keys[i]] = r.reason?.message || String(r.reason); });
  return { data, errors };
}

async function poll(server, topic) {
  const text = await http(`${server}/${encodeURIComponent(topic)}/json?poll=1&since=20h`);
  return text.split('\n').filter(l => l.trim()).map(l => JSON.parse(l)).filter(m => m.event === 'message');
}

async function publish(server, topic, p) {
  const tags = p.tag || 'aurora-' + p.kind;
  await http(`${server}/${encodeURIComponent(topic)}`, {
    method: 'POST', body: p.body,
    headers: { Title: p.title, Tags: tags, Priority: String(p.priority), Click: SITE, 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

async function main() {
  const env = process.env, topic = (env.NTFY_TOPIC || '').trim();
  const server = (env.NTFY_SERVER || '').trim().replace(/\/+$/, '') || 'https://ntfy.sh';
  const dry = env.DRY_RUN === '1';
  if (!topic && !dry) return console.log('aurora: NTFY_TOPIC is not set; skipping.');
  if (env.TEST === '1') {
    const p = { kind: 'test', tag: 'aurora-test', title: 'Aurora alerts are on', priority: 3, body: 'Test push from the aurora monitor.' };
    if (dry) return console.log(JSON.stringify({ test: true, push: p }));
    await publish(server, topic, p);
    return console.log('aurora: sent test push.');
  }
  const now = Date.now();
  const { data, errors } = await fetchAll(now);
  const x = derive(data, now), c = candidates(x);
  let msgs;
  if (c.out.length && topic) msgs = await poll(server, topic).catch(e => { errors.ntfy = e.message; return null; });
  const { push: p, reason } = choose(c.out, msgs, now);
  if (p && !dry) await publish(server, topic, p).catch(e => { errors.publish = e.message; process.exitCode = 1; });
  const values = {
    bz15: round(x.bz15), bt: round(x.bt), speed: round(x.speed, 0), kpNow: round(x.kpNow, 2),
    kpEst: round(data.kp1m?.kp, 2), hp30: round(data.hp30?.kp, 2), chance: round(x.chance, 0),
    kAlert: x.kAlert?.label ?? null, gWatch: x.gWatch?.label ?? null, cloud: round(x.cloud, 0), cloudVals: x.cloudVals.map(v => round(v, 0)),
    sun: round(x.sun), dark: x.dark, kpTonight: round(x.kpTonight?.kp, 2), clearHours: x.clearHours,
  };
  const decision = { send: !!p, kind: p?.kind ?? null, title: p?.title ?? null, body: p?.body ?? null, reason };
  if (dry) return console.log(JSON.stringify({ at: iso(now), level: c.level, triggers: c.triggers, values, live: c.why.live ?? 'due', tonight: c.why.tonight ?? 'due', decision, errors }));
  const fails = Object.keys(errors);
  console.log(`aurora ${iso(now)} ${c.level} · Bz15 ${fmt(x.bz15)} · V ${fmt(x.speed, 0)} · Bt ${fmt(x.bt)} · Kp ${fmt(x.kpNow)} · ` +
    `chance ${fmt(x.chance, 0)}% · cloud ${fmt(x.cloud, 0)}% · sun ${fmt(x.sun, 0)}° → ${p ? `${errors.publish ? 'send failed' : 'sent'} ${p.kind}: ${p.body}` : `no push (${reason}; ` +
    `live: ${c.why.live ?? 'due'}; tonight: ${c.why.tonight ?? 'due'})`}${fails.length ? ' · failed: ' + fails.map(k => `${k} (${errors[k]})`).join(', ') : ''}`);
}

/* ---------- self-test ---------- */

function selftest() {
  let bad = 0;
  const ok = (cond, name) => { if (!cond) { bad++; console.error('FAIL ' + name); } };
  const now = Date.parse('2026-12-08T21:30:00Z');
  const base = { hour: 21, bz15: 0, bt: 4, speed: 400, kpNow: 1, chance: 5, kAlert: null, gWatch: null, cloud: 20, dark: true, sun: -40, kpTonight: null, clearHours: 0 };
  const run = o => candidates({ ...base, ...o });
  // Dual Kp table shapes give the same rows.
  const oldKp = parseKp([['time_tag', 'Kp', 'a_running', 'station_count'], ['2026-12-08 18:00:00.000', '1.67', '6', '8']]);
  const newKp = parseKp([{ time_tag: '2026-12-08T18:00:00', Kp: 1.67, a_running: 6, station_count: 8 }]);
  ok(JSON.stringify(oldKp) === JSON.stringify(newKp) && newKp[0].kp === 1.67 && newKp[0].t === Date.parse('2026-12-08T18:00:00Z'), 'dual Kp shapes');
  ok(parseKp([['time_tag', 'kp', 'observed'], ['2026-12-09 00:00:00', '4.67', 'predicted']])[0].kp === 4.67, 'old forecast shape');
  // Levels.
  ok(level(base).level === 'quiet', 'quiet');
  ok(level({ ...base, bz15: -5 }).level === 'go' && level({ ...base, bz15: -4.9 }).level === 'look', 'go at Bz -5');
  ok(level({ ...base, bz15: -2 }).level === 'look' && level({ ...base, bz15: -1.9 }).level === 'quiet', 'look at Bz -2');
  for (const [k, v] of [['speed', 550], ['bt', 10], ['kpNow', 4], ['chance', 25], ['kAlert', { label: 'K4 warning' }]]) ok(level({ ...base, [k]: v }).level === 'look', 'look on ' + k);
  ok(level({ ...base, bz15: NaN, bt: NaN, speed: NaN, kpNow: NaN, chance: NaN }).level === 'quiet', 'no data is quiet');
  // Dark and cloud gating.
  ok(run({ bz15: -6, dark: false }).out.length === 0, 'not dark blocks');
  ok(run({ bz15: -6, cloud: 80 }).out.length === 0 && run({ bz15: -6, cloud: 79 }).out[0]?.kind === 'go', 'cloud 80 blocks');
  ok(run({ bz15: -6.2, cloud: NaN, chance: 35 }).out[0]?.body === `Bz ${MINUS}6.2 nT · cloud unknown · chance 35%`, 'go body, unknown cloud');
  ok(run({ speed: 612, kpNow: 4.33 }).out[0]?.body === 'speed 612 km/s · Kp 4.3 · cloud 20%', 'look body');
  // Tonight heads-up.
  const tn = { hour: 15, dark: false, clearHours: 3, kpTonight: { t: Date.parse('2026-12-08T21:00:00Z'), kp: 4.67 } };
  ok(run(tn).out[0]?.body === 'Kp 4.7 forecast 21–24 UTC · clouds OK', 'tonight body');
  ok(run({ ...tn, kpTonight: null, gWatch: { label: 'G1 watch' } }).out[0]?.body === 'G1 watch · clouds OK', 'tonight on watch');
  ok(run({ ...tn, hour: 20 }).out.length === 0 && run({ ...tn, clearHours: 1 }).out.length === 0, 'tonight window and clouds');
  ok(run({ ...tn, kpTonight: { t: 0, kp: 3.67 } }).out.length === 0, 'tonight needs Kp 4');
  // Cooldowns with fake ntfy messages.
  const m = (tag, minsAgo) => ({ time: (now - minsAgo * MIN) / 1000, tags: [tag] });
  const go = run({ bz15: -6 }).out, look = run({ bz15: -3 }).out, night = run(tn).out;
  ok(choose(go, [m('aurora-go', 59)], now).push === null && choose(go, [m('aurora-go', 61)], now).push?.kind === 'go', 'go cooldown 60 min');
  ok(choose(go, [m('aurora-look', 10)], now).push?.kind === 'go', 'go escalates over look');
  ok(choose(look, [m('aurora-look', 100)], now).push === null && choose(look, [m('aurora-go', 179)], now).push === null, 'look cooldown');
  ok(choose(look, [m('aurora-go', 181), m('aurora-test', 1)], now).push?.kind === 'look', 'look after 180 min');
  ok(choose(night, [m('aurora-tonight', 19 * 60)], now).push === null && choose(night, [m('aurora-tonight', 21 * 60)], now).push, 'tonight cooldown');
  ok(choose(go, null, now).push === null && choose(go, undefined, now).reason === 'dedupe not checked', 'poll failure skips');
  // Parsers and derived values.
  const al = parseAlerts([
    { product_id: 'K05A', issue_datetime: '2026-12-08 21:03:58.637', message: 'ALERT: Geomagnetic K-index of 5 \nThreshold Reached' },
    { product_id: 'K04W', issue_datetime: '2026-12-08 20:00:00.000', message: 'CANCEL WARNING: Geomagnetic K-index of 4 expected' },
    { product_id: 'A20F', issue_datetime: '2026-12-08 05:00:00.000', message: 'WATCH: Geomagnetic Storm Category G1 Predicted' },
    { product_id: 'EF3A', issue_datetime: '2026-12-08 05:07:20.143', message: 'ALERT: Electron 2MeV' }]);
  ok(al.length === 2 && al[0].label === 'K5 alert' && al[1].label === 'G1 watch', 'alerts');
  ok(ovationAt({ 'Observation Time': '2026-12-08T21:02:00Z', coordinates: [[338, 63, 3], [338, 64, 7]] }, CABIN).chance === 7, 'ovation lookup');
  ok(median([33, 0, 93, 5]) === 19 && median([33, 0, 93, 5, 42.2]) === 33 && Number.isNaN(median([])), 'median');
  const sw = parseSolar([{ time_tag: '2026-12-08T21:06:00', active: true, bz_gsm: 1 }, { time_tag: '2026-12-08T21:06:00', active: false, bz_gsm: 9 },
    { time_tag: '2026-12-08T21:05:00', active: true, bz_gsm: -2 }, { time_tag: '2026-12-08T21:05:00', active: true, bz_gsm: 7 }], ['bz_gsm']);
  ok(sw.length === 2 && sw[0].bz_gsm === -2 && sw[1].bz_gsm === 1 && sw[1].t === Date.parse('2026-12-08T21:06:00Z'), 'solar wind rows');
  const mag = t0 => Array.from({ length: 20 }, (_, i) => ({ t: t0 + i * MIN, bz_gsm: i < 5 ? 10 : -6, bt: 7 }));
  const dx = derive({ mag: mag(now - 21 * MIN), alerts: al, meteo: { now: 50, hours: [{ t: now - 30 * MIN, v: [10, null, 90, 30] }] } }, now);
  ok(dx.bz15 === -6 && dx.bt === 7 && dx.kAlert?.label === 'K5 alert' && dx.gWatch?.label === 'G1 watch' && dx.cloud === 30, 'derive');
  ok(Number.isNaN(derive({ mag: mag(now - 50 * MIN) }, now).bz15), 'stale solar wind ignored');
  const h0 = Math.floor(now / HOUR) * HOUR, metno = { hours: [{ t: h0, v: [95] }, { t: h0 + HOUR, v: [90] }] };
  ok(derive({ meteo: { hours: [{ t: h0, v: [10, 20, 30] }] }, metno }, now).cloud === 20 && derive({ metno }, now).cloud === 95, 'met.no only fills gaps');
  ok(derive({ kp1m: { t: now - 5 * MIN, kp: 2 }, hp30: { t: now - 60 * MIN, kp: 4.33 } }, now).kpNow === 4.33, 'Kp now max');
  ok(derive({ kp1m: { t: now - 5 * MIN, kp: 2 }, hp30: { t: now - 3 * HOUR, kp: 5 } }, now).kpNow === 2, 'stale Hp30 ignored');
  const kpf = parseKpf([{ time_tag: '2026-12-08T21:00:00', kp: 2, observed: 'estimated' }, { time_tag: '2026-12-09T00:00:00', kp: 5, observed: 'predicted' }]);
  ok(kpf[0].kind === 'estimated' && derive({ kp1m: { t: now - MIN, kp: 0 }, kpf }, now).kpNow === 2, 'Kp now uses the current block, not a forecast');
  ok(Math.abs(sunAlt(Date.parse('2026-12-21T13:30:00Z'), 64.105, -21.62) - 2.4) < 1, 'sun altitude');
  console.log(bad ? `selftest: ${bad} failed` : 'selftest: all passed');
  process.exitCode = bad ? 1 : 0;
}

if (process.argv.includes('--selftest')) selftest();
else main().catch(e => { console.error('aurora: ' + (e?.stack || e)); process.exitCode = 1; });
