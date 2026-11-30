import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { makeFinlandStressProbe } from './replay.mjs';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { 'through-rollout': { type: 'boolean' } },
});
if (positionals.length !== 2) {
  throw new Error('Usage: node analysis/finland-stress-capture.mjs <emulators-dist> <raw-directory> [--through-rollout]');
}
const [dist, directory] = positionals;
const throughRollout = values['through-rollout'];
const captures = ['missed-takeoff', 'strong-headwind', 'strong-tailwind', 'pitch-up', 'pitch-down'];
const original = readFileSync(new URL('../EXAMPLE.RPL', import.meta.url));
const script = fileURLToPath(new URL('./reference-capture.cjs', import.meta.url));
mkdirSync(directory, { recursive: true });
await Promise.all(captures.map(name => {
  const base = resolve(directory, name);
  const replay = Buffer.from(makeFinlandStressProbe(original, name));
  if (!existsSync(base + '.rpl')) writeFileSync(base + '.rpl', replay, { flag: 'wx' });
  if (!replay.equals(readFileSync(base + '.rpl'))) throw new Error('Unexpected probe replay at ' + base);
  const output = base + (throughRollout ? '.rollout.csv' : '.csv');
  if (existsSync(output)) return;
  return new Promise((resolveRun, rejectRun) => {
    const processCapture = spawn(process.execPath, [
      script, resolve(dist), output, '--replay', base + '.rpl',
      ...(throughRollout ? ['--through-rollout', '--judging'] : ['--through-contact']),
    ], { stdio: ['ignore', 'inherit', 'inherit'] });
    processCapture.once('error', rejectRun);
    processCapture.once('exit', (code, signal) => {
      if (code === 0) resolveRun();
      else rejectRun(new Error(name + ' capture failed (' + (signal ?? code) + ')'));
    });
  });
}));
