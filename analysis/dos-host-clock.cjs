const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { performance } = require('node:perf_hooks');

const fields = Object.freeze(['hostMicros', 'tick', 'drawing', 'left', 'right', 'motionY']);

function createDosHostClock(dist, cycles) {
  const emulator = {
    cycles,
    wrapperSha256: createHash('sha256').update(readFileSync(join(dist, 'wdosbox.js'))).digest('hex'),
    wasmSha256: createHash('sha256').update(readFileSync(join(dist, 'wdosbox.wasm'))).digest('hex'),
  };
  const start = performance.now();
  const observations = [];
  const now = () => Math.round((performance.now() - start) * 1000);

  // Time the host read. The guest may have completed an update between reads.
  function observe(tick, drawing, left, right, motionY) {
    observations.push([now(), tick, Number(drawing), left, right, motionY]);
  }

  function save(path, csv, sampling) {
    const captureSha256 = createHash('sha256').update(csv).digest('hex');
    writeFileSync(path + '.host-clock.json', JSON.stringify({ captureSha256, emulator, fields, observations, sampling }) + '\n', { flag: 'wx' });
  }

  return { now, observe, save };
}

module.exports = { createDosHostClock, fields };
