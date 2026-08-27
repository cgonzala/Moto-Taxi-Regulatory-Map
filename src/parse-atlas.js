// Shared parser for the GNPT Global Moto-Taxi Regulation Atlas.
// Used by BOTH scripts/build-data.mjs (Node, build time) and the browser (live fetch),
// so the two data paths cannot drift. See PRD.md §3.
//
// Input:  the raw CSV text of the published Google Sheet.
// Output: { indicators, groups, countries, meta } — see buildAtlas() at the bottom.

// ---------------------------------------------------------------------------
// RFC 4180 CSV parser. The sheet's Notes and Source cells contain embedded
// newlines, commas, smart quotes and doubled quotes, so split(',') is not an
// option here. PRD.md §2.3.2.
// ---------------------------------------------------------------------------

export function parseCSV(text) {
  // Strip BOM and normalise line endings before we start.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }  // escaped quote
        else inQuotes = false;
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') { inQuotes = true; }
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else { field += c; }
  }
  // Flush whatever is left; guard against a trailing newline producing a ghost row.
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }

  return rows;
}

// ---------------------------------------------------------------------------
// Vocabulary. The sheet keeps its research shorthand; the published labels are
// applied here at render time. The sheet is never edited to suit the website.
// PRD.md §4.
// ---------------------------------------------------------------------------

// Legislation status (column D) — drives the map colour. PRD.md §4.2
//
// Palette logic: hue encodes WHETHER the sector is regulated, lightness encodes
// AT WHAT LEVEL. So the two regulated categories are one teal hue at two
// lightnesses — they are the same phenomenon at different scales, and reading
// them as a pair is the point. Prohibited is categorically different, so it
// keeps its own hue. Unregulated is a warm taupe, deliberately warmer and
// darker than the cool, pale "not researched" land, so the two never read as
// the same grey.
export const STATUS = {
  regulated:   { key: 'regulated',   label: 'Nationally Regulated', color: '#2B5D3E' },
  local:       { key: 'local',       label: 'Locally Regulated',    color: '#8CB79A' },
  prohibited:  { key: 'prohibited',  label: 'Prohibited',           color: '#9E3232' },
  unregulated: { key: 'unregulated', label: 'Unregulated',          color: '#B3A695' },
  // Sub-national only, and the reason §14.2 exists: a state with no instrument
  // of its own, governed by national law, is a FINDING — not the same as
  // unregulated, and not the same as unresearched. A cool slate against the warm
  // taupe of Unregulated, so the two never read as the same answer.
  // Validated: ΔE 15.1 protan / 17.6 normal against Unregulated.
  national:    { key: 'national',    label: 'National law only',    color: '#5F7C8A' },
  nodata:      { key: 'nodata',      label: 'No data',              color: '#E3DFD7' },
};

const STATUS_FROM_SHEET = {
  'national only': 'national',
  'national law only': 'national',
  'present': 'regulated',
  'fragmented': 'local',
  'mixed status': 'local',
  "it's complicated": 'local',
  'prohibited': 'prohibited',
  'not present': 'unregulated',
  '': 'nodata',
  'no data': 'nodata',
};

// Indicator values (columns E onward). PRD.md §4.3
export const VALUE = {
  required:    { key: 'required',    label: 'Required',        color: '#2B5D3E' },
  notrequired: { key: 'notrequired', label: 'Not required',    color: '#B3A695' },
  mixed:       { key: 'mixed',       label: 'Mixed / unclear', color: '#C98A2B' },
  // Sub-national counterpart of STATUS.national: this unit is silent on the
  // requirement, and the national rule is what applies. §14.2
  national:    { key: 'national',    label: 'Per national law', color: '#5F7C8A' },
  nodata:      { key: 'nodata',      label: 'No data',         color: '#E3DFD7' },
};

const VALUE_FROM_SHEET = {
  'national only': 'national',
  'per national law': 'national',
  'present': 'required',
  'not present': 'notrequired',
  'mixed status': 'mixed',
  "it's complicated": 'mixed',   // synonym — normalised. PRD.md §2.3.4
  'fragmented': 'mixed',
  'no data': 'nodata',
  '': 'nodata',
};

// Enforcement is displayed but not analysed in v1 — data too sparse. PRD.md §7.1
export const ENFORCEMENT = {
  'very commonly': { label: 'Very commonly', rank: 4 },
  'commonly':      { label: 'Commonly',      rank: 3 },
  'sometimes':     { label: 'Sometimes',     rank: 2 },
  'rarely / never': { label: 'Rarely / never', rank: 1 },
  'rarely/never':  { label: 'Rarely / never', rank: 1 },
  'unknown':       { label: 'Unknown',       rank: 0 },
};

const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
const key = (s) => norm(s).toLowerCase();

export function statusOf(raw) {
  return STATUS[STATUS_FROM_SHEET[key(raw)] ?? 'nodata'];
}

export function valueOf(raw) {
  return VALUE[VALUE_FROM_SHEET[key(raw)] ?? 'nodata'];
}

export function enforcementOf(raw) {
  return ENFORCEMENT[key(raw)] ?? null;
}

export function slugify(s) {
  return norm(s).toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ---------------------------------------------------------------------------
// Sheet structure. Both header rows are read, so adding an indicator to the
// sheet does not require a code change.
//
//   row 0 : group headers, sparse (a label appears once, above its first column)
//   row 1 : indicator names, one per column
//
// The columns BEFORE the indicators differ per tab, so they are described by a
// layout rather than hardcoded:
//
//   Regulations   col 0 country · col 1 summary · col 2 row label · col 3+ indicators
//   States        col 0 country · col 1 state · col 2 ISO 3166-2 ·
//                 col 3 summary · col 4 row label · col 5+ indicators
//
// A block starts when the layout's `keyCol` is non-empty. For the national tab
// that is the country column; for a sub-national tab it is the unit column, with
// the parent country read from the same row — a country name repeats down a
// sub-national tab, so it cannot be the block key. PRD.md §14.3, §14.4.
// ---------------------------------------------------------------------------

const ROW_LABELS = ['Written', 'Enforced', 'Source', 'Notes'];

export const LAYOUTS = {
  national: {
    level: 'national',
    keyCol: 0, nameCol: 0, parentCol: null, codeCol: null,
    summaryCol: 1, labelCol: 2, firstIndicatorCol: 3,
  },
  states: {
    level: 'state',
    keyCol: 1, nameCol: 1, parentCol: 0, codeCol: 2,
    summaryCol: 3, labelCol: 4, firstIndicatorCol: 5,
  },
};

// Header text that identifies each column role, so a column inserted in the
// sheet shifts the parser instead of corrupting it. Matched against either
// header row, case- and punctuation-insensitively.
const ROLE_HEADERS = {
  parentCol: ['country'],
  nameCol: ['state', 'province', 'city', 'unit'],
  codeCol: ['iso 3166 2', 'iso 31662', 'iso code'],
};

// Reconcile the declared layout against the sheet's own headers. A disagreement
// is reported, never silently absorbed: a column role in the wrong place is a
// mis-parse that would attach values to the wrong indicator.
export function readLayout(rows, declared) {
  const layout = { ...declared };
  const warnings = [];

  const width = Math.max((rows[0] || []).length, (rows[1] || []).length);
  const header = [];
  for (let c = 0; c < width; c++) {
    header[c] = key(rows[0]?.[c]).replace(/[^a-z0-9 ]/g, '') || key(rows[1]?.[c]).replace(/[^a-z0-9 ]/g, '');
  }

  for (const [role, names] of Object.entries(ROLE_HEADERS)) {
    if (declared[role] == null) continue;
    const found = header.findIndex((h) => h && names.includes(h));
    if (found === -1) {
      warnings.push(`No header found for ${role}; using declared column ${declared[role]}.`);
    } else if (found !== declared[role]) {
      warnings.push(`Header for ${role} sits at column ${found}, layout declares ${declared[role]} — following the header.`);
      layout[role] = found;
    }
  }
  return { layout, warnings };
}

function readSchema(rows, layout) {
  const groupRow = rows[0] || [];
  const nameRow = rows[1] || [];

  const indicators = [];
  let currentGroup = 'Other';

  for (let c = layout.firstIndicatorCol; c < nameRow.length; c++) {
    // Group labels forward-fill: a label sits above the first column of its group.
    if (norm(groupRow[c])) currentGroup = norm(groupRow[c]);

    const name = norm(nameRow[c]);
    if (!name) continue;  // trailing spacer columns, e.g. the empty "Compliance Data"

    indicators.push({
      col: c,
      name,
      slug: slugify(name),
      group: currentGroup,
      isLegislation: c === layout.firstIndicatorCol,
    });
  }

  const groups = [];
  for (const ind of indicators) {
    if (!groups.includes(ind.group)) groups.push(ind.group);
  }

  return { indicators, groups };
}

// ---------------------------------------------------------------------------
// Main entry point.
// ---------------------------------------------------------------------------

// Read the 4-row blocks of any tab into records. Shared by the national and
// sub-national paths so the two cannot drift in how they read a block.
function readBlocks(rows, layout, indicators) {
  const records = [];
  const warnings = [];
  let current = null;
  let parent = null;

  const flush = () => {
    // Drop nameless blocks — every tab so far has trailing empty ones, and a
    // naive parser attributes them to the previous record. PRD.md §2.3.1
    if (current && current.name) records.push(current);
  };

  for (let r = 2; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;

    // The parent country forward-fills down a sub-national tab; the unit name
    // does not, which is what makes it usable as the block key.
    if (layout.parentCol != null && norm(row[layout.parentCol])) {
      parent = norm(row[layout.parentCol]);
    }

    const keyVal = norm(row[layout.keyCol]);
    if (keyVal) {
      flush();
      current = {
        name: norm(row[layout.nameCol]),
        slug: slugify(norm(row[layout.nameCol])),
        level: layout.level,
        summary: layout.summaryCol == null ? '' : norm(row[layout.summaryCol]),
        indicators: {},
      };
      if (layout.parentCol != null) current.parentName = parent;
      if (layout.codeCol != null) current.code = norm(row[layout.codeCol]);
    }

    if (!current) continue;
    const label = norm(row[layout.labelCol]);
    if (!ROW_LABELS.includes(label)) continue;

    for (const ind of indicators) {
      const raw = norm(row[ind.col]);
      if (!raw) continue;

      const slot = (current.indicators[ind.slug] ||= {
        slug: ind.slug, name: ind.name, group: ind.group,
      });

      if (label === 'Written') slot.written = raw;
      else if (label === 'Enforced') slot.enforced = raw;
      else if (label === 'Source') slot.source = raw;
      else if (label === 'Notes') slot.notes = raw;
    }
  }
  flush();
  return { records, warnings };
}

// Status, source, notes and coverage tier for one record.
//
// Tier is relative to the number of indicators in the record's OWN tab, not a
// global constant. A sub-national tab may deliberately carry a subset, and
// scoring it against 33 would report every unit as status-only. PRD.md §14.4
function deriveRecord(rec, indicators, legislation) {
  const leg = rec.indicators[legislation.slug];
  rec.status = statusOf(leg?.written).key;
  rec.statusSource = leg?.source || '';
  rec.statusNotes = leg?.notes || '';

  const total = indicators.length - 1;   // excluding legislation itself
  let filled = 0;
  for (const ind of indicators) {
    if (ind.isLegislation) continue;
    if (rec.indicators[ind.slug]?.written) filled++;
  }
  rec.filled = filled;
  rec.indicatorTotal = total;
  const share = total ? filled / total : 0;
  rec.tier = share >= 25 / 33 ? 'full' : share >= 10 / 33 ? 'partial' : 'status';
  return rec;
}

// ---------------------------------------------------------------------------
// Main entry point.
// ---------------------------------------------------------------------------

export function buildAtlas(csvText, { resolveISO3 = () => null } = {}) {
  const rows = parseCSV(csvText);
  const { layout, warnings: layoutWarnings } = readLayout(rows, LAYOUTS.national);
  const { indicators, groups } = readSchema(rows, layout);
  const { records } = readBlocks(rows, layout, indicators);

  const warnings = [...layoutWarnings];
  const legislation = indicators.find((i) => i.isLegislation);
  const countries = [];

  for (const rec of records) {
    rec.iso3 = resolveISO3(rec.name);
    if (!rec.iso3) warnings.push(`Unresolved ISO3: "${rec.name}"`);
    countries.push(deriveRecord(rec, indicators, legislation));
  }

  countries.sort((a, b) => a.name.localeCompare(b.name));

  return {
    meta: {
      generated: new Date().toISOString(),
      countryCount: countries.length,
      indicatorCount: indicators.length,
      fullProfileCount: countries.filter((c) => c.tier === 'full').length,
      warnings,
    },
    groups,
    indicators: indicators.map(({ col, ...rest }) => rest),
    countries,
  };
}

// ---------------------------------------------------------------------------
// Sub-national tabs. PRD.md §14
//
// Returns units keyed by parent ISO3 so the shape matches data/documents.json:
// additive, ISO3-keyed, and a missing or malformed source degrades to "no
// sub-national data" rather than to a broken map.
//
// Validation is returned rather than thrown. The build script turns these into
// a hard failure; the browser records them and carries on with what parsed, so a
// half-edited sheet cannot blank the national map.
// ---------------------------------------------------------------------------

export function buildSubnational(csvText, {
  resolveISO3 = () => null,
  layout: declared = LAYOUTS.states,
} = {}) {
  const rows = parseCSV(csvText);
  const { layout, warnings: layoutWarnings } = readLayout(rows, declared);
  const { indicators, groups } = readSchema(rows, layout);
  const { records } = readBlocks(rows, layout, indicators);

  const warnings = [...layoutWarnings];
  const errors = [];
  const legislation = indicators.find((i) => i.isLegislation);
  if (!legislation) {
    return { meta: { unitCount: 0, errors: ['No indicator columns found.'], warnings }, byCountry: {} };
  }

  const byCountry = {};
  const seen = new Map();   // code → unit name, to catch a code used twice

  for (const rec of records) {
    const iso3 = resolveISO3(rec.parentName || '');
    if (!iso3) {
      errors.push(`${rec.level} "${rec.name}": parent country "${rec.parentName || ''}" does not resolve to a country.`);
      continue;
    }
    if (!rec.code) {
      errors.push(`${rec.parentName} / ${rec.name}: no ISO 3166-2 code — cannot be joined to a shape.`);
      continue;
    }
    // The same code on two units means one of them will silently take the
    // other's shape. That is worse than no map at all, so it is an error.
    if (seen.has(rec.code)) {
      errors.push(`Code ${rec.code} is used by both "${seen.get(rec.code)}" and "${rec.name}".`);
      continue;
    }
    seen.set(rec.code, rec.name);

    rec.parent = iso3;
    delete rec.parentName;
    deriveRecord(rec, indicators, legislation);

    (byCountry[iso3] ||= []).push(rec);
  }

  for (const list of Object.values(byCountry)) {
    list.sort((a, b) => a.name.localeCompare(b.name));
  }

  return {
    meta: {
      generated: new Date().toISOString(),
      level: layout.level,
      unitCount: Object.values(byCountry).reduce((n, l) => n + l.length, 0),
      countryCount: Object.keys(byCountry).length,
      indicatorCount: indicators.length,
      errors,
      warnings,
    },
    groups,
    indicators: indicators.map(({ col, ...rest }) => rest),
    byCountry,
  };
}
