import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { compareScore, practiceSamples } from './finland-live-compare.mjs';
import { startFinlandRollout } from './finland-rollout.mjs';
import { sampleDosVerticalMotion } from './flight-controls.mjs';
import { integrateMeasuredSlopes } from './recorded-distance.mjs';
import { compareRecordedJump } from './recorded-jump.mjs';
import { compareRecordedRollout } from './recorded-rollout.mjs';
import { decodeReplay } from './replay.mjs';

function loadTrace(name) {
  const file = new URL(`./fixtures/cross-hill-${name}-dos.json.gz`, import.meta.url);
  return JSON.parse(gunzipSync(readFileSync(file)));
}

function toRows(fields, frames) {
  return frames.map(frame => Object.fromEntries(fields.map((field, index) => [field, frame[index]])));
}

let registeredArchive;

function readRegisteredReplay(replaySha256) {
  const file = new URL('./fixtures/registered-hill-replays-dos.json.gz', import.meta.url);
  registeredArchive ??= JSON.parse(gunzipSync(readFileSync(file)));
  const sample = registeredArchive.cases.find(item => item.result.replaySha256 === replaySha256);
  if (!sample) throw new Error('The replay has no archived cross-hill comparison');
  const rows = toRows(registeredArchive.fields, sample.frames);
  const contactIndex = sample.result.contact - 2;
  const { start, end, nativeTotal } = sample.evidence;
  const distanceEvidence = { start, end, nativeTotal, slopes: decodeMeasuredSlopes(sample.evidence) };
  return {
    hill: sample.hillK, name: sample.name, replaySha256, stop: sample.result.stop,
    approach: rows.slice(0, contactIndex + 1), rollout: rows.slice(contactIndex), distanceEvidence,
  };
}

export function readRecordedReplay(bytes) {
  const replaySha256 = createHash('sha256').update(bytes).digest('hex');
  if (decodeReplay(bytes).hillId > 4) return readRegisteredReplay(replaySha256);
  const { fields, traces } = loadTrace('jump');
  const trace = traces.find(item => item.replaySha256 === replaySha256);
  if (!trace) throw new Error('The replay has no archived cross-hill comparison');
  const { hill, name } = trace;
  const approach = toRows(fields, trace.frames);
  const archive = loadTrace(name === 'clean' ? 'clean-rollout' : 'fall-rollout');
  const rollout = (archive.traces ?? archive.cases).find(item => item.hill === hill
    && (name === 'clean' || item.name === name));
  const rows = toRows(archive.fields, rollout.frames);
  for (const { tick, slope, ahead } of rollout.slopes ?? []) {
    const row = rows[tick - rollout.contact];
    row.braking_slope = slope;
    row.braking_slope_ahead = ahead;
  }
  return { hill, name, replaySha256, approach, rollout: rows, stop: rollout.stop };
}

export function prepareRecordedBrowserReplay(bytes, {
  trace = readRecordedReplay(bytes), distanceEvidence = trace.distanceEvidence, rawMotion = [],
} = {}) {
  const { inputAt, ...initial } = decodeReplay(bytes);
  const motion = new Map(rawMotion);
  for (const [tick, deltas] of motion) {
    if (!Number.isInteger(tick) || tick < 2 || tick > trace.stop
        || !Array.isArray(deltas) || !deltas.length || !deltas.every(Number.isSafeInteger)) {
      throw new RangeError(`Invalid raw mouse input at DOS tick ${tick}`);
    }
    const total = deltas.reduce((sum, delta) => sum + delta, 0);
    if (sampleDosVerticalMotion(total) !== inputAt(tick).motionY) {
      throw new RangeError(`Raw mouse input differs from the DOS replay at tick ${tick}`);
    }
  }
  const controls = [];
  let held = 0;
  for (let tick = 2; tick <= trace.stop; tick++) {
    const { left, right, motionY } = inputAt(tick);
    const buttons = left | (right << 1);
    if (buttons || motionY || buttons !== held || motion.has(tick)) {
      const verticalDeltas = motion.get(tick) ?? (motionY ? [motionY] : []);
      controls.push({ tick, buttons, verticalDeltas, sampledY: motionY });
    }
    held = buttons;
  }
  if (!distanceEvidence) {
    const archive = new URL('./fixtures/landing-distance-dos.json', import.meta.url);
    distanceEvidence = JSON.parse(readFileSync(archive)).cases[`${trace.name}-${trace.hill}`];
  }
  const terrainRows = (rows, fields) => rows.map(row =>
    Object.fromEntries(fields.map(field => [field, row[field]])));
  const approach = terrainRows(trace.approach, [
    'tick', 'x', 'p457e', 'hill_k', 'collision_height', 'surface_angle', 'early_takeoff_slope',
    'flight_reach_slope', 'flight_behind_height', 'flight_surface_height', 'airborne', 'height',
  ]);
  const rollout = terrainRows(trace.rollout, [
    'tick', 'x', 'collision_height', 'surface_angle', 'braking_slope', 'braking_slope_ahead',
    'flight_behind_height', 'flight_surface_height',
  ]);
  return { trace, scenario: { initial, controls, recordedTerrain: { approach, rollout, distanceEvidence } } };
}

// Recompute the full distance using measured slopes. Compare against the
// completed capture rows when supplied, or the archived trajectory otherwise.
export function verifyRecordedJump(bytes, { start, end, nativeTotal, slopes }, nativeContact, capturedRows) {
  if (!Array.isArray(slopes)) throw new Error('Expected a complete DOS slope capture');
  let trace;
  if (capturedRows) {
    const index = capturedRows.findIndex(row => row.tick === nativeContact?.tick);
    if (index < 0) throw new Error('The capture is missing the live first-contact sample');
    trace = {
      hill: nativeContact.hill_k, name: 'capture', replaySha256: createHash('sha256').update(bytes).digest('hex'),
      approach: capturedRows.slice(0, index + 1), rollout: capturedRows.slice(index), stop: capturedRows.at(-1).tick,
    };
  } else {
    trace = readRecordedReplay(bytes);
  }
  const { hill, name, replaySha256, approach, rollout, stop } = trace;
  const observedContact = approach.at(-1);
  const onInrun = observedContact.x <= observedContact.p457e;
  if (onInrun) {
    if (slopes.length || start !== observedContact.p457e || end !== start || nativeTotal !== 0) {
      throw new Error(`Unexpected distance evidence for inrun contact at tick ${observedContact.tick}`);
    }
  } else if (!slopes.length) {
    throw new Error(`Missing DOS slope samples for touchdown at tick ${observedContact.tick}`);
  }
  const { firstDifference, jump, score, contact, flight } = compareRecordedJump(bytes, approach, { start, end, nativeTotal, slopes });
  if (firstDifference) throw new Error(`Jump differs from DOS at ${JSON.stringify(firstDifference)}`);
  if (nativeContact) {
    if (nativeContact.tick !== contact || nativeContact.hill_k !== hill) {
      throw new Error(`Expected live K${hill} contact at tick ${contact}`);
    }
    const differences = compareScore(score, nativeContact);
    if (differences.length) throw new Error(`Live DOS judges differ at tick ${contact}: ${JSON.stringify(differences)}`);
  }

  const flightStyle = (capturedRows || trace.distanceEvidence)
    ? { ...flight, cost: score.flightDeduction } : undefined;
  const result = compareRecordedRollout(rollout, startFinlandRollout(jump, score.postResultSeed, flightStyle));
  if (result.firstDifference) throw new Error(`Rollout differs from DOS at ${JSON.stringify(result.firstDifference)}`);
  if (result.stopTick !== stop) throw new Error(`Expected a verified full stop at the last DOS tick (${stop})`);
  return {
    hill, name, replaySha256, contact, stop, ticks: approach.length + rollout.length - 1,
    midpointSamples: slopes.length, marks: score.marks, totalPoints: score.total,
  };
}

export function decodeMeasuredSlopes({ midpointSlopes, samples, start, end, nativeTotal, querySha256 }) {
  if (typeof midpointSlopes !== 'string' || !Number.isInteger(samples) || samples < 0
      || ![start, end, nativeTotal].every(Number.isFinite)) {
    throw new Error('Expected a complete DOS slope capture');
  }
  const input = Buffer.from(midpointSlopes, 'base64');
  if (input.length !== 4 * samples) throw new Error('Incorrect DOS slope byte count');
  if (input.toString('base64') !== midpointSlopes) throw new Error('Invalid DOS slope encoding');
  const slopes = Array.from({ length: samples }, (_, index) => input.readFloatLE(index * 4));
  const digest = createHash('sha256');
  const query = Buffer.alloc(8);
  const total = integrateMeasuredSlopes(start, end, slopes, (midpoint, _origin, slope) => {
    query.writeFloatLE(midpoint, 0);
    query.writeFloatLE(slope, 4);
    digest.update(query);
  });
  if (digest.digest('hex') !== querySha256 || total !== nativeTotal) {
    throw new Error('DOS slope samples differ from the saved query evidence');
  }
  return slopes;
}

export function verifyRecordedCaptures(bytes, paths) {
  if (!paths.length) throw new Error('Expected at least one DOS rollout capture');
  const expectedReplay = createHash('sha256').update(bytes).digest('hex');
  const captures = paths.map(path => realpathSync(path));
  if (new Set(captures).size !== captures.length) throw new Error('Pass each DOS capture once');
  const byTick = new Map();
  const captureSamples = [];
  let distance, nativeContact, stop;
  for (const path of captures) {
    const csv = readFileSync(path, 'utf8');
    const { fullReplay, captureSha256, replaySha256, ...evidence } = JSON.parse(readFileSync(path + '.distance.json', 'utf8'));
    if (captureSha256 !== createHash('sha256').update(csv).digest('hex') || replaySha256 !== expectedReplay) {
      throw new Error(`DOS capture, replay and distance evidence disagree for ${path}`);
    }
    if (distance && !isDeepStrictEqual(distance, evidence)) throw new Error(`DOS distance evidence disagrees in ${path}`);
    distance ??= evidence;
    const rows = practiceSamples(path, true, evidence.hill, csv);
    const contact = rows.find(row => row.p5299 > 0);
    if (!contact || contact.tick !== evidence.tick || (stop !== undefined && rows.at(-1).tick !== stop)) {
      throw new Error(`DOS contact or stop tick disagrees in ${path}`);
    }
    nativeContact ??= contact;
    stop ??= rows.at(-1).tick;
    captureSamples.push(rows.length);
    for (const row of rows) {
      const previous = byTick.get(row.tick);
      if (previous && !isDeepStrictEqual(previous, row)) {
        const fields = [...new Set([...Object.keys(previous), ...Object.keys(row)])];
        const field = fields.find(key => !Object.is(previous[key], row[key]));
        throw new Error(`DOS captures disagree at tick ${row.tick} on ${field} in ${path}`);
      }
      byTick.set(row.tick, row);
    }
  }
  const rows = [...byTick.values()].sort((a, b) => a.tick - b.tick);
  const gap = rows.findIndex((row, index) => row.tick !== index + 2);
  if (gap !== -1) throw new Error(`Missing completed DOS sample at tick ${gap + 2}`);
  const slopes = decodeMeasuredSlopes(distance);
  const result = verifyRecordedJump(bytes, { ...distance, slopes }, nativeContact, rows);
  return { ...result, captureSamples, recoveredTicks: rows.length - captureSamples[0] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [replay, ...captures] = process.argv.slice(2);
    if (!replay || captures.length === 0) {
      throw new Error('Usage: node analysis/verify-recorded-jump.mjs <replay.rpl> <capture.csv> [repeat.csv...]');
    }
    console.log(JSON.stringify(verifyRecordedCaptures(readFileSync(replay), captures)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
