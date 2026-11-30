import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createFinlandJump, stepFinlandJump } from './finland-jump.mjs';
import { decodeReplay } from './replay.mjs';

const referenceReplay = new URL('../EXAMPLE.RPL', import.meta.url);
const referenceCapture = new URL('./fixtures/finland-k105-example.csv', import.meta.url);
const MAX_TICK = 900;
const kinematicFields = new Set(['x', 'height', 'vx', 'vy_down', 'p5299', 'p529d',
  'distance', 'scoring_distance']);

// The replay loop and drawing routines share a code segment. The interval
// below restricts CS:IP to the drawing code, after the guest's tick update.
function drawing(row) {
  return row.cs === 0x0e58 && row.ip >= 11000 && row.ip < 23000;
}

export function readRows(path, csv = readFileSync(path, 'utf8')) {
  const [header, ...lines] = csv.trimEnd().split(/\r?\n/);
  const columns = header.split(',');
  if (!columns.includes('tick')) throw new Error(`No tick in capture ${path}`);
  return lines.map(line => {
    const values = line.split(',');
    if (values.length !== columns.length) throw new Error(`Invalid row in capture ${path}`);
    return Object.fromEntries(columns.map((name, i) => [name, Number(values[i])]));
  });
}

export function jumpComparisonFields(jump) {
  const { motion, animation, wind } = jump;
  return {
    phase: jump.phase, airborne: Number(motion.airborne), pose: jump.pose,
    x: motion.x, height: motion.height, vx: motion.velocityX, vy_down: motion.velocityDown,
    surface_angle: motion.surfaceAngle, p524c: motion.previousGroundX, p525c: motion.speed,
    p5288: motion.initialHeight, p528c: motion.initialSpeed, p5294: motion.energyLoss,
    p5299: motion.impactSpeed, p529d: motion.impactAngle,
    p4c80: jump.lastImpulse, p4c84: motion.impulseX, p4c88: motion.impulseUp,
    p4c67: jump.takeoffTime, p4c8e: jump.landingOffset,
    p4c55: jump.gateSeconds, p5d1c: jump.startSteps,
    angle1: animation.firstSurfaceAngle, angle2: animation.secondSurfaceAngle,
    body_scale: animation.bodyScale, p52b0: animation.animationParameter,
    p52c0: animation.yaw, p52ec: animation.secondYaw,
    p52aa: animation.template, p52ac: animation.elapsed,
    wind_x: wind.x, wind_y: wind.y, wind_magnitude: wind.speed, wind_angle: wind.angle,
    wobble1: jump.wobble[0], wobble2: jump.wobble[1], wobble3: jump.wobble[2], wobble4: jump.wobble[3],
    distance: jump.result?.distance ?? 0, scoring_distance: jump.result?.scoringDistance ?? 0,
    rng: wind.seed,
  };
}

function inputFields({ left, right, motionY }) {
  return { left, right, motion_y: motionY };
}

function releases(rows) {
  const row = rows.find(sample => sample.airborne === 1);
  if (!row) return null;
  return { tick: row.tick, phase: row.phase, x: row.x, height: row.height,
    vx: row.vx, vyDown: row.vy_down };
}

function contacts(rows) {
  const row = rows.find(sample => sample.p5299 > 0);
  if (!row) return null;
  return { tick: row.tick, phase: row.phase, x: row.x, height: row.height,
    impactSpeed: row.p5299, distance: row.distance, scoringDistance: row.scoring_distance };
}

export function differingFields(expected, observed) {
  return Object.entries(expected).flatMap(([field, simulator]) => {
    const dos = observed[field];
    if (!Number.isFinite(dos)) throw new Error(`Missing or invalid capture field ${field} at tick ${observed.tick}`);
    return dos === simulator ? [] : [{ field, dos, simulator }];
  });
}

function selectSamples(rows, fields, confirmed, limit) {
  // Drawing samples in a tick can vary in irrelevant terrain-cache fields.
  // Keep one state if the recorded simulation fields agree throughout that tick.
  const samples = new Map();
  const conflicts = new Set();
  for (const row of rows) {
    if (row.tick < 2 || row.tick > limit || (!confirmed && !drawing(row))) continue;
    const previous = samples.get(row.tick);
    if (previous && fields.some(field => previous[field] !== row[field])) conflicts.add(row.tick);
    samples.set(row.tick, row);
  }
  for (const tick of conflicts) samples.delete(tick);
  return { samples, conflicts };
}

export function compareReplay(name, bytes, capturedRows, confirmed, repetitions = [], trace = null) {
  const replay = decodeReplay(bytes);
  if (replay.hillId !== 1) throw new Error(`Expected Finland K105 in ${name}`);
  const takeoffPress = Array.from({ length: 20 }, (_, i) => replay.takeoffTick + i)
    .find(tick => tick > replay.startTick && (replay.inputAt(tick).left || replay.inputAt(tick).right));
  return {
    ...compareCaptured(name, { wind: replay.wind, inputAt: replay.inputAt, takeoffPress },
      capturedRows, confirmed, repetitions, trace),
    replaySha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

// For a qualified Practice trace, advance using its measured initial wind and
// measured button and mouse samples, including the identity of a lone button.
export function compareLive(name, rows) {
  for (let index = 0; index < rows.length; index++) {
    if (rows[index].tick !== index + 2 || rows[index].hill_k !== 105) {
      throw new Error(`Expected consecutive Finland K105 live samples starting at tick 2 in ${name}`);
    }
  }
  const start = rows[0];
  if (start?.phase !== 1 || start.x !== 10 || start.height !== 210 || rows.at(-1).p5299 <= 0) {
    throw new Error(`Expected live samples from the stationary gate through contact in ${name}`);
  }
  const wind = { x: start.wind_x, y: start.wind_y, variation: start.wind_scale,
    speed: start.wind_magnitude, angle: start.wind_angle, seed: start.rng };
  const takeoffPress = rows.find(row => row.phase === 4 && (row.left || row.right))?.tick;
  const inputAt = tick => {
    const { left, right, motion_y: motionY } = rows[tick - 2];
    return { left, right, motionY };
  };
  return compareCaptured(name, { wind, inputAt, takeoffPress, limit: rows.at(-1).tick },
    rows, true, [], null);
}

function compareCaptured(name, { wind, inputAt, takeoffPress, limit = MAX_TICK },
  capturedRows, confirmed, repetitions, trace) {
  let jump = createFinlandJump(wind);
  const impactFields = ['p4cb4', 'p4caa'].filter(field => Number.isFinite(capturedRows[0]?.[field]));
  const fields = [...Object.keys(jumpComparisonFields(jump)), 'left', 'right', 'motion_y', ...impactFields];
  const { samples: dosByTick, conflicts: conflictTicks } =
    selectSamples([...capturedRows, ...repetitions.flat()], fields, confirmed, limit);
  const dosSamples = [...dosByTick.values()].sort((a, b) => a.tick - b.tick);
  const dos = { release: releases(dosSamples), contact: contacts(dosSamples) };
  const simulated = [];
  const missingTicks = [];
  let inputDifference = null;
  let firstDifference = null;
  let firstKinematicDifference = null;
  let comparedTicks = 0;
  let simulatorError = null;
  const dsLimit = dos.contact?.tick ?? dosSamples.at(-1)?.tick;
  const dosWindow = dosSamples.filter(row => row.tick <= dsLimit);
  const dosCoverage = {
    throughTick: dsLimit ?? null,
    observedTicks: dosWindow.length,
    missingTicks: dsLimit === undefined ? null : dsLimit - 1 - dosWindow.length,
  };
  if (trace) {
    const headers = ['tick', ...fields];
    trace.push({ name, fields: headers, rows: dosWindow.map(row => headers.map(field => row[field])) });
  }
  for (let tick = 2; tick <= limit && !jump.finished; tick++) {
    const inputs = inputAt(tick);
    try {
      jump = stepFinlandJump(jump, inputs);
    } catch (error) {
      simulatorError = { tick, message: String(error.message) };
      break;
    }
    const values = jumpComparisonFields(jump);
    if (impactFields.includes('p4cb4')) values.p4cb4 = jump.animation.impact?.fallType ?? 0;
    if (impactFields.includes('p4caa')) values.p4caa = jump.animation.impact?.penalty ?? 0;
    simulated.push({ tick, ...values });
    if (dsLimit !== undefined && tick > dsLimit) continue;
    const observation = dosByTick.get(tick);
    if (!observation) {
      missingTicks.push(tick);
      continue;
    }
    const inputMismatch = differingFields(inputFields(inputs), observation);
    if (inputMismatch.length) {
      inputDifference ??= { tick, fields: inputMismatch };
      continue;
    }
    // DOS consumes extra draws for contact judging after the flight step.
    if (jump.finished || observation.p5299 > 0) delete values.rng;
    const differences = differingFields(values, observation);
    comparedTicks++;
    if (differences.length) {
      const precedingTicksComplete = missingTicks.length === 0 && !inputDifference;
      const consecutiveSinceTakeoffPress = takeoffPress === undefined ? null
        : takeoffPress <= tick && !missingTicks.some(missing => missing >= takeoffPress) && !inputDifference;
      firstDifference ??= { tick, precedingTicksComplete, consecutiveSinceTakeoffPress, fields: differences };
      const kinematicDifferences = differences.filter(({ field }) => kinematicFields.has(field));
      if (kinematicDifferences.length) {
        firstKinematicDifference ??= { tick, precedingTicksComplete, consecutiveSinceTakeoffPress,
          fields: kinematicDifferences };
      }
    }
  }
  const simulator = { release: releases(simulated), contact: contacts(simulated) };
  const contactTickQualified = Boolean(dos.contact && dosByTick.get(dos.contact.tick - 1)?.p5299 === 0);
  const releaseTickQualified = Boolean(dos.release && dosByTick.get(dos.release.tick - 1)?.airborne === 0);
  const contactDifferences = contactTickQualified && simulator.contact
    ? differingFields(simulator.contact, dos.contact) : null;
  const sameContactTick = dos.contact && simulator.contact && dos.contact.tick === simulator.contact.tick;
  const complete = sameContactTick && comparedTicks === dos.contact.tick - 1;
  const status = inputDifference ? 'input-mismatch'
    : firstDifference || contactDifferences?.length ? 'diverged'
    : simulatorError ? 'simulator-error'
    : complete ? 'match'
    : 'incomplete';
  let repeat = null;
  if (repetitions.length) {
    const separate = [capturedRows, ...repetitions].map(rows => selectSamples(rows, fields, confirmed, limit).samples);
    const replicated = tick => dosByTick.has(tick) && separate.filter(samples => samples.has(tick)).length >= 2;
    const untilTick = firstDifference?.tick ?? dos.contact?.tick ?? dsLimit;
    let agreeingTicks = 0;
    let firstUnconfirmedTick = null;
    for (let tick = 2; tick <= untilTick; tick++) {
      if (replicated(tick)) agreeingTicks++;
      else firstUnconfirmedTick ??= tick;
    }
    repeat = {
      captureCount: separate.length, untilTick, agreeingTicks, firstUnconfirmedTick,
      firstDifferenceReplicated: Boolean(firstDifference && replicated(firstDifference.tick)),
      firstKinematicDifferenceReplicated: Boolean(firstKinematicDifference
        && replicated(firstKinematicDifference.tick)),
    };
  }
  return {
    name, status,
    contactTickQualified, releaseTickQualified, contactDifferences, dosCoverage,
    comparedTicks, missingTickCount: missingTicks.length,
    firstMissingTick: missingTicks[0] ?? null,
    conflictTicks: [...conflictTicks].sort((a, b) => a - b),
    inputDifference, firstDifference, firstKinematicDifference, simulatorError, repeat, dos, simulator,
    ...(dos.contact && impactFields.length ? { dosContactFlags: {
      fallType: dosByTick.get(dos.contact.tick).p4cb4,
      impactPenalty: dosByTick.get(dos.contact.tick).p4caa,
    } } : {}),
  };
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { baseline: { type: 'boolean' }, secondary: { type: 'string', multiple: true },
      'dos-trace': { type: 'string' } },
  });
  const [dir] = positionals;
  if ((values.baseline && (dir || values.secondary || values['dos-trace']))
    || (!values.baseline && positionals.length !== 1)) {
    throw new Error('Usage: node analysis/takeoff-sweep-compare.mjs [raw-dir [--secondary raw-dir ...] [--dos-trace new.json.gz] | --baseline]');
  }
  if (values.baseline) {
    const result = compareReplay('EXAMPLE', readFileSync(referenceReplay), readRows(referenceCapture), true);
    console.log(JSON.stringify(result));
    if (result.status !== 'match') process.exitCode = 1;
    return;
  }

  const files = new Set(readdirSync(dir));
  const names = [...files].filter(file => /^[a-z0-9][a-z0-9-]*\.csv$/.test(file))
    .map(file => basename(file, '.csv')).filter(name => files.has(name + '.rpl'));
  if (!names.length) throw new Error(`No paired replay and capture files in ${dir}`);
  const primary = realpathSync(dir);
  const repeatPaths = new Set((values.secondary ?? []).map(path => realpathSync(path)));
  repeatPaths.delete(primary);
  const repeats = [...repeatPaths].map(path => ({
    path, filenames: new Set(readdirSync(path)),
  }));
  const trace = values['dos-trace'] ? [] : null;
  for (const name of names.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
    const csv = name + '.csv';
    const rows = readRows(join(dir, csv));
    const bytes = readFileSync(join(dir, name + '.rpl'));
    const repeated = repeats.filter(({ filenames }) => filenames.has(csv)).map(({ path }) => {
      const repeatedReplay = readFileSync(join(path, name + '.rpl'));
      if (!bytes.equals(repeatedReplay)) throw new Error(`Repeat replay differs for ${name}`);
      return readRows(join(path, csv));
    });
    const result = compareReplay(name, bytes, rows, false, repeated, trace);
    console.log(JSON.stringify(result));
  }
  if (trace) writeFileSync(values['dos-trace'], gzipSync(JSON.stringify(trace)), { flag: 'wx' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
