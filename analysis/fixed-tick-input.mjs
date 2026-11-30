export const tickHz = 70;

const version = 1;
const primary = 1;
const secondary = 2;

// Times are milliseconds on a single monotonic clock. Tick 1 includes
// events from startTime through its end boundary. Later ticks include events
// after the previous boundary through their own. A late event goes into the
// next unprocessed tick, so previously emitted frames stay final.
export function createFixedTickInput(startTime, { retainFrames = true } = {}) {
  if (!Number.isFinite(startTime) || startTime + 1000 / tickHz === startTime) {
    throw new RangeError('Expected a start time with tick resolution');
  }
  const pending = [];
  const frames = [];
  let lastTick = 0;
  let held = 0;

  function enqueue(time, event) {
    if (!Number.isFinite(time)) throw new RangeError('Expected a finite event time');
    if (time >= startTime) pending.push({ time, ...event });
  }

  function recordMove(time, dx, dy) {
    if (!Number.isSafeInteger(dx) || !Number.isSafeInteger(dy)) {
      throw new RangeError('Expected integer mouse deltas');
    }
    enqueue(time, { dx, dy });
  }

  function recordButton(time, button, pressed) {
    if ((button !== primary && button !== secondary) || typeof pressed !== 'boolean') {
      throw new RangeError('Expected button 1 or 2 and a boolean pressed state');
    }
    enqueue(time, { button, pressed });
  }

  function releaseButtons(time) {
    enqueue(time, { release: true });
  }

  // A consumer can stop at the last tick it needs. Events appended during
  // consumption are sampled on the next advance, just as with a returned batch.
  function advanceTo(now, consume) {
    if (!Number.isFinite(now)) throw new RangeError('Expected a finite sample time');
    const tickEnd = tick => startTime + (1000 * tick) / tickHz;
    let tick = lastTick + 1;
    let end = tickEnd(tick);
    if (end > now) return [];
    if (!Number.isSafeInteger(Math.ceil((now - startTime) * tickHz / 1000))) {
      throw new RangeError('Sample time exceeds tick counter precision');
    }

    // Stable sorting keeps the delivery order of events with equal timestamps.
    pending.sort((a, b) => a.time - b.time);
    const queued = pending.length;
    const emitted = [];
    let consumed = 0;
    let buttons = held;
    while (end <= now) {
      let dx = 0;
      let dy = 0;
      const buttonChanges = [];
      while (consumed < queued && pending[consumed].time <= end) {
        const event = pending[consumed++];
        if (event.dx !== undefined) {
          dx += event.dx;
          dy += event.dy;
          if (!Number.isSafeInteger(dx) || !Number.isSafeInteger(dy)) {
            throw new RangeError('Mouse delta exceeds integer precision for one tick');
          }
          continue;
        }
        const before = buttons;
        if (event.release) buttons = 0;
        else if (event.pressed) buttons |= event.button;
        else buttons &= ~event.button;
        if (buttons !== before) buttonChanges.push(buttons);
      }
      const frame = Object.freeze({ tick, dx, dy, buttons, buttonChanges: Object.freeze(buttonChanges) });
      emitted.push(frame);
      if (consume?.(frame) === false) break;
      end = tickEnd(++tick);
    }
    lastTick += emitted.length;
    if (retainFrames) for (const frame of emitted) frames.push(frame);
    pending.splice(0, consumed);
    held = buttons;
    return emitted;
  }

  function exportReplay(throughTick = frames.length) {
    if (!retainFrames) throw new Error('Input history is not retained.');
    if (!Number.isSafeInteger(throughTick) || throughTick < 0 || throughTick > frames.length) {
      throw new RangeError('Expected a replay end within the recorded ticks');
    }
    const recorded = throughTick === frames.length ? frames : frames.slice(0, throughTick);
    return JSON.stringify({ version, tickHz, frames: recorded });
  }

  return { recordMove, recordButton, releaseButtons, advanceTo, exportReplay };
}

export function decodeFixedTickReplay(json) {
  const replay = JSON.parse(json);
  if (replay?.version !== version || replay.tickHz !== tickHz || !Array.isArray(replay.frames)) {
    throw new RangeError('Unsupported fixed-tick replay');
  }
  let held = 0;
  const frames = replay.frames.map((frame, index) => {
    const { tick, dx, dy, buttons, buttonChanges } = frame ?? {};
    if (tick !== index + 1 || !Number.isSafeInteger(dx) || !Number.isSafeInteger(dy)
        || !Array.isArray(buttonChanges)) {
      throw new RangeError(`Invalid input frame ${index + 1}`);
    }
    for (const mask of buttonChanges) {
      if (!Number.isInteger(mask) || mask < 0 || mask > 3 || mask === held) {
        throw new RangeError(`Invalid button transition at tick ${tick}`);
      }
      held = mask;
    }
    if (buttons !== held) throw new RangeError(`Inconsistent button state at tick ${tick}`);
    return { tick, dx, dy, buttons, buttonChanges };
  });
  return { version, tickHz, frames };
}

// The host owns pointer lock and render scheduling. Use the target window's
// performance clock for startTime and each requestAnimationFrame timestamp.
// A pointer-lock-only session keeps sampling time while the pointer is free.
export function attachBrowserMouse(target, input, { pointerLockOnly = false } = {}) {
  const document = target.ownerDocument;
  const window = document.defaultView;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let pointerMove;
  const acceptsInput = () => !pointerLockOnly || document.pointerLockElement === target;
  function button(event) {
    const mask = event.button === 0 ? primary : event.button === 2 ? secondary : 0;
    if (mask) input.recordButton(event.timeStamp, mask, event.type === 'mousedown');
  }
  function move({ timeStamp, movementX, movementY }) {
    input.recordMove(timeStamp, movementX, movementY);
  }
  const release = event => {
    pointerMove = undefined;
    input.releaseButtons(event.timeStamp);
  };
  target.addEventListener('mousedown', event => {
    if (acceptsInput()) button(event);
  }, options);
  if (typeof window.PointerEvent?.prototype.getCoalescedEvents === 'function') {
    target.addEventListener('pointermove', event => {
      if (event.isTrusted && event.pointerType === 'mouse' && document.pointerLockElement === target) {
        pointerMove = event;
      }
    }, options);
  }
  target.addEventListener('mousemove', event => {
    const pointer = pointerMove;
    pointerMove = undefined;
    if (!acceptsInput()) return;
    if (event.isTrusted && document.pointerLockElement === target && pointer?.timeStamp === event.timeStamp) {
      const samples = pointer.getCoalescedEvents();
      // Split a batch only when its relative deltas account for the entire mouse event.
      if (samples.length > 1
          && samples.reduce((total, sample) => total + sample.movementX, 0) === event.movementX
          && samples.reduce((total, sample) => total + sample.movementY, 0) === event.movementY) {
        for (const sample of samples) move(sample);
        return;
      }
    }
    move(event);
  }, options);
  window.addEventListener('mouseup', button, { ...options, capture: true });
  window.addEventListener('blur', release, options);
  document.addEventListener('visibilitychange', event => {
    if (document.hidden) release(event);
  }, options);
  document.addEventListener('pointerlockchange', event => {
    if (document.pointerLockElement !== target) release(event);
  }, options);
  return () => {
    if (!listeners.signal.aborted) input.releaseButtons(window.performance.now());
    listeners.abort();
  };
}
