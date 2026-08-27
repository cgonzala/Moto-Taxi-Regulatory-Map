// Per-country admin-1 geometry for the sub-national layer. PRD.md §14.5.
//
//   node scripts/build-admin1.mjs                 fetch Natural Earth, build all
//   node scripts/build-admin1.mjs --local <file>  use a downloaded copy
//   node scripts/build-admin1.mjs --tolerance 0.02
//
// Writes data/admin1/<iso3>.geo.json — one file per country in data/atlas.json,
// each a FeatureCollection whose feature `id` is the unit's ISO 3166-2 code.
//
// WHY PER COUNTRY, AND WHY ALL OF THEM AT ONCE
//
// The Natural Earth source is ~40 MB for 4,596 units worldwide — far too much to
// put in the landing payload for a layer most visitors never open. So it is split
// per country and loaded on demand.
//
// But splitting on demand would mean a new country's state data needs someone
// with Node to generate and commit a file — and that breaks the property the rest
// of this project has, that adding a country is a sheet edit and nothing else
// (PRD.md §1, §3). So every country in the atlas is built up front, once. After
// that, sub-national data for a covered country is rows in the sheet, no commit.
//
// Simplification is Douglas-Peucker at 0.01° (~1.1 km) with coordinates rounded
// to 3 decimals (~110 m). Measured across all 251 countries that is 6.8 MB total,
// median 11 KB per country — and a visitor only ever downloads the one country
// they open.
//
// KNOWN LIMIT, worth reading before trusting a layer: Natural Earth's unit list
// can lag a national reorganisation. Kenya is still the 8 pre-2013 provinces
// rather than the 47 counties; the UK is 232 districts rather than 4 nations.
// This script reports each country's unit count so the number can be sanity
// checked against reality before that country's layer ships. A country whose
// units are wrong needs geometry from a national source — pre-shipping the
// common case does not fix a stale source.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'data', 'admin1');

const NE_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector'
  + '/master/geojson/ne_10m_admin_1_states_provinces.geojson';

// ISO 3166-2 codes ISO has changed but Natural Earth still ships in their old
// form. The sheet carries the CURRENT code — that is what anyone verifying
// against the standard will look up — so the geometry is relabelled to match.
// India's four changed in Nov 2023.
const NE_TO_ISO = {
  'IN-CT': 'IN-CG',   // Chhattisgarh
  'IN-OR': 'IN-OD',   // Odisha
  'IN-TG': 'IN-TS',   // Telangana
  'IN-UT': 'IN-UK',   // Uttarakhand
};

// Natural Earth's adm0_a3 is not always the ISO 3166-1 alpha-3 code. Two of the
// atlas's countries are filed under a Natural Earth invention, and without this
// they look like countries that simply have no states — South Sudan has ten.
const NE_A3_TO_ISO3 = {
  SDS: 'SSD',   // South Sudan
  SAH: 'ESH',   // Western Sahara
};

// Carries no data and eats a third of any frame it appears in, as in map.js.
const SKIP = new Set(['ATA']);

const args = process.argv.slice(2);
const argOf = (flag) => {
  const i = args.indexOf(flag);
  return i === -1 ? null : args[i + 1];
};
const TOL = Number(argOf('--tolerance') ?? 0.01);
const DP = 3;

const die = (msg) => { console.error(`\n  ✗ ${msg}\n`); process.exit(1); };

// --- Douglas-Peucker -------------------------------------------------------
// Iterative rather than recursive: a Russian coastline ring is deep enough to
// blow a recursive stack.

function simplifyRing(pts, eps) {
  if (pts.length < 4) return pts;
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];

  while (stack.length) {
    const [a, b] = stack.pop();
    if (b <= a + 1) continue;
    const [x1, y1] = pts[a];
    const [x2, y2] = pts[b];
    const dx = x2 - x1, dy = y2 - y1;
    const nrm = Math.hypot(dx, dy);
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = pts[i];
      const dist = nrm
        ? Math.abs(dx * (y1 - y) - dy * (x1 - x)) / nrm
        : Math.hypot(x - x1, y - y1);
      if (dist > best) { best = dist; bi = i; }
    }
    if (best > eps) { keep[bi] = true; stack.push([a, bi], [bi, b]); }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  // A ring that collapses below a triangle is not a shape any more. Keep the
  // first few original points rather than emitting a degenerate ring that
  // pathFor() in map.js would skip silently.
  return out.length >= 4 ? out : pts.slice(0, 4);
}

const round = (n) => Number(n.toFixed(DP));

function simplifyGeometry(geom, eps) {
  const ring = (r) => simplifyRing(r, eps).map(([x, y]) => [round(x), round(y)]);
  if (geom.type === 'Polygon') {
    return { type: 'Polygon', coordinates: geom.coordinates.map(ring) };
  }
  return { type: 'MultiPolygon', coordinates: geom.coordinates.map((p) => p.map(ring)) };
}

// --- country outline, by edge parity ---------------------------------------
//
// The layer needs a silhouette of the country, and it cannot come from
// data/world.geo.json: that is admin-0 at 110m while these units are admin-1 at
// 10m, so the two describe different shapes and the national border cuts across
// the states.
//
// Deriving it here instead. Natural Earth's adjacent units share their border
// coordinates EXACTLY (verified: for Brazil, 11,637 edges appear twice and
// 11,083 once), so an edge used by two units is internal and an edge used once
// is on the outside. Keep the singles, stitch them into polylines, and that is
// the outline — no polygon boolean ops, and it cannot disagree with the units
// because it is made of their own edges.
//
// Crucially this runs BEFORE simplification, while the shared edges are still
// identical. Doing it after would leave slivers between neighbours, which is
// exactly what a client-side halo produced.

const P = 7;                       // coordinate precision for edge identity
const kp = (p) => `${p[0].toFixed(P)},${p[1].toFixed(P)}`;
const unkp = (s) => s.split(',').map(Number);

function ringsOf(geom) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  const out = [];
  for (const poly of polys) for (const r of poly) out.push(r);
  return out;
}

function outlineOf(features) {
  // 1. count every edge, undirected
  const seen = new Map();          // "a|b" (sorted) → { a, b, n }
  for (const f of features) {
    for (const ring of ringsOf(f.geometry)) {
      for (let i = 0; i < ring.length - 1; i++) {
        const a = kp(ring[i]);
        const b = kp(ring[i + 1]);
        if (a === b) continue;
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        const hit = seen.get(key);
        if (hit) hit.n++;
        else seen.set(key, { a, b, n: 1 });
      }
    }
  }

  // 2. keep the edges used exactly once
  const adj = new Map();
  const edges = [];
  for (const e of seen.values()) {
    if (e.n !== 1) continue;
    const id = edges.length;
    edges.push({ ...e, used: false });
    if (!adj.has(e.a)) adj.set(e.a, []);
    if (!adj.has(e.b)) adj.set(e.b, []);
    adj.get(e.a).push(id);
    adj.get(e.b).push(id);
  }

  // 3. stitch into polylines — fewer, longer lines simplify far better than
  //    thousands of loose segments, and cost much less to store.
  const lines = [];
  const step = (from, id) => {
    const e = edges[id];
    return e.a === from ? e.b : e.a;
  };
  for (let i = 0; i < edges.length; i++) {
    if (edges[i].used) continue;
    edges[i].used = true;
    const line = [edges[i].a, edges[i].b];

    // extend forward, then backward, while exactly one unused edge continues
    for (const dir of [1, 0]) {
      for (;;) {
        const end = dir ? line[line.length - 1] : line[0];
        const next = (adj.get(end) || []).filter((id2) => !edges[id2].used);
        if (next.length !== 1) break;
        const id2 = next[0];
        edges[id2].used = true;
        const p = step(end, id2);
        if (dir) line.push(p); else line.unshift(p);
      }
    }
    lines.push(line.map(unkp));
  }
  return lines;
}

// --- load ------------------------------------------------------------------

const localPath = argOf('--local');
let raw;
if (localPath) {
  if (!existsSync(localPath)) die(`--local file not found: ${localPath}`);
  console.log(`  reading ${localPath}`);
  raw = readFileSync(localPath, 'utf8');
} else {
  console.log('  fetching Natural Earth admin-1 (10m, ~40 MB)…');
  try {
    const res = await fetch(NE_URL, { signal: AbortSignal.timeout(180000) });
    if (!res.ok) die(`HTTP ${res.status} fetching Natural Earth.`);
    raw = await res.text();
  } catch (err) {
    die(`Could not fetch Natural Earth: ${err.message}\n`
      + `    Download it manually and pass --local <file>:\n    ${NE_URL}`);
  }
}
const ne = JSON.parse(raw);
console.log(`  ${ne.features.length} admin-1 units worldwide`);

// Only the countries the atlas actually covers. Building the other ~140 would
// be dead weight in the repo for countries with no rows in the sheet.
const atlasPath = join(ROOT, 'data', 'atlas.json');
if (!existsSync(atlasPath)) die('data/atlas.json is missing — run build-data.mjs first.');
const atlas = JSON.parse(readFileSync(atlasPath, 'utf8'));
const wanted = new Map(atlas.countries.filter((c) => c.iso3).map((c) => [c.iso3, c.name]));
console.log(`  ${wanted.size} countries in the atlas`);

// --- group, simplify, write ------------------------------------------------

const byCountry = new Map();
for (const f of ne.features) {
  const neA3 = f.properties?.adm0_a3;
  if (!neA3) continue;
  const a3 = NE_A3_TO_ISO3[neA3] ?? neA3;
  if (!wanted.has(a3) || SKIP.has(a3)) continue;
  if (!byCountry.has(a3)) byCountry.set(a3, []);
  byCountry.get(a3).push(f);
}

mkdirSync(OUT_DIR, { recursive: true });

const built = [];
const noCodes = [];
let totalBytes = 0;

for (const [iso3, feats] of [...byCountry].sort()) {
  const features = [];
  let missingCode = 0;

  for (const f of feats) {
    const neCode = f.properties?.iso_3166_2 || '';
    const code = NE_TO_ISO[neCode] ?? neCode;
    if (!code || code === '-99') missingCode++;
    features.push({
      type: 'Feature',
      id: code,
      properties: {
        name: f.properties?.name ?? null,
        // Kept so a mismatch can be traced back to the source row.
        ne_code: neCode || null,
      },
      geometry: simplifyGeometry(f.geometry, TOL),
    });
  }

  // The outline is stored alongside the features, not as one of them: it is a
  // MultiLineString describing the country, and a consumer iterating units must
  // never pick it up as a unit.
  const outline = outlineOf(feats)
    .map((line) => simplifyRing(line, TOL).map(([x, y]) => [round(x), round(y)]))
    .filter((line) => line.length > 1);

  const json = JSON.stringify({ type: 'FeatureCollection', outline, features });
  writeFileSync(join(OUT_DIR, `${iso3}.geo.json`), json + '\n');
  totalBytes += json.length;
  built.push({ iso3, name: wanted.get(iso3), units: feats.length, bytes: json.length, missingCode });
  if (missingCode) noCodes.push({ iso3, missingCode, units: feats.length });
}

// Countries in the atlas that Natural Earth has no admin-1 units for at all —
// mostly small island states with a single administrative tier.
const absent = [...wanted.keys()].filter((i) => !byCountry.has(i) && !SKIP.has(i)).sort();

// --- report ----------------------------------------------------------------

const kb = (n) => `${Math.round(n / 1024)} KB`;
built.sort((a, b) => b.bytes - a.bytes);

console.log(`
  → data/admin1/  ${built.length} files, ${(totalBytes / 1e6).toFixed(1)} MB total
     tolerance ${TOL}°, ${DP} decimals
     median ${kb(built[Math.floor(built.length / 2)].bytes)} per country

  largest:`);
for (const b of built.slice(0, 8)) {
  console.log(`     ${b.iso3}  ${kb(b.bytes).padStart(7)}  ${String(b.units).padStart(4)} units  ${b.name}`);
}

if (absent.length) {
  console.log(`\n  ${absent.length} atlas countries have no admin-1 units in Natural Earth`);
  console.log(`  (expected for single-tier states — they simply get no sub-national layer):`);
  console.log(`     ${absent.join(' ')}`);
}

if (noCodes.length) {
  console.log(`\n  ⚠ ${noCodes.length} countries have units with no ISO 3166-2 code.`);
  console.log(`  Those units cannot be joined to a sheet row until a code is supplied:`);
  for (const n of noCodes) console.log(`     ${n.iso3}  ${n.missingCode} of ${n.units} units`);
}

console.log(`
  Sanity-check the unit count before shipping a country's layer. Natural Earth
  lags reorganisations — Kenya is 8 pre-2013 provinces, not 47 counties.
`);
