import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { makeRightFirstTakeoffProbe, makeTakeoffTimingProbe } from './replay.mjs';

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  judging: { type: 'boolean' }, 'through-rollout': { type: 'boolean' }, 'right-first': { type: 'boolean' },
  'live-right': { type: 'boolean' },
} });
const [dist, directory, first = '322', last = '353', parallel = '6'] = positionals;
const [firstTick, lastTick, workers] = [first, last, parallel].map(Number);
const live = values['live-right'];
const rightFirst = values['right-first'];
const throughRollout = values['through-rollout'] || (live && values.judging);
if (!dist || !directory || positionals.length > 5 || ![firstTick, lastTick, workers].every(Number.isInteger)
  || firstTick > lastTick || workers < 1 || workers > 12 || (live && rightFirst)) {
  throw new Error('Usage: node analysis/takeoff-sweep-capture.mjs <emulators-dist> <new-or-existing-raw-directory> [first-tick] [last-tick] [workers] [--right-first | --live-right] [--judging] [--through-rollout]');
}

const replay = live ? undefined : readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
const captureScript = fileURLToPath(new URL(live ? './finland-live-capture.cjs' : './reference-capture.cjs', import.meta.url));
mkdirSync(directory, { recursive: true });
const jobs = [];
const delays = live ? [3] : rightFirst ? [1] : [0, 1, 3];
for (let tick = firstTick; tick <= lastTick; tick++) {
  for (const delay of delays) jobs.push({ tick, delay });
}

async function capture({ tick, delay }) {
  const base = resolve(directory, tick + '-' + (live ? 'live-right' : rightFirst ? 'right' : delay));
  if (!live) {
    const bytes = Buffer.from(rightFirst ? makeRightFirstTakeoffProbe(replay, tick)
      : makeTakeoffTimingProbe(replay, tick, delay));
    if (existsSync(base + '.rpl')) {
      if (!bytes.equals(readFileSync(base + '.rpl'))) throw new Error('Unexpected input at ' + base);
    } else {
      writeFileSync(base + '.rpl', bytes, { flag: 'wx' });
    }
  }
  if (existsSync(base + '.csv')) {
    if (values.judging || throughRollout) {
      const columns = readFileSync(base + '.csv', 'utf8').split('\n', 1)[0].split(',');
      if (values.judging && !columns.includes('judge_mark_5')) {
        throw new Error('Expected judging columns in ' + base + '.csv');
      }
      if (throughRollout && !columns.includes('result_latch')) {
        throw new Error('Expected rollout columns in ' + base + '.csv');
      }
    }
    return;
  }
  const args = live ? ['right', '--lead-tick', String(tick), '--gate-tick', '65',
    ...(throughRollout ? ['--through-rollout'] : [])]
    : ['--replay', base + '.rpl', throughRollout ? '--through-rollout' : '--through-contact',
      ...(values.judging ? ['--judging'] : [])];
  await new Promise((done, fail) => {
    const child = spawn(process.execPath, [captureScript, resolve(dist), base + '.csv', ...args],
      { stdio: ['ignore', 'inherit', 'inherit'] });
    child.once('error', fail);
    child.once('exit', (code, signal) => {
      if (code === 0) done();
      else fail(new Error(base + ' capture failed (' + (signal ?? code) + ')'));
    });
  });
}

const failures = [];
await Promise.all(Array.from({ length: workers }, async () => {
  while (jobs.length) {
    try {
      await capture(jobs.shift());
    } catch (error) {
      failures.push(error);
      console.error(error.message);
    }
  }
}));
if (failures.length) process.exitCode = 1;
