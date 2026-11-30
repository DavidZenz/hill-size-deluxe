import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { stepAirborne } from './airborne.mjs';
import { createFinlandJump, stepFinlandJump } from './finland-jump.mjs';
import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import { compareScore, rolloutFields, rolloutStyleFields } from './finland-live-compare.mjs';
import { startFinlandRollout, stepFinlandRollout } from './finland-rollout.mjs';
import { recordedJumpFields } from './recorded-jump.mjs';
import { decodeReplay } from './replay.mjs';
import { differingFields } from './takeoff-sweep-compare.mjs';
import { stepWind } from './wind.mjs';

const fixture = new URL('./fixtures/finland-k105-contact-boundary-dos.json.gz', import.meta.url);
const { columns, cases, replaySha256, probeTick } = JSON.parse(gunzipSync(readFileSync(fixture)));
const bytes = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
const replay = decodeReplay(bytes);
const binary32Bits = value => new Uint32Array(Float32Array.of(value).buffer)[0];

function checkFields(predicted, observed) {
  assert.deepEqual(differingFields(predicted, observed), [], `tick ${observed.tick}`);
}

function applyProbe(jump, input) {
  return {
    ...jump,
    pose: input.pose,
    wind: { ...jump.wind, speed: input.windSpeed, angle: input.windAngle },
    motion: {
      ...jump.motion, x: input.x, height: input.height, velocityX: input.velocityX,
      velocityDown: input.velocityDown, surfaceAngle: input.surfaceAngle,
    },
    animation: {
      ...jump.animation, bodyScale: input.bodyScale,
      firstSurfaceAngle: input.firstSurfaceAngle, secondSurfaceAngle: input.secondSurfaceAngle,
    },
  };
}

function checkAirborneIntegration(jump, row) {
  const { angle, speed } = stepWind(jump.wind, row.tick);
  const integrated = stepAirborne({
    ...jump.motion, pose: jump.pose, windSpeed: speed, windAngle: angle,
    bodyScale: jump.animation.bodyScale,
    firstSurfaceAngle: jump.animation.firstSurfaceAngle,
    secondSurfaceAngle: jump.animation.secondSurfaceAngle,
  });
  checkFields({
    pre_tick: row.tick, pre_x: integrated.x, pre_height: integrated.height,
    pre_vx: integrated.velocityX, pre_vy: integrated.velocityDown,
  }, row);
}

assert.equal(createHash('sha256').update(bytes).digest('hex'), replaySha256);

for (const [name, { input, contactTick, stopTick, rows }] of Object.entries(cases)) {
  test(`Finland ${name} matches the DOS terrain check and rollout`, () => {
    let jump = createFinlandJump(replay.wind);
    let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
    while (jump.tick < probeTick - 1) {
      const next = stepFinlandJump(jump, replay.inputAt(jump.tick + 1));
      flight = advanceFinlandFlightStyle(flight, jump, next.motion);
      jump = next;
    }
    assert.equal(rows.length, stopTick - probeTick + 2);
    const samples = rows.map(values => Object.fromEntries(columns.map((key, index) => [key, values[index]])));
    checkFields(recordedJumpFields(jump), samples[0]);
    jump = applyProbe(jump, input);
    let rollout;
    for (const [index, row] of samples.slice(1).entries()) {
      assert.equal(row.tick, probeTick + index);
      if (!rollout) {
        checkAirborneIntegration(jump, row);
        const next = stepFinlandJump(jump, replay.inputAt(row.tick));
        flight = advanceFinlandFlightStyle(flight, jump, next.motion);
        jump = next;
        assert.equal(jump.motion.touchedGround, row.tick === contactTick);
        if (!jump.motion.touchedGround) {
          checkFields(recordedJumpFields(jump), row);
          continue;
        }
        const score = evaluateFinlandJudging(jump, flight);
        assert.deepEqual(compareScore(score, row), []);
        rollout = startFinlandRollout(jump, score.postResultSeed, { ...flight, cost: score.flightDeduction });
      } else {
        rollout = stepFinlandRollout(rollout);
      }
      const { contact, stopped, ...fields } = rolloutFields(rollout);
      const touchedGround = row.tick === contactTick || (samples[index].airborne === 1 && row.airborne === 0);
      assert.equal(contact, Number(touchedGround));
      assert.equal(stopped, Number(row.tick === stopTick));
      checkFields({
        ...fields, ...rolloutStyleFields(rollout),
        distance_bits: binary32Bits(fields.distance),
        scoring_distance_bits: binary32Bits(fields.scoring_distance),
      }, row);
    }
    assert.equal(rollout.status, 'stopped');
  });
}
