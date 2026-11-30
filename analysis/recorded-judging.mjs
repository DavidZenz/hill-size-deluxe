import { advanceFinlandFlightStyle, evaluateFinlandJudging } from './finland-judging.mjs';
import { compareScore } from './finland-live-compare.mjs';
import { stepFlightControls } from './flight-controls.mjs';
import { differingFields } from './takeoff-sweep-compare.mjs';

const motionInputs = row => ({ phase: row.phase, pose: row.pose,
  wobble: [row.wobble1, row.wobble2, row.wobble3, row.wobble4] });

// Use observed flight states so the scoring check is independent of the terrain solver.
export function compareRecordedJudging(rows) {
  let previous;
  let flight = { cost: 0, airSeconds: 0, prepSeconds: 0 };
  for (const [index, row] of rows.entries()) {
    if (row.tick !== index + 2) throw new Error(`Missing scoring sample at tick ${index + 2}`);
    const contact = row.p5299 > 0;
    flight = advanceFinlandFlightStyle(flight, previous && motionInputs(previous), {
      airborne: Boolean(row.airborne), timeStep: row.dt,
    });
    const expectedStyle = { p4c5f: flight.airSeconds, p4c63: flight.prepSeconds };
    if (!contact) expectedStyle.p4c5a = flight.cost;
    const styleDifferences = differingFields(expectedStyle, row);
    if (styleDifferences.length) return { tick: row.tick, differences: styleDifferences };
    if (!contact) {
      previous = row;
      continue;
    }

    // EXE 0x197bb saves the seed after the wind update and before flight input.
    // The phase 6/7 steering update still draws on the contact tick.
    const seed = previous.phase === 6 || previous.phase === 7 ? stepFlightControls({
      ...motionInputs(previous), seed: row.input_rng, motionY: row.motion_y, timeStep: row.dt,
      windSpeed: row.wind_magnitude, windAngle: row.wind_angle,
    }).seed : row.input_rng;
    const score = evaluateFinlandJudging({
      tick: row.tick, course: { kPoint: row.hill_k, takeoffX: row.p457e },
      motion: { x: row.x, touchedGround: true }, wind: { seed },
      result: { scoringDistance: row.scoring_distance }, landingOffset: row.p4c8e, takeoffTime: row.p4c67,
      animation: { impact: { fallType: row.p4cb4 }, firstYawTarget: row.p5330, secondYawTarget: row.p5354 },
    }, flight);
    return { tick: row.tick, score, differences: compareScore(score, row) };
  }
  throw new Error('Expected a first-contact sample');
}
