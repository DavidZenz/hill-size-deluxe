import { GameRandom } from './game-random.mjs';
import { decodeFixedTickReplay } from './fixed-tick-input.mjs';
import { sampleDosVerticalMotion } from './flight-controls.mjs';

const signature = '//DSJ_v2.00//';
const payloadLength = 0x4b5;
const fileLength = signature.length + payloadLength + 4;
const takeoffLength = 20;
const motionCapacity = 0x449 - 0x30;

// 0x25640 in DSJ.EXE. Both draws advance the same generator as the per-byte mask.
function checksumDraw(random) {
  return random.below(32768) * 65536 + random.below(65535);
}

function transformReplayBody(source, encode) {
  const random = new GameRandom(0x26b51b17);
  let checksum = checksumDraw(random);
  const output = new Uint8Array(source.length);
  for (let i = 0; i < source.length; i++) {
    const mask = random.below(256);
    output[i] = encode ? source[i] + mask : source[i] - mask;
    const encoded = encode ? output[i] : source[i];
    random.seed = (random.seed + encoded) >>> 0;
    checksum = (checksum + Math.imul(encoded - 1, checksumDraw(random) >>> 8)) >>> 0;
  }
  return { output, checksum };
}

function plainPayload(input) {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
  if (!(bytes instanceof Uint8Array) || bytes.length !== fileLength) {
    throw new RangeError('Expected a 1222-byte DSJ v2.00 replay');
  }
  const { output: plain, checksum } = transformReplayBody(bytes.subarray(0, fileLength - 4), false);
  const file = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (checksum !== file.getUint32(plain.length, true)) throw new Error('Invalid replay checksum');
  if (String.fromCharCode(...plain.subarray(0, signature.length)) !== signature) {
    throw new Error('Unsupported replay signature');
  }
  return new DataView(plain.buffer, signature.length, payloadLength);
}

// Controlled test variant of EXAMPLE.RPL. Make a private guest-file copy whose
// takeoff differs only by holding the left button for the same thirteen ticks.
export function makeSingleButtonTakeoffProbe(input) {
  const data = plainPayload(input);
  if (data.getInt32(0x44e, true) !== 336 || data.getInt32(0x452, true) !== 349) {
    throw new Error('Expected the original Finland example takeoff');
  }
  for (let i = 0; i < 13; i++) {
    if (data.getUint8(0x456 + i) !== 2) throw new Error('Expected a two-button takeoff');
    data.setUint8(0x456 + i, 1);
  }
  return encodePayload(data);
}

// Input fixture for Replay Studio. A count of one is played back as left only.
export function makeTakeoffTimingProbe(input, tick, rightDelay) {
  if (!Number.isInteger(tick) || tick < 86 || tick > 400) {
    throw new RangeError('Takeoff probe expects an inrun tick between 86 and 400');
  }
  if (!Number.isInteger(rightDelay) || rightDelay < 0 || rightDelay > 13) {
    throw new RangeError('Right-button delay must be between 0 and 13 ticks');
  }
  const data = plainPayload(input);
  if (data.getUint8(0x20) !== 1 || data.getInt32(0x44e, true) !== 336
    || data.getInt32(0x452, true) !== 349) {
    throw new Error('Expected the bundled Finland replay');
  }
  data.setInt32(0x44e, tick, true);
  for (let i = 0; i < 20; i++) {
    data.setUint8(0x456 + i, i >= 13 ? 0 : i < rightDelay ? 1 : 2);
  }
  return encodePayload(data);
}

// Replay Studio's extra right-button pulse can encode one right-only tick.
// Move the original landing pulse to the left channel to free the right one.
export function makeRightFirstTakeoffProbe(input, tick) {
  const data = plainPayload(makeTakeoffTimingProbe(input, tick, 1));
  if (data.getInt32(0x46a, true) !== 0 || data.getInt32(0x46e, true) !== 672) {
    throw new Error('Expected the bundled Finland landing input');
  }
  data.setUint8(0x456, 0);
  data.setInt32(0x46a, 672, true);
  data.setInt32(0x46e, tick, true);
  return encodePayload(data);
}

// Change one condition in a guest copy of EXAMPLE.RPL for a DOS observation.
export function makeFinlandStressProbe(input, name) {
  const data = plainPayload(input);
  if (data.getUint8(0x20) !== 1 || data.getInt32(0x452, true) !== 349) {
    throw new Error('Expected the bundled Finland replay');
  }
  if (name === 'missed-takeoff') {
    for (let i = 0; i < 20; i++) data.setUint8(0x456 + i, 0);
    data.setInt32(0x46a, 0, true);
    data.setInt32(0x46e, 0, true);
  } else if (name === 'strong-headwind' || name === 'strong-tailwind') {
    const x = name === 'strong-headwind' ? -6 : 6;
    const y = data.getFloat32(4, true);
    const angle = Math.atan(y / x) + (x < 0 ? Math.PI : 0);
    data.setFloat32(0, x, true);
    data.setFloat32(8, 0.75, true);
    data.setFloat32(12, Math.hypot(x, y), true);
    data.setFloat32(16, angle, true);
  } else if (name === 'pitch-up' || name === 'pitch-down') {
    const motion = name === 'pitch-up' ? -128 : 127;
    for (let i = 0; i < 31; i++) data.setInt8(0x30 + i, motion);
  } else {
    throw new RangeError('Unknown Finland stress probe ' + name);
  }
  return encodePayload(data);
}

// Controlled input sequences for the three less common impact cases.
export function makeFinlandImpactProbe(input, fallType) {
  const probes = {
    1: { takeoff: 335, left: 571, right: 539, wind: [-7.1, 4.7, 0.62], seed: 3532478687 },
    2: { takeoff: 333, left: 671, right: 635 },
    3: { takeoff: 353, left: 429, right: 429, wind: [-5.7, -1.4, 0.55] },
  };
  const probe = probes[fallType];
  if (!Number.isInteger(fallType) || !probe) throw new RangeError('Expected Finland impact probe type 1, 2 or 3');
  const data = plainPayload(makeTakeoffTimingProbe(input, probe.takeoff, 0));
  data.setInt32(0x46a, probe.left, true);
  data.setInt32(0x46e, probe.right, true);
  if (probe.wind) {
    const [x, y, variation] = probe.wind.map(Math.fround);
    data.setFloat32(0, x, true);
    data.setFloat32(4, y, true);
    data.setFloat32(8, variation, true);
    data.setFloat32(12, Math.hypot(x, y), true);
    data.setFloat32(16, Math.atan(y / x) + Math.PI, true);
  }
  if (probe.seed !== undefined) data.setUint32(0x2c, probe.seed, true);
  const motionStart = data.getInt32(0x452, true);
  if (fallType === 1) {
    for (const [tick, delta] of [[353, -26], [400, -59], [500, 55]]) {
      data.setInt8(0x30 + tick - motionStart, delta);
    }
  } else if (fallType === 3) {
    for (let tick = 427; tick <= 474; tick++) data.setInt8(0x30 + tick - motionStart, 30);
  }
  return encodePayload(data);
}

export function makeFinlandJudgingProbe(input, name) {
  const data = plainPayload(input);
  if (data.getUint8(0x20) !== 1 || data.getInt32(0x46e, true) !== 672) {
    throw new RangeError('Expected the bundled Finland replay');
  }
  if (name === 'parallel') {
    data.setInt32(0x46a, 680, true);
    data.setInt32(0x46e, 680, true);
  } else if (name === 'equal-marks') {
    data.setInt32(0x46e, 669, true);
    data.setUint32(0x2c, 12, true);
  } else {
    throw new RangeError('Unknown Finland judging probe ' + name);
  }
  return encodePayload(data);
}

// Keep the wind, steering and takeoff fixed while changing the landing pulses.
export function makeFinlandLandingTimingProbe(input, leftTick, rightTick) {
  const data = plainPayload(input);
  if (data.getUint8(0x20) !== 1 || data.getInt32(0x44e, true) !== 336) {
    throw new Error('Expected the bundled Finland replay');
  }
  if (![leftTick, rightTick].every(tick => Number.isInteger(tick) && tick >= 0 && tick <= 0x7fffffff)) {
    throw new RangeError('Expected nonnegative DOS landing ticks');
  }
  data.setInt32(0x46a, leftTick, true);
  data.setInt32(0x46e, rightTick, true);
  return encodePayload(data);
}

function encodePayload(data) {
  const { output, checksum } = transformReplayBody(new Uint8Array(data.buffer), true);
  const variant = new Uint8Array(fileLength);
  variant.set(output);
  new DataView(variant.buffer).setUint32(output.length, checksum, true);
  return variant;
}

// The game's recorder keeps the decoded payload in guest memory.
export function encodeCapturedReplayPayload(payload) {
  if (payload.byteLength !== payloadLength) throw new RangeError('Invalid captured DOS replay payload');
  const plain = new Uint8Array(fileLength - 4);
  plain.set(new TextEncoder().encode(signature));
  plain.set(payload, signature.length);
  return encodePayload(new DataView(plain.buffer, signature.length, payloadLength));
}

// The browser simulation starts with the DOS counter at 1. Input frame 1
// drives DOS tick 2. Enable sampleLiveMouse to apply DOS live sampling to raw
// browser counts. The default treats the recording as already sampled.
export function encodeDosReplayFromFixedTicks(json, {
  hillId, wind, windTail, takeoffTick, snow = 0, distanceText = '', sampleLiveMouse = false, motionWindow,
}) {
  const { frames } = decodeFixedTickReplay(json);
  if (frames.length === 0 || frames.length + 1 > 0x7fffffff) throw new RangeError('Invalid DOS replay length');
  if (!Number.isInteger(hillId) || hillId < 1 || hillId > 32
      || !Number.isInteger(snow) || snow < 0 || snow > 255) {
    throw new RangeError('Invalid DOS hill or snow setting');
  }
  if (!Number.isInteger(takeoffTick) || takeoffTick < 0 || takeoffTick > 0x7fffffff - takeoffLength) {
    throw new RangeError('Invalid DOS takeoff window');
  }
  if (motionWindow !== undefined) {
    if (!Array.isArray(motionWindow) || motionWindow.length !== 2 || !motionWindow.every(Number.isInteger)
        || motionWindow[0] < 0 || motionWindow[1] < motionWindow[0] || motionWindow[1] > frames.length + 1
        || (motionWindow[0] > 0 && motionWindow[1] - motionWindow[0] >= motionCapacity)) {
      throw new RangeError('Invalid DOS replay motion window');
    }
  }
  if (typeof distanceText !== 'string' || distanceText.length > 6 || /[^\x20-\x7e]/.test(distanceText)) {
    throw new RangeError('Expected up to six ASCII characters for the displayed distance');
  }
  const { x, y, variation, speed, angle, seed } = wind ?? {};
  if (!Array.isArray(windTail) || windTail.length !== 3 || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError('Expected three auxiliary wind values and a uint32 seed');
  }
  const components = [x, y, variation, speed, angle, ...windTail];
  if (!components.every(value => Number.isFinite(value) && Math.fround(value) === value)) {
    throw new RangeError('Expected exact binary32 wind values');
  }

  const plain = new Uint8Array(fileLength - 4);
  const text = new TextEncoder();
  plain.set(text.encode(signature));
  const data = new DataView(plain.buffer, signature.length, payloadLength);
  for (const [index, value] of components.entries()) data.setFloat32(4 * index, value, true);
  data.setUint8(0x20, hillId);
  data.setUint8(0x25, distanceText.length);
  plain.set(text.encode(distanceText), signature.length + 0x26);
  data.setUint32(0x2c, seed, true);
  data.setUint8(0x449, snow);
  data.setInt32(0x44e, takeoffTick, true);
  writeFixedTickControls(data, frames, takeoffTick, sampleLiveMouse, motionWindow);
  return encodePayload(data);
}

function writeFixedTickControls(data, frames, takeoffTick, sampleLiveMouse, motionWindow) {
  let startTick = 0, leftPulse = 0, rightPulse = 0;
  let [motionStart, motionEnd] = motionWindow ?? [0, 0];
  for (const { tick: frameTick, buttons, dy: rawY } of frames) {
    const tick = frameTick + 1;
    const index = tick - takeoffTick;
    if (index >= 0 && index < takeoffLength && buttons !== 2) {
      data.setUint8(0x456 + index, buttons === 3 ? 2 : buttons);
    } else {
      // A right-only sample cannot be written as a takeoff button count.
      // Outside the count encoding there is only one right pulse in the file.
      if (buttons & 1) {
        if (!startTick) startTick = tick;
        else if (!leftPulse) leftPulse = tick;
        else throw new RangeError(`Unrepresentable left button at DOS tick ${tick}`);
      }
      if (buttons & 2) {
        if (rightPulse) throw new RangeError(`Unrepresentable right button at DOS tick ${tick}`);
        rightPulse = tick;
      }
    }
    const dy = sampleLiveMouse ? sampleDosVerticalMotion(rawY) : rawY;
    if (!dy) continue;
    if (dy < -128 || dy > 127) throw new RangeError(`Unrepresentable vertical count at DOS tick ${tick}`);
    if (motionWindow && (motionStart === 0 || tick < motionStart || tick > motionEnd)) {
      throw new RangeError(`Vertical motion outside the DOS replay window at tick ${tick}`);
    }
    if (!motionWindow && !motionStart) motionStart = tick;
    const motionIndex = tick - motionStart;
    if (motionIndex >= motionCapacity) throw new RangeError(`DOS motion span exceeds ${motionCapacity} ticks`);
    data.setInt8(0x30 + motionIndex, dy);
    if (!motionWindow) motionEnd = tick;
  }
  data.setInt32(0x44a, startTick, true);
  data.setInt32(0x452, motionStart, true);
  data.setInt32(0x46a, leftPulse, true);
  data.setInt32(0x46e, rightPulse, true);
  data.setInt32(0x472, motionEnd, true);
}

// DSJ 2.10 writes a fixed-size v2.00 replay record. Simulation input and display
// text are separate. The displayed distance is a claim to compare with a new jump.
export function decodeReplay(input) {
  const data = plainPayload(input);
  const float = offset => data.getFloat32(offset, true);
  const tickField = offset => data.getInt32(offset, true);
  const startTick = tickField(0x44a);
  const takeoffTick = tickField(0x44e);
  const motionStartTick = tickField(0x452);
  const landingLeftTick = tickField(0x46a);
  const landingRightTick = tickField(0x46e);
  const motionEndTick = tickField(0x472);
  const textLength = data.getUint8(0x25);
  if (textLength > 6) throw new Error('Invalid replay distance length');
  const distanceText = String.fromCharCode(...new Uint8Array(data.buffer, data.byteOffset + 0x26, textLength));
  return {
    hillId: data.getUint8(0x20),
    snow: data.getUint8(0x449),
    distanceText,
    wind: {
      x: float(0), y: float(4), variation: float(8), speed: float(12), angle: float(16),
      seed: data.getUint32(0x2c, true),
    },
    windTail: [float(20), float(24), float(28)],
    startTick, takeoffTick, motionStartTick, landingLeftTick, landingRightTick, motionEndTick,
    inputAt(tick) {
      if (!Number.isInteger(tick) || tick < 0 || tick > 0x7fffffff) throw new RangeError('Invalid replay tick');
      let left = Number(tick === startTick);
      let right = 0;
      const index = tick - takeoffTick;
      // 0x1d849–0x1d8c9 reconstructs button count. One button becomes left.
      if (index >= 0 && index < takeoffLength) {
        const count = data.getUint8(0x456 + index);
        left = Number(count > 0);
        right = Number(count > 1);
      }
      if (landingLeftTick > 0 && tick === landingLeftTick) left = 1;
      if (landingRightTick > 0 && tick === landingRightTick) right = 1;
      let motionY = 0;
      // Touchdown still sets the end tick when no flight motion was recorded.
      if (motionStartTick > 0 && tick >= motionStartTick && tick <= motionEndTick) {
        const offset = 0x30 + tick - motionStartTick;
        if (offset >= 0x449) throw new RangeError('Replay motion exceeds its allocated array');
        motionY = data.getInt8(offset);
      }
      return { left, right, motionY };
    },
  };
}
