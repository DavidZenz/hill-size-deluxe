import { attachBrowserMouse, createFixedTickInput } from './fixed-tick-input.mjs';

// Calls step once for each elapsed tick, then optionally renders. Returning
// false ends on that tick and resolves with the consumed input recording.
export function runFixedTickLoop(target, { step, render, startTime, signal, pointerLockOnly }) {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const window = target.ownerDocument.defaultView;
  const input = createFixedTickInput(startTime ?? window.performance.now());
  const detach = attachBrowserMouse(target, input, { pointerLockOnly });

  return new Promise((resolve, reject) => {
    let request;
    let running = true;

    function close() {
      running = false;
      if (request !== undefined) window.cancelAnimationFrame(request);
      signal?.removeEventListener('abort', abort);
      detach();
    }

    function abort() {
      close();
      reject(signal.reason);
    }

    function update(now) {
      request = undefined;
      try {
        let finalTick;
        input.advanceTo(now, frame => {
          const finished = step(frame) === false;
          if (finished) finalTick = frame.tick;
          return running && !finished;
        });
        if (!running) return;
        render?.(now);
        if (!running) return;
        if (finalTick !== undefined) {
          close();
          resolve(input.exportReplay(finalTick));
        } else {
          request = window.requestAnimationFrame(update);
        }
      } catch (error) {
        close();
        reject(error);
      }
    }

    signal?.addEventListener('abort', abort, { once: true });
    request = window.requestAnimationFrame(update);
  });
}
