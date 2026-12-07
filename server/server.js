'use strict';
/**
 * see u at home - tiny relay server (no npm dependencies, needs Node 18+).
 *
 * The LiveTrafficCam API sends no CORS headers, so a browser app can't call
 * it directly. This server calls it for us and also relays each camera snapshot, which
 * lets the "save this moment" button export the images to a PNG (a canvas refuses to
 * export images that came from another origin).
 *
 *   GET /api/search?q=seattle,%20wa&n=9   -> { label, timeZone, total, cameras: [...] }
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

const camCache = new Map(); // state -> { at, data }   (capped at ~200 cameras by the API)
const entityCache = new Map(); // state -> { at, data }  (named places: cities, bridges, passes, corridors...)
const entityCamCache = new Map(); // entity slug -> { at, data }
const inflight = new Map(); // path -> Promise, so two callers share one request
const geoCache = new Map(); // "place|state" -> result
const CAM_TTL = 15 * 60_000; // camera lists barely change, so don't re-ask the API every minute
const ENTITY_TTL = 30 * 60_000;
let cooldownUntil = 0; // after a 429 we stop calling the API until this time

async function apiGet(path, asText = false) {
  if (Date.now() < cooldownUntil) {
    const err = new Error(`${path} 429 (cooling down)`);
    err.status = 429;
    err.error = 'rate_limited';
    throw err;
  }
  const res = await fetch(`${BASE}${path}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    const err = new Error(`${path} ${res.status}`);
    err.status = res.status;
    err.error = res.status === 429 ? 'rate_limited' : 'upstream';
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after'));
      cooldownUntil = Date.now() + (wait > 0 ? wait * 1000 : 2 * 60_000);
    }
    throw err;
  }
  return asText ? res.text() : res.json();
}

/** Cached, de-duplicated API call. Falls back to an old cached copy if the API errors. */
async function cachedApi(cache, key, ttl, path, pick, asText = false) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.data;
  if (inflight.has(path)) return inflight.get(path);
  const job = (async () => {
    try {
      const data = pick(await apiGet(path, asText));
      cache.set(key, { at: Date.now(), data });
      return data;
    } catch (err) {
      if (hit) return hit.data; // an old list beats no list
      throw err;
    }
  })().finally(() => inflight.delete(path));
  inflight.set(path, job);
  return job;
}

const getCams = (state) =>
  cachedApi(camCache, state, CAM_TTL, `/api/cams.json?state=${encodeURIComponent(state)}`, (j) => j.cams || []);
const getEntities = (state) =>
  cachedApi(entityCache, state, ENTITY_TTL, `/api/entities.json?state=${encodeURIComponent(state)}`, (j) => j.entities || []);
const getEntityCams = (slug) =>
  cachedApi(entityCamCache, slug, CAM_TTL, `/api/cams.json?entity=${encodeURIComponent(slug)}`, (j) => j.cams || []);

/*
 * City entities can't be fetched through the API (entity=san-francisco-ca is a 404), but each city has a page
 * listing the ~60 cameras closest to downtown. Live cameras on that page have an <img src=".../img/<id>.jpg">
 * with a name in the alt text; offline ones have no image. So we read the cameras from the page.
 */
const pageCache = new Map(); // page path -> { at, data }

const decodeHtml = (t) =>
  t
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));

/** Pulls the live cameras out of a city page's HTML. Pure function, easy to test. */
function parseCamPage(html) {
  // just the agency name (letters, digits, spaces), so it can never swallow surrounding markup or JSON
  const attribution = (/Camera:\s*([A-Za-z0-9&.'\- ]{1,50})/.exec(html) || [])[1];
  const cams = [];
  const seen = new Set();
  for (const tag of String(html).match(/<img\b[^>]*>/gi) || []) {
    const id = /\/img\/(\d+)\.jpg/.exec(tag);
    if (!id || seen.has(id[1])) continue;
    seen.add(id[1]);
    const alt = /\balt="([^"]*)"/i.exec(tag);
    const name = alt ? decodeHtml(alt[1]).replace(/\s+live camera view\s*$/i, '').trim() : '';
    cams.push({
      id: Number(id[1]),
      name: name || `camera ${id[1]}`,
      attribution: attribution && attribution.trim() ? `Camera: ${decodeHtml(attribution).trim()}` : '',
      live_status: 'live',
      image: `/img/${id[1]}.jpg`,
    });
  }
  return cams;
}

/** One camera per road in turn, so 9 captures aren't all from the same bridge. */
function interleaveByRoad(cams) {
  const groups = new Map();
  for (const c of cams) {
    const road = c.name.split(':')[0].trim().toLowerCase();
    if (!groups.has(road)) groups.set(road, []);
    groups.get(road).push(c);
  }
  const lists = [...groups.values()];
  const out = [];
  for (let i = 0; out.length < cams.length; i++) {
    for (const l of lists) if (i < l.length) out.push(l[i]);
  }
  return out;
}

async function getPageCams(pageUrl) {
  const u = new URL(pageUrl, BASE);
  if (u.origin !== BASE) throw new Error(`unexpected page host ${u.origin}`);
  const cams = await cachedApi(pageCache, u.pathname, CAM_TTL, u.pathname, parseCamPage, true);
  if (!cams.length) console.warn(`[search] found no cameras on ${u.pathname} (page layout changed?)`);
  return interleaveByRoad(cams);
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
  if (out) geoCache.set(key, out); // only remember successes, so a hiccup doesn't stick
  return out;
}

/* ---------- time zones ---------- */

const ET = 'America/New_York';
const CT = 'America/Chicago';
const MT = 'America/Denver';
const PT = 'America/Los_Angeles';

// the zone most of each state is in; split states are refined by coordinates in zoneFor()
const STATE_ZONE = {
  AL: CT, AK: 'America/Anchorage', AZ: 'America/Phoenix', AR: CT, CA: PT, CO: MT, CT: ET, DE: ET, DC: ET,
  FL: ET, GA: ET, HI: 'Pacific/Honolulu', ID: MT, IL: CT, IN: ET, IA: CT, KS: CT, KY: ET, LA: CT, ME: ET,
  MD: ET, MA: ET, MI: ET, MN: CT, MS: CT, MO: CT, MT: MT, NE: CT, NV: PT, NH: ET, NJ: ET, NM: MT, NY: ET,
  NC: ET, ND: CT, OH: ET, OK: CT, OR: PT, PA: ET, RI: ET, SC: ET, SD: CT, TN: CT, TX: CT, UT: MT, VT: ET,
  VA: ET, WA: PT, WV: ET, WI: CT, WY: MT,
};
const SPLIT_ZONE_STATES = new Set(['TX', 'FL', 'TN', 'KY', 'IN', 'MI', 'KS', 'NE', 'ND', 'SD', 'OR', 'ID', 'NV']);

/** IANA time zone for a place in a US state. `pt` ({lat, lng}) only matters for states split across zones. */
function zoneFor(state, pt) {
  const base = STATE_ZONE[state] || null;
  if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) return base;
  const { lat, lng } = pt;
  switch (state) {
    case 'TX': return lng < -104.9 ? MT : CT; // El Paso
    case 'FL': return lng < -85.2 ? CT : ET; // the panhandle
    case 'TN': return lng > -85.5 ? ET : CT; // east Tennessee
    case 'KY': return lng < -86.0 ? CT : ET; // western Kentucky
    case 'IN': return lng < -87.0 && (lat > 41.2 || lat < 38.4) ? CT : ET; // Gary / Evansville areas
    case 'MI': return lat > 45.5 && lng < -87.55 ? CT : ET; // western Upper Peninsula
    case 'KS': return lng < -101.8 ? MT : CT;
    case 'NE': return lng < -101.5 ? MT : CT; // the panhandle
    case 'ND': return lat < 47.0 && lng < -101.8 ? MT : CT; // southwest
    case 'SD': return lng < -100.4 ? MT : CT; // west river
    case 'OR': return lng > -117.0 && lat < 44.5 ? MT : PT; // Malheur County
    case 'ID': return lat > 45.5 ? PT : MT; // the panhandle
    case 'NV': return lat > 40.6 && lng > -114.3 ? MT : PT; // West Wendover
    default: return base;
  }
}

/** Where the results are, for split states: the middle of the cameras, else the geocoded place. */
async function placePoint(state, place, cams, geo, deps) {
  if (!place || !SPLIT_ZONE_STATES.has(state)) return null;
  const pts = cams.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng));
  if (pts.length) {
    return { lat: pts.reduce((a, c) => a + c.lat, 0) / pts.length, lng: pts.reduce((a, c) => a + c.lng, 0) / pts.length };
  }
  try {
    return geo || (deps.geocode ? await deps.geocode(place, state) : null);
  } catch {
    return null;
  }
}

/* ---------- search ---------- */

// which kinds of named place win when several match (lower = better)
const KIND_PREF = { city: 0, bridge: 1, pass: 1, tunnel: 1, airport: 1, destination: 1, corridor: 2, metro: 3 };

/** Entities (cities, bridges, passes, corridors...) that match what was typed, best first. */
function rankEntities(entities, place) {
  const need = tokens(place);
  if (!need.length) return [];
  const want = need.join(' ');
  const out = [];
  for (const e of entities) {
    if (!(e.cam_count > 0)) continue;
    const nameT = tokens(e.name);
    const have = new Set([...nameT, ...tokens(e.route || '')]);
    if (!need.every((t) => have.has(t))) continue;
    const exact = nameT.join(' ') === want;
    const score = (exact ? 0 : 10) + (KIND_PREF[e.kind] ?? 2) + (exact ? 0 : nameT.length - need.length);
    out.push({ e, score });
  }
  return out.sort((a, b) => a.score - b.score || b.e.cam_count - a.e.cam_count).map((x) => x.e);
}

/** Cameras for the best-matching entities (at most 3 requests, stops once there are enough). */
async function entityCams(entities, place, deps) {
  const seen = new Set();
  const cams = [];
  for (const e of rankEntities(entities, place).slice(0, 3)) {
    let list;
    try {
      list = e.kind === 'city' && e.page && deps.getPageCams ? await deps.getPageCams(e.page) : await deps.getEntityCams(e.slug);
    } catch (err) {
      if (cams.length) break; // keep what we already have
      throw err;
    }
    for (const c of list) {
      if (c.live_status === 'dead' || seen.has(c.id)) continue;
      seen.add(c.id);
      cams.push(c);
    }
    if (cams.length >= MAX_CAPTURES) break;
  }
  // live cameras first, otherwise keep the entity order (best match first)
  return cams.sort((a, b) => (a.live_status === 'live' ? 0 : 1) - (b.live_status === 'live' ? 0 : 1));
}

async function search(raw, wanted, deps = { getCams, geocode, getEntities, getEntityCams, getPageCams }) {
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

  let picked = [];
  let how = 'none';

  // 1) named places the API knows about: cities, bridges, passes, highway corridors...
  //    (asking for an entity gets around the API's 200-cameras-per-state cap)
  if (place && deps.getEntities && deps.getEntityCams) {
    try {
      picked = await entityCams(await deps.getEntities(state), place, deps);
      if (picked.length) how = 'entity';
    } catch (err) {
      console.warn(`[search] entity lookup failed: ${err.message || err}`);
    }
  }

  // 2) fallback: the state's camera list (the API only returns ~200 of them)
  if (!picked.length) {
    how = 'state-list';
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
    if (!place) picked = cams.slice().sort(liveFirst);
    else if (looksLikeRoad) picked = byText().length ? byText() : await byDistance();
    else picked = (await byDistance()).length ? await byDistance() : byText();
  }
  console.log(`[search] "${raw}" -> place="${place}" state=${state} via=${how} picked=${picked.length}`);

  const label = (place ? `${place}, ${state}` : NAME_BY_CODE[state]).toLowerCase();
  const n = Math.min(Math.max(parseInt(wanted, 10) || MAX_CAPTURES, 1), MAX_CAPTURES);
  const timeZone = zoneFor(state, await placePoint(state, place, picked.slice(0, n), geo, deps));
  return {
    label,
    timeZone,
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
// every state's named places (entities), loaded once in the background so suggestions can search across all of them
const index = { at: 0, loading: null, byState: new Map(), failed: new Set() };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Loads one state into the index, retrying a couple of times if the API hiccups. */
async function loadState(s) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      index.byState.set(s, await getEntities(s));
      index.failed.delete(s);
      return;
    } catch (err) {
      if (err.status === 429) {
        index.failed.add(s); // rate limited: don't hammer, the next warm round retries later
        return;
      }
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
    // one state at a time with a pause, and stop early if the API told us to slow down
    while (queue.length && Date.now() >= cooldownUntil) {
      const s = queue.shift();
      const cached = entityCache.get(s);
      await loadState(s);
      if (!cached) await sleep(500);
    }
    for (const s of queue) index.failed.add(s);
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

  // named places from the camera site's own list: cities, bridges, passes, tunnels, highway corridors...
  const kindLabel = (kind) => (kind === 'city' ? 'City' : kind === 'corridor' ? 'Highway' : 'Location');
  const places = [];
  for (const [code, entities] of byState) {
    for (const e of entities) {
      if (!(e.cam_count > 0) || !prefixMatch(qTokens, `${e.name} ${e.route || ''}`)) continue;
      places.push({ e, code, rank: e.name.toLowerCase().startsWith(ql) ? 0 : 1 });
    }
  }
  places.sort(
    (a, b) =>
      a.rank - b.rank ||
      (KIND_PREF[a.e.kind] ?? 2) - (KIND_PREF[b.e.kind] ?? 2) ||
      b.e.cam_count - a.e.cam_count ||
      a.e.name.localeCompare(b.e.name),
  );
  for (const { e, code } of places) {
    if (out.length >= MAX_SUGGESTIONS) break;
    add({ kind: kindLabel(e.kind), label: e.name, region: titleCase(NAME_BY_CODE[code]), query: `${e.name}, ${code}` });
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

/* ---------- camera pictures ---------- */

const imgCache = new Map(); // id -> { at, type, buf }
let imgActive = 0;
const imgWaiters = [];

/** At most 3 picture downloads at a time, so a page of 9 cameras doesn't hit the site all at once. */
async function withImgSlot(fn) {
  if (imgActive >= 3) await new Promise((r) => imgWaiters.push(r));
  imgActive++;
  try {
    return await fn();
  } finally {
    imgActive--;
    const next = imgWaiters.shift();
    if (next) next();
  }
}

/** Fetches one camera picture (with a short cache and a couple of retries), logging why it fails. */
async function getImage(id) {
  const hit = imgCache.get(id);
  if (hit && Date.now() - hit.at < 20_000) return hit;
  return withImgSlot(async () => {
    let lastStatus = 0;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const up = await fetch(`${BASE}/img/${id}.jpg`, {
          headers: { 'User-Agent': UA, Accept: 'image/jpeg,image/*;q=0.8', Referer: `${BASE}/` },
          signal: AbortSignal.timeout(15_000),
        });
        lastStatus = up.status;
        const type = up.headers.get('content-type') || '';
        if (up.ok && type.startsWith('image/')) {
          const pic = { at: Date.now(), type, buf: Buffer.from(await up.arrayBuffer()) };
          if (imgCache.size > 200) imgCache.clear();
          imgCache.set(id, pic);
          return pic;
        }
        console.warn(`[img] ${id}: upstream answered ${up.status} ${type || '(no content-type)'}`);
        if (up.status !== 429 && up.status < 500) break; // retrying won't help
      } catch (err) {
        console.warn(`[img] ${id}: ${err.message || err}`);
      }
      await sleep(400 * attempt);
    }
    const err = new Error(`image ${id} failed (${lastStatus})`);
    err.status = 502;
    err.error = 'upstream_image';
    throw err;
  });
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
      const pic = await getImage(img[1]);
      res.writeHead(200, { 'Content-Type': pic.type, 'Cache-Control': 'public, max-age=30' });
      return res.end(pic.buf);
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

module.exports = { zoneFor, parseCamPage, interleaveByRoad, rankEntities, parseQuery, textMatch, search, norm, buildSuggestions, suggest, index };