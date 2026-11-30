// Exercise the human input path in DOS Practice with a staggered takeoff.
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { parseArgs } = require('node:util');
const { click, headingMask, fields, landingFields, landingSideFields, judgingFields, rolloutFields, gameFiles, loadGameFiles,
  openDosGame, readGuestFields, isDrawingSample } = require('./reference-capture.cjs');
const { createDosHostClock } = require('./dos-host-clock.cjs');

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  'through-rollout': { type: 'boolean' },
  'lead-tick': { type: 'string' },
  'gate-tick': { type: 'string' },
  'motion-file': { type: 'string' },
  'landing-left': { type: 'string' },
  'landing-right': { type: 'string' },
  'gate-plan': { type: 'string' },
  'native-replay': { type: 'string' },
  'hill-k': { type: 'string' },
  'host-clock': { type: 'boolean' },
  cycles: { type: 'string' },
} });
const [dist, output, lead] = positionals;
const cycles = values.cycles === undefined ? undefined : Number(values.cycles);
const hillK = Number(values['hill-k'] ?? 105);
const hillSelector = new Map([[105, 76], [135, 98], [170, 87], [220, 110]]);
const gatePlan = values['gate-plan'] ? JSON.parse(fs.readFileSync(values['gate-plan'], 'utf8')) : null;
if (values['gate-plan'] && (typeof gatePlan !== 'object' || !gatePlan || Array.isArray(gatePlan))) {
  throw new Error('Expected a gate plan object');
}
const dismissal = gatePlan?.dismissal;
if (dismissal !== undefined) {
  if (!dismissal || !Number.isSafeInteger(dismissal.offset) || dismissal.offset < 0
      || !Number.isSafeInteger(dismissal.holdTicks) || dismissal.holdTicks < 1 || gatePlan.endTick !== undefined
      || (dismissal.button !== undefined && dismissal.button !== 0 && dismissal.button !== 1)
      || (dismissal.motion !== undefined && (!Array.isArray(dismissal.motion) || !dismissal.motion.length
        || !dismissal.motion.every(Number.isSafeInteger)))
      || (dismissal.button === undefined && dismissal.motion === undefined)) {
    throw new Error('Expected a dismissal offset, holdTicks and a button or motion in a full Practice plan');
  }
}
const nativeReplay = values['native-replay'];
const throughRollout = values['through-rollout'] || gatePlan !== null || Boolean(nativeReplay);
const leadTick = values['lead-tick'] === undefined ? null : Number(values['lead-tick']);
const gateTick = values['gate-tick'] === undefined ? null : Number(values['gate-tick']);
const landing = [Number(values['landing-left'] ?? 0), Number(values['landing-right'] ?? 0)];
if (positionals.length !== 3 || !(gatePlan ? lead === 'gate' : ['left', 'right', 'both'].includes(lead))
    || !hillSelector.has(hillK) || (hillK !== 105 && !gatePlan && leadTick === null)
    || (leadTick !== null && (!Number.isSafeInteger(leadTick) || leadTick < 86 || (hillK === 105 && leadTick > 400)))
    || (gateTick !== null && (!Number.isInteger(gateTick) || gateTick < 65))
    || !landing.every(tick => Number.isSafeInteger(tick) && tick >= 0)
    || (nativeReplay && gatePlan?.endTick !== undefined)) {
  throw new Error('Usage: node analysis/finland-live-capture.cjs <emulators-dist> <new-output.csv> <left|right|both> [--lead-tick tick] [--gate-tick 65+] [--motion-file path] [--landing-left tick] [--landing-right tick] [--through-rollout] [--native-replay path] [--host-clock] [--cycles count], or <emulators-dist> <new-output.csv> gate --gate-plan path [--motion-file path] [--native-replay path with no endTick in plan] [--host-clock] [--cycles count]. Use --hill-k 105|135|170|220 and supply --lead-tick or --gate-plan for hills other than K105.');
}
if (gatePlan) {
  const { endTick, transitions, holdMenuButton = false, observeLate = false } = gatePlan;
  if ((endTick !== undefined && (!Number.isSafeInteger(endTick) || endTick < 2)) || !Array.isArray(transitions)
      || typeof holdMenuButton !== 'boolean' || typeof observeLate !== 'boolean' || !transitions.every((event, index) => {
        if (!Array.isArray(event) || event.length !== 3) return false;
        const [tick, button, down] = event;
        return Number.isSafeInteger(tick) && tick >= 3 && (endTick === undefined || tick <= endTick)
          && tick >= (transitions[index - 1]?.[0] ?? 0)
          && (button === 0 || button === 1) && typeof down === 'boolean';
      })) {
    throw new Error('Expected ordered [tick, button, pressed] transitions and an optional end tick in the gate plan');
  }
}
const motion = values['motion-file'] ? JSON.parse(fs.readFileSync(values['motion-file'], 'utf8')) : [];
if (!Array.isArray(motion)) throw new Error('Expected a list of vertical motion samples');
let lastMotionTick = 1;
for (const [tick, deltas] of motion) {
  if (!Number.isSafeInteger(tick) || tick <= lastMotionTick || !Array.isArray(deltas)
      || !deltas.length || !deltas.every(Number.isSafeInteger) || (gatePlan?.endTick !== undefined && tick > gatePlan.endTick)) {
    throw new Error('Expected ordered [tick, vertical deltas] pairs in the motion file');
  }
  lastMotionTick = tick;
}

const columns = [...fields, ...landingFields, ['mouse_latch', 0x461a, 'u8']];
const dismissalFields = [
  ['practice_ended', 0x296e, 'u8'], ['replay_mode', 0x3f4a, 'u8'],
  ['last_judge', 0x4cf0, 'u32'], ['input_active', 0x4c4e, 'u8'],
];
if (dismissal) columns.push(...dismissalFields);
if (landing.some(Boolean) || nativeReplay) columns.push(...landingSideFields);
if (motion.length) columns.push(['wind_aux_0', 0x4cd4], ['wind_aux_1', 0x4cd8], ['wind_aux_2', 0x4cdc], ['snow', 0x4ce0, 'u8']);
if (throughRollout) columns.push(...judgingFields, ...rolloutFields);
const names = columns.map(([name]) => name);
const watched = ['hill_k', 'tick', 'phase', 'x', 'left', 'right', 'p5299'];
if (values['host-clock']) watched.push('motion_y');
if (throughRollout) watched.push('airborne', 'p525c', 'result_latch');
if (dismissal) watched.push(...dismissalFields.map(([name]) => name));
const index = Object.fromEntries(watched.map(name => [name, names.indexOf(name)]));

async function capture() {
  const encodeNative = nativeReplay ? (await import('./replay.mjs')).encodeCapturedReplayPayload : null;
  const { ci, guest, cycles: configuredCycles } = await openDosGame(path.resolve(dist), loadGameFiles(gameFiles), { cycles });
  const records = [['cs', 'ip', ...names]];
  const events = [];
  const clock = values['host-clock'] && createDosHostClock(path.resolve(dist), configuredCycles);
  let pixels, state, timer, previous, stopped, replayPayload;
  let observingDismissal, dismissed, lastDrawing, notifyDraw;
  ci.events().onFrame(rgb => {
    if (rgb) pixels = rgb;
    if (timer) sample();
  });

  async function waitFor(read, label, timeout = 20000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const value = read();
      if (value) return value;
      await sleep(2);
    }
    throw new Error(`Timed out waiting for ${label} at tick ${state?.tick}, phase ${state?.phase}`);
  }
  function nextTick(test, label) {
    return waitFor(() => state?.drawing && test(state) && state, label, gatePlan ? 60000 : undefined);
  }
  function drawTick(tick, label, observeLate = false) {
    const ready = state => {
      if (stopped && stopped.tick < tick) throw new Error(`Rollout stopped at tick ${stopped.tick} before ${label} on tick ${tick}`);
      if (!observeLate && state.tick > tick) throw new Error(`Missed ${label} on tick ${tick}, observed ${state.tick}`);
      return state.tick >= tick;
    };
    if (!observeLate) return nextTick(ready, label);
    // A later poll can overwrite a drawing observation before the script's
    // polling loop sees it. Wake on the qualifying sample itself.
    return new Promise((resolve, reject) => {
      const finish = (settle, value) => {
        clearTimeout(timeout);
        notifyDraw = undefined;
        settle(value);
      };
      const timeout = setTimeout(() => finish(reject,
        new Error(`Timed out waiting for ${label} at tick ${state?.tick}, phase ${state?.phase}`)), 60000);
      notifyDraw = row => {
        try {
          if (ready(row)) finish(resolve, row);
        } catch (error) {
          finish(reject, error);
        }
      };
      if (state?.drawing && state.hill_k === hillK) notifyDraw(state);
    });
  }
  const exactTick = (tick, label) => drawTick(tick, label);
  function sample() {
    if (stopped || dismissed) return;
    const { row, cs, ip, ds } = readGuestFields(guest, columns);
    const drawing = isDrawingSample(cs, ip);
    state = { drawing };
    for (const name of watched) state[name] = row[index[name]];
    if (state.hill_k !== hillK || state.tick < 2 || (!throughRollout && state.tick > 900)) return;
    if (clock) clock.observe(state.tick, drawing, state.left, state.right, state.motion_y);
    const fingerprint = [drawing, ...row].join(',');
    if (fingerprint !== previous) records.push([cs, ip, ...row]);
    previous = fingerprint;
    if (observingDismissal && state.result_latch && state.practice_ended) {
      dismissed = { state, lastDrawing };
      saveReplayPayload(ds);
      return;
    }
    if (dismissal && drawing) lastDrawing = state;
    if (gatePlan?.endTick === undefined && throughRollout && drawing && state.result_latch && !state.airborne && state.p525c <= 0.01) {
      stopped = state;
      saveReplayPayload(ds);
    }
    if (drawing) notifyDraw?.(state);
  }
  function saveReplayPayload(ds) {
    if (!nativeReplay) return;
    // DS:3f54 holds the far pointer to the native v2.00 replay payload.
    const { memBase } = guest.memoryContents;
    const memory = new DataView(guest.HEAPU8.buffer);
    const pointer = memBase + ds + 0x3f54;
    const address = memBase + memory.getUint16(pointer + 2, true) * 16 + memory.getUint16(pointer, true);
    replayPayload = guest.HEAPU8.slice(address, address + 0x4b5);
  }
  function button(index, down) {
    const sentMicros = clock && clock.now();
    ci.sendMouseButton(index, down);
    ci.sendMouseSync();
    events.push({ afterObservedTick: state.tick, button: index, down,
      ...(clock && { sentMicros, syncMicros: clock.now() }) });
  }
  function move(deltas) {
    const sentMicros = clock && clock.now();
    for (const dy of deltas) ci.sendMouseRelativeMotion(0, dy);
    ci.sendMouseSync();
    events.push({ afterObservedTick: state.tick, verticalDeltas: deltas,
      ...(clock && { sentMicros, syncMicros: clock.now() }) });
  }
  function save(endpoint, inputs) {
    const csv = records.map(row => row.join(',')).join('\n') + '\n';
    fs.writeFileSync(output, csv, { flag: 'wx' });
    if (clock) clock.save(output, csv, { frameSamples: true });
    fs.writeFileSync(output + '.events.json', JSON.stringify(inputs, null, 2) + '\n', { flag: 'wx' });
    if (encodeNative) fs.writeFileSync(nativeReplay, encodeNative(replayPayload), { flag: 'wx' });
    console.log(`Recorded ${endpoint}`);
  }
  async function probeDismissal() {
    const contact = await nextTick(row => row.result_latch && row.p5299 > 0, 'scored contact');
    const requestedTick = contact.last_judge + dismissal.offset;
    const boundary = await exactTick(requestedTick - 1, 'Practice dismissal input boundary');
    observingDismissal = true;
    if (dismissal.button !== undefined) button(dismissal.button, true);
    if (dismissal.motion) move(dismissal.motion);
    // Dispatch is keyed to a draw sample. The outer input poll can still read
    // the press on that same guest tick, after drawing has finished.
    await waitFor(() => dismissed || stopped || (state?.drawing && state.tick >= requestedTick + dismissal.holdTicks - 1),
      'Practice dismissal probe hold');
    if (!dismissed && !stopped && dismissal.button !== undefined) button(dismissal.button, false);
    await waitFor(() => dismissed || stopped, 'Practice dismissal or physical stop', 90000);
    const endpoint = dismissed ? `dismissal on tick ${dismissed.state.tick}` : `full stop on tick ${stopped.tick}`;
    save(`Practice ${endpoint}`, { ...gatePlan, events, probe: { requestedTick, boundary, dismissed, stopped } });
  }

  try {
    for (const [heading, x, y] of [
      ['1c628584ec0e', 70, 107], // English
      ['942c2ac63954', 62, 163], // Sound configuration
      ['18f866e19208', 73, 107], // Practice
      ['a16f88561ab2', 75, hillSelector.get(hillK)], // Select the Practice hill.
    ]) {
      await waitFor(() => pixels && ci.width() === 320 && ci.height() === 200
        && headingMask(pixels, false) === heading, 'menu ' + heading);
      const selectingHill = heading === 'a16f88561ab2';
      if (selectingHill) timer = setInterval(sample, throughRollout ? 1 : 2);
      await click(ci, x, y, { hold: selectingHill && gatePlan?.holdMenuButton });
    }

    if (gatePlan) {
      const { endTick, transitions, observeLate } = gatePlan;
      const motionByTick = new Map(motion);
      const inputTicks = new Set([...transitions.map(([tick]) => tick), ...motionByTick.keys()]);
      for (const tick of [...inputTicks].sort((a, b) => a - b)) {
        const boundary = await drawTick(tick - 1, 'gate input boundary', observeLate);
        const firstEvent = events.length;
        for (const [, index, down] of transitions.filter(([at]) => at === tick)) button(index, down);
        if (motionByTick.has(tick)) move(motionByTick.get(tick));
        if (observeLate) {
          // The next observed draw bounds when another group may be sent. The
          // native replay, rather than this draw, records the consumed inputs.
          for (let index = firstEvent; index < events.length; index++) events[index].requestedTick = tick;
          await drawTick(boundary.tick + 1, 'draw after planned input', true);
        } else {
          await exactTick(tick, 'gate plan input sample');
        }
      }
      if (dismissal) return await probeDismissal();
      if (endTick === undefined) await waitFor(() => stopped, 'rollout stop', 90000);
      else await drawTick(endTick, 'gate probe endpoint', observeLate);
      save(`button plan through tick ${endTick ?? stopped.tick}`, { ...gatePlan, events });
      return;
    }

    if (gateTick === null) await nextTick(tick => tick.hill_k === hillK && tick.phase === 1 && tick.tick >= 68, 'open gate');
    else await exactTick(gateTick - 1, 'tick before opening the gate');
    button(0, true);
    const gate = await nextTick(tick => tick.phase === 2, 'push-off');
    if (gateTick !== null && gate.tick !== gateTick) throw new Error(`Requested push-off on ${gateTick}, sampled on ${gate.tick}`);
    button(0, false);

    if (leadTick === null) await nextTick(tick => tick.phase === 3 && tick.x >= 47.6, 'takeoff approach');
    else await exactTick(leadTick - 1, 'tick before the lead press');
    const first = lead === 'right' ? 1 : 0;
    const second = 1 - first;
    button(first, true);
    if (lead !== 'both') {
      const firstPress = await nextTick(tick => (leadTick !== null || tick.phase === 4)
        && (first === 0 ? tick.left && !tick.right : tick.right && !tick.left), 'single lead button');
      if (leadTick === null) await nextTick(tick => tick.tick >= firstPress.tick + 2, 'stagger interval');
      else {
        if (firstPress.tick !== leadTick) throw new Error(`Requested lead on ${leadTick}, sampled on ${firstPress.tick}`);
        await exactTick(leadTick + 2, 'tick before both buttons');
      }
    }
    button(second, true);
    const both = await nextTick(tick => tick.left && tick.right, 'both buttons');
    if (leadTick === null) await nextTick(tick => tick.tick >= both.tick + 8, 'end of takeoff hold');
    else {
      const bothTick = leadTick + (lead === 'both' ? 0 : 3);
      if (both.tick !== bothTick) throw new Error(`Requested both buttons on ${bothTick}, sampled on ${both.tick}`);
      await exactTick(leadTick + 12, 'end of the 13-tick takeoff hold');
    }
    button(first, false);
    button(second, false);
    if (leadTick !== null) {
      const released = await exactTick(leadTick + 13, 'takeoff button release');
      if (released.left || released.right) throw new Error(`Buttons remained held on tick ${released.tick}`);
    }

    for (const [tick, deltas] of motion) {
      await exactTick(tick - 1, 'tick before relative mouse motion');
      move(deltas);
      await exactTick(tick, 'relative mouse motion');
    }

    const landingEdges = new Set(landing.filter(Boolean).flatMap(tick => [tick, tick + 1]));
    for (const tick of [...landingEdges].sort((a, b) => a - b)) {
      await exactTick(tick - 1, 'tick before a landing-button transition');
      for (const [index, pulse] of landing.entries()) {
        if (tick === pulse) button(index, true);
        if (pulse && tick === pulse + 1) button(index, false);
      }
      const sampled = await exactTick(tick, 'landing-button transition');
      if (sampled.left !== Number(landing[0] === tick) || sampled.right !== Number(landing[1] === tick)) {
        throw new Error(`Unexpected landing buttons on tick ${tick}`);
      }
    }

    const contact = await nextTick(tick => tick.p5299 > 0, 'first contact');
    if (throughRollout) await waitFor(() => stopped, 'rollout stop', 45000);
    const inputs = leadTick === null ? { lead, events } : { lead, leadTick, events };
    const endpoint = throughRollout ? `rollout stop at tick ${stopped.tick}` : `contact at tick ${contact.tick}`;
    save(`${lead}-first practice through ${endpoint}`, inputs);
  } finally {
    clearInterval(timer);
    await ci.exit();
  }
}

capture().then(() => process.exit(0), error => {
  console.error(error.message);
  process.exit(1);
});
