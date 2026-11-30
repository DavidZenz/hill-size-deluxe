import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { compareRecordedJudging } from './recorded-judging.mjs';

const fixture = new URL('./fixtures/cross-hill-judging-dos.json.gz', import.meta.url);
const { fields, contactFields, cases } = JSON.parse(gunzipSync(readFileSync(fixture)));
const toRow = (columns, values) => Object.fromEntries(columns.map((name, index) => [name, values[index]]));

assert.equal(cases.length, 6);
for (const hill of [135, 170, 220]) {
  for (const landing of ['clean', 'fall']) {
    test(`K${hill} ${landing} judges match the DOS scoring trace`, () => {
      const trace = cases.find(item => item.hill === hill && item.landing === landing);
      const rows = trace.frames.map(frame => toRow(fields, frame));
      const contact = rows.at(-1);
      Object.assign(contact, toRow(contactFields, trace.contact));
      assert.equal(contact.hill_k, hill);
      assert.equal(contact.p4cb4, landing === 'clean' ? 0 : 4);
      assert.equal(rows.length, contact.tick - 1);
      const comparison = compareRecordedJudging(rows);
      assert.equal(comparison.tick, contact.tick);
      assert.deepEqual(comparison.differences, []);
    });
  }
}
