import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const binary = readFileSync(new URL('../DSJ.EXE', import.meta.url));
const evidence = JSON.parse(readFileSync(new URL('./fixtures/hill-initializer-evidence.json', import.meta.url)));

// Positive BP displacements in the shared inrun and ground initializers.
// The compiled caller pushes words in reverse order before a far call.
const inrunFields = [
  ['p4562', 0x1a], ['p456a', 0x14], ['p456e', 0x10], ['p4572', 0x2a],
  ['p4576', 0x26], ['p457a', 0x22], ['p457e', 0x1e], ['p4582', 0x0c],
];
const groundFields = [
  ['p45d8', 0x2c], ['p45dc', 0x28], ['p45e0', 0x24], ['p45e8', 0x1c], ['p45ec', 0x18],
];
const derivedFields = ['p4586', 'p458a', 'p45e4', 'p45f0', 'p45f4'];

function readCall(start, end, argumentWords, target) {
  const words = [];
  let offset = start;
  while (offset < end && words.length < argumentWords) {
    const opcode = binary[offset];
    assert.ok(opcode === 0x68 || opcode === 0x6a, `expected a push at ${offset.toString(16)}`);
    words.push(opcode === 0x68 ? binary.readUInt16LE(offset + 1) : binary.readInt8(offset + 1) & 0xffff);
    offset += opcode === 0x68 ? 3 : 2;
  }
  assert.equal(words.length, argumentWords);
  assert.ok(offset + 5 <= end);
  assert.equal(binary.subarray(offset, offset + 5).toString('hex'), target);

  // BP+6 holds the last word pushed, following saved BP and the far return address.
  const argumentsInMemory = Buffer.alloc(words.length * 2);
  words.reverse().forEach((word, index) => argumentsInMemory.writeUInt16LE(word, index * 2));
  return { argumentsInMemory, next: offset + 5 };
}

function assignedFloatBytes(call, fields) {
  return fields.map(([, displacement]) => call.argumentsInMemory.subarray(displacement - 6, displacement - 2));
}

function derivedCoefficientDigest(inrun, ground) {
  const single = Math.fround;
  const inrunArgument = displacement => inrun.argumentsInMemory.readFloatLE(displacement - 6);
  const join = inrunArgument(0x22);
  const takeoff = inrunArgument(0x1e);
  const slope = inrunArgument(0x14);
  const intercept = inrunArgument(0x10);
  const curve = inrunArgument(0x0c);
  const inrunB = single(slope - 2 * curve * join);
  const inrunC = single(slope * join + intercept - curve * join * join - inrunB * join);

  const groundArgument = displacement => ground.argumentsInMemory.readFloatLE(displacement - 6);
  const center = groundArgument(0x2c);
  const middle = groundArgument(0x28);
  const amplitude = groundArgument(0x24);
  const inverseWidth = single(1 / groundArgument(0x20));
  const outrun = groundArgument(0x1c);
  const outrunA = groundArgument(0x18);
  assert.ok(outrun > takeoff);

  // The guest rounds height and slope at the join before using them to fit the outrun.
  const t = (outrun - center) * inverseWidth;
  const positive = Math.exp(t);
  const negative = Math.exp(-t);
  const sum = positive + negative;
  const height = single((negative - positive) * amplitude / sum + middle);
  const gradient = single(-4 * amplitude * inverseWidth / (sum * sum));
  const outrunB = single(gradient - 2 * outrunA * outrun);
  const outrunC = single(height - outrunA * outrun * outrun - outrunB * outrun);

  const values = Buffer.alloc(derivedFields.length * 4);
  [inrunB, inrunC, inverseWidth, outrunB, outrunC].forEach((value, index) => values.writeFloatLE(value, index * 4));
  return sha256(values);
}

test('native DOS matches direct terrain inputs and calculated join coefficients on all 32 hills', () => {
  assert.equal(sha256(binary), evidence.executableSha256);
  assert.equal(evidence.cases.length, 32);
  assert.deepEqual(evidence.fields, ['hill_k', ...[...inrunFields, ...groundFields].map(([name]) => name)]);
  assert.deepEqual(evidence.derivedFields, derivedFields);
  let selector = 0x1665c;
  for (const [index, observation] of evidence.cases.entries()) {
    const id = index + 1;
    assert.equal(observation.hillId, id);
    assert.deepEqual([...binary.subarray(selector, selector + 5)], [0x3c, id, 0x74, 3, 0xe9]);
    const branch = selector + 7;
    const next = branch + binary.readInt16LE(selector + 5);
    const inrun = readCall(branch, next, 20, '9a1f050920');
    const ground = readCall(inrun.next, next, 21, '9ae1060920');
    const kPoint = ground.argumentsInMemory.subarray(0x12 - 6, 0x12 - 4);
    assert.equal(kPoint.readUInt16LE(0), observation.hillK);
    const initialized = Buffer.concat([kPoint, ...assignedFloatBytes(inrun, inrunFields), ...assignedFloatBytes(ground, groundFields)]);
    assert.equal(sha256(initialized), observation.guestFieldsSha256, `initialized terrain for hill ${id} K${observation.hillK}`);
    assert.equal(derivedCoefficientDigest(inrun, ground), observation.derivedFieldsSha256,
      `terrain joins for hill ${id} K${observation.hillK}`);
    assert.equal(observation.observedDrawTicks[0], 2);
    assert.equal(observation.derivedDrawTicks[0], 2);
    selector = next;
  }
  assert.equal(selector, 0x185b8);
});
