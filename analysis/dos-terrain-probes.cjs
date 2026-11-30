const { createHash } = require('node:crypto');

const brakingSlopeFields = [['braking_slope', 0x6090], ['braking_slope_ahead', 0x6094]];
const jumpTerrainFields = [
  ['early_takeoff_slope', 0x6098], ['collision_height', 0x609c], ['flight_behind_height', 0x60a0],
  ['flight_surface_height', 0x60a4], ['flight_reach_slope', 0x53d0],
];
const referenceDigest = '4565152f18f3de25cae3fe220a2d19ce96744ba70b9b5c4eeb5ea5d338e65e30';

// FST measured height; FCOMP jumper height; FNSTSW [BP+disp]; MOV AH; SAHF.
function logHeightComparison(guest, offset, lowAddress, statusLocal) {
  Buffer.from([0xd9, 0x16, lowAddress, 0x60, 0xd8, 0x1e, 0x50, 0x52, 0xdd, 0x7e, statusLocal,
    0x8a, 0x66, statusLocal + 1, 0x9e]).copy(guest, offset);
}

// Instrument an isolated DOSBox guest copy. Scalar logging slots are in the
// gap below the guest stack segment. The original comparisons stay in place.
function withTerrainProbes(source, { brakingSlopes, jumpTerrain, distanceProbe }) {
  if (createHash('sha256').update(source).digest('hex') !== referenceDigest) {
    throw new Error('The terrain probes require the reference DSJ 2.10 executable');
  }
  const guest = Buffer.from(source);
  if (brakingSlopes) {
    // FST slope; FLD threshold; FCOMPP; FNSTSW [BP-4]; FWAIT; MOV AH; SAHF.
    Buffer.from('d91690602edb2ea796ded9dd7efc9b8a66fd9e', 'hex').copy(guest, 0x1bcce);
    // FST look-ahead slope; FCOMPP; FNSTSW [BP-6]; MOV AH; SAHF.
    Buffer.from('d9169460ded9dd7efa8a66fb9e', 'hex').copy(guest, 0x1bd16);
  }
  if (jumpTerrain) {
    // FST midpoint slope; square ST(0); add one before the square-root call.
    Buffer.from('d9169860d8c8cd3c98063b96', 'hex').copy(guest, 0x19f5c);
    // Both collision branches and the flight look-behind test use the same
    // x87 status-word sequence. DOSBox stores the status synchronously.
    logHeightComparison(guest, 0x211ff, 0x9c, 0xf0);
    logHeightComparison(guest, 0x21233, 0x9c, 0xec);
    logHeightComparison(guest, 0x1b6e8, 0xa0, 0xfe);
    // FST height under the jumper; compute and store the original blend.
    Buffer.from('d916a460dee9def9d91ebe299b', 'hex').copy(guest, 0x1b741);
  }
  if (distanceProbe) {
    // The loader reserves an extra 20 KiB below the live stack for the probe.
    // The Borland startup derives its heap start from the initialized SP.
    guest.writeUInt16LE(0x6000, 0x10);
    guest.writeUInt16LE(guest.readUInt16LE(0x0a) + 0x500, 0x0a);
    // Save SI and use it as the offset into a private 16 KiB stack segment buffer.
    Buffer.from('83ec0e5631f6d9460ed95ef8d9eed95ef49b90909090909090', 'hex').copy(guest, 0x23fab);
    // Log the sampled slope, advance the cursor and square it for the integrand.
    Buffer.from('36d91483c604d8c8d9e8dec1', 'hex').copy(guest, 0x24007);
    // Publish the previous sum before adding this segment. Then advance X and
    // wrap the buffer pointer within its reserved range.
    Buffer.from('d84e06d946f4d916b060dec1d95ef4d946f8d84606d95ef881e6ff3f', 'hex').copy(guest, 0x24018);
    // Publish the cursor and the native binary32 total, then restore SI.
    Buffer.from('8936a8605ed946f4d916ac609b909090', 'hex').copy(guest, 0x2404b);
  }
  return guest;
}

module.exports = { brakingSlopeFields, jumpTerrainFields, withTerrainProbes };
