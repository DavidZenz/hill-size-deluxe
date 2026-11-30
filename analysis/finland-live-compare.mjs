import { realpathSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { createFinlandJump, stepFinlandJump } from './finland-jump.mjs';
import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import { startFinlandRollout, stepFinlandRollout } from './finland-rollout.mjs';
import { compareLive, differingFields, readRows } from './takeoff-sweep-compare.mjs';
import capture from './reference-capture.cjs';

const isStopped = row => row.result_latch === 1 && row.airborne === 0 && row.p525c <= 0.01;

export function practiceSamples(path, throughRollout = false, hillK = 105, csv) {
  const ticks = new Map();
  const observations = readRows(path, csv).filter(row => row.hill_k === hillK && row.tick >= 2
    && capture.isDrawingSample(row.cs, row.ip));
  const end = observations.find(throughRollout ? isStopped : row => row.p5299 > 0);
  if (!end) throw new Error(`No observed ${throughRollout ? 'rollout stop' : 'contact'} in ${path}`);
  for (const { cs, ip, terrain_x, terrain_y, ...row } of observations) {
    if (row.tick > end.tick) continue;
    const previous = ticks.get(row.tick);
    if (previous && Object.keys(row).some(field => row[field] !== previous[field])) {
      throw new Error(`Conflicting DOS practice samples at tick ${row.tick} in ${path}`);
    }
    ticks.set(row.tick, row);
  }
  return [...ticks.values()].sort((a, b) => a.tick - b.tick);
}

function corroborateMissingTicks(path, completed, peer) {
  const byTick = new Map(completed.map(row => [row.tick, row]));
  const peerByTick = new Map(peer.map(row => [row.tick, row]));
  const stopTick = completed.at(-1).tick;
  const corroboratedTicks = [];
  for (const { cs, ip, terrain_x, terrain_y, ...row } of readRows(path)) {
    if (row.tick < 2 || row.tick >= stopTick || byTick.has(row.tick)) continue;
    const independent = peerByTick.get(row.tick);
    if (!independent || Object.keys(row).length !== Object.keys(independent).length
      || !Object.entries(independent).every(([field, value]) => row[field] === value)) continue;
    byTick.set(row.tick, row);
    corroboratedTicks.push(row.tick);
  }
  return { rows: [...byTick.values()].sort((a, b) => a.tick - b.tick), corroboratedTicks };
}

export function compareScore(score, row) {
  const predicted = {
    p4c5a: score.flightDeduction, p5236: score.total, rng: score.postResultSeed,
    judge_low: score.lowJudge, judge_high: score.highJudge,
  };
  for (let index = 0; index < score.marks.length; index++) {
    predicted[`judge_mark_${index + 1}`] = score.marks[index];
    predicted[`judge_counts_${index + 1}`] = score.counted[index];
    predicted[`judge_tick_${index + 1}`] = score.revealTicks[index];
  }
  return differingFields(predicted, row);
}

export function rolloutFields(state) {
  const { motion, animation: a, wind, phase, pose, result } = state;
  const { bends, torso } = a;
  return {
    tick: state.tick, phase, pose, airborne: Number(motion.airborne), release_pending: Number(motion.releasePending),
    x: motion.x, height: motion.height, vx: motion.velocityX, vy_down: motion.velocityDown,
    p525c: motion.speed, p524c: motion.previousGroundX, surface_angle: motion.surfaceAngle,
    p5288: motion.initialHeight, p528c: motion.initialSpeed, p5294: motion.energyLoss,
    p5299: motion.impactSpeed, p529d: motion.impactAngle, p4c84: motion.impulseX, p4c88: motion.impulseUp,
    f5274: motion.bodyForce, f5278: motion.firstForce, f527c: motion.secondForce,
    f5280: motion.upwardForce, f5284: motion.dragForce,
    distance: result.distance, scoring_distance: result.scoringDistance,
    body_scale: a.bodyScale, p52aa: a.template, p52ac: a.elapsed, angle1: a.firstSurfaceAngle, angle2: a.secondSurfaceAngle,
    p5334: a.firstPitchTarget, p5358: a.secondPitchTarget, p537c: a.firstPitchRate, p53a0: a.secondPitchRate,
    p52c0: a.yaw, p52ec: a.secondYaw, p5330: a.firstYawTarget, p5354: a.secondYawTarget,
    p5378: a.firstYawRate, p539c: a.secondYawRate, p52b0: a.animationParameter, p52b8: a.secondExtension,
    p5320: a.stanceTarget, p5328: a.secondStanceTarget, p53c0: a.stanceRate, p53c8: a.secondStanceRate ?? a.stanceRate,
    torso_pitch: torso.pitch, torso_target: torso.target, torso_rate: torso.rate,
    p52c8: bends.firstBend, p52f4: bends.secondBend, p5338: bends.firstBendTarget, p535c: bends.secondBendTarget,
    p5380: bends.firstBendRate, p53a4: bends.secondBendRate, p4cb4: a.impact.fallType, p4caa: a.impact.penalty,
    wind_x: wind.x, wind_y: wind.y, wind_magnitude: wind.speed, wind_angle: wind.angle, wind_scale: wind.variation,
    rng: wind.seed, delayed_rebound_count: state.delayedReboundCount,
    contact: Number(motion.touchedGround), stopped: Number(state.status === 'stopped'),
  };
}

export function rolloutStyleFields({ flightStyle }) {
  return flightStyle ? { p4c5a: flightStyle.cost, p4c5f: flightStyle.airSeconds, p4c63: flightStyle.prepSeconds } : {};
}

// An independently observed Practice exit can end the capture while physics
// is still running. Compare its final drawn tick without treating it as a stop.
export function comparePracticeRollout(name, rows, { interruptedAt } = {}) {
  for (const [index, row] of rows.entries()) {
    if (row.tick !== index + 2 || row.hill_k !== 105) {
      throw new Error(`Expected consecutive Finland K105 live samples at tick ${index + 2} in ${name}`);
    }
  }
  const contactIndex = rows.findIndex(row => row.p5299 > 0);
  const stopIndex = rows.findIndex(isStopped);
  const endIndex = rows.length - 1;
  const expectedEnd = interruptedAt === undefined ? stopIndex === endIndex
    : stopIndex === -1 && rows[endIndex]?.tick === interruptedAt;
  if (contactIndex < 0 || !expectedEnd) {
    const endpoint = interruptedAt === undefined ? 'rollout stop' : 'the observed Practice dismissal';
    throw new Error(`Expected first contact through ${endpoint} in ${name}`);
  }
  const approach = rows.slice(0, contactIndex + 1);
  const jump = compareLive(name, approach);
  if (jump.status !== 'match') return { ...jump, stage: 'jump' };
  const stopTick = rows[stopIndex]?.tick ?? null;

  const initial = rows[0];
  let state = createFinlandJump({
    x: initial.wind_x, y: initial.wind_y, variation: initial.wind_scale,
    speed: initial.wind_magnitude, angle: initial.wind_angle, seed: initial.rng,
  });
  let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  for (const row of approach) {
    const next = stepFinlandJump(state, { left: row.left, right: row.right, motionY: row.motion_y });
    flight = advanceFinlandFlightStyle(flight, state, next.motion);
    const style = { p4c5f: flight.airSeconds, p4c63: flight.prepSeconds };
    if (!next.motion.touchedGround) style.p4c5a = flight.cost;
    const fields = differingFields(style, row);
    if (fields.length) {
      return { ...jump, status: 'diverged', stage: 'flight style', stopTick,
        firstDifference: { tick: row.tick, fields } };
    }
    state = next;
  }
  const score = evaluateFinlandJudging(state, flight);
  const judgeDifferences = compareScore(score, rows[contactIndex]);
  if (judgeDifferences.length) {
    return { ...jump, status: 'diverged', stage: 'judging', stopTick,
      firstDifference: { tick: state.tick, fields: judgeDifferences } };
  }

  let rollout = startFinlandRollout(state, score.postResultSeed, { ...flight, cost: score.flightDeduction });
  for (let index = contactIndex; index <= endIndex; index++) {
    const row = rows[index];
    const touchedGround = index === contactIndex || (rows[index - 1].airborne === 1 && row.airborne === 0);
    const fields = differingFields({ ...rolloutFields(rollout), ...rolloutStyleFields(rollout) }, { ...row,
      contact: Number(touchedGround), stopped: Number(isStopped(row)) });
    if (fields.length) {
      return { ...jump, status: 'diverged', stage: 'rollout', stopTick,
        firstDifference: { tick: row.tick, fields } };
    }
    rollout = stepFinlandRollout(rollout);
  }
  return { ...jump, score, stopTick, rolloutTicks: endIndex - contactIndex + 1,
    ...(interruptedAt !== undefined && { interruptedAt }) };
}

function takeoff(rows, side) {
  const first = rows.find(row => row.phase === 4 && (row.left || row.right));
  const both = rows.find(row => row.left && row.right);
  if (!first || !both || !first[side] || first.left + first.right !== 1 || first.tick >= both.tick) {
    throw new Error('Missing ' + side + '-first takeoff in qualified DOS samples');
  }
  return { firstTick: first.tick, bothTick: both.tick };
}

function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    trace: { type: 'string' }, 'through-rollout': { type: 'boolean' }, corroborate: { type: 'boolean' },
  } });
  if (positionals.length !== 2 || (values.corroborate && !values['through-rollout'])) {
    throw new Error('Usage: node analysis/finland-live-compare.mjs <left-first.csv> <right-first.csv> [--through-rollout [--corroborate]] [--trace new.json.gz]');
  }
  const throughRollout = values['through-rollout'];
  const completed = positionals.map(path => practiceSamples(path, throughRollout));
  const [leftCapture, rightCapture] = completed.map((rows, index) => values.corroborate
    ? corroborateMissingTicks(positionals[index], rows, completed[1 - index])
    : { rows, corroboratedTicks: [] });
  const { rows: left, corroboratedTicks: leftCorroborated } = leftCapture;
  const { rows: right, corroboratedTicks: rightCorroborated } = rightCapture;
  const leftTakeoff = takeoff(left, 'left');
  const rightTakeoff = takeoff(right, 'right');
  const compare = throughRollout ? comparePracticeRollout : compareLive;
  const leftResult = compare('left-first', left);
  const rightResult = compare('right-first', right);
  const differingTicks = [];
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const fields = Object.keys(left[index]).filter(field => !['left', 'right'].includes(field)
      && left[index][field] !== right[index][field]);
    if (fields.length) differingTicks.push({ tick: left[index].tick, fields });
  }
  const summary = {
    leftTakeoff, rightTakeoff,
    ...(values.corroborate && { corroboratedTicks: { left: leftCorroborated, right: rightCorroborated } }),
    dosOnlyComparison: { commonTicks: Math.min(left.length, right.length), differingTicks: differingTicks.length,
      firstDifference: differingTicks[0] ?? null },
    againstSimulator: [leftResult, rightResult],
  };
  if (values.trace) writeFileSync(values.trace, gzipSync(JSON.stringify({ left, right, summary })), { flag: 'wx' });
  console.log(JSON.stringify(summary, null, 2));
  if (throughRollout && [leftResult, rightResult].some(result => result.status !== 'match')) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();
