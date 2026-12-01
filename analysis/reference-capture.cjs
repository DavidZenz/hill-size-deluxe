// Capture EXAMPLE.RPL by driving Replay Studio in the original DOS game.
// Usage: node analysis/reference-capture.cjs /path/to/emulators/dist /tmp/raw.csv [--one-button] [--through-rollout]
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { parseArgs } = require('node:util');
const { brakingSlopeFields, jumpTerrainFields, withTerrainProbes } = require('./dos-terrain-probes.cjs');
const { withTerrainBoundaryProbe, readTerrainBoundaryProbe } = require('./dos-terrain-boundary-probe.cjs');
const { collectDistanceEvidence } = require('./dos-distance-evidence.cjs');
const { createDosHostClock } = require('./dos-host-clock.cjs');

const fields = [
  ['hill_k', 0x45fc, 'u16'], ['dt', 0x14e0], ['tick', 0x4c50, 'u32'],
  ['phase', 0x4c6b, 'u8'], ['airborne', 0x5246, 'u8'],
  ['motion_y', 0x4614, 'i16'], ['left', 0x4616, 'u8'], ['right', 0x4617, 'u8'],
  ['pose', 0x4c6c], ['x', 0x5248], ['p524c', 0x524c], ['height', 0x5250],
  ['vx', 0x5254], ['vy_down', 0x5258], ['mass', 0x5290],
  ['wind_x', 0x4cc0], ['wind_y', 0x4cc4], ['wind_scale', 0x4cc8],
  ['wind_magnitude', 0x4ccc], ['wind_angle', 0x4cd0],
  ['angle1', 0x52c4], ['angle2', 0x52f0], ['body_scale', 0x4cb6],
  ['f5274', 0x5274], ['f5278', 0x5278], ['f527c', 0x527c],
  ['f5280', 0x5280], ['f5284', 0x5284], ['surface_angle', 0x52a2],
  ['p52b0', 0x52b0], ['p5236', 0x5236], ['rng', 0x18f2, 'u32'],
  ['p4c8e', 0x4c8e], ['distance', 0x523e], ['scoring_distance', 0x5242],
  ['wobble1', 0x4c70], ['wobble2', 0x4c74], ['wobble3', 0x4c78], ['wobble4', 0x4c7c],
  ['terrain_x', 0x14b4], ['terrain_y', 0x460a],
  ['p456a', 0x456a], ['p456e', 0x456e], ['p4576', 0x4576], ['p457a', 0x457a],
  ['p457e', 0x457e], ['p4582', 0x4582], ['p4586', 0x4586], ['p458a', 0x458a],
  ['p525c', 0x525c], ['p5288', 0x5288], ['p528c', 0x528c], ['p5294', 0x5294],
  ['p4566', 0x4566], ['p45d4', 0x45d4], ['p4c80', 0x4c80], ['p4c84', 0x4c84],
  ['p4c88', 0x4c88], ['p4c67', 0x4c67], ['p5d1c', 0x5d1c, 'u16'],
  ['p4c5a', 0x4c5a], ['p4c5f', 0x4c5f], ['p4c63', 0x4c63],
  ['p4c54', 0x4c54, 'u8'], ['p4c55', 0x4c55, 'i16'],
  ['p5334', 0x5334], ['p5358', 0x5358], ['p537c', 0x537c], ['p53a0', 0x53a0],
  ['p5320', 0x5320], ['p53c0', 0x53c0], ['p29be', 0x29be], ['p52ac', 0x52ac],
  ['p52aa', 0x52aa, 'i16'], ['p52c0', 0x52c0], ['p52ec', 0x52ec],
  ['p5298', 0x5298, 'u8'], ['p5299', 0x5299], ['p529d', 0x529d],
];

const landingFields = [
  ['p5330', 0x5330], ['p5354', 0x5354], ['p5378', 0x5378], ['p539c', 0x539c],
  ['p4ca8', 0x4ca8, 'u16'], ['p4caa', 0x4caa, 'i16'], ['p4cac', 0x4cac],
  ['p4cb0', 0x4cb0], ['p4cb4', 0x4cb4, 'u8'],
];
const landingSideFields = [['landing_side', 0x4c8c, 'u8'], ['trailing_side', 0x4c8d, 'u8']];
const additionalTerrainFields = [
  ['p4562', 0x4562], ['p4572', 0x4572], ['p45d8', 0x45d8], ['p45dc', 0x45dc],
  ['p45e0', 0x45e0], ['p45e4', 0x45e4], ['p45e8', 0x45e8], ['p45ec', 0x45ec],
  ['p45f0', 0x45f0], ['p45f4', 0x45f4],
];

const judgingFields = Array.from({ length: 5 }, (_, index) => {
  const judge = index + 1;
  const offset = 265 * judge;
  return [
    ['judge_mark_' + judge, 0x4bf4 + offset],
    ['judge_counts_' + judge, 0x4bf3 + offset, 'u8'],
    ['judge_tick_' + judge, 0x4bef + offset, 'u32'],
  ];
}).flat();
judgingFields.push(['judge_low', 0x5226, 'u8'], ['judge_high', 0x5227, 'u8']);

const rolloutFields = [
  ['p52b8', 0x52b8], ['p5328', 0x5328], ['p53c8', 0x53c8],
  ['p52c8', 0x52c8], ['p52f4', 0x52f4], ['p5338', 0x5338], ['p535c', 0x535c],
  ['p5380', 0x5380], ['p53a4', 0x53a4],
  ['torso_pitch', 0x52d0], ['torso_target', 0x5340], ['torso_rate', 0x5388],
  ['delayed_rebound_count', 0x4c5e, 'u8'],
  ['impact_normal', 0x4c92], ['impact_timing', 0x4c96], ['impact_posture', 0x4c9a],
  ['impact_yaw', 0x4c9e], ['impact_stance', 0x4ca2], ['impact_average', 0x4ca6],
  ['release_pending', 0x5247, 'u8'], ['result_latch', 0x4c58, 'u8'],
];

// Local coordinates materialized before the native skier is projected.
const posePoints = {
  hip: 0x447e, shoulder: 0x448a, head: 0x44c6,
  boot1: 0x4436, boot2: 0x445a, knee1: 0x4442, knee2: 0x4466,
  shoulder1: 0x4496, shoulder2: 0x44ae, elbow1: 0x44ea, elbow2: 0x44f6,
  hand1: 0x44a2, hand2: 0x44ba,
  tail1: 0x4406, tail2: 0x441e, tip1: 0x4412, tip2: 0x442a,
};
const poseFields = [
  ['draw_offset_height', 0x4cea],
  ...Object.entries({
    lean: 0x52e0, leg1Side: 0x52cc, leg2Side: 0x52f8, headPitch: 0x52d4,
    arm1Pitch: 0x52d8, arm2Pitch: 0x5304, arm1Side: 0x52dc, arm2Side: 0x5308,
    arm1Length: 0x52b4, arm2Length: 0x52bc,
  }),
  ...Object.entries(posePoints).flatMap(([point, address]) =>
    ['lateral', 'forward', 'height'].map((axis, index) => [point + '_' + axis, address + 4 * index])),
  ...Object.entries(posePoints).map(([point, address]) =>
    [point + '_screen_y', 0x4500 + 4 * ((address - 0x43fa) / 12), 'i16']),
];

// The headings' yellow glyphs identify each menu independently of CPU speed.
function headingMask(pixels, replayToolbar) {
  const [left, right, top, bottom] = replayToolbar ? [2, 71, 1, 11] : [9, 92, 45, 54];
  const bits = [];
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const i = 3 * (320 * y + x);
      bits.push(Number(pixels[i] > 165 && pixels[i + 1] > 130 && pixels[i + 2] < 120));
    }
  }
  return crypto.createHash('sha256').update(Buffer.from(bits)).digest('hex').slice(0, 12);
}

async function click(ci, x, y, { hold = false, pressMs = 90 } = {}) {
  ci.sendMouseMotion(x / 320, y / 200);
  ci.sendMouseSync();
  await sleep(140);
  ci.sendMouseButton(0, true);
  ci.sendMouseSync();
  if (hold) return;
  await sleep(pressMs);
  ci.sendMouseButton(0, false);
  ci.sendMouseSync();
  await sleep(280);
}

function readGuestFields(module, columns, segmentBase) {
  // In 8.5.3 the dump callback needs these two typed views of the existing WASM heap.
  for (const [name, Type] of [['HEAPU32', Uint32Array], ['HEAPU16', Uint16Array]]) {
    if (module[name]?.buffer !== module.HEAPU8.buffer) {
      module[name] = new Type(module.HEAPU8.buffer);
    }
  }
  module._dumpMemory(0);
  const dump = module.memoryContents;
  // The renderer can temporarily change DS. DSJ's MZ stack segment is
  // image-relative 0x2a27 and its startup code sets the data segment to 0x240d.
  const ds = segmentBase ?? dump.segments_physical.ss + (0x240d - 0x2a27) * 16;
  const view = new DataView(module.HEAPU8.buffer);
  const row = columns.map(([, offset, type]) => {
    const address = dump.memBase + ds + offset;
    switch (type) {
      case 'u8': return view.getUint8(address);
      case 'u16': return view.getUint16(address, true);
      case 'i16': return view.getInt16(address, true);
      case 'u32': return view.getUint32(address, true);
      default: return view.getFloat32(address, true);
    }
  });
  return { ds, row, cs: dump.segments_values.cs, ip: dump.ip };
}

const gameFiles = ['DSJ.EXE', 'DSJ.DAT', 'DSJ.CFG'];
const loadGameFiles = (names, directory = path.join(__dirname, '..')) => names.map(name => ({
  path: name,
  contents: new Uint8Array(fs.readFileSync(path.join(directory, name))),
}));

function isDrawingSample(cs, ip) {
  return cs === 0x0e58 && ip >= 0x2af8 && ip < 0x59d8;
}

async function openDosGame(dist, files, { cycles = 40000 } = {}) {
  if (!Number.isSafeInteger(cycles) || cycles < 1 || cycles > 0x7fffffff) {
    throw new RangeError('Expected a positive DOSBox cycle count');
  }
  require(path.join(dist, 'emulators.js'));
  const emulators = globalThis.emulators;
  emulators.pathPrefix = dist + path.sep;
  let module;
  const backend = emulators.backend.bind(emulators);
  emulators.backend = (init, transport, options) => {
    // Pin the package version. Its direct transport exposes the emulator module here.
    module = transport.module;
    return backend(init, transport, options);
  };
  const dosboxConf = ['[cpu]', `cycles=${cycles}`, '[mixer]', 'nosound=true', '[autoexec]', 'mount c .', 'c:', 'dsj.exe', ''].join('\n');
  const ci = await emulators.dosboxNode([{ dosboxConf, jsdosConf: { version: '8' } }, ...files]);
  return { ci, guest: module, cycles };
}

async function capture(dist, outputPath, {
  oneButton, replayPath, throughContact, throughRollout, judging, landingSide, hillK, scoreSeed, brakingSlopes, jumpTerrain,
  distanceProbe, recordedJumpCheck, hostClock, cycles, untilTick, frameSamples, pollMs, gameDir, terrainParameters, boundaryProbe, airflow, skierPose,
}) {
  const columns = [...fields];
  if (oneButton || replayPath || throughRollout || judging) columns.push(...landingFields);
  if (judging) columns.push(...judgingFields);
  if (landingSide || skierPose) columns.push(...landingSideFields);
  if (scoreSeed) columns.push(['input_rng', 0x56a4, 'u32']);
  if (brakingSlopes) columns.push(...brakingSlopeFields);
  if (jumpTerrain) columns.push(...jumpTerrainFields);
  if (terrainParameters) columns.push(...additionalTerrainFields);
  if (airflow) columns.push(['air_angle', 0x426a], ['air_speed', 0x426e]);
  if (throughRollout || skierPose) columns.push(...rolloutFields);
  if (skierPose) columns.push(...poseFields);
  const captureContact = throughContact || judging;
  const qualified = captureContact || throughRollout || untilTick !== undefined;
  const speedIndex = columns.findIndex(([name]) => name === 'p525c');
  const resultLatchIndex = columns.findIndex(([name]) => name === 'result_latch');
  const installation = gameDir ?? path.join(__dirname, '..');
  const filenames = fs.existsSync(path.join(installation, 'DSJ.VER'))
    ? [...gameFiles, 'DSJ.VER'] : gameFiles;
  const files = loadGameFiles(filenames, installation);
  const replayName = 'EXAMPLE.RPL';
  const replayFile = replayPath
    ? { path: replayName, contents: new Uint8Array(fs.readFileSync(replayPath)) }
    : loadGameFiles([replayName], gameDir)[0];
  files.push(replayFile);
  const executable = files.find(file => file.path === 'DSJ.EXE');
  const executableSha256 = (distanceProbe || boundaryProbe) && crypto.createHash('sha256').update(executable.contents).digest('hex');
  if (brakingSlopes || jumpTerrain || distanceProbe) {
    executable.contents = withTerrainProbes(executable.contents, { brakingSlopes, jumpTerrain, distanceProbe });
  }
  if (boundaryProbe) executable.contents = withTerrainBoundaryProbe(executable.contents, hillK, boundaryProbe);
  if (oneButton) {
    const { makeSingleButtonTakeoffProbe } = await import('./replay.mjs');
    replayFile.contents = makeSingleButtonTakeoffProbe(replayFile.contents);
  }
  const { ci, guest, cycles: configuredCycles } = await openDosGame(dist, files, { cycles });
  let pixels;
  let timer;
  let sampleFrame;
  ci.events().onFrame(rgb => {
    if (rgb) pixels = rgb;
    sampleFrame?.();
  });
  async function waitForScreen(ids, toolbar = false) {
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      if (pixels && ci.width() === 320 && ci.height() === 200) {
        const id = headingMask(pixels, toolbar);
        if (ids.includes(id)) return id;
      }
      await sleep(100);
    }
    throw Error('Timed out waiting for replay screen ' + ids.join(' or '));
  }
  try {
    const startup = [
      ['1c628584ec0e', 70, 107], // Select English
      ['942c2ac63954', 62, 163], // Accept sound configuration
      ['18f866e19208', 78, 131], // Open Replay Studio
    ];
    // A configured installation may skip the language and sound screens.
    for (let next = 0; next < startup.length;) {
      const id = await waitForScreen(startup.slice(next).map(([heading]) => heading));
      const index = startup.findIndex(([heading]) => heading === id);
      const [, x, y] = startup[index];
      await click(ci, x, y);
      next = index + 1;
    }
    const screens = [
      ['b34d97f7d3b3', 78, 63],  // Select EXAMPLE.RPL
      ['ffe28dd0de65', 78, 134], // View replay
    ];
    for (const [id, x, y] of screens) {
      await waitForScreen([id]);
      await click(ci, x, y);
    }
    await waitForScreen(['e1fe7cb8088b'], true);
    let first = readGuestFields(guest, columns);
    const initDeadline = Date.now() + 3000;
    while ((first.row[0] !== hillK || first.row[3] !== 1) && Date.now() < initDeadline) {
      await sleep(15);
      first = readGuestFields(guest, columns);
    }
    if (first.row[0] !== hillK || first.row[3] !== 1) {
      throw Error(`Expected K${hillK} at the gate in Replay Studio, observed K${first.row[0]} in phase ${first.row[3]}`);
    }
    if (boundaryProbe) {
      await click(ci, 9, 17);
      const playing = readGuestFields(guest, columns, first.ds);
      const boundaries = readTerrainBoundaryProbe(guest, playing.ds, boundaryProbe);
      const replaySha256 = crypto.createHash('sha256').update(replayFile.contents).digest('hex');
      const results = boundaryProbe === 'inrun' ? { boundaries } : { samples: boundaries[0].samples };
      const evidence = { hillK, executableSha256, replaySha256, observedTick: playing.row[2], ...results };
      fs.writeFileSync(outputPath, JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
      const sampleCount = boundaries.reduce((count, boundary) => count + boundary.samples.length, 0);
      console.log(`Captured ${sampleCount} native ${boundaryProbe} samples on K${hillK}`);
      return;
    }
    const records = [];
    const clock = hostClock && createDosHostClock(dist, configuredCycles);
    let previous;
    let latestTick = 0;
    let firstContact;
    let finalTick;
    let reachedTickLimit = false;
    function sample() {
      if (reachedTickLimit) return;
      const { row, cs, ip } = readGuestFields(guest, columns, first.ds);
      latestTick = row[2];
      const completedUpdate = isDrawingSample(cs, ip);
      if (untilTick !== undefined && completedUpdate && latestTick >= untilTick) reachedTickLimit = true;
      if (clock && row[0] === hillK && latestTick >= 2) {
        clock.observe(latestTick, completedUpdate, row[6], row[7], row[5]);
      }
      if (qualified && completedUpdate && firstContact === undefined && (row[3] === 11 || row[3] === 12)) {
        firstContact = latestTick;
      }
      // Replay Studio stops once the result is latched, the jumper is grounded
      // and the surface speed is at most 0.01 (EXE 0x1c993).
      if (throughRollout && completedUpdate && row[resultLatchIndex] && !row[4] && row[speedIndex] <= 0.01) {
        finalTick ??= latestTick;
      }
      const fingerprint = qualified ? [completedUpdate, ...row].join(',') : row.join(',');
      if (fingerprint !== previous) {
        records.push([cs, ip, ...row]);
        previous = fingerprint;
      }
    }
    sample();
    const pollInterval = pollMs ?? (throughRollout ? 1 : qualified ? 2 : 8);
    timer = setInterval(sample, pollInterval);
    if (frameSamples) sampleFrame = sample;
    async function startPlayback(pressMs) {
      await click(ci, 9, 17, { pressMs });
      const deadline = Date.now() + 3000;
      while (latestTick < 3 && Date.now() < deadline) await sleep(30);
      return latestTick >= 3;
    }
    if (!reachedTickLimit && !await startPlayback(90) && !await startPlayback(350)) {
      throw Error('Replay Studio did not start, last sampled tick ' + latestTick);
    }
    const deadline = Date.now() + (throughRollout ? 180000 : 90000);
    const done = () => reachedTickLimit || (throughRollout ? finalTick !== undefined
      : untilTick === undefined && latestTick >= (captureContact ? Math.min(900, (firstContact ?? 900) + 5) : 725));
    while (!done() && Date.now() < deadline) await sleep(60);
    if (!done()) throw Error('Timed out waiting for the capture endpoint at tick ' + latestTick);
    const csv = [['cs', 'ip', ...columns.map(([name]) => name)], ...records]
      .map(row => row.join(',')).join('\n') + '\n';
    fs.writeFileSync(outputPath, csv, { flag: 'wx' });
    if (clock) clock.save(outputPath, csv, { frameSamples: Boolean(frameSamples), pollMs: pollInterval });
    if (distanceProbe) {
      const completedContact = records.find(([cs, ip, , , tick]) => tick === firstContact && isDrawingSample(cs, ip));
      if (!completedContact) throw Error('Missing completed first-contact sample for distance probe');
      const contact = Object.fromEntries(columns.map(([name], index) => [name, completedContact[index + 2]]));
      const { slopes, ...evidence } = await collectDistanceEvidence(guest, first.ds, contact);
      const replay = replayFile.contents;
      const slopeBytes = Buffer.alloc(slopes.length * 4);
      slopes.forEach((slope, index) => slopeBytes.writeFloatLE(slope, index * 4));
      Object.assign(evidence, {
        hill: hillK, executableSha256,
        replaySha256: crypto.createHash('sha256').update(replay).digest('hex'),
        captureSha256: crypto.createHash('sha256').update(csv).digest('hex'),
        midpointSlopes: slopeBytes.toString('base64'),
      });
      try {
        if (recordedJumpCheck) {
          const { verifyRecordedJump } = await import('./verify-recorded-jump.mjs');
          let capturedRows;
          if (jumpTerrain) {
            const { practiceSamples } = await import('./finland-live-compare.mjs');
            capturedRows = practiceSamples(outputPath, true, hillK, csv);
          }
          evidence.fullReplay = verifyRecordedJump(replay, { ...evidence, slopes }, contact, capturedRows);
        }
      } finally {
        fs.writeFileSync(outputPath + '.distance.json', JSON.stringify(evidence) + '\n', { flag: 'wx' });
      }
    }
    console.log('Wrote ' + records.length + ' distinct guest snapshots to ' + outputPath);
  } finally {
    sampleFrame = undefined;
    clearInterval(timer);
    await ci.exit();
  }
}

module.exports = { click, headingMask, fields, landingFields, landingSideFields, judgingFields, rolloutFields, poseFields, gameFiles, loadGameFiles,
  openDosGame, readGuestFields, isDrawingSample };

if (require.main === module) {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    'one-button': { type: 'boolean' },
    'game-dir': { type: 'string' },
    replay: { type: 'string' },
    'through-contact': { type: 'boolean' },
    'through-rollout': { type: 'boolean' },
    judging: { type: 'boolean' },
    'landing-side': { type: 'boolean' },
    'hill-k': { type: 'string' },
    'score-seed': { type: 'boolean' },
    'braking-slopes': { type: 'boolean' },
    'jump-terrain': { type: 'boolean' },
    'terrain-parameters': { type: 'boolean' },
    airflow: { type: 'boolean' },
    'skier-pose': { type: 'boolean' },
    'outrun-boundary': { type: 'boolean' },
    'outrun-interior': { type: 'boolean' },
    'inrun-boundaries': { type: 'boolean' },
    'distance-probe': { type: 'boolean' },
    'verify-recorded-jump': { type: 'boolean' },
    'host-clock': { type: 'boolean' },
    cycles: { type: 'string' },
    'until-tick': { type: 'string' },
    'frame-samples': { type: 'boolean' },
    'poll-ms': { type: 'string' },
  } });
  const hillK = Number(values['hill-k'] ?? 105);
  const distanceProbe = values['distance-probe'] || values['verify-recorded-jump'];
  const untilTick = values['until-tick'] === undefined ? undefined : Number(values['until-tick']);
  const pollMs = values['poll-ms'] === undefined ? undefined : Number(values['poll-ms']);
  const verifyFreshCapture = values['verify-recorded-jump'] && values['jump-terrain'];
  const probes = [
    ['outrun-boundary', 'outrun'], ['outrun-interior', 'outrun-interior'], ['inrun-boundaries', 'inrun'],
  ].filter(([flag]) => values[flag]);
  const boundaryProbe = probes[0]?.[1];
  if (positionals.length !== 2 || (values['one-button'] && values.replay)
      || (values['through-contact'] && values['through-rollout']) || !Number.isInteger(hillK) || hillK < 1
      || ((values['braking-slopes'] || values['jump-terrain']) && !values['through-rollout'])
      || probes.length > 1
      || (boundaryProbe && (values['through-contact'] || values['through-rollout'] || values['host-clock']
        || values.judging || values['terrain-parameters'] || untilTick !== undefined))
      || (untilTick !== undefined && (!Number.isSafeInteger(untilTick) || untilTick < 2 || distanceProbe))
      || (pollMs !== undefined && (!Number.isSafeInteger(pollMs) || pollMs < 1 || pollMs > 0x7fffffff))
      || (distanceProbe && !values['through-contact'] && !values['through-rollout'])
      || (values['verify-recorded-jump'] && !values.replay)) {
    console.error('Usage: node analysis/reference-capture.cjs <emulators-dist> <new-output-path> [--game-dir directory] [--one-button | --replay path] [--through-contact | --through-rollout | --outrun-boundary | --outrun-interior | --inrun-boundaries] [--judging] [--landing-side] [--hill-k number] [--score-seed] [--braking-slopes] [--jump-terrain] [--terrain-parameters] [--airflow] [--skier-pose] [--distance-probe | --verify-recorded-jump] [--host-clock] [--cycles count] [--until-tick tick] [--frame-samples] [--poll-ms interval]');
    process.exit(2);
  }
  capture(path.resolve(positionals[0]), positionals[1], {
    gameDir: values['game-dir'], oneButton: values['one-button'], replayPath: values.replay, throughContact: values['through-contact'],
    throughRollout: values['through-rollout'],
    judging: values.judging || values['verify-recorded-jump'],
    landingSide: values['landing-side'] || verifyFreshCapture,
    hillK, scoreSeed: values['score-seed'], brakingSlopes: values['braking-slopes'] || verifyFreshCapture,
    jumpTerrain: values['jump-terrain'],
    terrainParameters: values['terrain-parameters'],
    boundaryProbe, airflow: values.airflow, skierPose: values['skier-pose'],
    distanceProbe, recordedJumpCheck: values['verify-recorded-jump'], hostClock: values['host-clock'],
    cycles: values.cycles === undefined ? undefined : Number(values.cycles), untilTick, frameSamples: values['frame-samples'], pollMs,
  }).then(
    () => process.exit(0),
    error => { console.error(error.message); process.exit(1); },
  );
}
