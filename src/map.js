// Status map + country drawer. PRD.md §5.1, §5.2, §5.3.

import { STATUS, VALUE, valueOf, enforcementOf } from './parse-atlas.js';
import { SMALL_STATE_POINTS, ISO3_TO_NUM } from './iso3.js';
import { loadAtlas, fetchWithTimeout, paintProvenance, esc, renderSources } from './data.js';
import { initI18n, t, countryName, hasSummary, summaryOf, statusLabel, valueLabel, groupName, indicatorName, currentLang } from './i18n.js';
import { CONFIG } from '../config.js';
import {
  initUnits, unitsFor, hasLayer, unitByCode, researchedUnits,
  loadShapes, unitCategory, unitColor, unitLabel,
  renderCountrySection, renderUnitBody, renderLevelToggle,
} from './subnational.js';

const $ = (s) => document.querySelector(s);
const svgNS = 'http://www.w3.org/2000/svg';

const state = {
  atlas: null,
  byNum: new Map(),      // ISO-numeric → country record
  documents: {},         // ISO3 → [document] (PRD §6); empty until loaded
  filter: null,          // status key, or null for all
  indicator: null,       // indicator slug, or null for legislation status
  selected: null,
  openDetail: null,
  view: { x: 0, y: 0, k: 1 },

  // Sub-national layer. `layer` is the ISO3 whose admin-1 units are drawn, and
  // is deliberately separate from zoom: being zoomed to Brazil is not the same
  // as being inside Brazil's layer, so each needs its own exit. PRD §14.6
  layer: null,
  unit: null,
};

// ---------------------------------------------------------------------------
// Equal Earth projection (Šavrič, Patterson & Jenny, 2018).
//
// Equal-area, so a country's area on screen is proportional to its true area —
// which matters for an atlas whose subject is concentrated in equatorial Africa
// and South-East Asia. Mercator-family projections inflate high latitudes and
// would shrink exactly the countries this atlas is about. Equal Earth keeps that
// honesty while still looking like a world map.
//
// Implemented directly so the project stays dependency-free.
// ---------------------------------------------------------------------------

const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796;
const M = Math.sqrt(3) / 2;

function project([lon, lat]) {
  const l = (lon * Math.PI) / 180;
  const p = (lat * Math.PI) / 180;

  const t = Math.asin(M * Math.sin(p));
  const t2 = t * t, t6 = t2 * t2 * t2, t8 = t6 * t2;

  const x = (l * Math.cos(t)) / (M * (A1 + 3 * A2 * t2 + 7 * A3 * t6 + 9 * A4 * t8));
  const y = t * (A1 + A2 * t2 + A3 * t6 + A4 * t8);

  return [x * 100, -y * 100];
}

function pathFor(geometry) {
  // The outline arrives as open polylines rather than closed rings, so they are
  // emitted without the trailing Z that would join their two ends across the map.
  if (geometry.type === 'LineString') {
    let d = '';
    let open = false;
    for (let i = 0; i < geometry.coordinates.length; i++) {
      if (i > 0 && Math.abs(geometry.coordinates[i][0] - geometry.coordinates[i - 1][0]) > 180) open = false;
      const [x, y] = project(geometry.coordinates[i]);
      d += (open ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
      open = true;
    }
    return d;
  }

  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let d = '';
  for (const poly of polys) {
    for (const ring of poly) {
      // Skip degenerate rings that survive simplification.
      if (ring.length < 3) continue;

      let open = false;
      for (let i = 0; i < ring.length; i++) {
        // Russia and Fiji wrap the antimeridian: consecutive points jump from
        // +180 to -180, and drawing straight between them sweeps a band across
        // the whole map. Break the subpath at the seam instead.
        if (i > 0 && Math.abs(ring[i][0] - ring[i - 1][0]) > 180) {
          d += 'Z';
          open = false;
        }
        const [x, y] = project(ring[i]);
        d += (open ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
        open = true;
      }
      d += 'Z';
    }
  }
  return d;
}

// ---------------------------------------------------------------------------
// Colour
// ---------------------------------------------------------------------------

function colorFor(country) {
  if (!country) return 'url(#not-researched)';

  if (state.indicator) {
    // Indicator mode is restricted to countries with real indicator research;
    // everything else reads as No data rather than as a false negative.
    if (country.tier === 'status') return VALUE.nodata.color;
    return valueOf(country.indicators[state.indicator]?.written).color;
  }
  return STATUS[country.status].color;
}

function dimmed(country) {
  if (!state.filter) return false;
  return !country || country.status !== state.filter;
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

let gRoot;

function renderMap(world) {
  const svg = $('#map');
  svg.innerHTML = '';

  // Countries outside the dataset are hatched rather than given another grey.
  // Texture, not hue, distinguishes "not researched" from "researched, and the
  // answer is no law" — otherwise the two read as the same thing.
  svg.insertAdjacentHTML('afterbegin', `
    <defs>
      <pattern id="not-researched" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="4" height="4" fill="var(--land)"></rect>
        <line x1="0" y1="0" x2="0" y2="4" stroke="var(--land-hatch)" stroke-width="1.1"></line>
      </pattern>
    </defs>`);

  gRoot = document.createElementNS(svgNS, 'g');
  svg.appendChild(gRoot);

  const bounds = { minX: 1e9, minY: 1e9, maxX: -1e9, maxY: -1e9 };

  for (const f of world.features) {
    // Antarctica is dropped: it carries no data and eats a third of the frame.
    if (f.id === '010') continue;

    const country = state.byNum.get(f.id);
    const p = document.createElementNS(svgNS, 'path');
    const d = pathFor(f.geometry);
    p.setAttribute('d', d);
    p.setAttribute('class', 'country' + (country ? ' interactive' : ''));
    p.dataset.num = f.id;
    if (country) p.dataset.iso3 = country.iso3;
    gRoot.appendChild(p);

    // Bounds from the drawn paths, so the frame fits what is actually shown.
    for (const poly of (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)) {
      for (const ring of poly) for (const c of ring) {
        const [x, y] = project(c);
        if (x < bounds.minX) bounds.minX = x;
        if (x > bounds.maxX) bounds.maxX = x;
        if (y < bounds.minY) bounds.minY = y;
        if (y > bounds.maxY) bounds.maxY = y;
      }
    }
  }

  // Small states with no polygon at 110m, drawn as markers so they are present
  // and clickable rather than silently missing. PRD.md §11
  for (const c of state.atlas.countries) {
    if (c.render !== 'point') continue;
    const [x, y] = project(SMALL_STATE_POINTS[c.iso3]);
    const circ = document.createElementNS(svgNS, 'circle');
    circ.setAttribute('cx', x); circ.setAttribute('cy', y); circ.setAttribute('r', 1.6);
    circ.setAttribute('class', 'point-marker');
    circ.dataset.iso3 = c.iso3;
    gRoot.appendChild(circ);
  }

  const pad = 4;
  svg.setAttribute('viewBox',
    `${bounds.minX - pad} ${bounds.minY - pad} ${bounds.maxX - bounds.minX + pad * 2} ${bounds.maxY - bounds.minY + pad * 2}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

  paint();
}

function paint() {
  if (!gRoot) return;          // called before the first render
  let selectedEl = null;
  for (const el of gRoot.querySelectorAll('.country')) {
    const c = state.byNum.get(el.dataset.num);
    el.style.fill = colorFor(c);
    el.classList.toggle('dimmed', !!c && dimmed(c));
    const isSel = !!c && c.iso3 === state.selected;
    el.classList.toggle('selected', isSel);
    if (isSel) selectedEl = el;
  }
  for (const el of gRoot.querySelectorAll('.point-marker')) {
    const c = state.atlas.countries.find((x) => x.iso3 === el.dataset.iso3);
    el.style.fill = colorFor(c);
    el.classList.toggle('dimmed', dimmed(c));
  }
  // SVG paints in DOM order — neighbours later in the tree paint their white
  // strokes over the selected country's dark stroke on shared borders. Move
  // the selected element to the end of the group so it paints last.
  if (selectedEl) gRoot.appendChild(selectedEl);

  paintUnits();
  // Raising the selected country moved it above the unit layer, which then
  // painted its flat neutral over every state. The layer is always topmost.
  if (gUnits) gRoot.appendChild(gUnits);
  paintOutline(selectedEl);

  $('#scope-note').hidden = !state.indicator;
}

// The selected country's outline, as its own path on top of everything.
//
// Stroking the country path itself does not work: strokes are centred on the
// border, so every neighbour's white stroke paints over half of the dark one,
// and the outline comes out thick on coastlines, thin on shared borders, and
// ragged wherever the unit layer covers it. Re-appending the path (the old fix)
// only moved the problem, because in a layer the path must stay UNDER the units.
// A dedicated fill-none overlay is drawn last and is never overpainted.
function paintOutline(selectedCountryEl) {
  gRoot.querySelector('#sel-outline')?.remove();

  // In a layer the country's silhouette already comes from the unit geometry
  // (built at build time — see drawUnitLayer), so what gets outlined here is the
  // selected UNIT. Outside a layer it is the selected country.
  const src = state.layer
    ? (state.unit ? gUnits?.querySelector(`.unit[data-code="${CSS.escape(state.unit)}"]`) : null)
    : selectedCountryEl;
  if (!src) return;

  const o = document.createElementNS(svgNS, 'path');
  o.setAttribute('id', 'sel-outline');
  o.setAttribute('d', src.getAttribute('d'));
  o.setAttribute('class', 'outline');
  gRoot.appendChild(o);
}

// The hover highlight, as an overlay rather than a stroke on the shape.
//
// A stroke belongs to its own shape and is centred on the border, so half of it
// sits inside the neighbour — and the neighbour, drawn later, paints its white
// border straight over that half. The result is a dark line that traces the
// hovered shape unevenly and appears to leak into the map. It looked like a
// geometry fault; it was paint order. The overlay is appended last and owned by
// nothing, so nothing can paint over it.
function setHoverOutline(el) {
  const existing = gRoot?.querySelector('#hover-outline');
  if (!el || !el.getAttribute('d')) { existing?.remove(); return; }

  const h = existing ?? document.createElementNS(svgNS, 'path');
  h.setAttribute('id', 'hover-outline');
  h.setAttribute('class', 'outline hover');
  h.setAttribute('d', el.getAttribute('d'));
  gRoot.appendChild(h);   // always last, above the units and the silhouette
}

// ---------------------------------------------------------------------------
// Sub-national layer. PRD.md §14.6
//
// Units are drawn into their own <g> on top of the world, and the countries
// underneath are flattened to one neutral rather than hidden — a state map
// floating in white loses the regional context that makes it worth reading.
// ---------------------------------------------------------------------------

let gUnits = null;

// Monotonic token for layer draws. drawUnitLayer awaits geometry, so two calls
// can interleave — a click and the router firing on the hash the click set. The
// token lets a stale draw discard itself instead of appending a second group of
// paths on top of the first.
let drawToken = 0;

function clearUnitLayer() {
  gRoot?.querySelector('#hover-outline')?.remove();
  // Remove every unit group, not just the tracked one: an interrupted draw can
  // leave an orphan that `gUnits` no longer points at.
  if (gRoot) for (const g of gRoot.querySelectorAll('g.units')) g.remove();
  gUnits = null;
  gRoot?.classList.remove('layered');
}

async function drawUnitLayer(iso3) {
  const token = ++drawToken;
  const geo = await loadShapes(iso3, fetchWithTimeout, CONFIG.localTimeoutMs);
  if (token !== drawToken) return false;   // superseded while fetching
  clearUnitLayer();
  if (!geo) return false;

  gUnits = document.createElementNS(svgNS, 'g');
  gUnits.setAttribute('class', 'units');

  for (const f of geo.features) {
    const p = document.createElementNS(svgNS, 'path');
    p.setAttribute('d', pathFor(f.geometry));
    p.setAttribute('class', 'unit');
    p.dataset.code = f.id ?? '';
    p.dataset.unitName = f.properties?.name ?? '';
    gUnits.appendChild(p);
  }

  // The country's silhouette, built at BUILD time from the units' own edges by
  // parity — an edge used by two units is internal, an edge used once is on the
  // outside (see build-admin1.mjs). It cannot come from world.geo.json, which is
  // admin-0 at 110m against these units' 10m and describes a different shape.
  //
  // An earlier attempt did this in the browser with a filled halo under the
  // units; it leaked dark lines through every sliver left by simplifying two
  // neighbours independently. Extracting before simplification, while shared
  // edges are still identical, has no slivers to leak through.
  if (Array.isArray(geo.outline) && geo.outline.length) {
    const o = document.createElementNS(svgNS, 'path');
    o.setAttribute('d', geo.outline.map((line) => pathFor({
      type: 'LineString', coordinates: line,
    })).join(''));
    o.setAttribute('class', 'unit-outline');
    gUnits.appendChild(o);
  }
  gRoot.appendChild(gUnits);
  gRoot.classList.add('layered');
  return true;
}

function paintUnits() {
  if (!gUnits || !state.layer) return;
  let selectedEl = null;
  for (const el of gUnits.querySelectorAll('.unit')) {
    const u = unitByCode(state.layer, el.dataset.code);
    el.style.fill = unitColor(u, state.indicator);
    // A shape with no row in the sheet is hatched, not coloured — the same rule
    // the world map uses for a country outside the dataset.
    el.classList.toggle('unmapped', !u);
    el.classList.toggle('dimmed', !!state.filter && unitCategory(u, state.indicator) !== state.filter);
    const isSel = !!u && u.code === state.unit;
    el.classList.toggle('selected', isSel);
    if (isSel) selectedEl = el;
  }
  if (selectedEl) gUnits.appendChild(selectedEl);
}

// Non-reentrant. Two callers ask for the same layer as a matter of course — the
// button opens it and the hash it writes sends the router after it — and the
// second must not restart the draw. Letting it through made the superseded call
// clear the state the winning call had just set, which silently dropped the
// layer and sent unit clicks to the country handler.
let layerPending = null;

async function openLayer(iso3) {
  const c = state.atlas.countries.find((x) => x.iso3 === iso3);
  if (!c || !hasLayer(iso3)) return;
  if (layerPending === iso3) return;
  if (state.layer === iso3 && gUnits) { paint(); return; }

  layerPending = iso3;
  state.layer = iso3;
  state.unit = null;
  state.filter = null;          // the previous filter belonged to another scale
  location.hash = `#/country/${iso3.toLowerCase()}/sub`;

  const drawn = await drawUnitLayer(iso3);
  layerPending = null;
  if (!drawn) {
    // Only surrender the state if nothing else has taken over in the meantime.
    if (state.layer === iso3 && !gUnits) {
      state.layer = null;
      console.warn(`[atlas] cannot open layer for ${iso3}: no geometry`);
    }
    return;
  }

  const bar = $('#layer-bar');
  bar.hidden = false;
  bar.querySelector('.crumb-country').textContent = countryName(iso3);
  bar.querySelector('.crumb-count').textContent =
    t('ui', 'sub.count', { n: unitsFor(iso3).length, researched: researchedUnits(iso3).length });

  renderLegend();
  zoomToCountry(c, { tight: true });
  paint();
}

function closeLayer({ keepDrawer = false } = {}) {
  if (!state.layer) return;
  const iso3 = state.layer;
  state.layer = null;
  state.unit = null;
  state.filter = null;
  clearUnitLayer();
  $('#layer-bar').hidden = true;
  renderLegend();
  if (keepDrawer) {
    openCountry(iso3);
  } else {
    state.view = { x: 0, y: 0, k: 1 };
    applyView();
    closeDrawer();
  }
  paint();
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

<<<<<<< Updated upstream
function renderLegend() {
  const el = $('#legend');
  el.innerHTML = '';
  for (const key of ['regulated', 'local', 'prohibited', 'unregulated']) {
    const s = STATUS[key];
    const n = state.atlas.countries.filter((c) => c.status === key).length;
=======
// Legislation-status legend. "No data" is omitted deliberately: every covered
// country has a status, so an always-zero entry would be noise.
const STATUS_LEGEND = ['regulated', 'local', 'prohibited', 'unregulated'];

// Indicator legend. "No data" IS shown here — it is the majority category for
// most indicators (only full/partial-profile countries carry values), so
// leaving it out would make the map look unexplained rather than tidy.
const VALUE_LEGEND = ['required', 'notrequired', 'mixed', 'nodata'];

// Sub-national variants. "National law only" is a researched finding, not an
// absence, so it earns a legend entry rather than a footnote. PRD §14.2
const STATUS_LEGEND_SUB = ['regulated', 'local', 'prohibited', 'national', 'unregulated', 'nodata'];
const VALUE_LEGEND_SUB = ['required', 'notrequired', 'mixed', 'national', 'nodata'];

// The legend must describe whatever the map is currently coloured by. In
// "Colour by" mode the swatches carry indicator values (Required / Not
// required / Mixed / No data), so keeping the legislation-status wording would
// mislabel every colour on screen.
function renderLegend() {
  const el = $('#legend');
  el.innerHTML = '';

  const sc = scale();
  // Inside a layer the population being counted is that country's units, and
  // the vocabulary gains "National law only" — a category that cannot occur at
  // national level. PRD §14.2
  const inLayer = !!state.layer;
  const keys = state.indicator
    ? (inLayer ? VALUE_LEGEND_SUB : VALUE_LEGEND)
    : (inLayer ? STATUS_LEGEND_SUB : STATUS_LEGEND);
  const labelFor = state.indicator ? valueLabel : statusLabel;
  const population = inLayer ? unitsFor(state.layer) : state.atlas.countries;
  const catOf = inLayer ? (u) => unitCategory(u, state.indicator) : categoryOf;

  for (const key of keys) {
    const n = population.filter((c) => catOf(c) === key).length;
>>>>>>> Stashed changes
    const b = document.createElement('button');
    b.setAttribute('aria-pressed', String(state.filter === key));
    b.innerHTML = `<span class="sw" style="background:${s.color}"></span>${esc(statusLabel(key))}<span class="count">${n}</span>`;
    b.onclick = () => { state.filter = state.filter === key ? null : key; renderLegend(); paint(); };
    el.appendChild(b);
  }

  // The hatch needs explaining, or users will read it as a fifth status.
  const note = document.createElement('span');
  note.className = 'legend-note';
  note.innerHTML = `<span class="sw-hatch"></span>${esc(t('ui', 'legend.notResearched'))}`;
  note.title = t('ui', 'legend.notResearched.title');
  el.appendChild(note);
}

function renderIndicatorPicker() {
  const sel = $('#indicator-select');
  sel.innerHTML = `<option value="">${esc(t('ui', 'map.control.legislationStatus'))}</option>`;
  // Sort indicators by their localised name so the picker reads alphabetically
  // in the current language rather than the sheet's English ordering.
  const sorted = state.atlas.indicators
    .filter((i) => !i.isLegislation)
    .map((i) => ({ ...i, display: indicatorName(i.slug) }))
    .sort((a, b) => a.display.localeCompare(b.display));
  for (const ind of sorted) {
    sel.innerHTML += `<option value="${ind.slug}">${esc(ind.display)}</option>`;
  }
  sel.onchange = () => {
    state.indicator = sel.value || null;
    paint();
    if (state.selected) openCountry(state.selected);
  };
}

// ---------------------------------------------------------------------------
// Drawer
// ---------------------------------------------------------------------------

// Used for prose fields (summaries, notes), where a bare URL may appear inline.
// Structured Source fields go through renderSources() in data.js instead.
const linkify = (text) =>
  esc(text).replace(/https?:\/\/[^\s;,)]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);

const KB = 1024;
function fileSize(bytes) {
  if (!bytes) return '';
  return bytes >= KB * KB ? `${(bytes / (KB * KB)).toFixed(1)} MB` : `${Math.round(bytes / KB)} KB`;
}

// Documents section — PRD.md §6. Hidden entirely when a country has none, so the
// gap is not advertised on every visit.
//
// Two link targets, and the difference is stated rather than implied:
//   local copy  → our own file, durable
//   origin only → the issuing site, which may move or disappear
function renderDocuments(iso3) {
  const docs = state.documents?.[iso3] ?? [];
  if (!docs.length) return '';

  const items = docs.map((d) => {
    const meta = [];
    if (d.kind) meta.push(esc(d.kind.toUpperCase()));
    if (d.pages) meta.push(esc(t('ui', 'documents.pages', { n: d.pages })));
    if (d.bytes) meta.push(esc(fileSize(d.bytes)));
    if (d.language) meta.push(esc(d.language.toUpperCase()));
    if (d.year) meta.push(esc(d.year));
    if (d.official) meta.push(`<span class="official">${esc(t('ui', 'documents.official'))}</span>`);
    if (d.scanned) meta.push(`<span class="scanned">${esc(t('ui', 'documents.scanned'))}</span>`);

    // The local copy is the primary link precisely because the origin may rot.
    const head = d.path
      ? `<a href="${esc(d.path)}" target="_blank" rel="noopener">${esc(d.title)}</a>`
      : d.originalUrl
        ? `<a href="${esc(d.originalUrl)}" target="_blank" rel="noopener">${esc(d.title)}</a>
           <span class="external" title="${esc(t('ui', 'documents.external.title'))}">${esc(t('ui', 'documents.external'))}</span>`
        : `<span class="no-link">${esc(d.title)}</span>`;

    // Keep the origin reachable even when we serve a copy — a regulator may need
    // to confirm the copy against the issuing authority.
    const origin = d.path && d.originalUrl
      ? `<a class="origin" href="${esc(d.originalUrl)}" target="_blank" rel="noopener"
            title="${esc(t('ui', 'documents.origin.title'))}">${esc(t('ui', 'documents.origin'))}${d.host ? ` · ${esc(d.host)}` : ''}</a>`
      : '';

    return `<li>${head}${meta.length ? ` <span class="meta">${meta.join(' · ')}</span>` : ''}${origin}</li>`;
  });

  return `<h3 class="sec">${esc(t('ui', 'drawer.sec.documents'))}</h3>
    <ul class="documents">${items.join('')}</ul>`;
}

// `silent` suppresses the hash write. The router needs it: on #/country/xxx/sub
// it wants the drawer open WITHOUT openCountry rewriting the hash back to
// #/country/xxx, which would fire hashchange again and close the layer it just
// opened. PRD §14.6
function openCountry(iso3, { silent = false } = {}) {
  const c = state.atlas.countries.find((x) => x.iso3 === iso3);
  if (!c) return;

  state.selected = iso3;
  state.openDetail = null;
  if (!silent) location.hash = `#/country/${iso3.toLowerCase()}`;

  const status = STATUS[c.status];
  const tierKey = c.tier === 'full' ? 'drawer.badge.full'
    : c.tier === 'partial' ? 'drawer.badge.partial'
    : 'drawer.badge.status';

  $('#c-name').textContent = countryName(c.iso3);
  $('#c-badges').innerHTML =
    `<span class="pill status" style="background:${status.color}">${esc(statusLabel(c.status))}</span>` +
    `<span class="pill tier">${esc(t('ui', tierKey))}</span>`;

  const body = $('#drawer-body');
  let html = '';

  // Country summaries and legislation notes are editorial prose sourced from
  // the sheet's English column. If a translated summary exists, use it;
  // otherwise fall back to English WITH a visible marker — invisible fallback
  // in a policy document is a correctness problem (PRD.md §8).
  const nonEnglish = currentLang() !== 'en';
  const fallbackMark = nonEnglish ? ' class="summary i18n-missing" title="Untranslated — showing English"' : ' class="summary"';

  if (c.summary) {
    const localized = summaryOf(c.iso3);
    if (localized) html += `<blockquote class="summary">${linkify(localized)}</blockquote>`;
    else html += `<blockquote${fallbackMark}>${linkify(c.summary)}</blockquote>`;
  }
  if (c.statusNotes) {
    // Sheet-sourced prose; always English. Marked as fallback in non-English UI.
    html += nonEnglish
      ? `<p class="summary i18n-missing" style="font-size:13px;color:var(--ink-soft)" title="Untranslated — showing English">${linkify(c.statusNotes)}</p>`
      : `<p class="summary" style="font-size:13px;color:var(--ink-soft)">${linkify(c.statusNotes)}</p>`;
  }

  // Level toggle, directly under the description. Only rendered when there is
  // more than one level to choose between. PRD §14.6
  html += renderLevelToggle(c.iso3, state.layer === c.iso3 ? 'state' : 'national');

  if (c.statusSource) {
    html += `<h3 class="sec">${esc(t('ui', 'drawer.sec.source'))}</h3><div class="source">${renderSources(c.statusSource)}</div>`;
  }

  // Requirements, grouped as in the sheet.
  const withData = state.atlas.indicators.filter(
    (i) => !i.isLegislation && c.indicators[i.slug]?.written,
  );

  if (withData.length) {
    const total = state.atlas.indicators.length - 1;
    html += `<h3 class="sec">${esc(t('ui', 'drawer.sec.requirements'))}
      <span style="text-transform:none;letter-spacing:0">${esc(t('ui', 'drawer.requirementsCount', { n: withData.length, total }))}</span></h3>`;
    for (const group of state.atlas.groups) {
      const inGroup = withData.filter((i) => i.group === group);
      if (!inGroup.length) continue;
      html += `<div class="group"><h4>${esc(groupName(group))}</h4><div class="chips">`;
      for (const ind of inGroup) {
        const rec = c.indicators[ind.slug];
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
          ${rec.enforced ? `<div class="blk"><span class="lbl">${esc(t('ui', 'drawer.detail.enforcement'))}</span><p>${esc(enforcementOf(rec.enforced)?.label ?? rec.enforced)}</p>
             <p class="enforce-note">${esc(t('ui', 'drawer.enforcementNote'))}</p></div>` : ''}
        </div>`;
      }
      html += `</div></div>`;
    }
  }
  // Countries with no indicator research simply have no Requirements section.
  // An empty-state message would draw attention to the gap on every visit.

  // Sub-national section. Absent entirely when a country has no units, so the
  // gap is not advertised on every visit — same rule as Documents. PRD §14.6
  html += renderCountrySection(c.iso3, { canOpenLayer: true });

  html += renderDocuments(c.iso3);

  html += `<div class="cite">
    <button id="copy-cite">${esc(t('ui', 'drawer.copyCitation'))}</button>
  </div>`;

  body.innerHTML = html;
  body.scrollTop = 0;

  for (const chip of body.querySelectorAll('.chip:not(.bare)')) {
    chip.onclick = () => {
      const d = body.querySelector(`#d-${CSS.escape(chip.dataset.ind)}`);
      const wasOpen = !d.hidden;
      for (const other of body.querySelectorAll('.detail')) other.hidden = true;
      d.hidden = wasOpen;
    };
  }

  for (const b of body.querySelectorAll('[data-level]')) {
    b.onclick = () => {
      if (b.dataset.level === 'national') closeLayer({ keepDrawer: true });
      else openLayer(c.iso3);
    };
  }
  for (const b of body.querySelectorAll('[data-sub-unit]')) {
    b.onclick = () => openUnit(c.iso3, b.dataset.subUnit);
  }

  $('#copy-cite').onclick = (e) => {
    const cite = t('ui', 'drawer.citation.template', {
      year: new Date().getFullYear(),
      country: countryName(c.iso3),
      date: new Date().toISOString().slice(0, 10),
      url: location.href,
    });
    navigator.clipboard?.writeText(cite);
    e.target.textContent = t('ui', 'drawer.copyCitation.done');
    setTimeout(() => { e.target.textContent = t('ui', 'drawer.copyCitation'); }, 1600);
  };

  $('#drawer').classList.add('open');
  zoomToCountry(c);
  paint();
}

// Re-render whatever is currently open, without touching the hash. Data that
// lands late — documents, sub-national units — needs the drawer refreshed, and
// doing that through openCountry() rewrote the hash and tore down the layer the
// user was looking at.
function refreshDrawer() {
  if (state.unit && state.layer) openUnit(state.layer, state.unit, { silent: true });
  else if (state.selected) openCountry(state.selected, { silent: true });
}

// Step out of a unit without leaving the layer. The canonical hash for "inside
// Brazil's states, no unit selected" is #/country/bra/sub — writing plain
// #/country/bra instead sent the router down its "leaving the layer" branch and
// tore the layer down a step early.
function backToCountry() {
  state.unit = null;
  if (state.layer) {
    location.hash = `#/country/${state.layer.toLowerCase()}/sub`;
    openCountry(state.layer, { silent: true });
  } else if (state.selected) {
    openCountry(state.selected);
  }
  paint();
}

function closeDrawer() {
  state.selected = null;
  $('#drawer').classList.remove('open');
  if (location.hash.startsWith('#/country/')) location.hash = '#/map';
  paint();
}

// One sub-national unit, in the same drawer as a country. Opening a unit also
// opens its country's layer, so the map always shows what the drawer describes.
async function openUnit(iso3, code, { silent = false } = {}) {
  const unit = unitByCode(iso3, code);
  if (!unit) return;

  if (state.layer !== iso3 && hasLayer(iso3)) await openLayer(iso3);

  state.selected = iso3;
  state.unit = code;
  state.openDetail = null;
  if (!silent) location.hash = `#/country/${iso3.toLowerCase()}/state/${code.toLowerCase()}`;

  $('#c-name').textContent = unit.name;
  $('#c-badges').innerHTML = '';

  const body = $('#drawer-body');
  body.innerHTML = renderUnitBody(unit, {
    countryName: countryName(iso3),
    indicators: state.atlas.indicators,
    groups: state.atlas.groups,
    linkify,
  });
  body.scrollTop = 0;

  for (const chip of body.querySelectorAll('.chip:not(.bare)')) {
    chip.onclick = () => {
      const d = body.querySelector(`#d-${CSS.escape(chip.dataset.ind)}`);
      const wasOpen = !d.hidden;
      for (const other of body.querySelectorAll('.detail')) other.hidden = true;
      d.hidden = wasOpen;
    };
  }
  // The crumb goes back to the country, staying inside its layer — "Back to
  // world" is the control that leaves.
  for (const b of body.querySelectorAll('[data-sub-back]')) {
    b.onclick = () => backToCountry();
  }

  $('#drawer').classList.add('open');
  paint();
}

// ---------------------------------------------------------------------------
// Interaction
// ---------------------------------------------------------------------------

function applyView() {
  gRoot.setAttribute('transform', `translate(${state.view.x} ${state.view.y}) scale(${state.view.k})`);
}

// Auto-zoom to a country so its neighbours are easy to click. The frame is
// scaled to the country's own size — Panama gets a Central-America view;
// Brazil barely zooms because it already fills its region. Only fires when
// the current zoom is 1 (a manually-zoomed user is not overridden).
function zoomToCountry(c, { tight = false } = {}) {
  if (!c) return;

  const el = gRoot.querySelector(`[data-iso3="${c.iso3}"]`);
  if (!el) return;

  let bbox;
  try { bbox = el.getBBox(); } catch { return; }
  if (!bbox || (bbox.width === 0 && bbox.height === 0)) return;

  const cx = bbox.x + bbox.width / 2;
  const cy = bbox.y + bbox.height / 2;
  const extent = Math.max(bbox.width, bbox.height, 3);   // 3 unit floor for point-markers

  // Target frame: a few times the country's extent so neighbours are visible.
  // Clamped so the zoom is meaningful even for tiny countries but never runs
  // past the map edges for huge ones.
  //
  // `tight` is the sub-national layer: there the country IS the subject, so it
  // should fill the frame rather than sit in its region. PRD §14.6
  const targetExtent = tight ? extent * 2.1 : Math.max(extent * 5, 35);
  const svg = $('#map');
  const vb = svg.viewBox.baseVal;
  const worldExtent = Math.max(vb.width, vb.height);
  const k = Math.min(6, worldExtent / targetExtent);

  // Transform maps (px,py) → (px*k + tx, py*k + ty). Solve for the offset that
  // puts the country's centroid at the centre of the VISIBLE map — the open
  // drawer covers the right-hand ~460px, and centring on the full viewBox put
  // Brazil's populated south-east coast underneath it.
  const drawer = $('#drawer');
  const covered = drawer?.classList.contains('open') ? drawer.getBoundingClientRect().width : 0;
  const perPx = svg.clientWidth ? vb.width / svg.clientWidth : 0;
  const shift = tight ? (covered / 2) * perPx : 0;

  const tx = vb.x + vb.width / 2 - shift - cx * k;
  const ty = vb.y + vb.height / 2 - cy * k;

  state.view = { x: tx, y: ty, k };
  gRoot.classList.add('smooth');
  applyView();
  // Remove the transition class after it plays so drag/wheel don't feel laggy.
  setTimeout(() => gRoot.classList.remove('smooth'), 380);
}

function wireInteraction() {
  const svg = $('#map');
  const tip = $('#tooltip');

  svg.addEventListener('mousemove', (e) => {
    // Inside a layer the units are what the cursor is over.
    const unitEl = state.layer ? e.target.closest('.unit') : null;
    if (unitEl) {
      setHoverOutline(unitEl.classList.contains('unmapped') ? null : unitEl);
      const u = unitByCode(state.layer, unitEl.dataset.code);
      const name = u?.name || unitEl.dataset.unitName || unitEl.dataset.code;
      const line = state.indicator
        ? `${indicatorName(state.indicator)} — ${unitLabel(u, state.indicator)}`
        : unitLabel(u, null);
      tip.innerHTML = `<div class="t-name">${esc(name)}</div><div class="t-status">${esc(line)}</div>`;
      tip.classList.add('on');
      tip.style.left = Math.min(e.clientX + 14, innerWidth - 260) + 'px';
      tip.style.top = e.clientY + 16 + 'px';
      return;
    }

    const el = e.target.closest('.country, .point-marker');
    const iso3 = el?.dataset.iso3;
    const c = iso3 ? state.atlas.countries.find((x) => x.iso3 === iso3) : null;
    if (!c) { setHoverOutline(null); tip.classList.remove('on'); return; }

    setHoverOutline(state.layer ? null : el);

    let line;
    if (state.indicator) {
      const v = c.tier === 'status' ? VALUE.nodata : valueOf(c.indicators[state.indicator]?.written);
      line = `${indicatorName(state.indicator)} — ${valueLabel(v.key)}`;
    } else {
      line = statusLabel(c.status);
    }
    tip.innerHTML = `<div class="t-name">${esc(countryName(c.iso3))}</div><div class="t-status">${esc(line)}</div>`;
    tip.classList.add('on');
    tip.style.left = Math.min(e.clientX + 14, innerWidth - 260) + 'px';
    tip.style.top = e.clientY + 16 + 'px';
  });
  svg.addEventListener('mouseleave', () => { setHoverOutline(null); tip.classList.remove('on'); });

  let moved = false;
  svg.addEventListener('click', (e) => {
    if (moved) return;

    if (state.layer) {
      const unitEl = e.target.closest('.unit');
      const code = unitEl?.dataset.code;
      // A shape with no row in the sheet is not clickable: there is nothing to
      // show, and a drawer that opens empty reads as a fault.
      if (code && unitByCode(state.layer, code)) openUnit(state.layer, code);
      return;
    }

    const el = e.target.closest('.country, .point-marker');
    if (el?.dataset.iso3) openCountry(el.dataset.iso3);
    else closeDrawer();
  });

  // Pan
  let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
  svg.addEventListener('mousedown', (e) => {
    dragging = true; moved = false;
    sx = e.clientX; sy = e.clientY; ox = state.view.x; oy = state.view.y;
    svg.classList.add('dragging');
  });
  addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
    // Convert screen pixels to viewBox units so panning tracks the cursor.
    const vb = svg.viewBox.baseVal;
    const scale = vb.width / svg.clientWidth;
    state.view.x = ox + dx * scale;
    state.view.y = oy + dy * scale;
    applyView();
  });
  addEventListener('mouseup', () => { dragging = false; svg.classList.remove('dragging'); });

  // Zoom
  const zoomBy = (factor) => {
    state.view.k = Math.max(1, Math.min(12, state.view.k * factor));
    if (state.view.k === 1) { state.view.x = 0; state.view.y = 0; }
    applyView();
  };
  svg.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
  $('#zoom-in').onclick = () => zoomBy(1.4);
  $('#zoom-out').onclick = () => zoomBy(1 / 1.4);
  $('#zoom-reset').onclick = () => { state.view = { x: 0, y: 0, k: 1 }; applyView(); };

  $('#close-drawer').onclick = () => {
    if (state.unit) backToCountry();
    else closeDrawer();
  };
  // Escape steps out one level at a time: unit → country → layer → world.
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (state.unit) backToCountry();
    else if (state.layer) closeLayer({ keepDrawer: true });
    else closeDrawer();
  });

  $('#layer-exit').onclick = () => closeLayer();

  // Search matches on the localised name AND the English name, so "Kenia"
  // and "Kenya" both work regardless of the current language.
  const search = $('#search');
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    if (q.length < 2) return;
    const hit = state.atlas.countries.find((c) => {
      return countryName(c.iso3).toLowerCase().startsWith(q) ||
             c.name.toLowerCase().startsWith(q);
    });
    if (hit) openCountry(hit.iso3);
  });

  addEventListener('hashchange', () => route());
}

// One place that turns a hash into state. The old handler matched a single
// anchored pattern and sent everything else to closeDrawer(), which rewrites the
// hash to #/map — so any deeper link was destroyed on arrival. PRD §14.6
function route() {
  const h = location.hash;

  let m = h.match(/^#\/country\/([a-z]{3})\/state\/([a-z]{2}-[a-z0-9~]{1,4})$/i);
  if (m) { openUnit(m[1].toUpperCase(), m[2].toUpperCase()); return; }

  m = h.match(/^#\/country\/([a-z]{3})\/sub$/i);
  if (m) {
    const iso3 = m[1].toUpperCase();
    openCountry(iso3, { silent: true });
    openLayer(iso3);
    return;
  }

  m = h.match(/^#\/country\/([a-z]{3})$/i);
  if (m) {
    if (state.layer) closeLayer({ keepDrawer: false });
    openCountry(m[1].toUpperCase());
    return;
  }

  if (state.layer) closeLayer();
  else if (state.selected) closeDrawer();
}

// ---------------------------------------------------------------------------

async function init() {
  const screen = $('#status-screen');

  let loaded, world;
  try {
    // i18n runs alongside data loading — same wall-clock, but it must complete
    // before the first render so static labels never briefly flash English.
    [loaded, world] = await Promise.all([
      loadAtlas(),
      fetchWithTimeout('data/world.geo.json', CONFIG.localTimeoutMs).then((r) => r.json()),
      initI18n(),
    ]);
  } catch (err) {
    screen.innerHTML = `<div><div class="msg">${esc(t('ui', 'error.load'))}</div>
      <div class="sub">${esc(err.message)}<br>${esc(t('ui', 'error.serve'))}</div></div>`;
    return;
  }

  state.atlas = loaded.atlas;

  // Resolve every country to its geometry here rather than trusting the fields
  // baked by the build script — the live path never runs that script, and a
  // half-populated join shows up as a silently grey map.
  const geomIds = new Set(world.features.map((f) => f.id));
  const undrawable = [];
  for (const c of state.atlas.countries) {
    c.num = ISO3_TO_NUM[c.iso3] || null;
    c.render = !c.iso3 ? 'none'
      : geomIds.has(c.num) ? 'shape'
      : SMALL_STATE_POINTS[c.iso3] ? 'point'
      : 'none';
    if (c.render === 'shape') state.byNum.set(c.num, c);
    else if (c.render === 'none') undrawable.push(c.name);
  }
  if (undrawable.length) {
    console.warn(`[atlas] ${undrawable.length} country/countries could not be drawn:`, undrawable);
  }

  // Documents are additive: a missing or malformed manifest must degrade to
  // "no Documents section", never to a broken map. Deliberately not in the
  // Promise.all above — it is not worth delaying first paint for.
  fetchWithTimeout('data/documents.json', CONFIG.localTimeoutMs)
    .then((r) => (r.ok ? r.json() : {}))
    .then((docs) => {
      state.documents = docs ?? {};
      // Repaint the drawer if the user opened something before this landed.
      refreshDrawer();
    })
    .catch(() => { state.documents = {}; });

  // Sub-national data is additive and off the critical path, exactly like
  // documents.json. The fetch starts now so it overlaps the rest of setup, but
  // it is APPLIED after the map exists — applying it earlier meant paint() ran
  // before gRoot and the whole thing failed silently. PRD §14.4
  const unitsReady = initUnits().catch((err) => {
    console.warn('[atlas] sub-national data unavailable:', err.message);
    return null;
  });

  paintProvenance($('#provenance'), loaded);

  $('#country-count').textContent = t('ui', 'header.countries', { n: state.atlas.meta.countryCount });
  $('#profile-count').textContent = t('ui', 'header.fullProfiles', { n: state.atlas.meta.fullProfileCount });
  $('#scope-note').textContent = t('ui', 'map.scopeNote', { n: state.atlas.meta.fullProfileCount });

  // Breadcrumb for the sub-national layer. Built here rather than in each HTML
  // page so index/compare/data do not all need editing for one control.
  const bar = document.createElement('div');
  bar.id = 'layer-bar';
  bar.className = 'layer-bar';
  bar.hidden = true;
  bar.innerHTML = `<span class="crumb-country"></span>
    <span class="crumb-sep">▸</span>
    <span class="crumb-level">${esc(t('ui', 'sub.states'))}</span>
    <span class="crumb-count"></span>
    <button id="layer-exit">${esc(t('ui', 'sub.exit'))}</button>`;
  $('main').appendChild(bar);

  renderLegend();
  renderIndicatorPicker();
  renderMap(world);
  wireInteraction();

  screen.hidden = true;

  route();

  // Re-route once the units land: a #/country/xxx/sub or /state/ link may have
  // arrived before there was any data to decide whether that country has a layer.
  unitsReady.then((sub) => {
    if (!sub || !Object.keys(sub.byCountry).length) return;
    paint();
    refreshDrawer();
    route();
  });
}

init();
