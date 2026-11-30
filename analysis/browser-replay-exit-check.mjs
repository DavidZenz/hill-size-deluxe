import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { defaultHill } from '../web/hills.mjs';
import { createRun, demoInput, readReplay } from '../web/simulation.mjs';
import { tickHz } from './fixed-tick-input.mjs';

// Pass a fresh Playwright Chromium page with WebGL disabled and a running Northline build.
export async function verifyBrowserReplayExit(page, url) {
  const lastDraw = 500;
  const exitTick = 520;
  const elapsedAt = tick => Math.ceil((tick - 1) * 1000 / tickHz);
  const replay = createRun(defaultHill, 502, { skiWobble: [0.125, 0.0625] });
  const wobbleAt = new Map();
  let held = 0;
  while (replay.phase !== 'finished') {
    const input = demoInput(replay, defaultHill, held);
    replay.step(input);
    held = input.buttons;
    if (replay.phase === 'flight') wobbleAt.set(replay.state.tick, replay.state.wobble.slice(2));
  }
  const lastDrawWobble = wobbleAt.get(lastDraw);
  const expected = wobbleAt.get(exitTick);
  assert.ok(lastDrawWobble && expected);
  assert.notDeepEqual(lastDrawWobble, expected);
  const replayData = Buffer.from(replay.exportReplay());

  await page.clock.install({ time: new Date('2025-10-22T11:44:20Z') });
  await page.clock.pauseAt(new Date('2025-10-22T11:45:00Z'));
  await page.addInitScript(() => {
    const pending = new Map();
    let frameId = 0;
    window.requestAnimationFrame = callback => {
      pending.set(++frameId, callback);
      return frameId;
    };
    window.cancelAnimationFrame = id => pending.delete(id);
    window.drawReplayCheckFrame = () => {
      const requests = [...pending.values()];
      pending.clear();
      for (const request of requests) request(performance.now());
      return requests.length;
    };
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  // Actionability checks need animation frames. Dispatch the clicks under the paused clock.
  const click = selector => page.locator(selector).evaluate(element => element.click());
  const render = async () => assert.ok(await page.evaluate(() => window.drawReplayCheckFrame()) > 0);

  async function exitReplay(pauseFirst) {
    await click('#open-replays');
    await page.locator('#replay-file').setInputFiles({ name: 'flight.json', mimeType: 'application/json', buffer: replayData });
    await page.locator('#replays-dialog').waitFor({ state: 'hidden' });
    await page.clock.fastForward(elapsedAt(lastDraw));
    await render();
    assert.equal(await page.locator('#profile-status').textContent(), 'Flight');
    // Stop after twenty more simulation ticks have elapsed without a render.
    await page.clock.fastForward(elapsedAt(exitTick) - elapsedAt(lastDraw));
    if (pauseFirst) {
      await click('#pause-jump');
      await page.clock.fastForward(60_000);
      await click('#end-jump');
    } else {
      await page.keyboard.press('Escape');
    }

    await click('#start-jump');
    await page.clock.fastForward(16_200);
    await render();
    await click('#start-jump');
    await page.clock.fastForward(100);
    await render();
    await click('#open-replays');
    const download = page.waitForEvent('download');
    await click('#replay-save');
    const recording = readReplay(await readFile(await (await download).path(), 'utf8'));
    await page.getByRole('button', { name: 'Close replays' }).evaluate(button => button.click());
    return recording.skiWobble;
  }

  const escape = await exitReplay(false);
  const pause = await exitReplay(true);
  assert.deepEqual(escape, expected, 'Practice must receive the state on the Escape tick');
  assert.deepEqual(pause, expected, 'Practice must receive the state on the paused tick');
  assert.deepEqual(errors, []);
  return { lastDraw, exitTick, lastDrawWobble, escape, pause };
}
