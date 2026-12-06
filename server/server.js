'use strict';
/**
 * see u at home - tiny relay server (no npm dependencies, needs Node 18+).
 *
 * the LiveTrafficCam API sends no CORS headers, so a browser app can't call
 * it directly. This server calls it and also relays each camera snapshot, which
 * lets the "save this moment" button export the images to a PNG.
 *
 *   GET /api/search?q=seattle,%20wa&n=9   -> { label, total, cameras: [...] }
 *   GET /api/img/13990.jpg                -> the camera's current snapshot
 */
const http = require('http');

const BASE = 'https://livetrafficcam.com';
const UA = 'see-u-at-home/1.0 (INF 133 A5)';
const PORT = process.env.PORT || 3000;
const MAX_CAPTURES = 9;
const NEAR_KM = 40;

const STATES = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO',
  connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC', florida: 'FL', georgia: 'GA',
  hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS',
  kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA',
  michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT',
  nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM',
  'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK',
  oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC',
  'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA',
  washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
};
const CODES = new Set(Object.values(STATES));
const NAME_BY_CODE = Object.fromEntries(Object.entries(STATES).map(([n, c]) => [c, n]));

/* ---------- query parsing & matching ---------- */

function toState(s) {
  const upper = s.trim().toUpperCase();
  if (CODES.has(upper)) return upper;
  return STATES[s.trim().toLowerCase()] || null;
}

/** "Seattle, WA" -> {place:"Seattle", state:"WA"}; also "I-5 WA", "aurora ave, washington". */
function parseQuery(raw) {
  const q = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!q) return { place: '', state: null };
  const whole = toState(q);
  if (whole && q.length > 1) return { place: '', state: whole };

  const parts = q.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    const state = toState(parts[parts.length - 1]);
    if (state) return { place: parts.slice(0, -1).join(', '), state };
    return { place: q, state: null };
  }
  const m = q.match(/^(.*\S)\s+([A-Za-z]{2})$/);
  if (m && m[2] === m[2].toUpperCase() && CODES.has(m[2])) return { place: m[1], state: m[2] };
  const lower = q.toLowerCase();
  for (const name of Object.keys(STATES)) {
    if (lower.endsWith(' ' + name)) {
      return { place: q.slice(0, q.length - name.length).trim(), state: STATES[name] };
    }
  }
  return { place: q, state: null };
}

const ROAD_RE = /\b(i-?\d+|us-?\d+|sr-?\d+|hwy|highway|route|rte|freeway|fwy|ave|avenue|st|street|blvd|boulevard|rd|road|way|dr|drive|ln|lane|pkwy|parkway|bridge|tunnel|pass|exit|mp)\b|\d(st|nd|rd|th)\b|&/i;

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/&|@|\band\b|\bat\b/g, ' ')
    .replace(/\binterstate\b/g, 'i')
    .replace(/\bstate (route|highway)\b/g, 'sr')
    .replace(/\bu\.?s\.? (route|highway)\b/g, 'us')
    .replace(/\bavenue\b/g, 'ave').replace(/\bstreet\b/g, 'st').replace(/\bboulevard\b/g, 'blvd')
    .replace(/\broad\b/g, 'rd').replace(/\bdrive\b/g, 'dr').replace(/\blane\b/g, 'ln')
    .replace(/\bparkway\b/g, 'pkwy')
    .replace(/\b(i|us|sr)[\s-]*(\d+)/g, '$1$2');
}
const tokens = (s) => norm(s).split(/[^a-z0-9]+/).filter(Boolean);

function textMatch(cams, place) {
  const need = tokens(place);
  if (!need.length) return cams.slice();
  return cams.filter((c) => {
    const have = new Set(tokens(`${c.name} ${c.route || ''}`));
    return need.every((t) => have.has(t));
  });
}

function km(aLat, aLng, bLat, bLng) {
  const r = Math.PI / 180;
  const dLat = (bLat - aLat) * r;
  const dLng = (bLng - aLng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const liveFirst = (a, b) =>
  (a.live_status === 'live' ? 0 : 1) - (b.live_status === 'live' ? 0 : 1) || a.name.localeCompare(b.name);

/* ---------- upstream calls ---------- */

const camCache = new Map(); // state -> { at, cams }
const geoCache = new Map(); // "place|state" -> result

async function getCams(state) {
  const hit = camCache.get(state);
  if (hit && Date.now() - hit.at < 60_000) return hit.cams;
  const res = await fetch(`${BASE}/api/cams.json?state=${encodeURIComponent(state)}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`cams.json ${res.status}`);
  const cams = (await res.json()).cams || [];
  camCache.set(state, { at: Date.now(), cams });
  return cams;
}

/** City/place -> coordinates (+ state), using OpenStreetMap Nominatim. */
async function geocode(place, state) {
  const key = `${place.toLowerCase()}|${state || ''}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', state ? `${place}, ${NAME_BY_CODE[state]}, USA` : `${place}, USA`);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '1');
  url.searchParams.set('countrycodes', 'us');
  url.searchParams.set('addressdetails', '1');
  let out = null;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10_000) });
    const hit = res.ok ? (await res.json())[0] : null;
    if (hit) {
      const iso = hit.address && hit.address['ISO3166-2-lvl4'];
      out = {
        lat: Number(hit.lat),
        lng: Number(hit.lon),
        state: state || (iso && iso.startsWith('US-') ? iso.slice(3) : null),
      };
    }
  } catch (err) {
    console.warn('geocode failed:', err.message);
  }
  geoCache.set(key, out);
  return out;
}

/* ---------- search ---------- */

async function search(raw, wanted, deps = { getCams, geocode }) {
  const { place, state: given } = parseQuery(raw);
  if (!place && !given) throw { status: 400, error: 'empty' };
  const looksLikeRoad = ROAD_RE.test(place);

  let state = given;
  let geo = null;
  if (!state) {
    if (looksLikeRoad) throw { status: 400, error: 'needs_state' };
    geo = await deps.geocode(place, null);
    state = geo && geo.state;
    if (!state || !CODES.has(state)) return { label: place.toLowerCase(), total: 0, cameras: [] };
  }

  const cams = (await deps.getCams(state)).filter((c) => c.live_status !== 'dead');

  const byDistance = async () => {
    geo = geo || (await deps.geocode(place, state));
    if (!geo) return [];
    return cams
      .map((c) => ({ c, d: km(geo.lat, geo.lng, c.lat, c.lng) }))
      .filter((x) => x.d <= NEAR_KM)
      .sort((a, b) => a.d - b.d || liveFirst(a.c, b.c))
      .map((x) => x.c);
  };
  const byText = () => textMatch(cams, place).sort(liveFirst);

  let picked;
  if (!place) picked = cams.slice().sort(liveFirst);
  else if (looksLikeRoad) picked = byText().length ? byText() : await byDistance();
  else picked = (await byDistance()).length ? await byDistance() : byText();

  const label = (place ? `${place}, ${state}` : NAME_BY_CODE[state]).toLowerCase();
  const n = Math.min(Math.max(parseInt(wanted, 10) || MAX_CAPTURES, 1), MAX_CAPTURES);
  return {
    label,
    total: Math.min(picked.length, MAX_CAPTURES),
    cameras: picked.slice(0, n).map((c) => {
      const m = /\/img\/(\d+)\.jpg/.exec(c.image || '');
      return {
        id: c.id,
        name: c.name,
        attribution: c.attribution || '',
        lat: c.lat,
        lng: c.lng,
        image: `/api/img/${m ? m[1] : c.id}.jpg`,
      };
    }),
  };
}

/* ---------- http ---------- */

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/search') {
      return sendJson(res, 200, await search(url.searchParams.get('q'), url.searchParams.get('n')));
    }
    const img = /^\/api\/img\/(\d+)\.jpg$/.exec(url.pathname);
    if (img) {
      const up = await fetch(`${BASE}/img/${img[1]}.jpg`, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(15_000),
      });
      if (!up.ok) return sendJson(res, 502, { error: 'upstream_image' });
      res.writeHead(200, {
        'Content-Type': up.headers.get('content-type') || 'image/jpeg',
        'Cache-Control': 'public, max-age=30',
      });
      return res.end(Buffer.from(await up.arrayBuffer()));
    }
    return sendJson(res, 404, { error: 'not_found' });
  } catch (err) {
    if (err && err.status) return sendJson(res, err.status, { error: err.error });
    console.error(err);
    return sendJson(res, 502, { error: 'upstream' });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`see u at home relay listening on http://localhost:${PORT}`));
}

module.exports = { parseQuery, textMatch, search, norm };