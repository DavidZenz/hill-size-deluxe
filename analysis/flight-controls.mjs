import { GameRandom } from './game-random.mjs';

// EXE 0x1982d–0x19846 clamps the accumulated live mouse count once per tick.
export function sampleDosVerticalMotion(delta) {
  return Math.max(-128, Math.min(127, Math.trunc(delta)));
}

// DSJ 2.10, phases 6 and 7, EXE 0x1a173 through 0x1a341.
// The seed is the one at entry to this block, after the tick's wind update.
// motionY is the sampled DOS delta. The live input routine clamps it to [-128, 127].
// wobble contains the four single-precision fields at DS:4c70, 4c74, 4c78 and 4c7c.
export function stepFlightControls({ pose, motionY, timeStep, windSpeed, windAngle, wobble, seed }) {
  const single = Math.fround;
  const dt = single(timeStep);
  const movement = wobble.map(single);
  const random = new GameRandom(seed);

  let nextPose = single(single(pose) - motionY * dt * 1.5);
  for (const first of [0, 2]) {
    if (random.below(5) === 1) {
      movement[first] = single(movement[first] * dt * 65);
      movement[first + 1] = single(movement[first + 1] * dt * 65);
    }
  }
  if (random.below(30) === 1) {
    const windX = single(windSpeed) * Math.cos(single(windAngle));
    nextPose = single(nextPose + (7 - windX) * dt / 10);
  }
  for (let i = 0; i < movement.length; i++) {
    const firstPair = i < 2;
    if (random.below(firstPair ? 60 : 100) === 1) {
      movement[i] = single(movement[i] + random.below(firstPair ? 5 : 10) * dt);
    }
  }
  return { pose: single(Math.min(0.6, Math.max(-0.6, nextPose))), wobble: movement, seed: random.seed };
}
