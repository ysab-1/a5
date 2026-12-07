'use strict';
/**
 * see u at home - tiny relay server (no npm dependencies, needs Node 18+).
 *
 * The LiveTrafficCam API sends no CORS headers, so a browser app can't call
 * it directly. This server calls it for us and also relays each camera snapshot, which
 * lets the "save this moment" button export the images to a PNG (a canvas refuses to
 * export images that came from another origin).
 *
 *   GET /api/search?q=seattle,%20wa&n=9   -> { label, total, cameras: [...] }
 *   GET /api/img/13990.jpg                -> the camera's current snapshot
 */
const http = require('http');

const BASE = 'https://livetrafficcam.com';
const UA = 'see-u-at-home/1.0 (UCI INF 133 student project)';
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

/* ---------- upstream calls (cached briefly) ---------- */

const camCache = new Map(); // state -> { at, cams }
const geoCache = new Map(); // "place|state" -> result

async function getCams(state) {
  const hit = camCache.get(state);
  if (hit && Date.now() - hit.at < 60_000) return hit.cams;
  const res = await fetch(`${BASE}/api/cams.json?state=${encodeURIComponent(state)}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const err = new Error(`cams.json ${res.status}`);
    err.status = res.status;
    throw err;
  }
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

/* ---------- autocomplete ---------- */

const INDEX_TTL = 30 * 60_000;
const MAX_SUGGESTIONS = 10;
// every state's cameras, loaded once in the background so suggestions can search across all of them
const index = { at: 0, loading: null, byState: new Map(), failed: new Set() };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Loads one state into the index, retrying a couple of times if the API hiccups. */
async function loadState(s) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      index.byState.set(s, (await getCams(s)).filter((c) => c.live_status !== 'dead'));
      index.failed.delete(s);
      return;
    } catch (err) {
      if (err.status === 400 || err.status === 404) {
        index.byState.set(s, []); // the API simply doesn't carry this state
        index.failed.delete(s);
        return;
      }
      if (attempt === 3) {
        index.failed.add(s);
        console.warn(`autocomplete index: could not load ${s} (${err.message || err})`);
      } else {
        await sleep(700 * attempt);
      }
    }
  }
}

function warmIndex() {
  if (index.loading) return index.loading;
  if (index.at && Date.now() - index.at < INDEX_TTL) return Promise.resolve();
  index.loading = (async () => {
    // a quick retry round only re-loads the states that failed; otherwise load everything
    const queue = index.failed.size && index.byState.size ? [...index.failed] : [...CODES];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (queue.length) await loadState(queue.shift());
      }),
    );
    index.at = index.failed.size ? Date.now() - INDEX_TTL + 2 * 60_000 : Date.now();
  })().finally(() => {
    index.loading = null;
  });
  return index.loading;
}

const titleCase = (s) => s.replace(/\b\w/g, (m) => m.toUpperCase());

const cityCache = new Map();

/**
 * City names for a typed prefix, from the public Photon geocoder (built for search-as-you-type;
 * Nominatim's usage policy does not allow autocomplete). Best effort: any failure just means no cities.
 */
async function lookupCities(q) {
  const key = q.toLowerCase();
  if (cityCache.has(key)) return cityCache.get(key);
  try {
    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', q);
    url.searchParams.set('limit', '20'); // many hits are not US cities, so ask for plenty and filter
    url.searchParams.set('lang', 'en');
    url.searchParams.set('bbox', '-179,18,-66,72');
    url.searchParams.set('osm_tag', 'place');
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(2500) });
    if (!res.ok) {
      console.warn(`city lookup: photon answered ${res.status}`);
      return [];
    }
    const out = [];
    const seen = new Set();
    for (const f of (await res.json()).features || []) {
      const p = f.properties || {};
      const code = p.countrycode === 'US' ? STATES[String(p.state || '').toLowerCase()] : null;
      const isCity = p.type === 'city' || ['city', 'town'].includes(p.osm_value);
      const k = `${p.name}|${code}`;
      if (!code || !p.name || !isCity || seen.has(k)) continue;
      seen.add(k);
      out.push({ name: p.name, code });
    }
    if (cityCache.size > 500) cityCache.clear();
    cityCache.set(key, out);
    return out;
  } catch (err) {
    console.warn(`city lookup failed: ${err.message || err}`);
    return [];
  }
}

const prefixMatch = (qTokens, text) => {
  const have = tokens(text);
  return qTokens.every((q) => have.some((w) => w.startsWith(q)));
};

/**
 * Pure function (easy to test): turns what's typed into up to 8 suggestions.
 * Each has a `query` that the search endpoint already understands.
 */
function buildSuggestions(raw, byState, cities, filterStates) {
  const ql = String(raw || '').trim().toLowerCase();
  if (ql.length < 2) return [];
  const qTokens = tokens(ql);
  if (!qTokens.length) return [];
  // hide a city only when we KNOW its state has no cameras; a state that failed to load stays visible
  const hasCams = (code) => {
    if (!filterStates) return true;
    const cams = byState.get(code);
    return !cams || cams.length > 0;
  };
  const out = [];
  const seen = new Set();
  const add = (s) => {
    const k = `${s.kind}|${s.query.toLowerCase()}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
  };

  // cities: exact match first, then names starting with what was typed, then fuzzy matches (typos)
  const cityRank = (c) => {
    const n = c.name.toLowerCase();
    return n === ql ? 0 : n.startsWith(ql) ? 1 : 2;
  };
  const rankedCities = cities
    .filter((c) => hasCams(c.code))
    .map((c, i) => ({ c, i }))
    .sort((a, b) => cityRank(a.c) - cityRank(b.c) || a.i - b.i)
    .map((x) => x.c);
  for (const c of rankedCities.slice(0, 4)) {
    add({ kind: 'City', label: c.name, region: titleCase(NAME_BY_CODE[c.code]), query: `${c.name}, ${c.code}` });
  }

  // states
  let states = 0;
  for (const [name, code] of Object.entries(STATES)) {
    if (states >= 2) break;
    if ((name.startsWith(ql) || code.toLowerCase() === ql) && hasCams(code)) {
      add({ kind: 'State', label: titleCase(name), region: '', query: titleCase(name) });
      states++;
    }
  }

  // highways, counted across each state's cameras
  const routes = new Map();
  for (const [code, cams] of byState) {
    for (const c of cams) {
      if (!c.route || !ROAD_RE.test(c.route) || !prefixMatch(qTokens, c.route)) continue;
      const k = `${code}|${c.route}`;
      routes.set(k, (routes.get(k) || 0) + 1);
    }
  }
  [...routes.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .forEach(([k]) => {
      const [code, route] = k.split('|');
      add({ kind: 'Highway', label: route, region: titleCase(NAME_BY_CODE[code]), query: `${route}, ${code}` });
    });

  // individual camera locations (streets, ramps, bridges...)
  const nq = norm(ql).trim();
  const locations = [];
  for (const [code, cams] of byState) {
    if (ql.length < 3) break; // two letters match too much ("se" is in "236th St SE")
    for (const c of cams) {
      if (prefixMatch(qTokens, `${c.name} ${c.route || ''}`)) {
        locations.push({ c, code, rank: norm(c.name).startsWith(nq) ? 0 : 1 });
      }
    }
  }
  locations.sort((a, b) => a.rank - b.rank || a.c.name.localeCompare(b.c.name));
  for (const { c, code } of locations) {
    if (out.length >= MAX_SUGGESTIONS) break;
    add({ kind: 'Location', label: c.name, region: titleCase(NAME_BY_CODE[code]), query: `${c.name}, ${code}` });
  }
  return out.slice(0, MAX_SUGGESTIONS);
}

async function suggest(raw, debug = false) {
  const q = String(raw || '').trim();
  if (q.length < 2) return debug ? { suggestions: [] } : [];
  // first request after startup: give the all-states index a few seconds to finish loading
  const ready = index.at ? Promise.resolve() : Promise.race([warmIndex(), sleep(8000)]);
  warmIndex().catch(() => {});
  const [, cities] = await Promise.all([ready.catch(() => {}), q.length >= 3 ? lookupCities(q) : []]);
  const suggestions = buildSuggestions(q, index.byState, cities, index.at > 0);
  // ?debug=1 shows what the city lookup returned and how far the index got
  return debug
    ? { suggestions, citiesFromPhoton: cities, statesLoaded: index.byState.size, failedStates: [...index.failed] }
    : suggestions;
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
    if (url.pathname === '/api/status') {
      // handy for checking: has the all-states index finished, and how many cameras did each state give?
      const states = Object.fromEntries([...index.byState].map(([s, cams]) => [s, cams.length]));
      return sendJson(res, 200, {
        indexReady: index.at > 0 && index.byState.size > 0,
        statesLoaded: index.byState.size,
        statesWithCameras: Object.values(states).filter((n) => n > 0).length,
        failedStates: [...index.failed],
        states,
      });
    }
    if (url.pathname === '/api/suggest') {
      return sendJson(res, 200, await suggest(url.searchParams.get('q'), url.searchParams.get('debug') === '1'));
    }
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
  server.listen(PORT, () => {
    console.log(`see u at home relay listening on http://localhost:${PORT}`);
    warmIndex().catch(() => {}); // start loading every state's cameras for autocomplete
  });
}

module.exports = { parseQuery, textMatch, search, norm, buildSuggestions, suggest, index };