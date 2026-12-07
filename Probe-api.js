// Round 3: how do you get the cameras for a CITY / metro / corridor entity?
// Run: node probe-api3.js   (~25 requests, 2s apart, stops on 429)
const SITE = 'https://livetrafficcam.com';
const UA = 'see-u-at-home/1.0 (UCI INF 133 student project)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  const res = await fetch(SITE + path, { headers: { 'User-Agent': UA } });
  if (res.status === 429) { console.log('429 - stop and wait a few minutes'); process.exit(1); }
  const type = res.headers.get('content-type') || '';
  const text = await res.text();
  await sleep(2000);
  return { status: res.status, type, text };
}

(async () => {
  const ents = JSON.parse((await get('/api/entities.json?state=CA')).text).entities;
  const first = (kind) => ents.find((e) => e.kind === kind && e.cam_count > 0);
  const city = ents.find((e) => e.slug === 'san-francisco-ca');
  const metro = first('metro'), corridor = first('corridor'), dest = first('destination'), pass = first('pass');
  console.log('samples:', [city, metro, corridor, dest, pass].map((e) => e && `${e.kind}:${e.slug}`).join('  '));

  const tests = [];
  for (const e of [city, metro, corridor, dest, pass]) {
    if (!e) continue;
    tests.push([`${e.kind} entity=slug`, `/api/cams.json?entity=${e.slug}`]);
    tests.push([`${e.kind} entity=slug&state=CA`, `/api/cams.json?entity=${e.slug}&state=CA`]);
  }
  tests.push(['city: entity=san-francisco&state=CA', '/api/cams.json?entity=san-francisco&state=CA']);
  tests.push(['city: city=san-francisco-ca', '/api/cams.json?city=san-francisco-ca']);
  tests.push(['city: city=san-francisco&state=CA', '/api/cams.json?city=san-francisco&state=CA']);
  tests.push(['city: kind=city&entity=san-francisco-ca', '/api/cams.json?kind=city&entity=san-francisco-ca']);
  tests.push(['city: slug=san-francisco-ca', '/api/cams.json?slug=san-francisco-ca']);

  for (const [label, path] of tests) {
    const r = await get(path);
    let info = `HTTP ${r.status}`;
    try { const j = JSON.parse(r.text); info += j.cams ? `, ${j.cams.length} cams, first: ${j.cams[0] && j.cams[0].name}` : `, keys: ${Object.keys(j)}`; } catch {}
    console.log(`${label}: ${info}`);
  }

  // what does the city page itself use to load its cameras?
  if (city) {
    const page = (await get('/traffic-cameras/california/san-francisco/')).text;
    console.log(`\ncity page: ${page.length} bytes`);
    console.log('  /img/<id>.jpg occurrences:', (page.match(/\/img\/\d+\.jpg/g) || []).length);
    console.log('  api mentions:', [...new Set(page.match(/\/api\/[A-Za-z0-9_.\-/?=&%]+/g) || [])].slice(0, 10));
    console.log('  script srcs:', [...page.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]).slice(0, 8));
    console.log('  has "cams" JSON blob:', /"cams"\s*:\s*\[/.test(page), ' has __NEXT_DATA__:', /__NEXT_DATA__/.test(page));
    const m = page.match(/"live_status"/g);
    console.log('  live_status mentions:', m ? m.length : 0);
  }
})();