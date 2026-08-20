# How to write sources in the Google Sheet

This is the authoring guide for every **Source** row in the master sheet. The atlas
parses these cells directly, so the format below is what makes a citation render
properly on the site.

**The short version:**

```
Citation (Country, Year) | URL | Art. 6
```

Three fields, separated by a pipe `|`. Only the first is required.
One source per line — press **Alt+Enter** inside the cell for a second one.

---

## 1. The one rule that matters most

> ### Paste the URL as plain text. Never use Sheets' link tool.

If you select text and use **Insert → Link** (or Ctrl+K), or the `=HYPERLINK()`
formula, Google Sheets shows a nice blue link — but the published CSV that this
site reads contains **only the display text. The URL is silently discarded.**

You would see a perfect-looking sheet and a site with no working links.

So: type or paste the bare URL into the cell, as its own field after a `|`.
It will look plain in the sheet. That is correct.

> **This is now the single largest gap in the atlas.** Measured 19 Aug 2026: **252 of 523**
> source entries carry a citation with no URL the site can see. On the site they render as
> plain grey text — correct behaviour, and indistinguishable from an interview that was
> never online, because the code has no way to tell the two apart.
>
> There is no fix on the site side. The published CSV is the only thing the atlas can
> read, and Google does not put link targets in it. The URL has to exist as text in a
> cell. §7 has the worklist.

---

## 2. The three fields

| # | Field | Required? | Example |
|---|---|---|---|
| 1 | **Citation** | Yes | `Décret n°000311/PR/MTAC (Gabon, 2011)` |
| 2 | **URL** | If you have one | `https://journal-officiel.ga/decret.pdf` |
| 3 | **Pinpoint** | If you have one | `Art. 6` |

Order doesn't matter — the parser finds the URL by its `http`, and the pinpoint by
its opening word (`Art.`, `Article`, `Section`, `§`, `Reg.`, `Rule`, `Para.`,
`Chapter`, `Schedule`, `Clause`, `Part`). Anything else is treated as the citation.

Leave a field out entirely if you don't have it — don't leave an empty `| |`.

---

## 3. What NOT to type

Two things are **derived automatically**. Typing them wastes your time and will
drift out of sync across hundreds of entries.

### Don't type "via scribd.com"
The site reads the host from the URL. If it's a third-party repository — Scribd,
archive.org, Dropbox, Google Drive, academia.edu, ResearchGate, Issuu — it
automatically appends an italic *via scribd.com* as a durability warning. If it's
an official source, it says nothing.

### Don't type the year separately
The year is read from the parentheses in your citation. Just write
`(Gabon, 2011)` or `(2024)` and it will be picked up.

---

## 4. Templates by source type

### Legislation — the common case

```
Décret n°000311/PR/MTAC (Gabon, 2011) | https://journal-officiel.ga/d.pdf | Art. 6
```

Lead with **instrument type + number + issuing country + year**. Always prefer the
official gazette or ministry site. Only fall back to Scribd or archive.org when
nothing official exists online — and when you do, the site flags it for you.

### News articles

```
Reuters, "Uganda considers boda boda licensing overhaul" (2024) | https://reuters.com/…
```

Outlet, then headline in double quotes, then year.

### NGO and institutional reports

```
FIA Foundation, "A Fare Price" (2024) | https://fiafoundation.org/…
```

Organisation, then report title in double quotes, then year. Same shape as news.

### Interviews and fieldwork — no URL

```
Interview with Paul King'ori, NTSA (Nairobi, 2024)
```

Just the citation field. The site renders it as plain text, not a broken link.

This is the *only* case where a citation should have no URL. If a document exists online
and the site shows it as plain text, the URL did not survive the export — see §1.

---

## 5. Multiple sources in one cell

Put each on **its own line** (Alt+Enter):

```
Traffic Act Cap. 403 (Kenya, 2012) | https://new.kenyalaw.org/… | s. 103
NTSA Regulations (Kenya, 2015) | https://new.kenyalaw.org/… | Reg. 8
```

Semicolons still work for existing entries, but new ones should use line breaks —
semicolons appear inside some legal citations and can split them in the wrong place.

---

## 6. Worked before-and-after

These are real entries from the current sheet.

| Now in the sheet | Should become |
|---|---|
| `https://new.kenyalaw.org/akn/ke/act/ln/2015/19/eng@2015-03-06` | `NTSA (Operation of Motorcycles) Regulations (Kenya, 2015) \| https://new.kenyalaw.org/akn/ke/act/ln/2015/19/eng@2015-03-06 \| Reg. 5` |
| `RURA 2019` | `RURA Regulations N°04/R/TRN-TRN/RURA/2019 (Rwanda, 2019) \| https://rura.rw/… \| Art. 13` |
| `2004/5 Law` | `Land Transport Act B.E. 2522 (Thailand, 2004) \| https://… \| s. 6/1` |
| `Indonesia-Reg.-No.-12-of-2019.pdf` | `Permenhub No. 12 of 2019 (Indonesia, 2019) \| https://peraturan.bpk.go.id/Details/104095 \| Art. 4` |
| `Annual budget` | `Finance Act (Kenya, 2024) \| https://… ` — or drop it if it can't be pinned down |

---

## 7. Where the work is

Counted 19 Aug 2026 from `data/atlas.json`, one row per source entry (an entry repeated
across several indicator cells is counted each time). **523 entries:**

| Status | Count | What it means |
|---|---|---|
| **Citation, NO link** | **252** | **Renders as plain grey text. Not clickable — the URL is not in the CSV** |
| **Bare URL, no citation** | **221** | **Renders as a hostname and is flagged "needs citation"** |
| Citation *and* link — the target format | 14 | The documented format in §2. Currently 3% of entries |
| Pinpoint only, or unparseable | 36 | e.g. a bare `Art. 6` with nothing to attach it to |
| Has a pinpoint | 44 | The rest could use `Art. X` |
| On a third-party host | 9 | Renders with a *via …* durability flag |
| Has a year | 0 | None currently parse — years aren't in parentheses yet |

Two separate jobs, and the first is now the larger one:

**Job 1 — the 252 missing links.** These are the ones that look finished in the sheet and
broken on the site. The good news is that 252 entries are only **109 distinct citations
across 41 countries**, because the same instrument is cited across many indicator rows —
so it is ~109 URL lookups, not 252. Worst concentrations by entries: **Brazil (23),
Venezuela (23), Rwanda (20), Angola (19), Sierra Leone (16), Thailand (16), Republic of the
Congo (15), India (14)**. Rwanda, Angola and India are the cheapest wins — 20, 19 and 14
entries fixed by 3, 3 and 2 lookups respectively.

**To find them:** `data/non_url_refs.csv` already lists every one, with country, topic and
the reference text. Fill a URL against each distinct reference and paste it into the sheet
as a `|` field.

**Job 2 — the 221 bare URLs.** These have a working link but no citation a regulator can
quote. They render as `new.kenyalaw.org` with an orange **needs citation** tag, which is
honest but not citable. **To find them:** open the **Data** page and look for that tag in
the Source column.

Fixing an entry from either pile means writing the full §2 format, so the two jobs converge
on the same 14-entry target shape.

---

## 8. Recovering the links that are already in the sheet

Job 1 in §7 is 252 entries where a URL *was* attached with Ctrl+K and the CSV export
threw it away. Those links still exist — just not in the CSV. The sheet's **HTML**
publish keeps its anchors, so they can be recovered without anyone re-typing a URL:

```
node scripts/extract-source-links.mjs
```

It fetches the HTML view of the Regulations tab, pulls the `<a href>` out of every
Source cell, unwraps Google's redirector, and writes `data/source-links.json`. The site
merges that file in at runtime: a citation with no URL in the CSV becomes a working link
if the sheet had one. Nothing is guessed — every URL was authored in the sheet against
the citation it is attached to.

Two things worth knowing:

- **It refuses to write a wrong link.** The HTML view is a rendering, not an API, so the
  script re-parses it back into CSV, runs it through the same parser the site uses, and
  aborts unless the result matches `data/atlas.json` country-for-country. A citation text
  that points at two different documents is reported and dropped rather than guessed at.
- **It does not replace §1.** Recovered links live in a generated file that has to be
  regenerated whenever the sheet changes. A URL pasted as plain text is in the CSV
  itself, needs no script, and is what every new entry should use.

If the machine running it can't reach `docs.google.com`, save the published page from a
browser and pass it in: `--html <saved-file>`.

---

## 9. Quick reference card

```
LEGISLATION   Instrument n°X (Country, Year) | URL | Art. N
NEWS          Outlet, "Headline" (Year) | URL
REPORT        Organisation, "Title" (Year) | URL
INTERVIEW     Interview with Name, Role (Place, Year)

SEPARATOR     |  between fields      Alt+Enter  between sources
NEVER         Ctrl+K links, =HYPERLINK(), "via scribd", separate year columns
ALWAYS        plain-text URLs, official source over mirror
```
