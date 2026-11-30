// Run with a Playwright Chromium page on the same host as the workspace.
// A control can list successive button masks in buttonChanges for a single tick.
// liveClock paces input on the host and lets Chromium supply event timestamps.
// fixedTickOnly records input schedules that the compact DOS format cannot reproduce.
export async function verifyBrowserPointerLock(page, workspace, scenario, { liveClock = false } = {}) {
  const tab = await page.context().newPage();
  const origin = 'https://ski-input.test';
  try {
    await tab.route(origin + '/**', route => {
      const { pathname } = new URL(route.request().url());
      if (/^\/analysis\/[\w.-]+\.mjs$/.test(pathname)) {
        return route.fulfill({ contentType: 'text/javascript', path: workspace + pathname });
      }
      if (pathname === '/EXAMPLE.RPL') {
        return route.fulfill({ path: workspace + pathname });
      }
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Browser input check</title>
        <button style="width:160px;height:80px">Lock pointer</button><main>Input target</main>` });
    });
    await tab.goto(origin);
    await tab.bringToFront();
    await tab.evaluate(async ({ scenario, liveClock }) => {
      const { tickHz, decodeFixedTickReplay } = await import('/analysis/fixed-tick-input.mjs');
      const { runFixedTickLoop } = await import('/analysis/fixed-tick-loop.mjs');
      const { createFinlandJump, stepFinlandJump } = await import('/analysis/finland-jump.mjs');
      const { advanceFinlandFlightStyle, evaluateFinlandJudging } = await import('/analysis/finland-judging.mjs');
      const { startFinlandRollout, stepFinlandRollout } = await import('/analysis/finland-rollout.mjs');
      const { decodeReplay, encodeDosReplayFromFixedTicks } = await import('/analysis/replay.mjs');
      const { encodeDosPracticeReplay } = await import('/analysis/practice-replay.mjs');
      const { recordedApproachCourse, recordedRolloutCourse } = await import('/analysis/recorded-terrain.mjs');
      const initial = scenario?.initial ?? decodeReplay(await (await fetch('/EXAMPLE.RPL')).arrayBuffer());
      const scheduled = new Map(scenario?.controls.map(control => [control.tick, control]));
      const blockMainThread = Boolean(scenario?.blockMainThread);
      const edgeMargin = blockMainThread ? 0.75 : 0.25;
      const edgeTolerance = blockMainThread ? 1.25 : 0.5;
      const target = document.querySelector('main');
      const probe = window.inputCheck = { events: [] };
      document.querySelector('button').onclick = async () => {
        try {
          await target.requestPointerLock({ unadjustedMovement: true });
          probe.locked = document.pointerLockElement === target;
        } catch (error) {
          probe.lockError = String(error);
        }
      };
      for (const type of ['mousemove', 'mousedown', 'mouseup']) {
        target.addEventListener(type, event => probe.events.push({
          type, trusted: event.isTrusted, time: event.timeStamp, button: event.button, buttons: event.buttons,
          dy: event.movementY,
          delivered: performance.now(), processedThrough: probe.processedThrough,
        }));
      }
      if (blockMainThread) {
        target.addEventListener('pointermove', event => {
          if (event.button !== -1) return;
          const samples = event.getCoalescedEvents();
          for (const sample of samples) {
            probe.events.push({
              type: event.type, trusted: sample.isTrusted, time: sample.timeStamp, dy: sample.movementY,
              delivered: performance.now(), processedThrough: probe.processedThrough, coalesced: samples.length,
            });
          }
        });
      }

      function deferFrames(stalls, start) {
        const { requestAnimationFrame, cancelAnimationFrame } = window;
        const pending = new Map();
        let id = 0;
        let waiting;
        window.requestAnimationFrame = callback => {
          const token = ++id;
          function onFrame(now) {
            const stall = stalls.find(({ first, last }) => now >= start + (first - 2) * 1000 / tickHz
              && now < start + (last - 1) * 1000 / tickHz);
            if (stall) {
              stall.skipped++;
              waiting = stall;
              pending.set(token, requestAnimationFrame.call(window, onFrame));
              return;
            }
            pending.delete(token);
            const resume = waiting;
            waiting = undefined;
            const before = probe.processedThrough;
            callback(now);
            if (resume) resume.catchUp = [before + 1, probe.processedThrough];
          }
          pending.set(token, requestAnimationFrame.call(window, onFrame));
          return token;
        };
        window.cancelAnimationFrame = token => {
          cancelAnimationFrame.call(window, pending.get(token));
          pending.delete(token);
        };
        return () => Object.assign(window, { requestAnimationFrame, cancelAnimationFrame });
      }

      function blockFrames(stalls, start) {
        const timers = stalls.map(stall => {
          const from = start + (stall.first - 2) * 1000 / tickHz;
          const through = start + (stall.last - 1) * 1000 / tickHz;
          return window.setTimeout(() => {
            stall.started = performance.now() - start;
            stall.processedBefore = probe.processedThrough;
            // Occupy the test tab so it cannot run animation or input callbacks.
            while (performance.now() < through) {}
            stall.ended = performance.now() - start;
          }, Math.max(0, from - performance.now()));
        });
        return () => timers.forEach(timer => window.clearTimeout(timer));
      }

      probe.flight = () => {
        const terrain = scenario?.recordedTerrain;
        const first = terrain?.approach[0];
        function observationAt(rows, tick) {
          const row = rows[tick - rows[0].tick];
          if (row?.tick !== tick) throw new Error('Missing recorded terrain at DOS tick ' + tick);
          return row;
        }
        const courseAtTick = terrain && (tick =>
          recordedApproachCourse(observationAt(terrain.approach, tick), first.x, terrain.distanceEvidence));
        let jump = createFinlandJump(initial.wind, courseAtTick?.(2));
        let style = { cost: 0, airSeconds: 0, prepSeconds: 0 };
        let score, rollout;
        const fields = ['tick', 'phase', 'airborne', 'x', 'height', 'vx', 'vy_down', 'p525c', 'pose',
          'angle1', 'angle2', 'p52c0', 'p52ec', 'p52b0', 'body_scale', 'rng'];
        const trajectory = [];
        const rolloutStyles = [];
        const start = performance.now() + 500;
        const relativeClock = ({ time, delivered, ...event }) => ({
          ...event, timestampMs: time - start, deliveryMs: delivered - start,
        });
        const stalls = scenario?.frameStalls?.map(([first, last]) => ({ first, last, skipped: 0 }));
        const delayFrames = blockMainThread ? blockFrames : deferFrames;
        const restoreFrames = stalls && delayFrames(stalls, start);
        probe.processedThrough = jump.tick;
        let direction = 1;
        const lastInput = scenario ? (scenario.controls.at(-1)?.tick ?? 1) : initial.motionEndTick;
        const inputs = Array.from({ length: lastInput - 1 }, (_, index) => {
          const tick = index + 2;
          const { left, right, motionY } = initial.inputAt?.(tick) ?? { left: 0, right: 0, motionY: 0 };
          const rawY = tick === 410 && !scenario ? motionY + 1 : motionY;
          const control = scheduled.get(tick);
          const verticalDeltas = scenario ? control?.verticalDeltas ?? [] : rawY ? [rawY] : [];
          const moves = verticalDeltas.filter(dy => dy !== 0).map(dy => {
            const dx = direction;
            direction = -direction;
            return { dx, dy };
          });
          const dx = moves.reduce((sum, move) => sum + move.dx, 0);
          const dy = moves.reduce((sum, move) => sum + move.dy, 0);
          const edge = control?.edge;
          const boundary = edge === 'start' ? index * 1000 / tickHz : (index + 1) * 1000 / tickHz;
          // Live dispatch needs room for the host timer and browser transport.
          const offsetInWindow = liveClock ? index * 1000 / tickHz + 2 : (index + 0.5) * 1000 / tickHz;
          const offset = edge ? boundary + (edge === 'start' ? edgeMargin : -edgeMargin) : offsetInWindow;
          const buttonChanges = control?.buttonChanges;
          const duringStall = Boolean((edge || buttonChanges)
            && stalls?.some(({ first, last }) => tick >= first && tick <= last));
          return { offset, edge, boundary, mask: control?.buttons ?? (left | (right << 1)), buttonChanges,
            moves, dx, dy, duringStall, sampledY: control?.sampledY ?? rawY };
        });
        const expectedAt = tick => inputs[tick - 1] ?? { mask: 0, dx: 0, dy: 0, sampledY: 0 };
        let expectedButtons = 0;
        function verifyInput({ tick, buttons, dx, dy, buttonChanges }) {
          const expected = expectedAt(tick);
          const changes = expected.buttonChanges ?? [];
          if (!expected.buttonChanges) {
            for (const bit of [1, 2]) {
              if ((expectedButtons ^ expected.mask) & bit) {
                expectedButtons ^= bit;
                changes.push(expectedButtons);
              }
            }
          }
          expectedButtons = expected.mask;
          if (buttons !== expected.mask || dx !== expected.dx || dy !== expected.dy
              || buttonChanges.join() !== changes.join()) {
            const tickEnd = start + 1000 * tick / tickHz;
            const nearby = probe.events.filter(event => Math.abs(event.time - tickEnd) < 16);
            const observed = { buttons, dx, dy, buttonChanges };
            probe.inputDifference = { tick: tick + 1, observed, expected, tickEndMs: tickEnd - start,
              nearby: nearby.map(relativeClock) };
            throw new Error('Chrome sampled unexpected input at DOS tick ' + (tick + 1) + ' '
              + JSON.stringify(probe.inputDifference));
          }
        }
        probe.result = runFixedTickLoop(target, {
          startTime: start,
          pointerLockOnly: true,
          signal: AbortSignal.timeout(45000),
          step(frame) {
            verifyInput(frame);
            const { dy, buttons } = frame;
            if (rollout) {
              if (terrain) {
                const row = observationAt(terrain.rollout, rollout.tick + 1);
                rollout = { ...rollout, course: recordedRolloutCourse(row, rollout.course.takeoffX) };
              }
              rollout = stepFinlandRollout(rollout);
            } else {
              if (courseAtTick) jump = { ...jump, course: courseAtTick(jump.tick + 1) };
              const next = stepFinlandJump(jump, { left: Boolean(buttons & 1), right: Boolean(buttons & 2), motionY: dy });
              style = advanceFinlandFlightStyle(style, jump, next.motion);
              jump = next;
              if (jump.motion.touchedGround) {
                score = evaluateFinlandJudging(jump, style);
                rollout = startFinlandRollout(jump, score.postResultSeed, { ...style, cost: score.flightDeduction });
              }
            }
            const { tick, phase, motion, pose, animation, wind } = rollout ?? jump;
            if (rollout) {
              const { cost, airSeconds, prepSeconds } = rollout.flightStyle;
              rolloutStyles.push([tick, cost, airSeconds, prepSeconds]);
            }
            probe.processedThrough = tick;
            trajectory.push([tick, phase, Number(motion.airborne), motion.x, motion.height, motion.velocityX,
              motion.velocityDown, motion.speed, pose, animation.firstSurfaceAngle, animation.secondSurfaceAngle,
              animation.yaw, animation.secondYaw, animation.animationParameter, animation.bodyScale, wind.seed]);
            return rollout ? rollout.status !== 'stopped' : !jump.finished;
          },
        }).finally(restoreFrames).then(async json => {
          const { frames } = decodeFixedTickReplay(json);
          let dosReplay;
          if (scenario?.practiceReplay) {
            dosReplay = encodeDosPracticeReplay(json, initial, courseAtTick);
          } else if (!scenario?.fixedTickOnly) {
            dosReplay = encodeDosReplayFromFixedTicks(json, {
              ...initial, distanceText: jump.result.distance.toFixed(2), sampleLiveMouse: Boolean(scenario),
            });
          }
          if (dosReplay && !scenario?.practiceReplay) {
            const replay = decodeReplay(dosReplay);
            for (const { tick, buttons } of frames) {
              const { left, right, motionY } = replay.inputAt(tick + 1);
              if (buttons !== (left | (right << 1)) || expectedAt(tick).sampledY !== motionY) {
                throw new Error('DOS export changed sampled input at tick ' + (tick + 1));
              }
            }
          }
          const compressed = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
          const bytes = new Uint8Array(await new Response(compressed).arrayBuffer());
          async function hashTrace(trace) {
            const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(trace)));
            return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
          }
          const sha256 = await hashTrace(trajectory);
          const edges = [];
          const buttonSequences = [];
          for (const [index, { edge, boundary, buttonChanges }] of inputs.entries()) {
            if (buttonChanges) {
              const open = start + index * 1000 / tickHz;
              const close = start + (index + 1) * 1000 / tickHz;
              const events = probe.events.filter(event => (event.type === 'mousedown' || event.type === 'mouseup')
                && event.time > open && event.time <= close);
              if (events.map(event => event.buttons).join() !== buttonChanges.join() || events.some(event => !event.trusted)) {
                throw new Error('Chrome did not deliver the expected button sequence at DOS tick ' + (index + 2));
              }
              buttonSequences.push({ tick: index + 2,
                events: events.map(({ type, time, button, buttons, delivered, processedThrough }) => ({
                  type, button, buttons, withinTickMs: time - open, deliveredAfterTickMs: delivered - close, processedThrough,
                })),
              });
            }
            if (!edge) continue;
            const boundaryTime = start + boundary;
            const observed = probe.events.filter(event => {
              if (blockMainThread && event.type === 'mousemove') return false;
              const delta = event.time - boundaryTime;
              return edge === 'start' ? delta > 0 && delta <= edgeTolerance : delta >= -edgeTolerance && delta <= 0;
            });
            if (!observed.length) throw new Error('Chrome did not deliver near-boundary input at DOS tick ' + (index + 2));
            edges.push({ tick: index + 2, edge, events: observed.map(({ type, time, button, dy, trusted,
              delivered, processedThrough, coalesced }) => ({
              type, deltaMs: time - boundaryTime, button, dy, trusted,
              ...(stalls && { deliveredAfterBoundaryMs: delivered - boundaryTime, processedThrough }),
              ...(coalesced && { coalesced }),
            })) });
          }
          return {
            jsonGzip: btoa(String.fromCharCode(...bytes)),
            ...(dosReplay && { dosReplay: btoa(String.fromCharCode(...dosReplay)) }),
            ticks: frames.length, contact: rollout ? jump.tick : null, stop: rollout?.tick ?? jump.tick,
            distance: jump.result.distance, fall: jump.animation.impact?.fallType ?? null,
            marks: score?.marks ?? [], points: score?.total ?? jump.result.total, fields, sha256,
            ...(rollout && { rolloutFlightStyle: rollout.flightStyle, rolloutStyleSha256: await hashTrace(rolloutStyles) }),
            ...(edges.length && { edges }),
            ...(buttonSequences.length && { buttonSequences }),
            ...(liveClock && { browserEvents: probe.events.filter(event => event.time >= start && event.type !== 'pointermove')
              .map(relativeClock) }),
            ...(stalls && { stalls }),
          };
        });
        return { start: performance.timeOrigin + start, inputs };
      };

      probe.live = () => {
        probe.latest = null;
        probe.liveReplay = runFixedTickLoop(target, {
          pointerLockOnly: true,
          signal: AbortSignal.timeout(10000),
          step(frame) {
            probe.latest = frame;
            if (probe.endLive) return false;
          },
        });
      };
    }, { scenario, liveClock });

    let x = 80, y = 45, buttons = 0;
    await tab.mouse.click(x, y);
    await tab.waitForFunction(() => window.inputCheck.locked || window.inputCheck.lockError);
    const error = await tab.evaluate(() => window.inputCheck.lockError);
    if (error) throw new Error(error);
    const cdp = await tab.context().newCDPSession(tab);
    const { start, inputs } = await tab.evaluate(() => window.inputCheck.flight());
    const dispatches = [];
    let scheduledTick;
    const send = (type, extra) => {
      if (liveClock && scheduledTick !== undefined) {
        dispatches.push({ type, tick: scheduledTick, sentMs: Date.now() - start });
      }
      return cdp.send('Input.dispatchMouseEvent', { type, x, y, buttons, ...extra });
    };
    async function changeButton(bit, button, pressed, timestamp) {
      buttons = pressed ? buttons | bit : buttons & ~bit;
      await send(pressed ? 'mousePressed' : 'mouseReleased', { button, clickCount: 1, timestamp });
    }
    const inFlight = [];
    async function finishPendingEvents() {
      for (const response of await Promise.all(inFlight.splice(0))) {
        if (response instanceof Error) throw response;
      }
    }
    for (const [index, { offset, mask, buttonChanges, moves, duringStall }] of inputs.entries()) {
      if (!buttonChanges && buttons === mask && moves.length === 0) continue;
      scheduledTick = index + 2;
      const timestamp = liveClock ? undefined : (start + offset) / 1000;
      if (!liveClock && !duringStall && inFlight.length) await finishPendingEvents();
      if (liveClock || duringStall) {
        const delay = Math.ceil(start + offset + (duringStall && !liveClock ? 6 : 0) - Date.now());
        if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
      }
      async function dispatch(action) {
        // A reply can wait for rendering. Keep scheduled sends independent of it.
        if (liveClock || (scenario?.blockMainThread && duringStall)) inFlight.push(action.catch(error => error));
        else await action;
      }
      for (const nextMask of buttonChanges ?? [mask]) {
        if ((buttons ^ nextMask) & 1) await dispatch(changeButton(1, 'left', Boolean(nextMask & 1), timestamp));
        if ((buttons ^ nextMask) & 2) await dispatch(changeButton(2, 'right', Boolean(nextMask & 2), timestamp));
      }
      for (const { dx, dy } of moves) {
        x += dx;
        y += dy;
        await dispatch(send('mouseMoved', { timestamp }));
      }
    }
    scheduledTick = undefined;
    await finishPendingEvents();
    let observed;
    try {
      observed = await tab.evaluate(() => window.inputCheck.result);
    } catch (error) {
      if (liveClock) {
        const difference = await tab.evaluate(() => window.inputCheck.inputDifference).catch(() => null);
        if (difference) error.inputDifference = { ...difference,
          dispatches: dispatches.filter(({ tick }) => Math.abs(tick - difference.tick) <= 1) };
      }
      throw error;
    }
    const { browserEvents, ...result } = observed;

    // Use current browser timestamps to test distinct ticks for both lead sides.
    await tab.evaluate(() => window.inputCheck.live());
    x += 7;
    y -= 5;
    await send('mouseMoved');
    const waitForMask = mask => tab.waitForFunction(
      value => window.inputCheck.latest?.buttons === value, mask, { timeout: 2000 },
    );
    await changeButton(2, 'right', true);
    await waitForMask(2);
    await changeButton(1, 'left', true);
    await waitForMask(3);
    await changeButton(2, 'right', false);
    await waitForMask(1);
    await changeButton(2, 'right', true);
    await waitForMask(3);
    await changeButton(1, 'left', false);
    await waitForMask(2);
    await tab.evaluate(() => document.exitPointerLock());
    await waitForMask(0);
    await changeButton(2, 'right', false);

    await tab.evaluate(() => { window.inputCheck.unlockedStart = window.inputCheck.events.length; });
    const target = await tab.locator('main').boundingBox();
    x = Math.round(target.x + target.width / 2);
    y = Math.round(target.y + target.height / 2);
    await send('mouseMoved');
    await changeButton(1, 'left', true);
    x += 5;
    await send('mouseMoved');
    await changeButton(1, 'left', false);
    const live = await tab.evaluate(async () => {
      const probe = window.inputCheck;
      probe.endLive = true;
      const { frames } = JSON.parse(await probe.liveReplay);
      return { changes: frames.flatMap(frame => frame.buttonChanges),
        dx: frames.reduce((sum, frame) => sum + frame.dx, 0),
        dy: frames.reduce((sum, frame) => sum + frame.dy, 0),
        trusted: probe.events.every(event => event.trusted),
        moves: probe.events.filter(event => event.type === 'mousemove').length,
        unlockedEvents: probe.events.slice(probe.unlockedStart)
          .filter(event => event.type !== 'pointermove').map(event => event.type) };
    });
    if (!live.trusted || live.changes.join() !== '2,3,1,3,2,0' || live.dx !== 7 || live.dy !== -5
        || live.unlockedEvents.join() !== 'mousemove,mousedown,mousemove,mouseup') {
      throw new Error('Unexpected trusted input under pointer lock ' + JSON.stringify(live));
    }
    return { ...result, live, ...(liveClock && { clock: { dispatches, browserEvents } }) };
  } finally {
    await tab.close();
  }
}
