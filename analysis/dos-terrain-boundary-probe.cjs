const { createHash } = require('node:crypto');

const imageOffset = 0x36e0;
const dataSegment = 0x240d;
const stackSegment = 0x2a27;
const terrainSegment = 0x2009;
const angleEntry = 0x23de6;
const originalInstructions = Buffer.from('5589e5b80600', 'hex');
const codeSlot = 0x0100; // SS-relative, below the active DOS stack.
const outputSlot = (stackSegment - dataSegment) * 16 + 0x0040;
const complete = 0xa17e;
const minimumStackPointer = 0x0400;
const sampleBytes = 12;
const samplePoints = ['before', 'at', 'after'];
const inrunEntries = [0x0000, 0x00c1];
const outrunBoundary = { name: 'outrun', coordinate: 0x45e8, entries: [0x015e, 0x0312], measure: 'slope' };
const probes = {
  outrun: [outrunBoundary],
  'outrun-interior': [{ ...outrunBoundary, offsets: [5, 15] }],
  inrun: [
    { name: 'flat-to-straight', coordinate: 0x4576, entries: inrunEntries, measure: 'slope' },
    { name: 'straight-to-curve', coordinate: 0x457a, entries: inrunEntries, measure: 'slope' },
    { name: 'takeoff-lip', coordinate: 0x457e, entries: [0x0627, null], measure: 'angle' },
  ],
};

const samplesIn = ({ offsets }) => offsets?.length ?? samplePoints.length;
const endOfSamples = boundaries => outputSlot + boundaries.reduce((count, boundary) => count + samplesIn(boundary), 0) * sampleBytes;

function littleEndian(word) {
  return [word & 0xff, word >> 8];
}

// The first surface-angle query during playback runs this after initialization.
// The original geometry functions take a binary32 stack argument and return ST(0).
function probeCode(hillK, boundaries) {
  const cacheWords = [0x14b4, 0x14b6, 0x460a, 0x460c];
  const completionSlot = endOfSamples(boundaries);
  const code = [0x9c]; // PUSHF
  const bypassJumps = [];
  const relocations = [];
  const angleCallOffsets = [];
  function skipUnless(comparison, compare) {
    code.push(...compare, comparison, 3, 0xe9, 0, 0);
    bypassJumps.push(code.length - 2); // The near JMP reaches the flag restore.
  }
  function far(opcode, offset, segment) {
    relocations.push([codeSlot + code.length + 3, stackSegment]);
    code.push(opcode, ...littleEndian(offset), ...littleEndian(segment));
  }

  function recordPoint(entries) {
    code.push(...Buffer.from('8905895502', 'hex')); // Store DX:AX as x in the current record.
    for (const [index, entry] of entries.entries()) {
      code.push(0x60, 0x52, 0x50); // Save loop registers and push the binary32 argument.
      if (entry === null) {
        angleCallOffsets.push(code.length + 1);
        far(0x9a, 0, stackSegment);
      } else {
        far(0x9a, entry, terrainSegment);
      }
      code.push(0x61, 0xd9, 0x5d, 4 + 4 * index); // POPA; FSTP result.
    }
    code.push(0x83, 0xc7, sampleBytes); // Advance DI to the next record.
  }

  skipUnless(0x74, [0x81, 0x3e, ...littleEndian(0x45fc), ...littleEndian(hillK)]); // Selected hill.
  skipUnless(0x75, [0x81, 0x3e, ...littleEndian(completionSlot), ...littleEndian(complete)]); // Once.
  code.push(0x89, 0x26, ...littleEndian(completionSlot + 2)); // Record SP for diagnostics.
  skipUnless(0x73, [0x81, 0xfc, ...littleEndian(minimumStackPointer)]); // Available stack.
  code.push(
    0x60, 0x1e, 0x06, // PUSHA, PUSH DS, PUSH ES
    ...cacheWords.flatMap(address => [0xff, 0x36, ...littleEndian(address)]),
    ...Buffer.from('83ec5e89e59bdd7600d96e00', 'hex'), // Save the x87 state and load its original control word.
    0xbf, ...littleEndian(outputSlot), // DI points to the first record.
  );
  for (const { coordinate, entries, offsets } of boundaries) {
    if (offsets) {
      for (const distance of offsets) {
        const bits = Buffer.alloc(4);
        bits.writeFloatLE(distance);
        code.push(
          0xc7, 0x05, bits[0], bits[1], 0xc7, 0x45, 0x02, bits[2], bits[3], // Store offset in the record's x slot.
          0xd9, 0x06, ...littleEndian(coordinate), 0xd8, 0x05, 0xd9, 0x1d, // Add the offset to the live join, round to binary32.
          0x8b, 0x05, 0x8b, 0x55, 0x02, // Load x into DX:AX.
        );
        recordPoint(entries);
      }
      continue;
    }
    code.push(
      0xa1, ...littleEndian(coordinate), 0x8b, 0x16, ...littleEndian(coordinate + 2),
      ...Buffer.from('83e80183da00', 'hex'), // DX:AX = positive join coordinate minus one binary32 ULP.
      0xb9, samplePoints.length, 0,
    );
    const loop = code.length;
    recordPoint(entries);
    code.push(...Buffer.from('83c00183d200', 'hex')); // Advance x one ULP.
    code.push(0xe2, (loop - code.length - 2) & 0xff);
  }
  code.push(
    ...Buffer.from('9bdd660083c45e', 'hex'), // Restore the x87 state and discard its stack buffer.
    ...cacheWords.reverse().flatMap(address => [0x8f, 0x06, ...littleEndian(address)]),
    0xc7, 0x06, ...littleEndian(completionSlot), ...littleEndian(complete),
    0x07, 0x1f, 0x61, // POP ES, POP DS, POPA
  );
  for (const jump of bypassJumps) {
    const offset = littleEndian(code.length - jump - 2);
    code[jump] = offset[0];
    code[jump + 1] = offset[1];
  }
  code.push(0x9d); // Restore flags before entering the unmodified function.
  for (const offset of angleCallOffsets) {
    // The native slope-angle probe calls past POPF and through the original prologue.
    const [low, high] = littleEndian(codeSlot + code.length);
    code[offset] = low;
    code[offset + 1] = high;
  }
  code.push(...originalInstructions);
  far(0xea, angleEntry + originalInstructions.length - imageOffset - terrainSegment * 16, terrainSegment);
  return { code: Buffer.from(code), relocations };
}

function withTerrainBoundaryProbe(source, hillK, mode) {
  if (createHash('sha256').update(source).digest('hex') !== '4565152f18f3de25cae3fe220a2d19ce96744ba70b9b5c4eeb5ea5d338e65e30') {
    throw new Error('The terrain probe requires the reference DSJ 2.10 executable');
  }
  const original = Buffer.from(source);
  if (!original.subarray(angleEntry, angleEntry + originalInstructions.length).equals(originalInstructions)) {
    throw new Error('The guest does not contain the expected surface-angle entry');
  }
  const { code, relocations } = probeCode(hillK, probes[mode]);
  if (codeSlot + code.length + 256 > minimumStackPointer) throw new Error('The terrain probe exceeds its stack reservation');
  const oldRelocationCount = original.readUInt16LE(6);
  const relocationTable = original.readUInt16LE(0x18);
  const branch = angleEntry - imageOffset - terrainSegment * 16;
  relocations.unshift([branch + 3, terrainSegment]);

  // Include a small region at the bottom of the existing DOS stack in the load
  // image. Reduce the extra allocation by the same amount so SS:SP and the
  // original allocation stay in place. Extend the header for the new relocations.
  const relocationEnd = relocationTable + (oldRelocationCount + relocations.length) * 4;
  const header = Buffer.alloc(Math.max(imageOffset, Math.ceil(relocationEnd / 16) * 16));
  original.copy(header, 0, 0, imageOffset);
  const payloadSize = Math.ceil((stackSegment * 16 + codeSlot + code.length) / 16) * 16;
  const payload = Buffer.alloc(payloadSize);
  original.copy(payload, 0, imageOffset);
  code.copy(payload, stackSegment * 16 + codeSlot);
  Buffer.from([0xea, ...littleEndian(codeSlot), ...littleEndian(stackSegment)]).copy(payload, angleEntry - imageOffset);
  for (const [index, [offset, segment]] of relocations.entries()) {
    const address = relocationTable + (oldRelocationCount + index) * 4;
    header.writeUInt16LE(offset, address);
    header.writeUInt16LE(segment, address + 2);
  }
  const extraParagraphs = (payload.length - (original.length - imageOffset)) / 16;
  const length = header.length + payload.length;
  header.writeUInt16LE(length % 512, 2);
  header.writeUInt16LE(Math.ceil(length / 512), 4);
  header.writeUInt16LE(oldRelocationCount + relocations.length, 6);
  header.writeUInt16LE(header.length / 16, 8);
  header.writeUInt16LE(original.readUInt16LE(0x0a) - extraParagraphs, 0x0a);
  header.writeUInt16LE(original.readUInt16LE(0x0c) - extraParagraphs, 0x0c);
  return Buffer.concat([header, payload]);
}

function readTerrainBoundaryProbe(guest, ds, mode) {
  const { memBase } = guest.memoryContents;
  const view = new DataView(guest.HEAPU8.buffer);
  const base = memBase + ds;
  const boundaries = probes[mode];
  const completionSlot = endOfSamples(boundaries);
  if (view.getUint16(base + completionSlot, true) !== complete) {
    const sp = view.getUint16(base + completionSlot + 2, true);
    throw new Error(sp ? `The native terrain probe did not complete after entry with SP=0x${sp.toString(16)}`
      : 'The native terrain probe did not run');
  }
  let offset = base + outputSlot;
  return boundaries.map(({ name, coordinate, measure, offsets }) => {
    const joinBits = view.getUint32(base + coordinate, true);
    const join = view.getFloat32(base + coordinate, true);
    const points = offsets ? offsets.map(distance => `plus-${distance}`) : samplePoints;
    const samples = points.map((point, index) => {
      const bits = [0, 4, 8].map(field => view.getUint32(offset + field, true));
      const [x, height, derivative] = [0, 4, 8].map(field => view.getFloat32(offset + field, true));
      offset += sampleBytes;
      const expectedX = offsets ? x === Math.fround(join + offsets[index]) : bits[0] === joinBits + index - 1;
      if (!expectedX || ![x, height, derivative].every(Number.isFinite)) {
        throw new Error(`Invalid terrain sample ${point} ${name}`);
      }
      return { point, x, height, [measure]: derivative, bits: bits.map(word => word.toString(16).padStart(8, '0')) };
    });
    return { name, samples };
  });
}

module.exports = { withTerrainBoundaryProbe, readTerrainBoundaryProbe };
