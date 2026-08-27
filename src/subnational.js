// Sub-national units: data access and drawer markup. PRD.md §14
//
// map.js owns the SVG — the projection, the paths, the routes. This module owns
// everything else about sub-national data, so the map module does not grow a
// second personality.
//
// Everything here is additive and fails soft. No States tab, an unpublished gid,
// a malformed snapshot: all of them produce "this country has no sub-national
// section", never a broken map.

import { STATUS, VALUE, valueOf, enforcementOf } from './parse-atlas.js';
import { loadSubnational, esc, renderSources } from './data.js';
import { t, valueLabel, statusLabel, indicatorName, groupName } from './i18n.js';

// A state's legislation status needs its own wording. "Nationally Regulated" is
// a true statement about a country and a nonsense one about São Paulo, and the
// sheet's own shorthand ("Present") must never reach the interface (§11.2). So
// the same five keys get a sub-national label set.
export const statusLabelSub = (key) => t('statusSub', key);

const state = {
  byCountry: {},
  meta: null,
  live: false,
  loaded: false,
  shapes: new Map(),      // ISO3 → GeoJSON, cached for the session
};

// A single unit is not a layer worth entering — Western Sahara's one Natural
// Earth unit is the case in point. PRD.md §14.5
const MIN_UNITS_FOR_LAYER = 2;

export async function initUnits() {
  const res = await loadSubnational();
  state.byCountry = res.byCountry ?? {};
  state.meta = res.meta ?? null;
  state.live = !!res.live;
  state.loaded = true;
  return state;
}

export const unitsFor = (iso3) => state.byCountry[iso3] ?? [];
export const hasUnits = (iso3) => unitsFor(iso3).length > 0;
export const hasLayer = (iso3) => unitsFor(iso3).length >= MIN_UNITS_FOR_LAYER;
export const unitByCode = (iso3, code) => unitsFor(iso3).find((u) => u.code === code) ?? null;
export const countriesWithUnits = () => Object.keys(state.byCountry);
export const unitsLoaded = () => state.loaded;

// Units that carry at least one researched value. The rest are placeholders —
// present so the layer is complete, but they are No data and should not be
// counted as coverage.
export const researchedUnits = (iso3) =>
  unitsFor(iso3).filter((u) => Object.keys(u.indicators).length > 0);

// ---------------------------------------------------------------------------
// Geometry, loaded on demand. 112 country files exist; a visitor downloads the
// one country they open. PRD.md §14.5
// ---------------------------------------------------------------------------

export async function loadShapes(iso3, fetchWithTimeout, timeoutMs) {
  if (state.shapes.has(iso3)) return state.shapes.get(iso3);
  try {
    const res = await fetchWithTimeout(`data/admin1/${iso3}.geo.json`, timeoutMs);
    const geo = await res.json();
    state.shapes.set(iso3, geo);
    return geo;
  } catch (err) {
    console.warn(`[atlas] no admin-1 geometry for ${iso3}:`, err.message);
    state.shapes.set(iso3, null);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Colour. Uses the same category-then-scale split as the national map, so a
// unit and a country are coloured by one rule rather than two.
// ---------------------------------------------------------------------------

export function unitCategory(unit, indicatorSlug) {
  if (!unit) return null;
  if (indicatorSlug) {
    const rec = unit.indicators[indicatorSlug];
    return rec?.written ? valueOf(rec.written).key : VALUE.nodata.key;
  }
  return unit.status;
}

export function unitColor(unit, indicatorSlug) {
  const cat = unitCategory(unit, indicatorSlug);
  if (!cat) return 'url(#not-researched)';
  return (indicatorSlug ? VALUE : STATUS)[cat].color;
}

export function unitLabel(unit, indicatorSlug) {
  const cat = unitCategory(unit, indicatorSlug);
  if (!cat) return t('ui', 'legend.notResearched');
  return indicatorSlug ? valueLabel(cat) : statusLabel(cat);
}

// ---------------------------------------------------------------------------
// Level toggle
//
// Sits under the country's description, and offers only the levels that exist:
// Guatemala has no sub-national research so it gets no toggle at all, Brazil
// gets National / State. Offering a level with nothing behind it would be a
// promise the data does not keep. PRD §14.6
// ---------------------------------------------------------------------------

export function levelsFor(iso3) {
  const levels = [];
  const units = unitsFor(iso3);
  if (units.some((u) => u.level === 'state') && hasLayer(iso3)) levels.push('state');
  if (units.some((u) => u.level === 'city')) levels.push('city');
  // National is only worth showing as a *choice* when there is another level to
  // choose. A lone "National" button is decoration.
  return levels.length ? ['national', ...levels] : [];
}

export function renderLevelToggle(iso3, current) {
  const levels = levelsFor(iso3);
  if (!levels.length) return '';

  const counts = {
    state: unitsFor(iso3).filter((u) => u.level === 'state').length,
    city: unitsFor(iso3).filter((u) => u.level === 'city').length,
  };

  const btns = levels.map((lv) => {
    const on = lv === current;
    const n = counts[lv];
    return `<button class="lvl${on ? ' on' : ''}" data-level="${lv}"${on ? ' aria-current="true"' : ''}>
      ${esc(t('ui', `level.${lv}`))}${n ? `<span class="n">${n}</span>` : ''}
    </button>`;
  });

  return `<div class="level-toggle" role="group" aria-label="${esc(t('ui', 'level.aria'))}">${btns.join('')}</div>`;
}

// ---------------------------------------------------------------------------
// Drawer: the Sub-national section of a country
// ---------------------------------------------------------------------------

// The section states its own coverage. "7 states" when only 2 are researched
// would overstate what the atlas knows, so both numbers are shown.
export function renderCountrySection(iso3, { canOpenLayer }) {
  const units = unitsFor(iso3);
  if (!units.length) return '';

  const researched = researchedUnits(iso3).length;
  const head = `<h3 class="sec">${esc(t('ui', 'sub.sec'))}
    <span style="text-transform:none;letter-spacing:0">${esc(
      t('ui', 'sub.count', { n: units.length, researched }),
    )}</span></h3>`;


  // Researched units first: a reader looking for content should not have to
  // scroll past 20 placeholders to find the two that have data.
  const ordered = [...units].sort((a, b) => {
    const ad = Object.keys(a.indicators).length ? 0 : 1;
    const bd = Object.keys(b.indicators).length ? 0 : 1;
    return ad - bd || a.name.localeCompare(b.name);
  });

  // The row carries the legislation status in words, not the ISO code. The code
  // is a join key for the map, not information a policymaker reads; the status
  // is the one thing worth seeing on every row — and stating it in text keeps
  // colour from being the sole carrier of meaning (§9).
  const rows = ordered.map((u) => {
    const st = STATUS[u.status];
    const bare = Object.keys(u.indicators).length === 0;
    return `<button class="sub-row${bare ? ' bare' : ''}" data-sub-unit="${esc(u.code)}"
        title="${esc(u.code)}">
      <span class="sw" style="background:${st.color}"></span>
      <span class="nm">${esc(u.name)}</span>
      <span class="st">${esc(statusLabelSub(u.status))}</span>
    </button>`;
  });

  return `${head}<div class="sub-list">${rows.join('')}</div>`;
}

// ---------------------------------------------------------------------------
// Drawer: one unit. Same shape as the country drawer so a reader does not have
// to learn a second layout, with a crumb back to the parent.
// ---------------------------------------------------------------------------

export function renderUnitBody(unit, { countryName, indicators, groups, linkify }) {
  const st = STATUS[unit.status];
  let html = `<div class="unit-crumb">
      <button data-sub-back="${esc(unit.parent)}">${esc(countryName)}</button>
      <span>▸</span><span>${esc(unit.name)}</span>
      <span class="cd">${esc(unit.code)}</span>
    </div>`;

  html += `<div class="badges">
      <span class="pill status" style="background:${st.color}">${esc(statusLabelSub(unit.status))}</span>
    </div>`;

  if (unit.summary) html += `<blockquote class="summary">${linkify(unit.summary)}</blockquote>`;
  if (unit.statusNotes) {
    html += `<p class="summary" style="font-size:13px;color:var(--ink-soft)">${linkify(unit.statusNotes)}</p>`;
  }
  if (unit.statusSource) {
    html += `<h3 class="sec">${esc(t('ui', 'drawer.sec.source'))}</h3>
      <div class="source">${renderSources(unit.statusSource)}</div>`;
  }

  const withData = indicators.filter((i) => !i.isLegislation && unit.indicators[i.slug]?.written);
  if (!withData.length) {
    html += `<p class="sub-empty">${esc(t('ui', 'sub.noIndicators'))}</p>`;
    return html;
  }

  html += `<h3 class="sec">${esc(t('ui', 'drawer.sec.requirements'))}
    <span style="text-transform:none;letter-spacing:0">${esc(
      t('ui', 'drawer.requirementsCount', { n: withData.length, total: indicators.length - 1 }),
    )}</span></h3>`;

  for (const group of groups) {
    const inGroup = withData.filter((i) => i.group === group);
    if (!inGroup.length) continue;
    html += `<div class="group"><h4>${esc(groupName(group))}</h4><div class="chips">`;
    for (const ind of inGroup) {
      const rec = unit.indicators[ind.slug];
      const v = valueOf(rec.written);
      const hasDetail = !!(rec.notes || rec.source || rec.enforced);
      html += `<button class="chip${hasDetail ? '' : ' bare'}" data-ind="${ind.slug}"${hasDetail ? '' : ' disabled'}>
        <span class="sw" style="background:${v.color}"></span>
        <span>${esc(indicatorName(ind.slug))}</span>
        ${hasDetail ? '<span class="has-detail">+</span>' : ''}
      </button>`;
      html += `<div class="detail" id="d-${ind.slug}" hidden>
        <div class="blk"><span class="lbl">${esc(t('ui', 'drawer.detail.status'))}</span><p>${esc(valueLabel(v.key))}</p></div>
        ${rec.notes ? `<div class="blk"><span class="lbl">${esc(t('ui', 'drawer.detail.notes'))}</span><p>${linkify(rec.notes)}</p></div>` : ''}
        ${rec.source ? `<div class="blk"><span class="lbl">${esc(t('ui', 'drawer.detail.source'))}</span>${renderSources(rec.source)}</div>` : ''}
        ${rec.enforced ? `<div class="blk"><span class="lbl">${esc(t('ui', 'drawer.detail.enforcement'))}</span><p>${esc(enforcementOf(rec.enforced)?.label ?? rec.enforced)}</p></div>` : ''}
      </div>`;
    }
    html += `</div></div>`;
  }
  return html;
}
