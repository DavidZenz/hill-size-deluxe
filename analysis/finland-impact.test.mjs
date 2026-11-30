import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { makeFinlandImpactProbe } from './replay.mjs';
import { compareReplay } from './takeoff-sweep-compare.mjs';

const replay = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
const { fields, traces, componentsAtContact } = JSON.parse(gunzipSync(readFileSync(
  new URL('./fixtures/finland-k105-impact-dos.json.gz', import.meta.url),
)));

for (const [fallType, contactTick, distance, penalty] of [
  [1, 557, 51.95, 500],
  [2, 667, 100.49, 400],
  [3, 444, 28, 361],
]) {
  test(`Finland fall type ${fallType} matches DOS from the gate through contact`, () => {
    const name = `impact-${fallType}`;
    const samples = traces[name].slice(0, contactTick - 1)
      .map(row => Object.fromEntries(fields.map((field, index) => [field, row[index]])));
    const result = compareReplay(name, makeFinlandImpactProbe(replay, fallType), samples, true);
    assert.equal(result.firstDifference, null);
    assert.equal(result.inputDifference, null);
    assert.equal(result.status, 'match');
    assert.equal(result.comparedTicks, contactTick - 1);
    assert.equal(result.dos.contact.tick, contactTick);
    assert.equal(result.dos.contact.distance, Math.fround(distance));
    assert.deepEqual(result.dosContactFlags, { fallType, impactPenalty: penalty });

    const { components, average } = componentsAtContact[name];
    assert.equal(average, Math.fround(components.reduce((a, b) => a + b, 0) / components.length));
    const triggered = components.flatMap((component, i) => component + average > 60 ? [i + 1] : []);
    assert.deepEqual(triggered, [fallType]);
  });
}
