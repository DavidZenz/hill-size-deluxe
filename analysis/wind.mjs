import { centeredNoise, GameRandom } from './game-random.mjs';

// DS:4cc0,4cc4 = x/y, 4cc8 = variation, 4ccc,4cd0 = speed/angle.
// EXE 0x194df–0x19676. The caller supplies the incremented jump tick.
// For the original binary32 1/70 step over a jump, round(tick * dt * 70)
// equals tick. The DOS wind routine runs every tenth such tick.
export function stepWind({ x, y, variation, speed, angle, seed }, tick) {
  if (tick % 10 !== 0) return { x, y, variation, speed, angle, seed };

  const random = new GameRandom(seed);
  const single = Math.fround;
  variation = single(variation);
  y = single(single(y) + centeredNoise(random, 5) * variation);
  x = single(single(x) + centeredNoise(random, 5) * variation);
  if (x === 0) {
    angle = y > 0 ? Math.PI / 2 : -Math.PI / 2;
  } else {
    angle = Math.atan(y / x) + (x < 0 ? Math.PI : 0);
  }
  angle = single(angle);
  speed = single(Math.sqrt(x * x + y * y));
  if (speed > 3.8) {
    const damping = 1 - (speed - 3.8) / 50;
    x = single(x * damping);
    y = single(y * damping);
  }
  return { x, y, variation, speed, angle, seed: random.seed };
}
