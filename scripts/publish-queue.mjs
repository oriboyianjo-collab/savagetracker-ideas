#!/usr/bin/env node
// The Gap publish queue: reads the "The Gap - publish queue" Google Sheet (public CSV export) and writes
// index.json + reviews/<id>.md. Only those two paths are ever touched, nothing is ever deleted, and a run that
// finds the repository already matching makes no change at all.
//
// The sheet id comes from a repository VARIABLE (not a secret): GAP_SHEET_ID, optionally GAP_SHEET_GID (default 0).
// Columns, all as text: id, type (new|status), entry_json, review_md. The last row per id wins.
// Exits 0 when everything was rejected (a bad row must not fail the schedule); exits 1 only on a real fault.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, applyRows, commitMessage } from './idea-rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX = path.join(ROOT, 'index.json');
const COMMIT_MSG = process.env.COMMIT_MSG_FILE || '/tmp/gap-commit-msg.txt';

function csvUrl() {
  if (process.env.GAP_CSV_URL) return process.env.GAP_CSV_URL;
  const id = (process.env.GAP_SHEET_ID || '').trim();
  if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) throw new Error('GAP_SHEET_ID repository variable is missing or not a sheet id');
  const gid = (process.env.GAP_SHEET_GID || '0').trim();
  return 'https://docs.google.com/spreadsheets/d/' + id + '/export?format=csv&gid=' + encodeURIComponent(gid);
}

async function main() {
  const url = csvUrl();
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error('sheet export HTTP ' + res.status);
  const csv = await res.text();
  const rows = parseCsv(csv);
  if (!rows.length) { console.log('publish-queue: the sheet has no rows'); return; }

  const index = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  if (!Array.isArray(index)) throw new Error('index.json is not an array');
  const files = {};
  for (const e of index) {
    const rel = e && e.files && typeof e.files.en === 'string' ? e.files.en : '';
    if (!/^reviews\/[A-Za-z0-9._-]{1,80}\.md$/.test(rel)) continue;
    const abs = path.join(ROOT, rel);
    if (fs.existsSync(abs)) files[rel] = fs.readFileSync(abs, 'utf8');
  }

  const out = applyRows({ index, files }, rows);
  for (const r of out.rejected) console.log('::warning::publish-queue: skipped ' + r.id + ': ' + r.reason);
  if (!out.changed.length) {
    console.log('publish-queue: nothing to do (' + out.noop.length + ' unchanged, ' + out.rejected.length + ' rejected)');
    return;
  }
  fs.writeFileSync(INDEX, JSON.stringify(out.index, null, 2) + '\n');
  fs.mkdirSync(path.join(ROOT, 'reviews'), { recursive: true });
  for (const id of out.changed) {
    const rel = 'reviews/' + id + '.md';
    if (!(rel in out.files)) continue;
    fs.writeFileSync(path.join(ROOT, rel), out.files[rel]);
  }
  const msg = commitMessage(out.changed, out.index);
  fs.writeFileSync(COMMIT_MSG, msg + '\n');
  console.log('publish-queue: wrote ' + out.changed.length + ' review(s): ' + out.changed.join(', '));
  console.log('publish-queue: commit subject ' + msg);
}

main().catch(e => { console.log('::warning::publish-queue: ' + e.message); process.exitCode = 1; });
