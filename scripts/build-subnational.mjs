// Bake the sub-national snapshot. PRD.md §14.4, §14.7
//
//   node scripts/build-subnational.mjs           fetch the live States tab
//   node scripts/build-subnational.mjs --static  use the checked-in CSV
//
// Writes data/subnational.json, then validates every unit against the shipped
// admin-1 geometry and the published vocabulary. Anything that would put a wrong
// claim or a wrong shape in front of a regulator exits non-zero and writes
// nothing, exactly as build-data.mjs does for countries (§11.1).
//
// The browser runs the same parser on the same tab, so what passes here is what
// the live path sees — with one difference the browser cannot avoid: it has no
// way to fail the build, so it logs the same problems and renders what parsed.

import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { buildSubnational, STATUS, VALUE, LAYOUTS } from '../src/parse-atlas.js';
import { resolveISO3 } from '../src/iso3.js';
import { CONFIG } from '../config.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'subnational.json');
const STATIC_CSV = 'States (Static - Aug 24).csv';

const die = (msg) => { console.error(`\n  ✗ ${msg}\n`); process.exit(1); };

const useStatic = process.argv.includes('--static');

let csv;
if (useStatic) {
  const p = join(ROOT, STATIC_CSV);
  if (!existsSync(p)) die(`${STATIC_CSV} not found in the repository root.`);
  csv = readFileSync(p, 'utf8');
  console.log(`  reading ${STATIC_CSV}`);
} else {
  console.log('  fetching the published States tab…');
  try {
    const res = await fetch(CONFIG.subnationalCSV.states, { signal: AbortSignal.timeout(CONFIG.liveTimeoutMs * 4) });
    if (!res.ok) die(`HTTP ${res.status} fetching the States tab. Is that gid published to the web?`);
    csv = await res.text();
  } catch (err) {
    die(`Could not fetch the States tab: ${err.message}\n`
      + `    Run with --static to use ${STATIC_CSV} instead.`);
  }
}

const parsed = buildSubnational(csv, { resolveISO3, layout: LAYOUTS.states });
const units = Object.values(parsed.byCountry).flat();

console.log(`  ${units.length} units across ${Object.keys(parsed.byCountry).length} countries`
  + `, ${parsed.meta.indicatorCount} indicator columns`);

for (const w of parsed.meta.warnings) console.log(`  · ${w}`);

// --- validation ------------------------------------------------------------

const problems = [...parsed.meta.errors];

// 1. Every code must resolve to a shape in the geometry we actually ship.
//    A code with no shape is a unit that silently vanishes from the map.
const admin1Dir = join(ROOT, 'data', 'admin1');
if (!existsSync(admin1Dir)) {
  die('data/admin1/ is missing — run build-admin1.mjs first.');
}
const shapesFor = (iso3) => {
  const f = join(admin1Dir, `${iso3}.geo.json`);
  if (!existsSync(f)) return null;
  return new Set(JSON.parse(readFileSync(f, 'utf8')).features.map((x) => x.id));
};

for (const [iso3, list] of Object.entries(parsed.byCountry)) {
  const shapes = shapesFor(iso3);
  if (!shapes) {
    problems.push(`${iso3}: no data/admin1/${iso3}.geo.json — ${list.length} unit(s) could not be drawn.`);
    continue;
  }
  for (const u of list) {
    if (!shapes.has(u.code)) {
      problems.push(`${iso3} / ${u.name}: code ${u.code} matches no shape in data/admin1/${iso3}.geo.json.`);
    }
  }
}

// 2. Every sheet value must be in the published vocabulary. An unrecognised
//    value silently becomes "No data", which is a false statement about the law
//    rather than a rendering glitch. §4.2, §4.3, §14.2
const KNOWN_STATUS = new Set(Object.keys(STATUS));
const KNOWN_VALUE = new Set(Object.keys(VALUE));
const legislationSlug = parsed.indicators.find((i) => i.isLegislation)?.slug;

for (const [iso3, list] of Object.entries(parsed.byCountry)) {
  for (const u of list) {
    if (!KNOWN_STATUS.has(u.status)) {
      problems.push(`${iso3} / ${u.name}: status "${u.status}" is outside the published vocabulary.`);
    }
    for (const [slug, rec] of Object.entries(u.indicators)) {
      if (slug === legislationSlug || !rec.written) continue;
      // valueOf() already collapsed anything unknown to nodata; catch the case
      // where a non-empty cell produced nodata, which means it was not understood.
      const { valueOf } = await import('../src/parse-atlas.js');
      if (valueOf(rec.written).key === 'nodata' && rec.written.toLowerCase() !== 'no data') {
        problems.push(`${iso3} / ${u.name} / ${slug}: value "${rec.written}" is not in the vocabulary (§4.3).`);
      }
      if (!KNOWN_VALUE.has(valueOf(rec.written).key)) {
        problems.push(`${iso3} / ${u.name} / ${slug}: unmapped value "${rec.written}".`);
      }
    }
  }
}

// 3. A country with a single unit gets no useful layer. Not an error — reported
//    so the UI's suppression rule is visible rather than mysterious. §14.5
const singletons = Object.entries(parsed.byCountry).filter(([, l]) => l.length < 2);

// --- report & write --------------------------------------------------------

console.log(`
  units by country:`);
for (const [iso3, list] of Object.entries(parsed.byCountry).sort()) {
  const withData = list.filter((u) => Object.keys(u.indicators).length).length;
  console.log(`     ${iso3}  ${String(list.length).padStart(3)} units, ${withData} with any value`);
}

if (singletons.length) {
  console.log(`\n  ${singletons.length} country/countries have a single unit — no layer will be offered:`);
  for (const [iso3] of singletons) console.log(`     ${iso3}`);
}

if (problems.length) {
  console.error(`\n  ✗ ${problems.length} problem(s) — nothing written:\n`);
  for (const p of problems.slice(0, 40)) console.error(`     ${p}`);
  if (problems.length > 40) console.error(`     … and ${problems.length - 40} more`);
  console.error('');
  process.exit(1);
}

writeFileSync(OUT, JSON.stringify({
  meta: {
    ...parsed.meta,
    source: useStatic ? STATIC_CSV : 'live States tab',
  },
  groups: parsed.groups,
  indicators: parsed.indicators,
  byCountry: parsed.byCountry,
}, null, 2) + '\n');

const bytes = readFileSync(OUT).length;
console.log(`\n  → data/subnational.json  (${Math.round(bytes / 1024)} KB)\n`);
