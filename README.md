# The Gap — content repository

The Gap is the valuation-gap review section of the Savage Tracker app. **All of its content lives in this
repository.** The app writes nothing here and computes nothing beyond the live marker on the gap bar and the
change since publication, so everything a reader sees comes from `index.json` and the review files below.

The app reads two things from this repo over HTTPS (GitHub Pages, `main` branch):

- `index.json` — one object per review, the numbers and metadata
- `reviews/<id>.md` — the review text, in English

---

## 1. Files

```
index.json                     every review, as an array (see §2)
reviews/<id>.md                the review text (Markdown, see §3)
README.md                      this file
```

`<id>` is the review's `id` from `index.json`, character for character. A review whose `files` point at a
missing file still appears in the list; only its text is missing.

**Content is English only.** The app shows this text in every app language; the interface around it is
translated by the app, the review itself is not.

**No holdings data.** This repository is public. Never put portfolio positions, quantities, cost basis,
account numbers, balances or any other personal position data in it — not in `index.json`, not in the review
text, not in commit messages. The only holdings-related value allowed is the per-review
`holdings_disclosure` field (§2), which is one of four fixed words. Every new review uses
`not_disclosed`: the app then shows one identical generic sentence, and no per-stock wording.

---

## 2. `index.json`

A JSON **array**, one object per review. Newest first is the convention; the app sorts by `published_at`
anyway, so order is not load-bearing.

### Required fields

| Field | Type | Rules |
| --- | --- | --- |
| `id` | string | Unique. Letters, digits, `.`, `_`, `-` only, up to 64 characters. Convention: `YYYY-MM-DD-TICKER`, e.g. `2027-01-01-NOW`. The review's file names are built from it. |
| `ticker` | string | Exchange symbol, uppercase, `A-Z 0-9 . -`, up to 12 characters (e.g. `NOW`, `BRK.B`, `SPZ-V`). |
| `name` | string | Company name as it should be displayed, e.g. `ServiceNow`. |
| `currency` | string | ISO code of the price and fair value, e.g. `USD`. |
| `published_at` | string | ISO 8601 with an offset, e.g. `2027-01-01T06:04:00+02:00`. If the exact time is unknown, use `T00:00:00+02:00` — the app shows the date only, but sorting uses this value. |
| `price_at_publication` | number | The price the review was written at, greater than 0. Plain number, no currency symbol, no thousands separator. |
| `fair_value` | number | The review's fair value per share, greater than 0. Same formatting. |
| `method` | string | The valuation basis in a few words, e.g. `29.0x adj. EV / 2027E FCF after SBC`. Shown under the gap bar and in the list card footer. |
| `gap_pct` | number | The gap in percent, as published: `(fair_value - price_at_publication) / price_at_publication * 100`, one decimal, negative when fair value is below the price. **The app displays this number and never recomputes it.** |
| `confidence` | string | Exactly one of `low`, `medium`, `medium-high`, `high`. Drawn as four dots plus a label. |
| `status` | string | Exactly one of `active`, `invalidated`, `closed`. Drawn as a badge. |
| `holdings_disclosure` | string | Exactly one of `held`, `not_held`, `unverified`, `not_disclosed`. New reviews use `not_disclosed`, and the app then shows the one generic disclosure sentence (§4) instead of any per-stock word. The other three are legacy values kept so old entries still validate. |
| `files` | object | `{ "en": "reviews/<id>.md" }`. The path must match `reviews/<name>.md` exactly; absolute URLs and `../` are rejected. |

### Optional fields

`fair_value_low` and `fair_value_high` (numbers, together, `low < high`, and `fair_value` must lie between them:
`low <= fair_value <= high`) show the fair value as a range on the
card and in the review header; the bar and the track record keep `fair_value` as the midpoint, and the gap is
shown with its two ends. `thesis` (one sentence, up to 240 characters) is shown under the company name.
`catalyst` (up to 120 characters) with `catalyst_date` (an ISO date) adds one line: "Catalyst: <text> · <date>".
All of them are optional; a review without them renders exactly as before. Reviews may also contain standard
markdown tables in their sections (`| a | b |` with a `|---|` separator row): the app renders them as a compact
table that scrolls sideways, and the PDF prints the same rows.

| Field | Type | Rules |
| --- | --- | --- |
| `exchange` | string | e.g. `NYSE`, `NASDAQ`. Shown next to the ticker on the review screen. Empty string if unknown. |
| `horizon` | string | Short free text, e.g. `6–12 months`. Shown as a chip on the review screen. Empty string if not stated. |
| `status_note` | string | One sentence explaining a change of status, e.g. `FY2027 guidance came in below the invalidation level`. Empty string when not applicable. |
| `status_date` | string | `YYYY-MM-DD` of the status change. Empty string when not applicable. |
| `key_numbers` | array | 1–6 objects: `{ "label": "...", "value": "..." }`. Shown exactly as written, in the order given, under the heading "Key numbers at publication". An empty array is allowed — the grid is then not shown at all. Never more than 6; extra items are dropped. |

### `key_numbers` rules

- `value` is a **string**, shown verbatim: write the unit in it (`$76.1B`, `9.3x`, `8.3%`, `$2.9B net cash`).
  Never a bare number, because the app does not know what the unit should be.
- `label` is the measure's name in English, short enough for a narrow cell (`Market cap`, `FCF yield`).
- Choose the 1–6 measures that matter for this company. There is no fixed list — a bank, a software company
  and a miner can carry different ones.
- Keep values as of the publication date; the heading says so.

### Validation

The app validates every entry and **skips invalid ones**, logging the reason to the console
(`The Gap: skipped index entry <index> <id> <field>`). An entry is skipped when:

- it is not an object, or `id` / `ticker` are missing or malformed
- `price_at_publication` or `fair_value` is missing, not a number, or not greater than 0
- `gap_pct` is missing or not a number
- `confidence`, `status` or `holdings_disclosure` is not one of the allowed values
- `published_at` does not parse as a date
- `files` has no usable path, or a path escapes `reviews/`

A malformed file (not a JSON array) makes the screen show a load error instead of a list. So: keep the file
valid JSON, keep the enum values exact, and never leave a half-written object behind.

---

## 3. Review files (`reviews/<id>.md`)

Plain Markdown. The app renders a deliberately small subset of it.

### Structure

- **Every `## ` heading starts one collapsible section.** Sections appear in the order written. The first one
  starts open, the rest start collapsed.
- Section names are free and there is no fixed list. The sections used so far are: Company, Anomaly &
  catalyst, What the filings show, Valuation math, Stress test, Thesis invalidation, Sources.
- **A heading that starts with `⚠` is drawn with the amber accent** — use it for the stress test, the risks
  and the thesis invalidation, the parts a reader must not skim past. Example: `## ⚠ Stress test`.
- Text before the first `## ` heading is shown as an untitled intro paragraph above the sections. Prefer
  starting straight with a heading.
- `# ` (one level) has no special meaning — do not use it.

### What the renderer supports

| Written | Shown as |
| --- | --- |
| blank line | paragraph break |
| `- item` or `* item` | bullet list |
| `> text` | indented quote |
| `[label](https://…)` | a link (https only) |
| a bare `https://…` | a link (https only) |

Everything else is shown as literal text. **HTML is escaped and never executed** — `<b>`, `<br>`, `<img>`,
`<script>`, inline styles and entities are displayed as characters, not rendered. Use blank lines for
spacing; there is no way to force a line break inside a paragraph.

### Language

- English only. One file per review.
- An empty file (0 bytes) counts as missing: the review screen then shows "The review text has not been added
  yet". The list card and all numbers still work, so a review can be published before its text lands, but do
  not leave it that way.

### Content rules

- Write the review, not a summary of the review: the sections carry the argument, the numbers and the
  sources.
- Every figure in the text must match `index.json` (`price_at_publication`, `fair_value`, `gap_pct`) — the app
  shows those three from the index next to the text, so a mismatch is visible on one screen.
- State the sources in the Sources section with enough detail to find them again (filing type and date,
  release, call, or page).
- No buy/sell/hold instruction, no target-price language ("will reach", "guaranteed"), no performance claims.
  A valuation gap and what would invalidate it is the whole point.
- Do not mention the reader's portfolio, positions or the fact that anyone holds anything beyond the
  `holdings_disclosure` value in `index.json`, which is `not_disclosed` on every new review.

---

## 4. What the app does with this data

- **Shows, never recomputes.** `gap_pct`, `fair_value`, `price_at_publication`, `key_numbers` and every label
  are displayed exactly as written here. Only two things are computed, both from the app's own price feed:
  the live-price marker's position on the gap bar (how much of the gap has closed, clamped to 0–100%) and
  the change since publication.
- **English text in every app language**, as described above.
- **No alerts, no buy/sell actions, no portfolio link.** This section is reading only.
- **Footer** under the list and the track record: "Auto-generated by Savage Tracker · prices delayed ·
  research, not investment advice".
- **One generic holdings disclosure, identical on every review** (v521). For `not_disclosed` the review
  screen footer and the PDF each show this sentence once, and nothing else:

  > Auto-generated research, for information only. The author and the publisher may hold positions in
  > securities discussed and may trade them at any time. This is not investment advice and not a
  > recommendation regarding any security.

  This is the only generic disclosure sentence allowed. It is not written into the review text; it comes
  from the app. List cards no longer carry any per-card holdings line. Legacy `held` / `not_held` /
  `unverified` entries keep their old short wording.
- The list can be filtered (all / active / invalidated) and sorted (newest / largest gap) in the app; the
  track record lists every review, including invalidated ones, with the change since publication.

---

## 5. Adding a review — checklist

1. Pick the `id`: `YYYY-MM-DD-TICKER`.
2. Add the object to `index.json` at the top of the array. All required fields; `gap_pct` computed from the two
   prices and rounded to one decimal.
3. Create `reviews/<id>.md` with `## ` sections, `⚠` on the stress test and the invalidation section.
4. Check the JSON parses and every enum value is spelled exactly as in §2.
5. When a review's status changes, update `status`, `status_note` and `status_date` in `index.json` — never
   delete the review. The track record depends on the invalidated ones staying visible.
6. Commit to `main`. GitHub Pages publishes within a minute; the app picks the new file up on the next open of
   the section (it does not cache the index for more than five minutes).

---

## 6. Publish queue (the Google Sheet)

`.github/workflows/publish-queue.yml` runs every 15 minutes and turns the "The Gap - publish queue" sheet into
`index.json` and `reviews/<id>.md`. Nothing is ever written by hand for a queued review, and nothing else in the
repository is touched.

Sheet columns, all text:

| Column | Meaning |
| --- | --- |
| `id` | The review id, `YYYY-MM-DD-TICKER`. The last row for an id wins. |
| `type` | `new` writes the review file and adds or replaces the entry; `status` changes only `status`, `status_note`, `status_date` of an entry that already exists. |
| `entry_json` | The whole index object for the review, exactly as in §2. |
| `review_md` | The review text (§3). Empty for a `status` row. |

A row is rejected (logged in the run, skipped) when: `entry_json` does not parse or fails the §2 schema; the row
`id` is not the entry `id`; `files.en` is not `reviews/<id>.md`; a `new` row has no `review_md`; the review has no
`## Sources` section; or the text carries Hebrew letters or any of the words buy, sell, accumulate, entry price,
price target (whole words, case-insensitive); or the text carries a position phrase: go long, going long, go short,
going short, long position, short position, take a long, take a short, short sell, short-sell, short selling,
sell short, selling short (whole words, case-insensitive, space or hyphen inside a phrase). A bare "long" or
"short" is allowed as ordinary prose ("as long as", "short interest", "short-term"); the phrases above are not.
Write the English review with those words and phrases avoided.

A run that finds the repository already matching makes no commit. The commit subject is `idea: <TICKER> <date>`.
