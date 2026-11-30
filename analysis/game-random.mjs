// Unsigned 32-bit generator at DSJ.EXE 0x27515. The bounded draw at 0x274b8
// returns the high 32 bits of the new seed times an unsigned 16-bit bound.
export class GameRandom {
  constructor(seed) {
    this.seed = seed >>> 0;
  }

  below(bound) {
    this.seed = (Math.imul(this.seed, 0x08088405) + 1) >>> 0;
    return Math.floor(this.seed * bound / 0x100000000);
  }
}

// EXE 0x1dcfc. The routine stores the centered average as binary32.
export function centeredNoise(random, draws) {
  let total = 0;
  for (let i = 0; i < draws; i++) total += random.below(65535);
  return Math.fround((total / draws / 65534) * 2 - 1);
}
