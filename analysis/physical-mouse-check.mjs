import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { decodeFixedTickReplay, tickHz } from './fixed-tick-input.mjs';
import reference from './reference-capture.cjs';

const { click, headingMask, fields, gameFiles, loadGameFiles, openDosGame, readGuestFields, isDrawingSample } = reference;
const directory = fileURLToPath(new URL('.', import.meta.url));
const origin = 'https://ski-input.test';
const sampleNames = ['hill_k', 'tick', 'phase', 'left', 'right', 'motion_y'];
const sampleFields = sampleNames.map(name => fields.find(([key]) => key === name));
const menus = [
  ['1c628584ec0e', 70, 107], // English
  ['942c2ac63954', 62, 163], // Sound configuration
  ['18f866e19208', 73, 107], // Practice
  ['a16f88561ab2', 75, 76], // Finland K105
];

async function waitFor(read, label) {
  const deadline = performance.now() + 20000;
  while (performance.now() < deadline) {
    const value = read();
    if (value) return value;
    await sleep(2);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function preparePage(page, rightHold) {
  await page.route(`${origin}/**`, route => {
    const { pathname } = new URL(route.request().url());
    if (['/fixed-tick-loop.mjs', '/fixed-tick-input.mjs'].includes(pathname)) {
      return route.fulfill({ contentType: 'text/javascript', path: join(directory, pathname) });
    }
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html>
      <html lang="en"><meta charset="utf-8"><title>Finland K105 mouse timing</title>
      <style>body { font: 20px system-ui; max-width: 42rem; margin: 12vh auto; padding: 0 2rem }
      button { font: inherit; padding: 0.7em 1em } main { min-height: 12rem }</style>
      <main><h1>Finland K105 mouse timing</h1><p role="status">Start when ready. Esc cancels the capture.</p>
      <button type="button">Start mouse capture</button></main></html>` });
  });
  await page.goto(origin);
  await page.bringToFront();
  await page.evaluate(async rightHold => {
    const { runFixedTickLoop } = await import('/fixed-tick-loop.mjs');
    const target = document.querySelector('main');
    const status = target.querySelector('p');
    const button = target.querySelector('button');
    const abort = new AbortController();
    const forwarding = [];
    const probe = window.mouseCheck = {};
    const locked = () => document.pointerLockElement === target;
    button.addEventListener('click', async () => {
      try {
        await target.requestPointerLock({ unadjustedMovement: true });
        probe.locked = locked();
        button.hidden = true;
        status.textContent = 'Opening Finland K105 in DOS. Wait for the recording prompt.';
      } catch (error) {
        probe.error = String(error);
        status.textContent = probe.error;
      }
    });
    document.addEventListener('pointerlockchange', () => {
      if (probe.locked && !locked()) abort.abort(new Error('Pointer lock ended before the recording finished'));
    });
    target.addEventListener('contextmenu', event => event.preventDefault());
    let startedAt, duration, rightDownAt, holdTimer;
    function record(event) {
      if (startedAt === undefined || !locked() || !event.isTrusted) return;
      const timeMs = event.timeStamp - startedAt;
      if (timeMs < 0 || timeMs > duration) return;
      if (event.type !== 'mousemove' && event.button !== 0 && event.button !== 2) return;
      if (rightHold && event.button === 2 && event.type !== 'mousemove') {
        if (event.type === 'mousedown') {
          rightDownAt = timeMs;
          status.textContent = 'Right button down. Keep holding until prompted to release.';
          clearTimeout(holdTimer);
          holdTimer = setTimeout(() => { status.textContent = 'Release the right button now.'; }, 1000);
        } else if (rightDownAt !== undefined) {
          clearTimeout(holdTimer);
          status.textContent = timeMs - rightDownAt >= 1000
            ? 'Right-button hold recorded.' : 'Chromium saw a short press. Try holding the right button again.';
          rightDownAt = undefined;
        }
      }
      const sent = window.forwardMouse({ type: event.type, timeMs,
        deliveredMs: performance.now() - startedAt,
        ...(event.type === 'mousemove'
          ? { dx: event.movementX, dy: event.movementY }
          : { button: event.button === 0 ? 0 : 1, down: event.type === 'mousedown' }) });
      sent.catch(error => abort.abort(error));
      forwarding.push(sent);
    }
    probe.start = (ticks, tickHz) => {
      if (!locked()) throw new Error('Pointer lock is required to record');
      status.textContent = rightHold
        ? 'Recording for 6 seconds. Press and hold the right mouse button now.'
        : 'Recording for 6 seconds. Move up and down, then hold and release each mouse button.';
      target.addEventListener('mousemove', record);
      target.addEventListener('mousedown', record);
      window.addEventListener('mouseup', record, true);
      const browserTickMs = [];
      duration = 1000 * ticks / tickHz;
      startedAt = performance.now();
      probe.done = runFixedTickLoop(target, { startTime: startedAt, signal: abort.signal, pointerLockOnly: true,
        step(frame) {
          browserTickMs.push(performance.now() - startedAt);
          if (frame.tick === ticks) return false;
        },
      }).finally(() => {
        startedAt = undefined;
        clearTimeout(holdTimer);
        target.removeEventListener('mousemove', record);
        target.removeEventListener('mousedown', record);
        window.removeEventListener('mouseup', record, true);
        if (locked()) document.exitPointerLock();
      }).then(async replay => {
        await Promise.all(forwarding);
        status.textContent = 'Mouse capture finished.';
        return { replay, browserTickMs };
      });
      // Preserve the result for the host even if the browser stops before its next evaluation.
      probe.done.catch(() => {});
    };
  }, rightHold);
}

async function injectSmokeInput(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, options) => cdp.send('Input.dispatchMouseEvent', { type, x: 430, y: 270, ...options });
  await sleep(250);
  await send('mouseMoved', { y: 283 });
  await sleep(300);
  await send('mouseMoved', { y: 276 });
  for (const [button, buttons] of [['left', 1], ['right', 2]]) {
    await sleep(300);
    await send('mousePressed', { button, buttons, clickCount: 1 });
    await sleep(300);
    await send('mouseReleased', { button, buttons: 0, clickCount: 1 });
  }
}

function summarize(browser, events, dos) {
  const frames = decodeFixedTickReplay(browser.replay).frames;
  const samples = new Map();
  for (const row of dos) {
    const [, drawing, , tick] = row;
    if (drawing && !samples.has(tick)) samples.set(tick, row);
  }
  const ticks = [...samples.keys()];
  if (!ticks.length) throw new Error('No completed DOS ticks observed during capture');
  const firstTick = ticks[0];
  const lastTick = ticks.at(-1);
  const completed = [...samples.values()];
  const masks = sequence => sequence.filter((mask, index) => !index || sequence[index - 1] !== mask);
  return { browserTicks: frames.length, firstDosTick: firstTick, lastDosTick: lastTick,
    missingDosDrawingTicks: lastTick - firstTick + 1 - ticks.length,
    forwardedVerticalCounts: events.reduce((sum, event) => sum + (event.dy ?? 0), 0),
    browserVerticalCounts: frames.reduce((sum, frame) => sum + frame.dy, 0),
    observedDosVerticalCounts: completed.reduce((sum, row) => sum + row.at(-1), 0),
    browserButtonSequence: masks(frames.map(frame => frame.buttons)),
    dosButtonSequence: masks(completed.map(([, , , , , left, right]) => left | (right << 1))),
  };
}

async function capture(page, dist, cycles, { scripted, rightHold }) {
  const start = performance.now();
  const hostMicros = () => Math.round((performance.now() - start) * 1000);
  const events = [];
  const dos = [];
  let ci, timer, state, collecting;
  await page.exposeBinding('forwardMouse', ({ frame }, event) => {
    if (frame !== page.mainFrame() || !collecting) throw new Error('Unexpected mouse event outside the recording');
    const receivedMicros = hostMicros();
    if (event.type === 'mousemove') ci.sendMouseRelativeMotion(event.dx, event.dy);
    else ci.sendMouseButton(event.button, event.down);
    ci.sendMouseSync();
    events.push({ ...event, receivedMicros, forwardedMicros: hostMicros() });
  });
  await preparePage(page, rightHold);
  if (scripted) await page.getByRole('button', { name: 'Start mouse capture' }).click();
  else console.log('Click Start mouse capture in Chromium. The launch waits up to two minutes.');
  await page.waitForFunction(() => window.mouseCheck.locked || window.mouseCheck.error, null, { timeout: 120000 });
  const lockError = await page.evaluate(() => window.mouseCheck.error);
  if (lockError) throw new Error(lockError);

  const files = loadGameFiles(gameFiles);
  const gameSha256 = createHash('sha256').update(files[0].contents).digest('hex');
  const emulatorSha256 = Object.fromEntries(['wdosbox.js', 'wdosbox.wasm'].map(name => [name,
    createHash('sha256').update(readFileSync(join(dist, name))).digest('hex')]));
  const game = await openDosGame(dist, files, { cycles });
  ci = game.ci;
  try {
    let pixels;
    function sample() {
      const { row, cs, ip } = readGuestFields(game.guest, sampleFields);
      if (row[0] !== 105 || row[1] < 2) return;
      const drawing = isDrawingSample(cs, ip);
      if (drawing) state = { tick: row[1], phase: row[2] };
      if (collecting) dos.push([hostMicros(), Number(drawing), ...row]);
    }
    ci.events().onFrame(rgb => {
      if (rgb) pixels = rgb;
      if (timer) sample();
    });
    for (const [heading, x, y] of menus) {
      await waitFor(() => pixels && ci.width() === 320 && ci.height() === 200
        && headingMask(pixels, false) === heading, `DOS menu ${heading}`);
      await click(ci, x, y);
    }
    timer = setInterval(sample, 2);
    await waitFor(() => state?.phase === 1 && state.tick >= 68, 'Finland gate');
    // Flush the relative displacement left by the last absolute menu click.
    ci.sendMouseRelativeMotion(0, 1);
    ci.sendMouseSync();
    ci.sendMouseButton(0, true);
    ci.sendMouseSync();
    const gate = await waitFor(() => state?.phase === 2 && state, 'push-off');
    ci.sendMouseButton(0, false);
    ci.sendMouseSync();
    await waitFor(() => state?.tick >= gate.tick + 8, 'neutral controls after push-off');

    collecting = true;
    await page.evaluate(hertz => window.mouseCheck.start(6 * hertz, hertz), tickHz);
    const [browser] = await Promise.all([
      page.evaluate(() => window.mouseCheck.done),
      scripted ? injectSmokeInput(page) : undefined,
    ]);
    await sleep(120);
    collecting = false;
    const summary = summarize(browser, events, dos);
    return { source: scripted ? 'scripted-cdp' : 'interactive-pointer-lock', gameSha256, emulatorSha256, cycles,
      dosFields: ['hostMicros', 'drawing', ...sampleNames], summary, browser, events, dos };
  } finally {
    clearInterval(timer);
    await ci.exit();
  }
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    playwright: { type: 'string' }, chromium: { type: 'string' }, scripted: { type: 'boolean' },
    cycles: { type: 'string', default: '40000' }, 'right-hold': { type: 'boolean' },
  } });
  const [dist, output] = positionals;
  if (positionals.length !== 2 || !values.playwright) {
    throw new Error('Usage: node analysis/physical-mouse-check.mjs <emulators-dist> <new.json> --playwright <index.mjs> [--chromium <binary>] [--cycles <count>] [--scripted] [--right-hold]');
  }
  const { chromium } = await import(pathToFileURL(resolve(values.playwright)));
  const browser = await chromium.launch({ executablePath: values.chromium, headless: Boolean(values.scripted) });
  try {
    const page = await browser.newPage();
    const report = await capture(page, resolve(dist), Number(values.cycles), {
      scripted: Boolean(values.scripted), rightHold: Boolean(values['right-hold']),
    });
    writeFileSync(output, JSON.stringify(report) + '\n', { flag: 'wx' });
    console.log(JSON.stringify(report.summary));
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
