import { jumpPoints } from '../analysis/jump-judging.mjs';
import { hills } from './hills.mjs';

const pointsByPlace = [100, 80, 60, 50, 45, 40, 36, 32, 29, 26, 24, 22, 20, 18, 16, 15];
const version = 1;
const kPoints = new Map(hills.map(hill => [hill.id, hill.kPoint]));

function rank(scores) {
  const order = scores.map((score, player) => ({ player, score })).sort((a, b) => b.score - a.score);
  let place = 0;
  return order.map((entry, index) => {
    if (index === 0 || entry.score !== order[index - 1].score) place = index + 1;
    return { ...entry, place };
  });
}

export function createWorldCup(names, hillIds, history = []) {
  if (!Array.isArray(names) || names.length < 1 || names.length > 16
      || names.some(name => typeof name !== 'string' || !name.trim() || name.length > 40)) {
    throw new Error('Enter one to sixteen player names, up to 40 characters each.');
  }
  if (!Array.isArray(hillIds) || !hillIds.length || hillIds.length > 2 * hills.length
      || hillIds.some(id => !kPoints.has(id))) {
    throw new Error('Choose the hills for this World Cup.');
  }
  const players = names.map(name => name.trim());
  const schedule = hillIds.slice();
  const cupScores = players.map(() => 0);
  const events = [];
  const jumps = [];
  let eventScores = players.map(() => 0);
  let attempts = players.map(() => []);
  let order = players.map((_, index) => index);
  let round = 1;
  let turn = 0;

  function nextJump() {
    if (events.length === schedule.length) return null;
    const player = order[turn];
    return { player, name: players[player], hillId: schedule[events.length], event: events.length + 1, round,
      jumpNumber: jumps.length + 1 };
  }

  function recordJump(result) {
    const next = nextJump();
    if (!next) throw new Error('This World Cup is complete.');
    const { distance, scoringDistance, countedMarks, disqualified, fell } = result ?? {};
    if (!Number.isFinite(Math.fround(distance)) || distance < 0
        || !Number.isFinite(scoringDistance) || scoringDistance < 0 || scoringDistance > distance
        || !Array.isArray(countedMarks) || countedMarks.length !== (disqualified ? 0 : 3)
        || countedMarks.some(mark => !Number.isInteger(mark * 2) || mark < 0 || mark > 20)) {
      throw new Error('Invalid jump result.');
    }
    const jump = {
      distance, scoringDistance, countedMarks: countedMarks.slice(),
      disqualified: Boolean(disqualified), fell: Boolean(fell),
    };
    const { player, hillId } = next;
    // DOS adds the prior round's score before length and style, then truncates.
    const total = jumpPoints(kPoints.get(hillId), scoringDistance, countedMarks, eventScores[player]);
    jumps.push(jump);
    attempts[player].push(jump);
    eventScores[player] = total;
    turn++;
    if (turn < players.length) return;

    turn = 0;
    const ranking = rank(eventScores);
    if (round === 1) {
      round = 2;
      order = ranking.map(entry => entry.player).reverse();
      return;
    }

    const results = ranking.map(entry => {
      const points = pointsByPlace[entry.place - 1];
      cupScores[entry.player] += points;
      return { ...entry, name: players[entry.player], points, jumps: attempts[entry.player] };
    });
    events.push({ hillId, results });
    round = 1;
    order = rank(cupScores).map(entry => entry.player).reverse();
    eventScores = players.map(() => 0);
    attempts = players.map(() => []);
  }

  for (const result of history) recordJump(result);
  return {
    nextJump,
    recordJump,
    get eventCount() { return schedule.length; },
    get eventResults() {
      const scores = eventScores.map((score, player) => attempts[player].length ? score : -Infinity);
      return rank(scores).filter(entry => attempts[entry.player].length).map(entry => ({
        ...entry, name: players[entry.player], jumps: attempts[entry.player].slice(),
      }));
    },
    get lastEvent() { return events.at(-1); },
    get standings() {
      return rank(cupScores).map(entry => ({ ...entry, name: players[entry.player] }));
    },
    save() { return JSON.stringify({ version, players, schedule, jumps }); },
  };
}

export function loadWorldCup(json) {
  const saved = JSON.parse(json);
  if (saved?.version !== version || !Array.isArray(saved.jumps)) throw new Error('Invalid World Cup save.');
  return createWorldCup(saved.players, saved.schedule, saved.jumps);
}
