import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { decodeFixedTickReplay } from './fixed-tick-input.mjs';
import { runFixedTickLoop } from './fixed-tick-loop.mjs';

function clock() {
  const window = new EventTarget();
  const target = new EventTarget();
  const requests = new Map();
  let now = 0;
  let nextRequest = 0;
  window.performance = { now: () => now };
  window.requestAnimationFrame = callback => {
    requests.set(++nextRequest, callback);
    return nextRequest;
  };
  window.cancelAnimationFrame = id => requests.delete(id);
  target.ownerDocument = new EventTarget();
  target.ownerDocument.defaultView = window;
  return {
    target, requests,
    paint(time) {
      now = time;
      for (const [id, callback] of [...requests]) {
        requests.delete(id);
        callback(now);
      }
    },
  };
}

function dispatch(receiver, type, timeStamp, properties = {}) {
  const event = new Event(type);
  for (const [key, value] of Object.entries({ timeStamp, ...properties })) {
    Object.defineProperty(event, key, { value });
  }
  receiver.dispatchEvent(event);
}

test('the browser loop catches up before rendering and exports only simulated ticks', async () => {
  const { target, paint, requests } = clock();
  const consumed = [];
  const painted = [];
  const replay = runFixedTickLoop(target, {
    step(frame) {
      consumed.push(frame);
      return frame.tick < 5;
    },
    render(now) { painted.push([now, consumed.length]); },
  });
  paint(10);
  paint(32);
  paint(1032);
  assert.deepEqual(painted, [[10, 0], [32, 2], [1032, 5]]);
  assert.deepEqual(consumed.map(frame => frame.tick), [1, 2, 3, 4, 5]);
  assert.deepEqual(decodeFixedTickReplay(await replay).frames, consumed);
  assert.equal(requests.size, 0);
});

test('abort and failed simulation steps stop the loop during catch-up', async () => {
  for (const stop of ['abort', 'throw']) {
    const { target, paint, requests } = clock();
    const controller = new AbortController();
    const error = new Error(stop);
    const ticks = [];
    const replay = runFixedTickLoop(target, {
      signal: controller.signal,
      step(frame) {
        ticks.push(frame.tick);
        if (stop === 'throw') throw error;
        controller.abort(error);
      },
    });
    paint(1000);
    await assert.rejects(replay, { message: stop });
    assert.deepEqual(ticks, [1]);
    assert.equal(requests.size, 0);
  }
});

test('aborting between renders cancels the pending animation frame', async () => {
  const { target, requests } = clock();
  const controller = new AbortController();
  const replay = runFixedTickLoop(target, { signal: controller.signal, step: () => assert.fail('unexpected step') });
  assert.equal(requests.size, 1);
  controller.abort();
  assert.equal(requests.size, 0);
  await assert.rejects(replay, { name: 'AbortError' });
});

test('a pointer-lock-only loop releases held input on unlock and resumes on relock', async () => {
  const { target, paint } = clock();
  const document = target.ownerDocument;
  const replay = runFixedTickLoop(target, { pointerLockOnly: true, step: frame => frame.tick < 5 });
  function lockOn(element, timeStamp) {
    document.pointerLockElement = element;
    dispatch(document, 'pointerlockchange', timeStamp);
  }
  dispatch(target, 'mousedown', 3, { button: 0 });
  dispatch(target, 'mousemove', 4, { movementX: 6, movementY: 7 });
  lockOn(target, 17);
  dispatch(target, 'mousemove', 18, { movementX: 7, movementY: -5 });
  dispatch(target, 'mousedown', 19, { button: 0 });
  lockOn(null, 30);
  dispatch(target, 'mousedown', 31, { button: 2 });
  dispatch(target, 'mousemove', 32, { movementX: 16, movementY: 23 });
  lockOn(target, 44);
  dispatch(target, 'mousedown', 45, { button: 2 });
  dispatch(target, 'mousemove', 46, { movementX: -2, movementY: 4 });
  dispatch(document.defaultView, 'mouseup', 61, { button: 2 });
  paint(74);

  assert.deepEqual(decodeFixedTickReplay(await replay).frames, [
    { tick: 1, dx: 0, dy: 0, buttons: 0, buttonChanges: [] },
    { tick: 2, dx: 7, dy: -5, buttons: 1, buttonChanges: [1] },
    { tick: 3, dx: 0, dy: 0, buttons: 0, buttonChanges: [0] },
    { tick: 4, dx: -2, dy: 4, buttons: 2, buttonChanges: [2] },
    { tick: 5, dx: 0, dy: 0, buttons: 0, buttonChanges: [0] },
  ]);
});

test('trusted Chromium lock and unlock samples reproduce their 70 Hz recordings', async () => {
  const fixture = new URL('./fixtures/browser-pointer-lock-lifecycle.json', import.meta.url);
  const { pointerLockOnly, unlockedBinding } = JSON.parse(readFileSync(fixture));
  for (const capture of [pointerLockOnly, unlockedBinding]) {
    const { target, paint } = clock();
    const document = target.ownerDocument;
    const { frames, tickHz } = capture.recording;
    const replay = runFixedTickLoop(target, {
      pointerLockOnly: capture.pointerLockOnly,
      step: frame => frame.tick < frames.length,
    });
    for (const { type, locked, trusted, ms, button, x, y } of capture.events) {
      assert.equal(trusted, true);
      if (type === 'pointerlockchange') {
        document.pointerLockElement = locked ? target : null;
        dispatch(document, type, ms);
      } else {
        const receiver = type === 'mouseup' ? document.defaultView : target;
        dispatch(receiver, type, ms, { button, movementX: x, movementY: y });
      }
    }
    paint(frames.length * 1000 / tickHz);
    assert.deepEqual(decodeFixedTickReplay(await replay).frames, frames);
  }
});

test('Chromium tab-switch frame times reproduce the recorded inputs through catch-up', async () => {
  const fixture = new URL('./fixtures/browser-catchup.json', import.meta.url);
  const { tabSwitch } = JSON.parse(readFileSync(fixture));
  const { target, paint } = clock();
  const { frames } = tabSwitch.recording;
  const replay = runFixedTickLoop(target, { step: frame => frame.tick < frames.length });
  for (const { type, atMs, trusted, button, x, y } of tabSwitch.events) {
    assert.equal(trusted, true);
    const receiver = type === 'mouseup' ? target.ownerDocument.defaultView : target;
    dispatch(receiver, type, atMs, { button, movementX: x, movementY: y });
  }
  for (const [at] of tabSwitch.rendered) paint(at);
  assert.deepEqual(decodeFixedTickReplay(await replay).frames, frames);
});
