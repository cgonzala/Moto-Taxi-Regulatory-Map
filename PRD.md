# Global Moto-Taxi Regulation Atlas — PRD

**Owner:** Tom Courtright
**Publisher:** Global Network for Popular Transportation (GNPT)
**Date:** 21 July 2026
**Status:** Draft for review

---

## 1. What this is

An interactive map and policy atlas of moto-taxi regulation in 112 countries, built on
GNPT's own research. It answers, for a named country: *is this sector regulated, what
exactly is required of drivers and vehicles, and where is that written down?*

It supersedes an earlier prototype (see `Map 1.png`, `Map 2.png`, `Map 3.png`), whose
source was lost. Those screenshots define the visual direction and are treated as the
design reference, not as a spec to reproduce literally.

### Primary audience

**Policymakers and regulators.** The design brief follows from this:

- Every claim carries a **visible source**. A regulator cannot cite an unsourced map.
- **Country-vs-country comparison is a first-class view**, not an afterthought — the core
  job is "show me what my peers require so I can borrow the language."
- Terminology is **plain and non-academic** (see §4.2).
- Everything is **exportable**. Users will want the data in their own documents.

Researchers, advocates and industry are secondary beneficiaries of the same features.

### Non-goals for v1

- Enforcement as an analytical dimension (data too weak — §7.1)
- Sub-national / state-level regulation (§7.2)
- User accounts, comments, or any backend
- Editing data in the product. The Google Sheet is the only source of truth.

---

## 2. The data

### 2.1 Source of truth

A single Google Sheet, published to the web:

```
https://docs.google.com/spreadsheets/d/e/2PACX-1vQtzoKLQsRshikHltqLvDxYInnl0qyu-SyK00eEaIQSl-xoDEwadn2TXIt3QT7niB2tKvOs-KGPye_g/pub?gid=1544705327&single=true&output=csv
```

Verified 21 Jul 2026: HTTP 200, `text/csv; charset=utf-8`, `Access-Control-Allow-Origin: *`,
116,223 bytes — byte-identical to `Regulations (Static - July 21).csv`. Browser-side fetch
works with no proxy or API key.

> Note: the shared link was a `pubhtml` URL. The CSV endpoint is the same URL with
> `pubhtml?` replaced by `pub?` and `&output=csv` appended. If the sheet is ever
> re-published, this URL changes and must be updated in `config.js`.

### 2.2 Shape

Two header rows, then each country occupies a **4-row block**:

| Row | Meaning |
|---|---|
| `Written` | Does the requirement exist in law? |
| `Enforced` | Is it enforced in practice? |
| `Source` | Citation — free text, sometimes a URL |
| `Notes` | Free prose, often substantial |

Column A holds the country name on the first row of its block only. Column B holds a
country-level summary sentence. Column C holds the row label. Columns D–AL hold
**34 indicators** in 7 groups — the legislation status plus 33 detailed requirements.
(An earlier draft said 35: the trailing "Compliance Data" group header has no
indicator name beneath it, and is correctly skipped by the parser.)

| Group | Count |
|---|---|
| Legislation Addressing Moto-Taxis | 1 |
| Driver Requirements | 9 |
| Vehicle Requirements | 7 |
| Passenger Safety & Service Standards | 6 |
| Membership & Organizational Structure | 5 |
| Fees, Financial Requirements | 5 |
| Other | 1 |

### 2.3 Known data conditions

These are facts about the data as of 21 Jul 2026, confirmed by inspection. The parser
must handle each without human intervention.

1. **A trailing nameless block.** CSV lines 520–523 are an empty 4-row block with no
   country in column A. A naive parser attributes it to Bhutan, producing a phantom
   113th country. **The parser drops blocks with no name.** There are no duplicate
   country rows — 112 unique names.
2. **Multi-line cells.** Notes and Source cells contain embedded newlines, commas,
   smart quotes and doubled quotes. Requires a real RFC 4180 CSV parser, not `split(',')`.
3. **Trailing whitespace** on several country names and summary cells. Trim on ingest.
4. **Two synonymous "unclear" values.** `Mixed status` and `It's complicated` mean the
   same thing. The parser **normalises `It's complicated` → `Mixed status`.**
5. **Sparse enforcement.** The `Enforced` row is empty for most countries and most
   indicators.

### 2.4 The two-tier problem — and how the product handles it

Coverage is sharply bimodal:

| Tier | Countries | Indicators filled (of 33) |
|---|---|---|
| **Full profile** | 20 | 25–34 |
| Partial | 2 | 10–24 |
| **Status only** | 90 | 1–9 |

The 20 full-profile countries include Tanzania, Liberia, Ghana, Republic of the Congo,
Rwanda, Dominican Republic, Indonesia, Venezuela, Benin, Thailand, Cameroon, Kenya,
Sierra Leone, Angola and Togo.

**Decision: show the tier openly.** Pretending a 3-field country is comparable to a
34-field one would mislead exactly the audience this is built for.

- All 112 countries are coloured on the status map. Status is reliable for all of them.
- Full-profile countries carry a **"Full profile"** badge in the drawer and a subtle
  marker on the map.
- **Indicator mode and the comparison table are restricted to full-profile countries**,
  with an explicit on-screen note saying so and naming the count.
- A **coverage view** lists which countries lack deep data. This doubles as GNPT's
  research roadmap and turns a weakness into an honest editorial statement.

The tier is computed from the data at build time, never hardcoded, so it improves
automatically as the sheet is filled in.

---

## 3. Data pipeline

**Live fetch with baked fallback.**

```
Google Sheet (published CSV)
        │
        ├── build: node scripts/build-data.mjs  →  data/atlas.json  (baked snapshot)
        │
        └── runtime: fetch live CSV
                     ├── success → parse in browser, use it, show "Live · <date>"
                     └── failure/timeout (6s) → use baked atlas.json, show "Snapshot · <date>"
```

One parser module (`src/parse-atlas.js`) is used by **both** the build script and the
browser, so the two paths cannot drift. This is the whole reason the hybrid approach is
affordable.

The status line is always visible. A user must be able to tell whether they are looking
at live or cached data — for a policy audience that is a correctness requirement.

If the live CSV parses to fewer than 100 countries, it is treated as malformed and the
baked snapshot is used instead. This prevents a mid-edit sheet from blanking the map.

---

## 4. Vocabulary

### 4.1 Why it changes

The sheet's internal vocabulary is research shorthand. The published vocabulary is for
policymakers. The mapping is applied at render time; **the sheet is never edited to suit
the website.**

### 4.2 Legislation status (column D — drives the map colour)

| In the sheet | Published label | Meaning | Count |
|---|---|---|---|
| `Present` | **Nationally Regulated** | National law addresses moto-taxis | 19 |
| `Fragmented` / `Mixed status` | **Locally Regulated** | No national framework; cities or states regulate | 18 |
| `Prohibited` | **Prohibited** | Banned at national level | 18 |
| `Not present` | **Unregulated** | No law addresses the sector | 57 |
| *(blank)* | **No data** | Not yet researched | 0* |

\* One blank existed in the static CSV; it belongs to the phantom block removed by §2.3.1.

### 4.3 Indicator values (columns E–AL)

| In the sheet | Published label |
|---|---|
| `Present` | Required |
| `Not present` | Not required |
| `Mixed status` / `It's complicated` | Mixed / unclear |
| `No data` | No data |
| *(blank)* | No data |

---

## 5. Views

### 5.1 Status map — the landing view

Choropleth of all 112 countries by legislation status, four colours plus grey. Carries
over from the prototype: legend doubles as a filter, headline counts top-right, warm
off-white ground, editorial serif + mono type.

- Click a country → drawer (§5.3)
- Hover → tooltip with country, published status, local name
- Deep-linked as `#/map`

### 5.2 Indicator mode

Recolour the map by any one of the 33 non-legislation indicators — "Passenger helmet",
"Insurance (third party / liability)", "Vehicle quality check" — using the §4.3 palette.
Turns one map into 34.

Restricted to full-profile countries; all others render as "No data" with a persistent
note explaining that indicator-level research exists for 20 countries. Deep-linked as
`#/map/indicator/<slug>`.

### 5.3 Country drawer

Follows `Map 3.png`: title, local name, status pill, summary prose, requirement chips
grouped by the 7 categories, and sources. Adds:

- **"Full profile"** badge where applicable
- **Documents** section (§6)
- Per-indicator Notes revealed on click — this is the richest content in the dataset and
  the prototype buried it
- Permalink `#/country/<iso3>`, and a **Copy citation** button

### 5.4 Comparison

Pick 2–4 full-profile countries; all 34 indicators side by side, grouped, with sources
and notes. Rows where all selected countries agree can be collapsed, so difference is
what shows. Deep-linked as `#/compare/ken,tza,rwa`. Exports to CSV.

This is the view the primary audience will actually use. It gets the most design care.

### 5.5 Data table

Flat, sortable, filterable table of every country × indicator, with search across notes
and sources. Full CSV export of either the whole dataset or the current filter.
Deep-linked as `#/data`.

### 5.6 Coverage

Which countries have full profiles, which have status only, and the per-indicator fill
rate. Honest about the state of the research (§2.4). Deep-linked as `#/coverage`.

### 5.7 Case studies

A Markdown-driven page type. Layout: standfirst, the country's status card, prose
sections, pull quotes, sources.

Claude drafts initial versions **from the existing CSV Notes** for the four countries
whose notes already contain narrative — **Uganda, Rwanda, Indonesia, Thailand**. These
ship as clearly-marked drafts for Tom to edit and are not published as GNPT positions
until he has done so. Deep-linked as `#/case/<slug>`.

---

## 6. Documents (PDFs)

The schema and UI slot are built now; no files exist yet.

- Files live in `assets/pdfs/<iso3>/`
- `data/documents.json` maps country → `[{title, filename, language, year, official}]`
- The drawer renders a **Documents** section from that manifest; the section is hidden
  when a country has none
- Where a source has a URL but no local PDF, the drawer links out and marks it
  "external link — may expire"

Adding a document is: drop the file in, add a line to the manifest. No code changes.

---

## 7. Deferred — recorded so they are not forgotten

### 7.1 Enforcement
The sheet has an `Enforced` row per indicator (`Very commonly` → `Rarely / Never`), and
the written-vs-enforced gap is arguably the most original insight in the research —
Uganda's summary calls it "a big gap between policy and police." **The data is currently
too sparse and too subjective to map.** v1 displays enforcement in the drawer where it
exists, clearly marked as indicative, and does not filter, rank or colour by it. Revisit
when coverage improves.

### 7.2 Sub-national regulation
The Notes are full of city- and state-level fact — Nairobi's CBD ban, Antigua Guatemala's
app ban, La Rioja's ordinance, Hanoi's Ring Road 1 phase-out. For v1 this is **text in
the country drawer only.**

Post-v1, Tom wants **state-level regulation** for federal countries: **India, Mexico,
Brazil, Nigeria.** This requires a second sheet keyed on sub-national admin codes and
admin-1 boundaries in the map data. The data schema uses a `level` field (`national` /
`subnational`) from the start so this is additive rather than a rewrite.

### 7.3 Local names
`Map 2.png` and `Map 3.png` showed local terms ("Mototaxi", "Boda boda") under the country
title. **This is not in the CSV and its origin is unknown.** For v1 a `data/local-names.json`
file exists with the handful recoverable from the Notes; every entry is marked unverified
and the field is hidden where absent. **This needs a proper pass** — a wrong local name in
front of a national regulator is a credibility problem. Best filled as a column in the
sheet.

### 7.4 Full translation of long-form content
See §8.

---

## 8. Languages

**English, Spanish, French.** Scope for v1:

| Content | v1 |
|---|---|
| Interface labels, navigation, buttons | Translated |
| 34 indicator names + 7 group names | Translated |
| Status and value vocabulary (§4) | Translated |
| Country names | Translated |
| Country summary sentences (col B) | Translated |
| **Notes** | **English only** |
| **Sources** | **Untranslated** — they cite primary law by its official title |

Long-form Notes quote and paraphrase primary legislation. Machine-translating those for a
regulator audience risks putting a wrong statement of law under a GNPT banner. The
architecture supports adding them later with no rework: locale files are keyed per field,
and any missing translation falls back to English **with a visible marker**, never
silently.

Language via `?lang=es` and a switcher; the choice persists in `localStorage` and is
preserved across deep links.

---

## 9. Technical approach

**A small static site. No backend, no build step required to view it.**

Single-file HTML was considered and rejected: hosted PDFs, three locales and case-study
pages do not fit in one file. The map page nonetheless remains **standalone and
iframe-embeddable** for use on the GNPT website.

```
/
├── index.html              # map (default view)
├── compare.html
├── data.html
├── coverage.html
├── case/<slug>.html
├── config.js               # sheet URL, timeouts, feature flags
├── src/
│   ├── parse-atlas.js      # shared parser — build + runtime
│   ├── map.js, compare.js, table.js, i18n.js
│   └── style.css
├── data/
│   ├── atlas.json          # baked snapshot
│   ├── world.topo.json     # boundaries
│   ├── documents.json
│   ├── local-names.json
│   └── locales/{en,es,fr}.json
├── assets/pdfs/<iso3>/
└── scripts/build-data.mjs  # refresh the snapshot
```

- **No framework.** ~112 countries and 34 indicators does not need React.
- **Hash routing** (`#/country/ken`) so deep links work from `file://`, any static host,
  and inside an iframe, with no server config.
- **Relative paths throughout** — host-agnostic, per the brief. Runs from a double-click,
  GitHub Pages, Netlify, or a GNPT web server without modification.
- **Boundaries:** Natural Earth admin-0, UN-style. Western Sahara is rendered as a
  distinct territory with hatching rather than assigned to Morocco. Kosovo, Taiwan,
  Palestine and Crimea follow UN convention. This is a stated editorial position, noted
  in the About text, not a silent default.
- **Accessibility:** colour is never the sole carrier of meaning — every status is also
  labelled in the drawer, tooltip and table. Keyboard-navigable country selection.
  Palette checked for deuteranopia.

### Country identity
Countries are joined to map geometry on **ISO 3166-1 alpha-3**, not on name. A lookup
table maps the sheet's names to ISO3, including the ones that will not match
automatically — `Ivory Coast`, `The Gambia`, `Republic of the Congo` vs `Democratic
Republic of the Congo`, `Cape Verde`, `Sao Tome and Principe`, `Western Sahara`, `Taiwan`.
**Any country in the sheet that fails to resolve is reported loudly by the build script**
rather than silently vanishing from the map.

---

## 10. Attribution

- Byline: **Global Network for Popular Transportation (GNPT)**
- Data licence: **CC BY 4.0** — reuse with attribution, to maximise policy uptake
- Every view shows a **"last updated"** date and whether data is live or snapshot
- Suggested citation, copyable from any country page:

  > Global Network for Popular Transportation (2026). *Global Moto-Taxi Regulation
  > Atlas.* Retrieved [date] from [url]

---

## 11. Success criteria

1. All **112** countries appear on the map, correctly coloured, with **zero** unresolved
   ISO3 joins and no phantom 113th country.
2. The published vocabulary of §4.2 appears everywhere; the sheet's internal terms appear
   nowhere in the interface.
3. Live sheet load succeeds; killing the network still renders the full atlas from the
   snapshot, with the status indicator correctly reporting which was used.
4. A policymaker can go from landing page to a sourced, citable comparison of three
   countries in under 60 seconds without instruction.
5. Every displayed regulatory claim has a visible source or an explicit "no source
   recorded".
6. The tier distinction is impossible to miss and impossible to misread.
7. Deep links survive a copy-paste into an email.
8. Switching to Spanish or French leaves no untranslated interface string, and any
   English fallback content is visibly marked as such.

---

## 12. Build order

1. Parser + `build-data.mjs` → `atlas.json`; ISO3 resolution to zero failures
2. Status map + country drawer *(with §5.1/§5.3 as the working deliverable for day one)*
3. Indicator mode
4. Comparison view
5. Data table + export
6. i18n scaffolding + English locale; Spanish and French
7. Coverage view
8. Case study page type + four drafts
9. Documents slot

## 13. Open questions

- **Local names** (§7.3) — origin unknown, needs a verification pass
- **PDF licensing** — most national legislation is public domain, but this should be
  confirmed per country before hosting rather than linking
- **Spanish/French review** — should a human reviewer check the translated regulatory
  vocabulary before publication?
- **Update cadence** — how often will the sheet change, and should the baked snapshot be
  refreshed on a schedule?
<<<<<<< Updated upstream
=======
- **Sub-national vocabulary** (§14.2) — does the owner accept `National only` as a fourth
  sheet value? Nothing else in §14 can be built until this is settled, because it
  determines what the map is allowed to say about a federal country.
- **Notes authority** (§14.6) — once a `Cities` tab exists, which wins when the country
  Notes and the city block disagree, and who edits the loser?
- **Admin-1 editorial position** (§14.5) — §9 states a position on disputed admin-0
  boundaries; the equivalent for admin-1 (most sharply Jammu & Kashmir / Ladakh) is
  undecided.
- **Sub-national scope** — states and cities for the four federal countries is clear;
  is city-level data in scope for non-federal countries with strong city regulation
  (Kenya, Vietnam, Guatemala), and if so how is "which cities" bounded?

---

## 14. Sub-national regulation (planned, post-v1)

Deferred from v1 (§7.2) and specified here for implementation. The research is already
being collected: sub-national data will arrive as **additional tabs of the same Google
Sheet** described in §2.1, in a format close to the `Regulations` tab.

The design principle is the same one that makes §3 affordable: **one parser, one data
model, one set of vocabulary rules, extended rather than duplicated.** Nothing in this
section requires a second codebase, a framework, or a backend.

### 14.1 Scope

- **States / provinces** — first-level administrative divisions, rendered as polygons.
  The priority set is the federal countries named in §7.2: **India, Mexico, Brazil,
  Nigeria.**
- **Cities** — rendered as points, not polygons. Cities are where most of the interesting
  moto-taxi regulation actually happens (Nairobi's CBD ban, Hanoi's Ring Road 1
  phase-out, Antigua Guatemala's app ban), and they are far cheaper to ship than
  admin-1 boundaries.

Not every country will have sub-national data, and that is expected. Coverage is
declared, never implied — the same position §2.4 takes on the two-tier problem.

### 14.2 The three-state problem — a vocabulary decision needed before build

At national level a status column has two useful answers plus "no data" (§4.2). At
sub-national level there are **three**, and the current vocabulary can only express two:

| Situation | Current vocabulary | Correct reading |
|---|---|---|
| This state has its own instrument addressing moto-taxis | `Present` | **Regulated by this state** |
| Researched; this state has no instrument, national law governs | *(none)* | **National law only** |
| Researched; neither national nor state law addresses the sector | `Not present` | **Unregulated** |
| Not researched | blank / `No data` | **No data** |

Without the second row, "no state law" and "no law at all" collapse into the same colour
and the map misreports federal countries — which are precisely the countries this feature
exists to serve.

**Proposal, requiring the owner's sign-off:** add one sheet value, `National only`, valid
in the status column *and* in every indicator column of the sub-national tabs (a state may
be silent on helmets while national law requires them). Published labels:

| In the sheet | Published label (status) | Published label (indicator) |
|---|---|---|
| `National only` | **National law only** | **Per national law** |

**Rendering:** `National only` is drawn as the parent country's national colour with a
visible hatch or reduced saturation, so inheritance reads as inheritance. This is *not* a
contradiction of §14.6's no-inheritance rule: a researched "national law applies" is a
finding and may be shown as a marked tint of the national colour; an **un**researched unit
must never be given the national colour, and stays No data.

### 14.3 Sheet tab format

Two new tabs, kept separate because states and cities are different objects with different
join keys and different geometry. A single combined tab would force every row to carry
columns that apply to only half the data.

Both tabs keep the `Regulations` conventions exactly: **two header rows** (row 1 sparse
group labels that forward-fill, row 2 indicator names), then each place occupies a
**4-row block** with `Written` / `Enforced` / `Source` / `Notes` in the row-label column.

#### `States` tab

| Col | Header | Content | Required |
|---|---|---|---|
| A | `Country` | Parent country, spelled **exactly** as in the `Regulations` tab | first row of each block |
| B | `State` | Display name of the unit, as officially used | first row of each block |
| C | `ISO 3166-2` | e.g. `NG-LA`, `MX-JAL`, `IN-MH`, `BR-SP` | first row of each block |
| D | `Summary` | One-sentence summary, mirrors column B of `Regulations` | optional |
| E | `Row` | `Written` \| `Enforced` \| `Source` \| `Notes` | every row |
| F… | indicators | First indicator column **must** be the legislation status | — |

#### `Cities` tab

| Col | Header | Content | Required |
|---|---|---|---|
| A | `Country` | Parent country, exact `Regulations` spelling | first row of each block |
| B | `City` | Display name | first row of each block |
| C | `Admin-1` | State/province containing the city — disambiguates same-named cities and groups the view | recommended |
| D | `Latitude` | Decimal degrees, WGS 84, 4 dp is ample | first row of each block |
| E | `Longitude` | Decimal degrees, WGS 84 | first row of each block |
| F | `Summary` | One sentence | optional |
| G | `Row` | `Written` \| `Enforced` \| `Source` \| `Notes` | every row |
| H… | indicators | First indicator column **must** be the legislation status | — |

Coordinates live in the sheet rather than in a repo-side gazetteer so that §1's
"the Google Sheet is the only source of truth" continues to hold, and so adding a city
never requires a code change. They are validated at build time (§14.7).

#### Rules the tabs must follow

1. **Both the parent country and the place name appear on the first row of every block.**
   Do not rely on forward-fill for the country. The parser starts a new block when the
   place column is non-empty, and reads the parent from the same row — one unambiguous
   rule, and a researcher can reorder or insert blocks without breaking the join.
2. **Indicator names that mean the same thing must be spelled identically** to the
   `Regulations` tab. Identical spelling produces an identical slug, which is what makes
   a state's value directly comparable to its country's — and it reuses the existing
   `indicator.<slug>` locale keys. A sub-national-only indicator is allowed but must be
   added to all three locale files. (Note: `es.json` and `fr.json` are each already
   missing one `indicator.*` key relative to `en.json`, so "reuses the existing keys" is
   only true once that gap is closed.)
3. **The first indicator column is the legislation status.** The parser identifies the
   status column positionally (`isLegislation`), so this is structural, not cosmetic.
4. **A sub-national tab may carry a subset of the 33 indicators.** Schema is derived from
   the header rows per tab, so a shorter tab needs no code change.
5. **No duplicate `(country, place)` blocks**, and nameless trailing blocks are dropped —
   the same guard as §2.3.1, which the sheet has produced before.
6. **Each tab must be individually published to the web.** The CSV endpoint is the §2.1
   URL with a different `gid`. The `Access-Control-Allow-Origin: *` header must be
   re-verified per tab; a tab that is present in the document but not published is
   invisible to the browser.

### 14.4 Parser and pipeline

**The one change that must be made before there is data to break.** `src/parse-atlas.js`
currently hardcodes its column roles — `FIRST_INDICATOR_COL = 3`, with name, summary and
row label at columns 0, 1 and 2 — and starts a new block when column 0 is non-empty. Both
assumptions fail on the tabs above: the parent-country column shifts every indicator, and
a country name repeats down the sheet.

Replace the constants with **header-driven role detection**: read row 2, match the known
role headers (`Country`, `State`/`City`, `ISO 3166-2`, `Latitude`, `Longitude`, `Summary`,
`Row`), and treat the first column after `Row` as the first indicator. A missing required
role is a **loud build failure**, not a silent mis-parse. Positional fallback stays for the
`Regulations` tab so nothing about v1 changes.

**Loading.** `config.js` grows from a single `sheetCSV` to a tab map — `regulations`,
`states`, `cities` — each with its own `gid` and its own sanity floor (the §3
`minCountries` guard, per tab). The sub-national tabs are **not** fetched in the
`Promise.all` that gates first paint; they load lazily when a user first opens
sub-national data, and are baked to a snapshot for the offline path. Landing-page payload
and time-to-first-map are unchanged, and a mid-edit `States` tab cannot blank the world
map.

> Trap: the sheet URL is currently written **twice** — in `config.js` and again, hardcoded,
> in `scripts/build-data.mjs`, which does not import `config.js`. The tab map must land in
> both or the build and the browser will read different tabs. Better: make the build script
> import `config.js`, closing the duplication rather than doubling it.

**Baked snapshot.** `data/subnational.json`, keyed by ISO3 → `{ states: [...],
cities: [...] }`. This mirrors `data/documents.json` (§6): additive, ISO3-keyed, and a
missing or malformed file degrades to "no sub-national section", never to a broken map.
It can be split per country later if it grows.

**Model.** Every record carries `level` (`national` / `state` / `city`) and `parent`
(the parent country's ISO3). `level` already exists in the parser but is hardcoded to
`'national'` for every block; `parent` is new. Both are additive — no existing field
changes meaning.

**Tier must become level-aware.** `tier` is currently computed from absolute counts —
25 of 33 indicators for `full`, 10 for `partial`. A sub-national tab carrying a deliberate
subset of indicators would score every unit `status`-only and the §2.4 machinery would
report nonsense. Compute the tier against the **indicator count of the tab the record came
from**, not a global constant.

### 14.5 Identity and geometry

**States join on ISO 3166-2, not on name** — the same decision, for the same reason, as
ISO3 at national level (§9). Admin-1 names are worse than country names: `FCT` vs
`Federal Capital Territory`, Indian state renamings, French vs English forms.

- Geometry from **Natural Earth admin-1 (10m states & provinces)**, via a new
  `scripts/build-admin1.mjs`. Verified 19 Aug 2026 against
  `ne_10m_admin_1_states_provinces.geojson`: 4,596 units worldwide, each carrying
  `iso_3166_2`, `code_hasc` and `adm0_a3` (the country join). ISO 3166-2 coverage is
  complete for all four priority countries — India 36 units, Nigeria 37, Mexico 33,
  Brazil 27, with zero missing codes.
- **Per-country files, built for every atlas country up front.** That world file is
  ~40 MB unsimplified. `build-admin1.mjs` splits it, simplifies, and writes
  `data/admin1/<iso3>.geo.json` with features keyed on ISO 3166-2. Loaded on demand when
  a country's layer opens; nothing admin-1 is in the landing payload.

  > **Superseded decision, 24 Aug 2026.** An earlier draft of this section had the files
  > generated per country *as each country got data*. That was wrong, and the reason is
  > worth recording: it would have meant adding Nigeria's state data required someone with
  > Node to run a script and commit a file — breaking the property the rest of the project
  > is built on, that adding a country is a sheet edit and nothing else (§1, §3).
  >
  > So all 112 atlas countries are built in one pass, once. Measured at 0.01° / 3 decimals:
  > **3.3 MB for 112 countries, median 19 KB, largest China at 222 KB.** (All 251 countries
  > Natural Earth carries would be 6.8 MB — the atlas's 112 is the subset worth shipping.)
  > Per-visitor cost is unchanged, because a visitor still downloads only the country they
  > open. After this one commit, sub-national data for a covered country is rows in the
  > sheet and nothing else.

- **Simplification.** Douglas-Peucker at **0.01°** (~1.1 km) with coordinates at 3
  decimals (~110 m), chosen by rendering Brazil and India through the atlas's own Equal
  Earth projection and comparing: 0.005° costs ~70% more bytes for no visible gain at
  country zoom, and 0.05° visibly coarsens coastlines. The script takes `--tolerance` so
  the trade can be revisited without editing code.
- **Natural Earth's unit list can lag national reorganisations, and must be checked per
  country.** Kenya is the cautionary case: the 10m file still carries the 8 pre-2013
  provinces (`KE-700`…), not the 47 counties that have been the actual admin-1 tier since
  the 2010 constitution. Where the sheet's units and Natural Earth's disagree, the sheet's
  units are correct and the geometry needs replacing (GADM, or a national source) before
  that country's layer ships.
- **Two alias maps, both in `build-admin1.mjs`, both needed to make the join work.**
  Natural Earth is not an ISO authority and disagrees with the standard in two ways:
    - *Unit codes ISO has since changed.* India's four, revised Nov 2023 —
      `IN-CT`→`IN-CG` Chhattisgarh, `IN-OR`→`IN-OD` Odisha, `IN-TG`→`IN-TS` Telangana,
      `IN-UT`→`IN-UK` Uttarakhand. The **sheet carries the current ISO code**, because
      that is what anyone verifying against the standard will look up; the geometry is
      relabelled to match. Brazil needs no aliases.
    - *Country codes that are not ISO 3166-1 at all.* Natural Earth files South Sudan as
      `SDS` and Western Sahara as `SAH`. Without the alias both look like countries with
      no states — South Sudan has ten, and the first build silently produced 110 files
      instead of 112.
- A code in the sheet that resolves to no geometry is a build failure, mirroring the
  existing ISO3 behaviour.
- **A country with fewer than two units gets no layer offered.** Western Sahara's single
  Natural Earth unit carries the placeholder code `EH-X01~` rather than a real ISO value;
  a one-unit "sub-national layer" is noise, so the UI suppresses it rather than the build
  omitting the file.
- `adm0_a3` is used only to split the Natural Earth file at build time. Runtime joins are
  unchanged: countries continue to join on the ISO-numeric code via `ISO3_TO_NUM`, and
  admin-1 files are addressed by their `<iso3>` filename.
- `data/world.geo.json` gains nothing. It stays a generated admin-0 file, rebuilt from
  `data/world-110m.topo.json` by `build-data.mjs` as it is today; admin-1 geometry never
  enters it.

**Cities reuse the existing point idiom.** `src/map.js` already draws small states as
`.point-marker` circles from `SMALL_STATE_POINTS`; a city is the same object with
coordinates from the sheet. No new rendering path, and phase 2 (§14.8) can ship without
any admin-1 work at all.

**Disputed internal boundaries need the §9 treatment.** §9 takes an explicit editorial
position on Western Sahara, Kosovo, Taiwan, Palestine and Crimea at admin-0. Admin-1 for
the priority countries raises the same question — most sharply Jammu & Kashmir and Ladakh
in India. The position must be stated in the About text, not inherited silently from
whatever Natural Earth ships.

### 14.6 Views and routing

**Discoverability first.** A country with sub-national data carries a marker on the status
map, plus a legend note, and the Coverage view lists which countries have state and city
data and which do not. Without this, the richest content in the atlas is reachable only by
clicking countries at random. (§5.6's coverage view is itself still unbuilt — there is no
`coverage.html` in the repository — so this is a new surface, not an extension of one.)

> Implementation note: a `.tier-mark` style exists in `src/style.css` for exactly this
> kind of overlay, but is **not currently applied anywhere in `src/map.js`** — the
> full-profile map marker promised in §2.4 and §5.1 is unbuilt. Whoever wires up the
> sub-national marker should wire up the full-profile one at the same time; it is the same
> few lines and it closes an existing gap between this document and the code.

**Entry point.** The country drawer (§5.3) gains a **Sub-national** section: the units with
data, each with its status, and a stated count ("7 states, 3 cities"). Where polygons
exist, a *View state-level map* control opens the layer. Where they do not, the section is
still useful on its own — which is what makes phase 1 shippable.

**The focused layer.**

- Layer and zoom are **separate state**. Zooming to Kenya is not the same as being inside
  Kenya's sub-national layer, so the layer needs a breadcrumb (`Kenya ▸ States`) with its
  own exit control. "Reset view" is not an exit.
- **Neighbouring countries stay visible in flat grey.** A state map floating in white
  loses the regional context that makes it worth looking at.
- Clicking a unit opens the **same drawer component**, with a parent-country crumb. No new
  component, no second drawer.
- "Colour by" (§5.2) composes with the layer where the indicator exists in that tab's
  schema, and says so explicitly where it does not.

**Routes** (§11.7 — deep links must survive a copy-paste):

```
#/country/<iso3>/sub                        the country's sub-national layer
#/country/<iso3>/state/<iso-3166-2>         one state
#/country/<iso3>/city/<slug>                one city
#/country/<iso3>/sub/indicator/<slug>       layer + colour-by
```

**The router must be generalised, not just extended.** `src/map.js` matches exactly one
anchored pattern, `^#/country/([a-z]{3})$`. Every route above fails that match and falls
through to the "no country in the hash" branch, which calls `closeDrawer()` — and
`closeDrawer()` **rewrites `location.hash` to `#/map`**. A pasted sub-national link would
therefore be silently destroyed on arrival. The `hashchange` handler needs to parse a route
rather than test one regex. Note also that `#/map` is written but never matched, and that
`src/compare.js` owns `#/compare` and `#/compare/<iso3s>` — the route table belongs
somewhere shared once there is more than one shape of it. §5.2's promised
`#/map/indicator/<slug>` is also unimplemented today; it should be built with this work,
since it is the same parser.

**Three rules that protect the numbers.**

1. **No roll-up.** Sub-national values are never aggregated into a national colour. If
   4 of 36 Nigerian states require helmets, the national map still reports what *national*
   law says. Aggregation would invent a claim the research does not make.
2. **Counts stay per level.** "112 countries" must not silently start counting states. Tier
   (§2.4) is computed per record, and headline counts are reported per level.
3. **No silent inheritance.** An unresearched unit is No data, never the national colour
   (cf. §14.2).

**Other views.** The comparison view (§5.4) stays national-only for the first
sub-national release; state-vs-state comparison (Lagos vs Nairobi) is a strong policy use
case but should wait until the data model has proven itself. The data table (§5.5) gains
`Level` and `Parent` columns immediately, and both are included in the CSV export.

**Notes will conflict, and the rule must be written down.** The `Regulations` tab's Notes
already contain city- and state-level fact (§7.2). Once a `Cities` tab exists, the same
fact lives in two places and will diverge. **Proposed rule:** the sub-national tab is
authoritative for a place once a block exists for it, and the country-level Notes are
edited to remove the duplicated claim. This is an editorial commitment, not a code
behaviour.

**i18n.** Place names are **not** routed through `t()`. The reason is concrete: on a miss,
`t()` returns the English string with a **zero-width space prepended**. That character is
invisible, so the promised "visible marker" never appears on this path — but it does
corrupt the string, and `src/map.js` matches search input with
`countryName(iso3).toLowerCase().startsWith(q)`, which a leading ZWSP breaks. Routing 36
Nigerian state names through `t()` with no `place.*` keys would therefore make all 36
unsearchable while looking fine on screen. Level words (`State`, `City`, `Province`), the
new §14.2 status and value labels, and any new indicator names are translated normally in
all three locales.

> Worth fixing while in this code: the same latent bug affects country names today. The
> `renderMissing()` helper referenced in `src/i18n.js`'s own comment does not exist; only
> `tHtml()` and the `data-t` static path mark fallbacks visibly. Either strip the ZWSP
> before comparison, or mark misses out of band instead of in the string.

### 14.7 Build-time verification

`scripts/build-data.mjs` already exits non-zero on unresolved ISO3 or missing geometry
(§9, §11.1). The sub-national tabs extend that contract — each of these fails the build
rather than shipping a wrong map:

- a parent country name that does not match a `Regulations` country
- an unresolved or malformed ISO 3166-2 code
- a state code with no admin-1 geometry
- a latitude or longitude out of range, **or a point that does not fall inside its parent
  country's polygon** — this single check catches swapped lat/lon and wrong-hemisphere
  signs, which are the two errors researchers actually make
- an indicator name present in a sub-national tab but absent from both the `Regulations`
  schema and the locale files
- duplicate `(country, place)` blocks
- a sheet value in the status or indicator columns outside the §4.2 / §4.3 / §14.2
  vocabulary

**The live path needs the same guards, and it does not have them today.** The build script
fails loudly, but the browser only `console.warn`s about countries it cannot draw — and
§14.4 has the sub-national tabs loading live. Validation that exists only in
`build-data.mjs` protects nobody on the path users actually take. The checks above belong
in the shared parser, where both paths reach them, and a live sub-national parse that
trips one must **fall back to the baked snapshot** exactly as the §3 `minCountries` guard
does, not render partially.

### 14.8 Phasing

Ordered so the expensive geometry work lands last and each phase ships something usable.

| Phase | Scope | Depends on |
|---|---|---|
| 1 | Tab format agreed, §14.2 vocabulary signed off, parser generalised (§14.4), records parsed with `level`/`parent`, **Sub-national section in the country drawer** with full sources | nothing new |
| 2 | **City points** on the map, drawer and deep links | phase 1 |
| 3 | **State polygons**: `build-admin1.mjs`, per-country files, the focused layer, breadcrumb, colour-by composition | phase 1 |
| 4 | Sub-national units in the comparison view and Coverage view | phases 2–3 |

Phase 1 delivers real value with **no new geometry, no new map mode, and no change to the
landing payload** — it is worth shipping on its own.

### 14.9 Success criteria

Extending §11 for the sub-national release:

1. Every sub-national record resolves to a parent country and, for states, to admin-1
   geometry — zero unresolved joins, enforced by the build script.
2. A user can tell which countries have sub-national data **without clicking any of them**.
3. `National law only` and `No data` are never rendered in the same colour, and neither is
   ever rendered in the plain national status colour.
4. National headline counts and the national map are byte-for-byte unchanged by the
   presence of sub-national data.
5. Landing-page time-to-first-map is unchanged — sub-national data is never on the
   critical path.
6. A state or city permalink survives a copy-paste into an email and restores the layer,
   the selected unit and the active indicator.
7. Every sub-national claim carries a visible source or an explicit "no source recorded",
   as at national level (§11.5).
>>>>>>> Stashed changes
