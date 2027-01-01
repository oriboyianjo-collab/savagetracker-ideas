/* The Gap publish queue: the validator and the pure apply step.
   Run: node tests/idea-rules.test.mjs */
import assert from 'node:assert/strict';
import { parseCsv, lastRowPerId, validateRow, applyRows, commitMessage, textProblem } from '../scripts/idea-rules.mjs';

const MD = ['## Company', 'A brief paragraph about the business.', '', '## ⚠ Stress test', '- a case', '', '## Sources', 'A filing.'].join('\n');
const entry = (over = {}) => Object.assign({
  id: '2027-01-01-TST', ticker: 'TST', name: 'Test Co', exchange: 'TESTX', currency: 'USD',
  published_at: '2027-01-01T06:04:00+02:00', price_at_publication: 10, fair_value: 13.5,
  method: '10.0x TEST multiple', gap_pct: 35, confidence: 'medium-high', horizon: 'TEST horizon',
  status: 'active', status_note: '', status_date: '',
  key_numbers: [{ label: 'TEST metric', value: '$1.0B TEST' }],
  holdings_disclosure: 'unverified', files: { en: 'reviews/2027-01-01-TST.md' }
}, over);
const row = (over = {}) => Object.assign({ id: '2027-01-01-TST', type: 'new', entry_json: JSON.stringify(entry()), review_md: MD }, over);

// 1. a good row passes and carries exactly what the app needs
{
  const v = validateRow(row());
  assert.equal(v.ok, true, v.reason);
  assert.equal(v.type, 'new');
  assert.equal(v.entry.ticker, 'TST');
  assert.equal(v.md, MD);
  console.log('PASS a good row validates');
}

// 2. every reject reason
{
  const bad = (patch, why) => {
    const v = validateRow(row(patch));
    assert.equal(v.ok, false, why + ' must be rejected');
    return v.reason;
  };
  assert.match(bad({ id: '' }, 'no id'), /missing id/);
  assert.match(bad({ type: 'update' }, 'unknown type'), /type must be/);
  assert.match(bad({ entry_json: '{oops' }, 'broken JSON'), /not valid JSON/);
  assert.match(bad({ entry_json: JSON.stringify(entry({ confidence: 'certain' })) }, 'bad confidence'), /confidence/);
  assert.match(bad({ entry_json: JSON.stringify(entry({ holdings_disclosure: 'maybe' })) }, 'bad holdings'), /holdings_disclosure/);
  assert.match(bad({ entry_json: JSON.stringify(entry({ gap_pct: '35' })) }, 'string gap'), /gap_pct/);
  assert.match(bad({ entry_json: JSON.stringify(entry({ price_at_publication: 0 })) }, 'zero price'), /price_at_publication/);
  assert.match(bad({ entry_json: JSON.stringify(entry({ files: { en: 'reviews/other.md' } })) }, 'wrong file path'), /files\.en/);
  assert.match(bad({ entry_json: JSON.stringify(entry({ files: { en: 'reviews/2027-01-01-TST.md', he: 'x' } })) }, 'a second language'), /only carry "en"/);
  assert.match(bad({ entry_json: JSON.stringify(entry({ key_numbers: Array.from({ length: 7 }, () => ({ label: 'x', value: 'y' })) })) }, 'seven key numbers'), /more than 6/);
  assert.match(bad({ entry_json: JSON.stringify(entry({ id: '2027-01-01-OTHER', files: { en: 'reviews/2027-01-01-OTHER.md' } })) }, 'id mismatch'), /does not match entry id/);
  assert.match(bad({ review_md: '   ' }, 'empty review'), /review_md is empty/);
  assert.match(bad({ review_md: MD.replace('A filing.', 'A filing. מקורות.') }, 'Hebrew review'), /Hebrew letters/);
  assert.match(bad({ review_md: MD.replace('A filing.', 'A filing. We would buy this.') }, 'buy in the text'), /contains "buy"/);
  assert.match(bad({ review_md: MD.replace('A filing.', 'Our price target is higher.') }, 'price target'), /price target/);
  assert.match(bad({ entry_json: JSON.stringify(entry({ method: 'accumulate on weakness' })) }, 'action word in entry'), /accumulate/);
  assert.match(bad({ review_md: MD.replace('\n## Sources\nA filing.', '') }, 'no Sources section'), /no "## Sources"/);
  const statusRow = validateRow({ id: '2026-12-31-GONE', type: 'status', entry_json: JSON.stringify(entry({ id: '2026-12-31-GONE', status: 'invalidated', files: { en: 'reviews/2026-12-31-GONE.md' } })), review_md: '' });
  assert.equal(statusRow.ok, true, 'a status row needs no review text');
  console.log('PASS every reject reason fires');
}

// 2a. v521: not_disclosed validates, the three legacy values still validate
{
  for (const v of ['not_disclosed', 'held', 'not_held', 'unverified']) {
    const r = validateRow(row({ entry_json: JSON.stringify(entry({ holdings_disclosure: v })) }));
    assert.equal(r.ok, true, v + ' must validate: ' + r.reason);
    assert.equal(r.entry.holdings_disclosure, v);
  }
  console.log('PASS not_disclosed and the three legacy holdings values validate');
}

// 2a2. v523: the optional fields are accepted when well formed and rejected when not
{
  const ok = validateRow(row({ entry_json: JSON.stringify(entry({ fair_value: 120, fair_value_low: 110, fair_value_high: 130, thesis: 'One sentence.', catalyst: 'Q4 results', catalyst_date: '2027-02-05' })) }));
  assert.equal(ok.ok, true, ok.reason);
  assert.equal(ok.entry.fair_value_low, 110);
  assert.equal(ok.entry.catalyst_date, '2027-02-05');
  const bad = (patch, why, re) => { const v = validateRow(row({ entry_json: JSON.stringify(entry(patch)) })); assert.equal(v.ok, false, why); assert.match(v.reason, re); };
  bad({ fair_value_low: 110 }, 'low without high', /together/);
  bad({ fair_value_low: 130, fair_value_high: 110 }, 'reversed range', /below/);
  bad({ fair_value_low: '110', fair_value_high: 130 }, 'string range', /number above 0/);
  /* v523: fair_value is the midpoint the bar and the track record use, so it must sit inside the range */
  bad({ fair_value: 140, fair_value_low: 110, fair_value_high: 130 }, 'fair value above the range', /fair_value must lie inside the fair value range/);
  bad({ fair_value: 100, fair_value_low: 110, fair_value_high: 130 }, 'fair value below the range', /fair_value must lie inside the fair value range/);
  const edges = validateRow(row({ entry_json: JSON.stringify(entry({ fair_value: 130, fair_value_low: 110, fair_value_high: 130 })) }));
  assert.equal(edges.ok, true, 'the ends of the range are inside it: ' + edges.reason);
  const lowEdge = validateRow(row({ entry_json: JSON.stringify(entry({ fair_value: 110, fair_value_low: 110, fair_value_high: 130 })) }));
  assert.equal(lowEdge.ok, true, 'low end inclusive: ' + lowEdge.reason);
  const noRange = validateRow(row({ entry_json: JSON.stringify(entry({ fair_value: 500 })) }));
  assert.equal(noRange.ok, true, 'without a range there is nothing to check: ' + noRange.reason);
  bad({ thesis: 'x'.repeat(241) }, 'long thesis', /240/);
  bad({ catalyst: 'x'.repeat(121) }, 'long catalyst', /120/);
  bad({ catalyst_date: 'sometime' }, 'bad date', /ISO date/);
  console.log('PASS the optional fields validate');
}

// 2b. position phrases are rejected, ordinary prose around the same words is not
{
  const okText = ['as long as the margin holds', 'short interest is elevated', 'a short-term move', 'longer-term holders'];
  for (const t of okText) {
    assert.equal(textProblem(t, 'md'), null, JSON.stringify(t) + ' must pass');
    assert.equal(validateRow(row({ review_md: MD.replace('A filing.', 'A filing. ' + t) })).ok, true, JSON.stringify(t) + ' must pass as a review');
  }
  const phrases = ['we go long here', 'going long at this price', 'go short', 'going short', 'a long position', 'a short position',
    'take a long', 'take a short', 'short sell', 'short-sell', 'short selling', 'sell short', 'selling short'];
  for (const t of phrases) {
    const r = textProblem(t, 'md');
    assert.ok(r && /contains/.test(r), JSON.stringify(t) + ' must be rejected, got ' + r);
    assert.equal(validateRow(row({ review_md: MD.replace('A filing.', 'A filing. ' + t) })).ok, false, JSON.stringify(t) + ' must fail validation');
  }
  assert.match(textProblem('Short-Selling is discussed', 'md'), /short/i, 'hyphen and capitals are caught');
  assert.match(textProblem('LONG POSITION', 'md'), /long position/i, 'capitals are caught');
  console.log('PASS position phrases rejected, plain "long"/"short" prose allowed');
}

// 3. applying a new row writes the review and inserts the entry; a rerun changes nothing
{
  const current = { index: [], files: {} };
  const first = applyRows(current, [row()]);
  assert.deepEqual(first.changed, ['2027-01-01-TST']);
  assert.deepEqual(first.rejected, []);
  assert.equal(first.index.length, 1);
  assert.equal(first.files['reviews/2027-01-01-TST.md'], MD);
  const again = applyRows({ index: first.index, files: first.files }, [row()]);
  assert.deepEqual(again.changed, [], 'a second identical run writes nothing');
  assert.deepEqual(again.noop, ['2027-01-01-TST']);
  assert.equal(again.index.length, 1, 'no duplicate entry');
  console.log('PASS a new row is written once, an identical rerun is a no-op');
}

// 4. a status row changes only status, status_note and status_date
{
  const start = { index: [entry()], files: { 'reviews/2027-01-01-TST.md': MD } };
  const changedEntry = entry({ status: 'invalidated', status_note: 'TEST invalidation', status_date: '2027-02-01', gap_pct: 99 });
  const out = applyRows(start, [{ id: '2027-01-01-TST', type: 'status', entry_json: JSON.stringify(changedEntry), review_md: '' }]);
  assert.deepEqual(out.changed, ['2027-01-01-TST']);
  const e = out.index[0];
  assert.equal(e.status, 'invalidated');
  assert.equal(e.status_note, 'TEST invalidation');
  assert.equal(e.status_date, '2027-02-01');
  assert.equal(e.gap_pct, 35, 'a status row never rewrites the numbers');
  assert.equal(out.files['reviews/2027-01-01-TST.md'], MD, 'a status row never rewrites the text');
  const unknown = applyRows(start, [{ id: '2026-12-31-GONE', type: 'status', entry_json: JSON.stringify(entry({ id: '2026-12-31-GONE', files: { en: 'reviews/2026-12-31-GONE.md' } })), review_md: '' }]);
  assert.match(unknown.rejected[0].reason, /not in index.json/);
  console.log('PASS a status row touches only the three status fields');
}

// 5. the last row per id wins, and nothing is ever deleted
{
  const rows = [row({ review_md: MD.replace('A short paragraph', 'An older paragraph') }), row()];
  assert.equal(lastRowPerId(rows).get('2027-01-01-TST').review_md, MD, 'the last row is the one applied');
  const out = applyRows({ index: [entry({ id: '2026-12-31-KEEP', files: { en: 'reviews/2026-12-31-KEEP.md' } })], files: {} }, [row()]);
  assert.equal(out.index.length, 2, 'an existing entry that is not in the queue stays');
  assert.equal(out.files['reviews/2026-12-31-KEEP.md'], undefined, 'no file is invented for it');
  console.log('PASS last row wins, nothing is deleted');
}

// 6. CSV: quoted commas, quoted newlines and a trailing empty line
{
  const csv = 'id,type,entry_json,review_md\n' +
    '2027-01-01-TST,new,"{""a"":1,""b"":""x,y""}","line one\nline two"\n' +
    '\n';
  const rows = parseCsv(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, '2027-01-01-TST');
  assert.equal(rows[0].entry_json, '{"a":1,"b":"x,y"}');
  assert.equal(rows[0].review_md, 'line one\nline two');
  assert.deepEqual(parseCsv(''), []);
  console.log('PASS CSV parsing keeps quoted commas and newlines');
}

// 7. the commit subject lists every id in the run
{
  const out = applyRows({ index: [], files: {} }, [row()]);
  assert.equal(commitMessage(out.changed, out.index), 'idea: TST 2027-01-01');
  assert.match(commitMessage([], out.index), /^idea: $/);
  console.log('PASS the commit subject carries the ticker and the publication date');
}

console.log('\nAll publish-queue rule checks passed.');
