import { centeredNoise, GameRandom } from './game-random.mjs';

const single = Math.fround;
const windFields = ['x', 'y', 'variation', 'speed', 'angle'];

// Turbo Pascal Randomize stores CX then DX from DOS int 21h, function 2Ch.
export function dosTimeSeed(time) {
  const hundredths = Math.floor(time.getMilliseconds() / 10);
  return ((time.getSeconds() << 24) | (hundredths << 16) | (time.getHours() << 8) | time.getMinutes()) >>> 0;
}

export function initializeWind(seed) {
  return drawInitialWind(new GameRandom(seed));
}

// EXE 0x185c2–0x186ef. The first two draws set the snow color.
export function drawInitialWind(random) {
  random.below(2);
  random.below(255);
  const speed = Math.min(4.5, Math.max(0,
    single(random.below(20) / 10 + random.below(20) / 10 + centeredNoise(random, 5) * 2)));
  const angle = single(random.below(6282) / 1000);
  const x = single(Math.cos(angle) * speed);
  const y = single(Math.sin(angle) * speed);
  const variation = single((Math.abs(centeredNoise(random, 4)) + Math.abs(centeredNoise(random, 4))) / 3 + 0.05);
  return { x, y, variation, speed, angle };
}

// Keep the binary32 values, including signed zero, through a JSON round trip.
export function encodeWind(wind) {
  const floats = Float32Array.from(windFields, key => wind[key]);
  return Array.from(new Uint32Array(floats.buffer));
}

export function decodeWind(bits) {
  if (!Array.isArray(bits) || bits.length !== windFields.length
    || !bits.every(value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff)) {
    throw new Error('Invalid wind state.');
  }
  const floats = new Float32Array(Uint32Array.from(bits).buffer);
  const wind = Object.fromEntries(windFields.map((key, index) => [key, floats[index]]));
  if (!floats.every(Number.isFinite) || wind.speed < 0 || wind.variation < 0) {
    throw new Error('Invalid wind state.');
  }
  return wind;
}

// DS:4cc0,4cc4 = x/y, 4cc8 = variation, 4ccc,4cd0 = speed/angle.
// EXE 0x194df–0x19676. The caller supplies the incremented jump tick.
// For the original binary32 1/70 step over a jump, round(tick * dt * 70)
// equals tick. The DOS wind routine runs every tenth such tick.
export function stepWind({ x, y, variation, speed, angle, seed }, tick) {
  if (tick % 10 !== 0) return { x, y, variation, speed, angle, seed };

  const random = new GameRandom(seed);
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
