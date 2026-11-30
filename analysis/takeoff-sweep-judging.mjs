import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import capture from './reference-capture.cjs';
import { makeTakeoffTimingProbe } from './replay.mjs';
import { readRows } from './takeoff-sweep-compare.mjs';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { output: { type: 'string' } },
});
const directories = [...new Set(positionals.map(path => realpathSync(path)))];
if (directories.length < 2 || !values.output) {
  throw new Error('Usage: node analysis/takeoff-sweep-judging.mjs <first-capture> <second-capture> [further-captures...] --output <new.json.gz>');
}

const { fields: resultFields, traces: results } = JSON.parse(gunzipSync(readFileSync(new URL(
  './fixtures/finland-k105-timing-scores-dos.json.gz', import.meta.url,
))));
const original = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
const tickColumn = resultFields.indexOf('tick');
const fields = capture.judgingFields.map(([name]) => name);
const traces = {};
const insufficient = [];

function completedJudging(base, bytes, tick, expected) {
  const path = base + '.csv';
  if (!existsSync(path)) return undefined;
  if (!readFileSync(base + '.rpl').equals(bytes)) throw new Error(`${base}: replay input differs`);
  const snapshots = readRows(path).filter(row => row.tick === tick && row.phase === 11
    && row.airborne === 0 && row.p5299 > 0 && capture.isDrawingSample(row.cs, row.ip));
  let selected;
  for (const row of snapshots) {
    const mismatch = resultFields.find((field, index) => row[field] !== expected[index]);
    if (mismatch) throw new Error(`${path}, tick ${tick}: ${mismatch} differs from archived DOS result`);
    const sample = fields.map(name => row[name]);
    if (!sample.every(Number.isFinite)) throw new Error(`${path}, tick ${tick}: missing judging fields`);
    if (selected && sample.some((value, index) => value !== selected[index])) {
      throw new Error(`${path}, tick ${tick}: conflicting judging snapshots`);
    }
    selected = sample;
  }
  return selected;
}

for (const [name, { sample: expected }] of Object.entries(results)) {
  const tick = expected[tickColumn];
  const bytes = Buffer.from(makeTakeoffTimingProbe(original, ...name.split('-').map(Number)));
  const samples = directories.map(path => completedJudging(resolve(path, name), bytes, tick, expected)).filter(Boolean);
  const [sample] = samples;
  if (samples.some(row => row.some((value, index) => value !== sample[index]))) {
    throw new Error(`${name}, tick ${tick}: independent DOS judging captures disagree`);
  }
  if (samples.length < 2) insufficient.push({ name, observations: samples.length });
  else traces[name] = { sample, agreed: samples.length };
}

const verified = Object.keys(traces).length;
if (insufficient.length) {
  console.log(JSON.stringify({ verified, insufficient }));
  process.exitCode = 1;
} else {
  writeFileSync(values.output, gzipSync(JSON.stringify({ fields, traces })), { flag: 'wx' });
  console.log(`Archived independently reproduced judging fields for ${verified} takeoff schedules`);
}
