// The Gap publish queue - validation rules and the pure apply step.
// No I/O here: the runner (publish-queue.mjs) fetches the sheet and writes the files, so every rule below
// can be tested on its own.
//
// The schema check mirrors cleanEntry() in the app's the-gap.js on purpose: a row that the app would skip
// must never reach the repository. If the app's schema changes, this file changes with it.

export const CONFIDENCE = ['low', 'medium', 'medium-high', 'high'];
export const STATUS = ['active', 'invalidated', 'closed'];
/* v521: new reviews carry not_disclosed; the app then shows one identical generic sentence.
   held / not_held / unverified stay accepted so the existing archive keeps validating. */
export const HOLDINGS = ['held', 'not_held', 'unverified', 'not_disclosed'];
export const MAX_KEY_NUMBERS = 6;

const HEBREW = /[\u0590-\u05FF]/;
// Whole words only, case-insensitive. The sheet may not carry advice or a position.
const ACTION_WORDS = [
  /\bbuy\b/i, /\bsell\b/i, /\baccumulate\b/i,
  /\bentry\s+price\b/i, /\bprice\s+target\b/i
];
// Position phrases only. A bare "long" or "short" is ordinary prose ("as long as", "short interest",
// "short-term"), so only the phrase rules are rejected. Words inside a phrase may be joined by a
// space or a hyphen, so "short-sell" and "short sell" are both caught.
const POSITION_PHRASES = [
  'go long', 'going long', 'go short', 'going short',
  'long position', 'short position',
  'take a long', 'take a short',
  'short sell', 'short-sell', 'short selling', 'sell short', 'selling short'
].map(p => new RegExp('\\b' + p.split(' ').map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s-]+') + '\\b', 'i'));
const str = v => (v == null ? '' : String(v)).trim();
const isNum = v => typeof v === 'number' && isFinite(v);

/* ---------------------------------------------------------------- CSV (RFC 4180) */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  const src = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"') { quoted = true; continue; }
    if (c === ',') { row.push(field); field = ''; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const clean = rows.filter(r => r.some(v => str(v) !== ''));
  if (!clean.length) return [];
  const head = clean[0].map(h => str(h).toLowerCase());
  return clean.slice(1).map(r => {
    const o = {};
    head.forEach((h, i) => { if (h) o[h] = r[i] == null ? '' : r[i]; });
    return o;
  });
}

/* the last row per id wins: the sheet is an append-only queue */
export function lastRowPerId(rows) {
  const out = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const id = str(r && r.id);
    if (id) out.set(id, r);
  }
  return out;
}

/* ---------------------------------------------------------------- text rules */
export function textProblem(text, where) {
  const s = String(text == null ? '' : text);
  if (HEBREW.test(s)) return where + ' contains Hebrew letters';
  for (const re of ACTION_WORDS.concat(POSITION_PHRASES)) { const m = re.exec(s); if (m) return where + ' contains "' + m[0] + '"'; }
  return null;
}

/* ---------------------------------------------------------------- schema (mirror of the-gap.js cleanEntry) */
export function cleanEntry(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { error: 'entry_json is not an object' };
  const id = str(o.id);
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(id)) return { error: 'id is missing or malformed' };
  if (!/^[A-Z0-9.\-]{1,12}$/.test(str(o.ticker).toUpperCase())) return { error: 'ticker is missing or malformed' };
  if (!str(o.name)) return { error: 'name is missing' };
  if (!str(o.currency)) return { error: 'currency is missing' };
  if (!(isNum(o.price_at_publication) && o.price_at_publication > 0)) return { error: 'price_at_publication must be a number above 0' };
  if (!(isNum(o.fair_value) && o.fair_value > 0)) return { error: 'fair_value must be a number above 0' };
  if (!isNum(o.gap_pct)) return { error: 'gap_pct must be a number' };
  if (!str(o.method)) return { error: 'method is missing' };
  if (!CONFIDENCE.includes(str(o.confidence))) return { error: 'confidence must be one of ' + CONFIDENCE.join('/') };
  if (!STATUS.includes(str(o.status))) return { error: 'status must be one of ' + STATUS.join('/') };
  if (!HOLDINGS.includes(str(o.holdings_disclosure))) return { error: 'holdings_disclosure must be one of ' + HOLDINGS.join('/') };
  if (!isFinite(Date.parse(str(o.published_at)))) return { error: 'published_at must be an ISO date' };
  /* v523: optional fields. All of them are optional; when present they must be well formed, because the app
     prints them verbatim. Nothing here is required yet. */
  const hasLow = o.fair_value_low != null && str(o.fair_value_low) !== '';
  const hasHigh = o.fair_value_high != null && str(o.fair_value_high) !== '';
  if (hasLow !== hasHigh) return { error: 'fair_value_low and fair_value_high must come together' };
  if (hasLow) {
    if (!(isNum(o.fair_value_low) && o.fair_value_low > 0)) return { error: 'fair_value_low must be a number above 0' };
    if (!(isNum(o.fair_value_high) && o.fair_value_high > 0)) return { error: 'fair_value_high must be a number above 0' };
    if (!(o.fair_value_low < o.fair_value_high)) return { error: 'fair_value_low must be below fair_value_high' };
    /* the midpoint the bar and the track record use must sit inside the range the card prints */
    if (!(o.fair_value >= o.fair_value_low && o.fair_value <= o.fair_value_high)) return { error: 'fair_value must lie inside the fair value range' };
  }
  if (o.thesis != null && str(o.thesis) !== '' && str(o.thesis).length > 240) return { error: 'thesis must be 240 characters or fewer' };
  if (o.catalyst != null && str(o.catalyst) !== '' && str(o.catalyst).length > 120) return { error: 'catalyst must be 120 characters or fewer' };
  if (o.catalyst_date != null && str(o.catalyst_date) !== '' && !isFinite(Date.parse(str(o.catalyst_date)))) return { error: 'catalyst_date must be an ISO date' };
  const files = o.files && typeof o.files === 'object' ? o.files : {};
  if (str(files.en) !== 'reviews/' + id + '.md') return { error: 'files.en must be reviews/' + id + '.md' };
  if (Object.keys(files).some(k => k !== 'en')) return { error: 'files may only carry "en"' };
  const kn = o.key_numbers == null ? [] : o.key_numbers;
  if (!Array.isArray(kn)) return { error: 'key_numbers must be an array' };
  if (kn.length > MAX_KEY_NUMBERS) return { error: 'key_numbers has more than ' + MAX_KEY_NUMBERS + ' items' };
  for (const k of kn) {
    if (!k || typeof k !== 'object' || !str(k.label) || !str(k.value)) return { error: 'every key_numbers item needs label and value' };
  }
  return { entry: o };
}

/* ---------------------------------------------------------------- one queue row */
export function validateRow(row) {
  const id = str(row && row.id);
  const type = str(row && row.type).toLowerCase();
  if (!id) return { ok: false, id: '', reason: 'missing id' };
  if (type !== 'new' && type !== 'status') return { ok: false, id, reason: 'type must be "new" or "status"' };
  let entry;
  try { entry = JSON.parse(str(row.entry_json)); } catch (e) { return { ok: false, id, reason: 'entry_json is not valid JSON' }; }
  const clean = cleanEntry(entry);
  if (clean.error) return { ok: false, id, reason: 'entry_json fails the schema: ' + clean.error };
  if (str(entry.id) !== id) return { ok: false, id, reason: 'row id does not match entry id (' + str(entry.id) + ')' };
  if (str(entry.files.en) !== 'reviews/' + id + '.md') return { ok: false, id, reason: 'files.en must be reviews/' + id + '.md' };
  const entryProblem = textProblem(str(row.entry_json), 'entry_json');
  if (entryProblem) return { ok: false, id, reason: entryProblem };
  const md = String(row.review_md == null ? '' : row.review_md);
  if (type === 'new') {
    if (!md.trim()) return { ok: false, id, reason: 'review_md is empty for a new review' };
    if (!/^##\s+Sources\b/m.test(md)) return { ok: false, id, reason: 'review_md has no "## Sources" section' };
  }
  if (md.trim()) {
    const mdProblem = textProblem(md, 'review_md');
    if (mdProblem) return { ok: false, id, reason: mdProblem };
  }
  return { ok: true, id, type, entry, md };
}

/* ---------------------------------------------------------------- apply to the repo (pure) */
/* current: { index: [...], files: { 'reviews/x.md': 'text' } } -> { index, files, changed, rejected, noop }
   Never deletes: an entry absent from the queue stays, a file absent from the queue stays. */
export function applyRows(current, rows) {
  const index = Array.isArray(current && current.index) ? JSON.parse(JSON.stringify(current.index)) : [];
  const files = Object.assign({}, (current && current.files) || {});
  // resolved per row, never precomputed: inserting one entry shifts every later position
  const posOf = id => index.findIndex(e => str(e && e.id) === id);
  const changed = [], rejected = [], noop = [];
  for (const [id, row] of lastRowPerId(rows)) {
    const v = validateRow(row);
    if (!v.ok) { rejected.push({ id: v.id || id, reason: v.reason }); continue; }
    const at = posOf(id);
    if (v.type === 'status') {
      if (at < 0) { rejected.push({ id, reason: 'status row for an id that is not in index.json' }); continue; }
      const next = Object.assign({}, index[at], {
        status: str(v.entry.status),
        status_note: str(v.entry.status_note),
        status_date: str(v.entry.status_date)
      });
      if (JSON.stringify(next) === JSON.stringify(index[at])) { noop.push(id); continue; }
      index[at] = next; changed.push(id); continue;
    }
    const before = at < 0 ? null : index[at];
    const sameEntry = before && JSON.stringify(before) === JSON.stringify(v.entry);
    const sameFile = (files['reviews/' + id + '.md'] || '') === v.md;
    if (sameEntry && sameFile) { noop.push(id); continue; }
    if (at < 0) index.unshift(v.entry); else index[at] = v.entry;
    files['reviews/' + id + '.md'] = v.md;
    changed.push(id);
  }
  return { index, files, changed, rejected, noop };
}

/* the commit subject: one line, every id in the run */
export function commitMessage(changed, index) {
  const byId = new Map((index || []).map(e => [str(e && e.id), e]));
  const parts = changed.map(id => {
    const e = byId.get(id) || {};
    const ticker = str(e.ticker).toUpperCase() || '?';
    const date = str(e.published_at).slice(0, 10) || '?';
    return ticker + ' ' + date;
  });
  return 'idea: ' + parts.join(', ');
}
