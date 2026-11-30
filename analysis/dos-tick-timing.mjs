import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import clock from './dos-host-clock.cjs';

export function summarizeDosTickTiming(trace, fromTick, throughTick) {
  const { fields, observations } = trace;
  if (!Array.isArray(fields) || fields.length !== clock.fields.length
      || !clock.fields.every((field, index) => fields[index] === field)
      || !Array.isArray(observations) || observations.length < 3) {
    throw new Error('Expected DOS host-clock observations');
  }
  let previousTime = 0;
  let previousTick = 1;
  for (const observation of observations) {
    if (!Array.isArray(observation) || observation.length !== fields.length) {
      throw new Error('Invalid DOS host-clock sample');
    }
    const [time, tick, drawing] = observation;
    if (!Number.isSafeInteger(time) || time < previousTime || !Number.isSafeInteger(tick) || tick < previousTick
        || (drawing !== 0 && drawing !== 1)) {
      throw new Error('Expected monotonic host times and guest ticks');
    }
    previousTime = time;
    previousTick = tick;
  }
  if (!Number.isSafeInteger(fromTick) || !Number.isSafeInteger(throughTick) || throughTick <= fromTick) {
    throw new RangeError('Expected an increasing guest tick interval');
  }
  const startIndex = observations.findIndex(([, tick]) => tick >= fromTick);
  const endIndex = observations.findIndex(([, tick]) => tick >= throughTick);
  if (startIndex <= 0 || endIndex <= startIndex) throw new Error('The capture does not bracket both tick boundaries');

  // Each boundary is somewhere between consecutive host observations, even
  // when the guest advanced by more than one tick between them.
  const start = [observations[startIndex - 1][0], observations[startIndex][0]];
  const end = [observations[endIndex - 1][0], observations[endIndex][0]];
  const durationMicros = [end[0] - start[1], end[1] - start[0]];
  if (durationMicros[0] <= 0) throw new Error('Tick interval is shorter than the observation resolution');
  const ticks = throughTick - fromTick;
  const rawTicks = new Set();
  const drawnTicks = new Set();
  let longestPollGapMicros = 0;
  let precedingTime = start[0];
  for (let index = startIndex; index < observations.length; index++) {
    const [time, tick, drawing] = observations[index];
    if (tick > throughTick) break;
    if (index <= endIndex) longestPollGapMicros = Math.max(longestPollGapMicros, time - precedingTime);
    precedingTime = time;
    rawTicks.add(tick);
    if (drawing) drawnTicks.add(tick);
  }
  // Include the poll that brackets the end boundary when it jumped past it.
  longestPollGapMicros = Math.max(longestPollGapMicros, end[1] - end[0]);
  return { fromTick, throughTick, start, end, durationMicros,
    hertz: [1e6 * ticks / durationMicros[1], 1e6 * ticks / durationMicros[0]],
    rawTicks: rawTicks.size, drawnTicks: drawnTicks.size, longestPollGapMicros };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [capture, first, last] = process.argv.slice(2);
    if (!capture || !first || !last) throw new Error('Usage: node analysis/dos-tick-timing.mjs <capture.csv> <from-tick> <through-tick>');
    const trace = JSON.parse(readFileSync(capture + '.host-clock.json', 'utf8'));
    if (trace.captureSha256 !== createHash('sha256').update(readFileSync(capture)).digest('hex')) {
      throw new Error('Host-clock sidecar belongs to a different DOS capture');
    }
    console.log(JSON.stringify(summarizeDosTickTiming(trace, Number(first), Number(last))));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
