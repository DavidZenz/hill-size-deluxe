import assert from 'node:assert/strict';
import test from 'node:test';
import { attachBrowserMouse, createFixedTickInput, decodeFixedTickReplay, tickHz } from './fixed-tick-input.mjs';

test('render cadence and a stalled animation frame produce the same 70 input frames', () => {
  const start = 103.875;
  const end = tick => start + tick * 1000 / tickHz;
  const events = [
    [start, 'recordMove', 1, 2],
    [end(1), 'recordMove', 3, -1],
    [end(1) + 0.001, 'recordMove', -2, 5],
    [end(2), 'recordButton', 2, true],
    [end(2), 'recordButton', 1, true],
    [end(3) - 0.01, 'recordButton', 2, false],
    [end(3), 'recordButton', 1, false],
    [end(69), 'recordMove', 7, 11],
  ];
  function renderAt(cadence) {
    const input = createFixedTickInput(start);
    const frames = [];
    let index = 0;
    for (const now of cadence) {
      while (index < events.length && events[index][0] <= now) {
        const [time, method, ...args] = events[index++];
        input[method](time, ...args);
      }
      frames.push(...input.advanceTo(now));
    }
    const replay = decodeFixedTickReplay(input.exportReplay());
    assert.deepEqual(replay.frames, frames);
    return replay.frames;
  }
  const stalled = renderAt([end(70)]);
  const at60Hz = renderAt(Array.from({ length: 60 }, (_, i) => start + (i + 1) * 1000 / 60));
  const at144Hz = renderAt(Array.from({ length: 144 }, (_, i) => start + (i + 1) * 1000 / 144));
  assert.deepEqual(at60Hz, stalled);
  assert.deepEqual(at144Hz, stalled);
  assert.equal(stalled.length, 70);
  assert.deepEqual(stalled.slice(0, 3), [
    { tick: 1, dx: 4, dy: 1, buttons: 0, buttonChanges: [] },
    { tick: 2, dx: -2, dy: 5, buttons: 3, buttonChanges: [2, 3] },
    { tick: 3, dx: 0, dy: 0, buttons: 0, buttonChanges: [1, 0] },
  ]);
  assert.deepEqual(stalled[68], { tick: 69, dx: 7, dy: 11, buttons: 0, buttonChanges: [] });
});

test('late events affect the next unprocessed tick and preserve a same-tick click', () => {
  const input = createFixedTickInput(0);
  const [first] = input.advanceTo(15);
  input.recordButton(12, 1, false);
  input.recordButton(10, 1, true);
  input.recordMove(9, -4, 2);
  assert.deepEqual(input.advanceTo(14), []);
  const [second] = input.advanceTo(30);
  assert.deepEqual(second, { tick: 2, dx: -4, dy: 2, buttons: 0, buttonChanges: [1, 0] });
  assert.deepEqual(decodeFixedTickReplay(input.exportReplay()).frames, [first, second]);
  assert.deepEqual(first, { tick: 1, dx: 0, dy: 0, buttons: 0, buttonChanges: [] });
});

test('a catch-up consumer stops at its final tick and retains later events', () => {
  const input = createFixedTickInput(0);
  input.recordMove(59, 3, 4);
  const visited = [];
  const emitted = input.advanceTo(2 * 60 * 60 * 1000, frame => {
    visited.push(frame);
    if (frame.tick === 1) input.recordButton(18, 1, true);
    return frame.tick < 4;
  });
  assert.deepEqual(emitted, visited);
  assert.deepEqual(emitted.map(frame => frame.tick), [1, 2, 3, 4]);
  assert.ok(emitted.every(frame => frame.buttons === 0));
  assert.deepEqual(decodeFixedTickReplay(input.exportReplay()).frames, emitted);
  assert.deepEqual(input.advanceTo(72), [{ tick: 5, dx: 3, dy: 4, buttons: 1, buttonChanges: [1] }]);
});

test('mouse binding handles release outside the target, focus loss and teardown', () => {
  const window = new EventTarget();
  window.performance = { now: () => 50 };
  const document = new EventTarget();
  document.defaultView = window;
  const target = new EventTarget();
  target.ownerDocument = document;
  const input = createFixedTickInput(0);
  const detach = attachBrowserMouse(target, input);

  function dispatch(receiver, type, timeStamp, properties = {}) {
    const event = new Event(type);
    for (const [key, value] of Object.entries({ timeStamp, ...properties })) {
      Object.defineProperty(event, key, { value });
    }
    receiver.dispatchEvent(event);
  }
  dispatch(target, 'mousedown', 1, { button: 0 });
  dispatch(target, 'mousedown', 2, { button: 2 });
  dispatch(target, 'mousemove', 3, { movementX: 4, movementY: -9 });
  dispatch(window, 'mouseup', 20, { button: 0 });
  dispatch(window, 'blur', 30);
  dispatch(target, 'mousedown', 44, { button: 0 });
  detach();
  dispatch(target, 'mousedown', 55, { button: 2 });
  assert.deepEqual(input.advanceTo(70), [
    { tick: 1, dx: 4, dy: -9, buttons: 3, buttonChanges: [1, 3] },
    { tick: 2, dx: 0, dy: 0, buttons: 2, buttonChanges: [2] },
    { tick: 3, dx: 0, dy: 0, buttons: 0, buttonChanges: [0] },
    { tick: 4, dx: 0, dy: 0, buttons: 0, buttonChanges: [1, 0] },
  ]);
});

test('complete coalesced mouse samples keep their ticks and incomplete samples fall back', () => {
  const window = new EventTarget();
  window.PointerEvent = class { getCoalescedEvents() {} };
  window.performance = { now: () => 60 };
  const document = new EventTarget();
  document.defaultView = window;
  const target = new EventTarget();
  target.ownerDocument = document;
  document.pointerLockElement = target;
  const input = createFixedTickInput(0);
  const detach = attachBrowserMouse(target, input);

  function movement(type, timeStamp, movementX, movementY, samples) {
    const event = new Event(type);
    for (const [key, value] of Object.entries({ timeStamp, movementX, movementY, pointerType: 'mouse',
      isTrusted: true, getCoalescedEvents: () => samples })) {
      Object.defineProperty(event, key, { value });
    }
    target.dispatchEvent(event);
  }
  movement('pointermove', 15, 0, 1, [
    { timeStamp: 14, movementX: -1, movementY: 2 },
    { timeStamp: 15, movementX: 1, movementY: -1 },
  ]);
  movement('mousemove', 15, 0, 1);
  movement('pointermove', 30, 0, 0, [
    { timeStamp: 29, movementX: 0, movementY: 0 },
    { timeStamp: 30, movementX: 0, movementY: 0 },
  ]);
  movement('mousemove', 30, 7, -8);
  document.pointerLockElement = null;
  movement('pointermove', 45, 3, 4, []);
  movement('mousemove', 45, 3, 4);
  detach();
  assert.deepEqual(input.advanceTo(58).map(({ dx, dy }) => [dx, dy]), [[-1, 2], [1, -1], [7, -8], [3, 4]]);
});

test('replay decoding rejects inconsistent masks and missing ticks', () => {
  const frame = { tick: 1, dx: 0, dy: 0, buttons: 2, buttonChanges: [1] };
  const encoded = frames => JSON.stringify({ version: 1, tickHz, frames });
  assert.throws(() => decodeFixedTickReplay(encoded([frame])), /inconsistent button state/i);
  assert.throws(() => decodeFixedTickReplay(encoded([{ ...frame, tick: 2 }])), /invalid input frame/i);
});
