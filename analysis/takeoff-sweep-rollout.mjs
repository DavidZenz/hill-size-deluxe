import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import { playFinlandReplay } from './finland-jump.mjs';
import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import { compareScore, practiceSamples, rolloutFields, rolloutStyleFields } from './finland-live-compare.mjs';
import { startFinlandRollout, stepFinlandRollout } from './finland-rollout.mjs';
import { makeFinlandStressProbe, makeSingleButtonTakeoffProbe, makeTakeoffTimingProbe } from './replay.mjs';
import capture from './reference-capture.cjs';
import { differingFields } from './takeoff-sweep-compare.mjs';

const styleFields = ['p4c5a', 'p4c5f', 'p4c63'];

export function simulateScoredContact(bytes) {
  let contact;
  let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  for (const frame of playFinlandReplay(bytes)) {
    flight = advanceFinlandFlightStyle(flight, contact, frame.motion);
    contact = frame;
  }
  return { contact, score: evaluateFinlandJudging(contact, flight), flight };
}

function* rolloutStates({ contact, score, flight }) {
  let state = startFinlandRollout(contact, score.postResultSeed, { ...flight, cost: score.flightDeduction });
  while (state.status === 'rolling') {
    yield state;
    state = stepFinlandRollout(state);
  }
  yield state;
}

export function* simulateReplayRollout(bytes) {
  yield* rolloutStates(simulateScoredContact(bytes));
}

export function rolloutDigest(fields, rows) {
  const digest = createHash('sha256');
  for (const row of rows) {
    digest.update(JSON.stringify(fields.map(field => row[field])) + '\n');
  }
  return digest.digest('hex');
}

function observeRollout(name, bytes, directories, firstContact, suffix) {
  const byTick = new Map();
  const observations = new Map();
  let stop;
  let captures = 0;
  for (const directory of directories) {
    const base = join(directory, name);
    if (!existsSync(base + suffix)) continue;
    if (!readFileSync(base + '.rpl').equals(bytes)) throw new Error(`${base}: replay input differs`);
    const rows = practiceSamples(base + suffix, true);
    const stopTick = rows.at(-1).tick;
    if (stop !== undefined && stop !== stopTick) throw new Error(`${name}: DOS stop ticks disagree`);
    stop = stopTick;
    captures++;
    for (const row of rows) {
      if (row.tick < firstContact) continue;
      const previous = byTick.get(row.tick);
      if (previous && Object.keys(row).some(field => row[field] !== previous[field])) {
        throw new Error(`${name}, tick ${row.tick}: independent DOS samples disagree`);
      }
      byTick.set(row.tick, row);
      observations.set(row.tick, (observations.get(row.tick) ?? 0) + 1);
    }
  }
  return { byTick, observations, stop, captures };
}

function compareRollout(name, bytes, directories, firstContact, { stress, judging }) {
  const suffix = stress ? '.rollout.csv' : '.csv';
  const { byTick, observations, stop, captures } = observeRollout(name, bytes, directories, firstContact, suffix);
  if (!captures) return { status: 'missing-capture' };
  const missing = [];
  const unconfirmed = [];
  for (let tick = firstContact; tick <= stop; tick++) {
    if (!byTick.has(tick)) missing.push(tick);
    else if (stress && observations.get(tick) < 2) unconfirmed.push(tick);
  }

  const scored = simulateScoredContact(bytes);
  let judges;
  const contact = byTick.get(firstContact);
  if (judging && contact && scored.contact.tick === firstContact) {
    const differences = compareScore(scored.score, contact);
    if (differences.length) {
      return { status: 'diverged', firstDifference: { tick: firstContact, fields: differences }, missing };
    }
    const fields = ['p4c5a', 'p5236', 'rng', ...capture.judgingFields.map(([name]) => name)];
    judges = Object.fromEntries(fields.map(field => [field, contact[field]]));
  }
  const observed = [];
  let fields;
  let previousTick = firstContact - 1;
  for (const state of rolloutStates(scored)) {
    const { tick } = state;
    if (tick !== previousTick + 1 || tick > stop) {
      return { status: 'diverged', firstDifference: { tick, expectedTick: previousTick + 1, dosStop: stop }, missing };
    }
    previousTick = tick;
    const expected = byTick.get(tick);
    if (!expected) continue;
    const actual = rolloutFields(state);
    fields ??= Object.keys(actual);
    const earlier = byTick.get(tick - 1);
    const contact = Number(tick === firstContact || (earlier?.airborne === 1 && expected.airborne === 0));
    if (tick > firstContact && !earlier) delete actual.contact;
    const row = { ...expected, contact, stopped: Number(tick === stop) };
    const differences = differingFields({ ...actual, ...rolloutStyleFields(state) }, row);
    if (differences.length) {
      return { status: 'diverged', firstDifference: { tick, fields: differences }, missing };
    }
    observed.push(row);
  }
  if (previousTick !== stop) {
    return { status: 'diverged', firstDifference: { simulatorStop: previousTick, dosStop: stop }, missing };
  }
  if (missing.length || unconfirmed.length) return { status: 'incomplete', missing, unconfirmed };
  const trajectory = stress
    ? { frames: observed.map(row => fields.map(field => row[field])), judges }
    : { sha256: rolloutDigest(fields, observed) };
  return { status: 'match', fields, trace: { contact: firstContact, stop, ticks: observed.length,
    captures, ...trajectory, styleSha256: rolloutDigest(styleFields, observed) } };
}

function stressCases(original) {
  const archive = new URL('./fixtures/finland-k105-stress-dos.json.gz', import.meta.url);
  return JSON.parse(gunzipSync(readFileSync(archive))).map(({ name, fields, rows }) => ({
    name, bytes: Buffer.from(makeFinlandStressProbe(original, name)), contact: rows.at(-1)[fields.indexOf('tick')],
  }));
}

function baselineCases(original) {
  const archive = new URL('./fixtures/finland-k105-baseline-rollout-dos.json', import.meta.url);
  const { traces } = JSON.parse(readFileSync(archive));
  return [
    { name: 'clean', bytes: original, contact: traces.clean.contact },
    { name: 'fall', bytes: Buffer.from(makeSingleButtonTakeoffProbe(original)), contact: traces.fall.contact },
  ];
}

function timingCases(original) {
  const archive = new URL('./fixtures/finland-k105-timing-scores-dos.json.gz', import.meta.url);
  const { fields, traces } = JSON.parse(gunzipSync(readFileSync(archive)));
  return Object.entries(traces).map(([name, { sample }]) => ({
    name, bytes: Buffer.from(makeTakeoffTimingProbe(original, ...name.split('-').map(Number))),
    contact: sample[fields.indexOf('tick')],
  }));
}

function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    output: { type: 'string' }, stress: { type: 'boolean' }, baseline: { type: 'boolean' },
  } });
  if (!positionals.length || (values.stress && values.baseline)) {
    throw new Error('Usage: node analysis/takeoff-sweep-rollout.mjs <capture-dir> [repeat-dir...] [--stress | --baseline] [--output new.json.gz]');
  }
  const directories = [...new Set(positionals.map(path => realpathSync(path)))];
  const original = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
  const selectCases = values.stress ? stressCases : values.baseline ? baselineCases : timingCases;
  const cases = selectCases(original);
  const options = { stress: values.stress, judging: values.stress || values.baseline };
  const traces = {};
  let fields;
  const incomplete = {};
  const divergences = {};
  let missingCaptures = 0;
  for (const { name, bytes, contact } of cases) {
    const result = compareRollout(name, bytes, directories, contact, options);
    if (result.status === 'match') {
      fields ??= result.fields;
      traces[name] = result.trace;
    } else if (result.status === 'incomplete') {
      incomplete[name] = values.stress ? { missing: result.missing, unconfirmed: result.unconfirmed } : result.missing;
    }
    else if (result.status === 'diverged') divergences[name] = result.firstDifference;
    else missingCaptures++;
  }
  const matched = Object.keys(traces).length;
  const ticks = Object.values(traces).reduce((sum, trace) => sum + trace.ticks, 0);
  console.log(JSON.stringify({ matched, ticks, incomplete, divergences, missingCaptures }));
  if (matched !== cases.length) process.exitCode = 1;
  else if (values.output) writeFileSync(values.output, gzipSync(JSON.stringify({ fields, styleFields, traces })), { flag: 'wx' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
