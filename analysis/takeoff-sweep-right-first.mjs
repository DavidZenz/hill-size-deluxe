import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { comparePracticeRollout, practiceSamples, rolloutFields } from './finland-live-compare.mjs';
import { decodeReplay, makeRightFirstTakeoffProbe } from './replay.mjs';
import { compareReplay } from './takeoff-sweep-compare.mjs';
import { rolloutDigest, simulateReplayRollout } from './takeoff-sweep-rollout.mjs';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { output: { type: 'string' } } });
if (!positionals.length) {
  throw new Error('Usage: node analysis/takeoff-sweep-right-first.mjs <capture-dir> [repeat-dir...] [--output new.json.gz]');
}
const directories = [...new Set(positionals.map(path => realpathSync(path)))];
const original = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
const traces = {};
const missing = {};
let approachColumns, rolloutColumns;

for (let leadTick = 322; leadTick <= 353; leadTick++) {
  const name = leadTick + '-right';
  const bytes = Buffer.from(makeRightFirstTakeoffProbe(original, leadTick));
  const byTick = new Map();
  let stop;
  let captures = 0;
  for (const directory of directories) {
    const base = join(directory, name);
    if (!existsSync(base + '.csv')) continue;
    if (!readFileSync(base + '.rpl').equals(bytes)) throw new Error(`${base}: replay input differs`);
    const observations = practiceSamples(base + '.csv', true);
    const endpoint = observations.at(-1).tick;
    if (stop !== undefined && stop !== endpoint) throw new Error(`${name}: DOS stop ticks disagree`);
    stop = endpoint;
    captures++;
    for (const row of observations) {
      const prior = byTick.get(row.tick);
      if (prior && Object.keys(row).some(field => row[field] !== prior[field])) {
        throw new Error(`${name}, tick ${row.tick}: independent DOS samples disagree`);
      }
      byTick.set(row.tick, row);
    }
  }
  if (!captures) {
    missing[name] = 'no capture';
    continue;
  }
  const gaps = [];
  for (let tick = 2; tick <= stop; tick++) {
    if (!byTick.has(tick)) gaps.push(tick);
  }
  if (gaps.length) {
    missing[name] = gaps;
    continue;
  }
  const rows = [...byTick.values()].sort((a, b) => a.tick - b.tick);
  const recorded = [];
  const approach = compareReplay(name, bytes, rows, true, [], recorded);
  if (approach.status !== 'match') {
    throw new Error(`${name}: ${JSON.stringify(approach.inputDifference ?? approach.firstDifference ?? approach)}`);
  }
  const comparison = comparePracticeRollout(name, rows);
  if (comparison.status !== 'match') {
    throw new Error(`${name}: ${JSON.stringify(comparison.firstDifference ?? comparison)}`);
  }
  const contact = comparison.dos.contact.tick;
  const { inputAt } = decodeReplay(bytes);
  for (const row of rows) {
    const { left, right, motionY } = inputAt(row.tick);
    // Replay Studio shortens the motion window to first contact (EXE 0x1d7c5).
    const sampledY = row.tick <= contact ? motionY : 0;
    if (left !== row.left || right !== row.right || sampledY !== row.motion_y) {
      throw new Error(`${name}, tick ${row.tick}: decoded controls differ from DOS`);
    }
  }
  const rollout = rows.slice(contact - 2).map((row, index) => ({ ...row,
    contact: Number(index === 0 || (byTick.get(row.tick - 1).airborne === 1 && row.airborne === 0)),
    stopped: Number(row.tick === stop),
  }));
  approachColumns ??= recorded[0].fields;
  rolloutColumns ??= Object.keys(rolloutFields(simulateReplayRollout(bytes).next().value));
  const result = byTick.get(contact);
  const judges = [1, 2, 3, 4, 5];
  traces[name] = {
    captures, contact, stop, replaySha256: approach.replaySha256,
    approach: recorded[0].rows, rolloutSha256: rolloutDigest(rolloutColumns, rollout),
    score: { marks: judges.map(judge => result['judge_mark_' + judge]), total: result.p5236,
      counted: judges.map(judge => result['judge_counts_' + judge]),
      revealTicks: judges.map(judge => result['judge_tick_' + judge]),
      lowJudge: result.judge_low, highJudge: result.judge_high },
  };
}

const matched = Object.keys(traces).length;
const approachTicks = Object.values(traces).reduce((sum, trace) => sum + trace.approach.length, 0);
const rolloutTicks = Object.values(traces).reduce((sum, trace) => sum + trace.stop - trace.contact + 1, 0);
console.log(JSON.stringify({ matched, approachTicks, rolloutTicks, missing }));
if (matched !== 32) process.exitCode = 1;
else if (values.output) writeFileSync(values.output, gzipSync(JSON.stringify({ approachColumns, rolloutColumns, traces })), { flag: 'wx' });
