import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { comparePracticeRollout, practiceSamples } from './finland-live-compare.mjs';

export function checkLiveRightTiming(lead, rows) {
  const name = `right-first on tick ${lead}`;
  const firstPush = rows.find(row => row.phase === 2)?.tick;
  if (firstPush !== 65) throw new Error(`${name}: expected push-off on tick 65, observed ${firstPush}`);
  for (const { tick, left, right, motion_y } of rows) {
    const offset = tick - lead;
    const expectedLeft = Number(tick === 65 || (offset >= 3 && offset < 13));
    const expectedRight = Number(offset >= 0 && offset < 13);
    if (left !== expectedLeft || right !== expectedRight || motion_y !== 0) {
      throw new Error(`${name}, tick ${tick}: sampled input ${left}/${right}/${motion_y}`);
    }
  }
  return comparePracticeRollout(name, rows);
}

function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { output: { type: 'string' } } });
  if (!positionals.length) {
    throw new Error('Usage: node analysis/takeoff-sweep-live.mjs <capture-dir> [retry-dir...] [--output new.json.gz]');
  }
  const directories = [...new Set(positionals.map(path => realpathSync(path)))];
  const traces = {};
  const incomplete = {};
  const divergences = {};
  let columns;
  let ticks = 0;
  for (let lead = 322; lead <= 353; lead++) {
    const gaps = [];
    for (const directory of directories) {
      const capture = join(directory, `${lead}-live-right.csv`);
      if (!existsSync(capture) || !existsSync(capture + '.events.json')) continue;
      const input = JSON.parse(readFileSync(capture + '.events.json'));
      if (input.lead !== 'right' || input.leadTick !== lead) throw new Error(`${capture}: wrong schedule`);
      const rows = practiceSamples(capture, true);
      const missing = [];
      const present = new Set(rows.map(row => row.tick));
      for (let tick = 2; tick < rows.at(-1).tick; tick++) {
        if (!present.has(tick)) missing.push(tick);
      }
      if (missing.length) {
        gaps.push(missing);
        continue;
      }
      const result = checkLiveRightTiming(lead, rows);
      if (result.status !== 'match') {
        divergences[lead] = { stage: result.stage, firstDifference: result.firstDifference ?? result };
        break;
      }
      const { dos, dosContactFlags, stopTick } = result;
      const contact = rows[dos.contact.tick - 2];
      columns ??= Object.keys(rows[0]);
      traces[lead] = {
        contact: dos.contact.tick, stop: stopTick, distance: dos.contact.distance,
        fall: dosContactFlags.fallType, marks: [1, 2, 3, 4, 5].map(judge => contact['judge_mark_' + judge]),
        points: contact.p5236,
        events: input.events, samples: rows.map(row => columns.map(column => row[column])),
      };
      ticks += rows.length;
      break;
    }
    if (!traces[lead] && !divergences[lead]) incomplete[lead] = gaps.length ? gaps : 'no capture';
  }
  const matched = Object.keys(traces).length;
  console.log(JSON.stringify({ matched, ticks, incomplete, divergences }));
  if (matched !== 32) process.exitCode = 1;
  else if (values.output) writeFileSync(values.output, gzipSync(JSON.stringify({ columns, traces })), { flag: 'wx' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();
