import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createWorldCup } from '../web/cup.mjs';
import { distancePoints, jumpPoints, roundJudgeMark } from './jump-judging.mjs';

const fixture = new URL('./fixtures/dos-judging-boundaries.json', import.meta.url);
const { kPoint, cases } = JSON.parse(readFileSync(fixture, 'utf8'));
const bits = value => new Uint32Array(Float32Array.of(value).buffer)[0];
const countedMarks = ({ observed }) => observed.marks.filter((_, index) => observed.counted[index]);

test('adjacent binary32 judge marks agree with DOS on both sides of half-point boundaries', () => {
  const below = cases['half-below'];
  const above = cases['half-above'];
  assert.deepEqual(below.observed.marks, [0, 0.5, 9.5, 10, 19.5]);
  assert.deepEqual(above.observed.marks, [0.5, 1, 10, 10.5, 20]);
  for (const [index, value] of below.input.rawMarks.entries()) {
    assert.equal(bits(above.input.rawMarks[index]) - bits(value), 1);
  }
  for (const { input, observed } of [below, above]) {
    assert.deepEqual(input.rawMarks.map(roundJudgeMark), observed.marks);
    assert.deepEqual(observed.counted, [0, 1, 1, 1, 0]);
    assert.deepEqual([observed.lowJudge, observed.highJudge], [1, 5]);
  }
});

test('final score truncation matches the DOS sign bit around zero', () => {
  assert.equal(Object.keys(cases).length, 7);
  for (const [name, captured] of Object.entries(cases)) {
    const { input, observed } = captured;
    const marks = countedMarks(captured);
    const base = distancePoints(kPoint, input.scoringDistance, input.previousTotal);
    const subtotal = marks.reduce((total, mark) => Math.fround(total + mark), base);
    assert.equal(subtotal, observed.rawTotal, name);
    const points = jumpPoints(kPoint, input.scoringDistance, marks, input.previousTotal);
    assert.equal(bits(points), observed.scoreBits, name);
    assert.equal(points, observed.score, name);
  }
  assert.equal(cases['negative-near-zero'].observed.rawTotal, -0.0000019073486328125);
  assert.equal(cases['negative-near-zero'].observed.scoreBits, 0);
  assert.equal(cases['negative-tenth'].observed.score, Math.fround(-0.1));
  assert.equal(cases['positive-tenth'].observed.score, Math.fround(0.1));
});

test('a World Cup subtotal just below zero displays and stores zero', () => {
  const cup = createWorldCup(['Jumper'], ['raven-ridge']);
  const jump = captured => ({ distance: captured.input.scoringDistance, scoringDistance: captured.input.scoringDistance,
    countedMarks: countedMarks(captured) });
  const first = cases['world-first-round'];
  cup.recordJump(jump(first));
  assert.equal(cup.eventResults[0].score, first.observed.score);

  const second = cases['world-second-round'];
  assert.equal(cup.eventResults[0].score, second.input.previousTotal);
  assert.ok(second.observed.rawTotal < 0 && second.observed.rawTotal > -0.1);
  const { score } = cup.previewJump(jump(second));
  assert.equal(bits(score), second.observed.scoreBits);
  assert.equal(new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(score), '0');
  cup.recordJump(jump(second));
  assert.equal(cup.lastEvent.results[0].score, 0);
});
