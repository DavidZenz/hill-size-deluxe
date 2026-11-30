import { jumpPoints } from '../analysis/jump-judging.mjs';
import { createCpuProfile, cpuProfileForHill } from '../analysis/cpu-controls.mjs';
import { GameRandom } from '../analysis/game-random.mjs';
import { decodeWind, encodeWind } from '../analysis/wind.mjs';
import { hills } from './hills.mjs';

const worldCupPoints = [100, 80, 60, 50, 45, 40, 36, 32, 29, 26, 24, 22, 20, 18, 16, 15];
const teamCupPoints = [200, 160, 120, 100];
const version = 2;
const kPoints = new Map(hills.map(hill => [hill.id, hill.kPoint]));

function validName(name) {
  return typeof name === 'string' && Boolean(name.trim()) && name.length <= 40;
}

function validLevel(level) {
  return Number.isInteger(level) && level >= 0 && level <= 4;
}

function rank(scores) {
  const order = scores.map((score, player) => ({ player, score })).sort((a, b) => b.score - a.score);
  let place = 0;
  return order.map((entry, index) => {
    if (index === 0 || entry.score !== order[index - 1].score) place = index + 1;
    return { ...entry, place };
  });
}

export function createWorldCup(names, hillIds, history = [], { opponents = [], watchOpponents = true, wind } = {}) {
  if (!Array.isArray(opponents) || opponents.length > 8 || opponents.some(opponent =>
    !validName(opponent?.name) || !validLevel(opponent.level))) {
    throw new Error('Choose up to eight CPU opponents.');
  }
  if (!Array.isArray(names) || names.length + opponents.length < 1 || names.length + opponents.length > 16
    || !names.every(validName)) {
    throw new Error('Choose one to sixteen competitors. Player names can be up to 40 characters.');
  }
  const players = names.map(name => name.trim());
  const entrants = players.map(name => ({ name, members: [name] }));
  const cpuOpponents = opponents.map(({ name, level }) => ({ name: name.trim(), level }));
  entrants.push(...cpuOpponents.map(({ name, level }) => ({ name, members: [name], cpuLevel: level })));
  const roster = cpuOpponents.length ? { players, opponents: cpuOpponents, watchOpponents } : { players };
  return createCup(entrants, hillIds, history, false, roster, wind);
}

export function createTeamCup(teams, hillIds, history = [], { watchOpponents = false, wind } = {}) {
  if (!Array.isArray(teams) || teams.length < 1 || teams.length > 4 || teams.some(team => !validName(team?.name)
    || !Array.isArray(team.members) || team.members.length !== 4 || !team.members.every(validName))) {
    throw new Error('Enter one to four teams with four jumper names each. Names can be up to 40 characters.');
  }
  if (teams.some(team => team.cpuLevel !== undefined && !validLevel(team.cpuLevel))) throw new Error('Invalid CPU level.');
  const entrants = teams.map(team => ({
    name: team.name.trim(), members: team.members.map(name => name.trim()),
    ...(team.cpuLevel === undefined ? {} : { cpuLevel: team.cpuLevel }),
  }));
  const roster = entrants.some(team => team.cpuLevel !== undefined)
    ? { teams: entrants, watchOpponents } : { teams: entrants };
  return createCup(entrants, hillIds, history, true, roster, wind);
}

function createCup(entrants, hillIds, history, teamCup, roster, initialWind) {
  const title = teamCup ? 'Team Cup' : 'World Cup';
  const pointsByPlace = teamCup ? teamCupPoints : worldCupPoints;
  const teamSize = entrants[0].members.length;
  if (!Array.isArray(hillIds) || !hillIds.length || hillIds.length > 2 * hills.length
      || hillIds.some(id => !kPoints.has(id))) {
    throw new Error(`Choose the hills for this ${title}.`);
  }
  const schedule = hillIds.slice();
  const jumpsPerHill = 2 * teamSize * entrants.length;
  // Northline seeds its local roster reproducibly, including when the cup is resumed.
  const opponentRandom = new GameRandom(502);
  const baseProfiles = entrants.map(({ members, cpuLevel }) => cpuLevel === undefined ? []
    : members.map(() => createCpuProfile(opponentRandom, cpuLevel)));
  const nextProfiles = () => baseProfiles.map(profiles => profiles.map(profile => cpuProfileForHill(opponentRandom, profile)));
  let profiles = nextProfiles();
  const cupScores = entrants.map(() => 0);
  const events = [];
  const jumps = [];
  let eventScores = entrants.map(() => 0);
  let attempts = entrants.map(() => []);
  let order = entrants.map((_, index) => index);
  let round = 1;
  let member = 0;
  let turn = 0;
  let wind;

  function atHillBoundary() {
    return events.length < schedule.length && jumps.length === events.length * jumpsPerHill;
  }

  function canSave() {
    return events.length > 0 && atHillBoundary() && wind === undefined;
  }

  function beginHill(weather) {
    if (!atHillBoundary() || wind !== undefined) throw new Error('The hill has already started.');
    wind = decodeWind(encodeWind(weather));
  }

  function nextJump() {
    if (events.length === schedule.length) return null;
    const player = order[turn];
    const entrant = entrants[player];
    const next = { player, name: entrant.members[member], hillId: schedule[events.length], event: events.length + 1, round,
      jumpNumber: jumps.length + 1 };
    if (teamCup) Object.assign(next, { teamName: entrant.name, member: member + 1 });
    if (profiles[player][member]) Object.assign(next, {
      cpu: profiles[player][member], watchOpponent: roster.watchOpponents !== false,
    });
    if (wind) next.wind = { ...wind };
    return next;
  }

  function recordJump(result, finalWind) {
    const next = nextJump();
    if (!next) throw new Error(`This ${title} is complete.`);
    const { distance, scoringDistance, countedMarks, disqualified, fell } = result ?? {};
    if (!Number.isFinite(distance) || !Number.isFinite(Math.fround(distance)) || distance < 0
        || !Number.isFinite(scoringDistance) || scoringDistance < 0 || scoringDistance > distance
        || !Array.isArray(countedMarks) || countedMarks.length !== (disqualified ? 0 : 3)
        || countedMarks.some(mark => typeof mark !== 'number' || !Number.isInteger(mark * 2) || mark < 0 || mark > 20)) {
      throw new Error('Invalid jump result.');
    }
    const jump = {
      distance, scoringDistance, countedMarks: countedMarks.slice(),
      disqualified: Boolean(disqualified), fell: Boolean(fell),
    };
    const { player, hillId } = next;
    // DOS applies length and style to the existing entrant total before truncation.
    const total = jumpPoints(kPoints.get(hillId), scoringDistance, countedMarks, eventScores[player]);
    if (finalWind !== undefined) wind = decodeWind(encodeWind(finalWind));
    jumps.push(jump);
    attempts[player].push(jump);
    eventScores[player] = total;
    turn++;
    if (turn < entrants.length) return;

    turn = 0;
    member++;
    if (member < teamSize) return;
    member = 0;
    if (round === 1) {
      round = 2;
      // World Cup reverses round-one positions. Team Cup holds its order for the entire hill.
      if (!teamCup) order = rank(eventScores).map(entry => entry.player).reverse();
      return;
    }

    const results = rank(eventScores).map(entry => {
      const points = pointsByPlace[entry.place - 1];
      cupScores[entry.player] += points;
      return { ...entry, name: entrants[entry.player].name, points, jumps: attempts[entry.player] };
    });
    events.push({ hillId, results });
    wind = undefined;
    if (events.length < schedule.length) profiles = nextProfiles();
    round = 1;
    order = rank(cupScores).map(entry => entry.player).reverse();
    eventScores = entrants.map(() => 0);
    attempts = entrants.map(() => []);
  }

  for (const result of history) recordJump(result);
  // Version 1 could save in the middle of a hill, including its live wind.
  if (initialWind && (jumps.length === 0 || !atHillBoundary() && events.length < schedule.length)) {
    wind = decodeWind(encodeWind(initialWind));
  }
  return {
    beginHill,
    nextJump,
    recordJump,
    get canSave() { return canSave(); },
    get eventCount() { return schedule.length; },
    get eventResults() {
      const scores = eventScores.map((score, player) => attempts[player].length ? score : -Infinity);
      return rank(scores).filter(entry => attempts[entry.player].length).map(entry => ({
        ...entry, name: entrants[entry.player].name, jumps: attempts[entry.player].slice(),
      }));
    },
    get lastEvent() { return events.at(-1); },
    get standings() {
      return rank(cupScores).map(entry => ({ ...entry, name: entrants[entry.player].name }));
    },
    save() {
      if (!canSave()) throw new Error('Save after completing a hill, before continuing to the next.');
      return JSON.stringify({ version, ...roster, schedule, jumps });
    },
  };
}

function loadCup(json, create, rosterKey, title) {
  const saved = JSON.parse(json);
  const invalid = `Invalid ${title} save.`;
  if ((saved?.version !== 1 && saved?.version !== version) || !Array.isArray(saved.jumps)) throw new Error(invalid);
  const wind = saved.version === 1 && saved.wind !== undefined ? decodeWind(saved.wind) : undefined;
  const cup = create(saved[rosterKey], saved.schedule, saved.jumps, { ...saved, wind });
  if (saved.version === version && !cup.canSave) throw new Error(invalid);
  return cup;
}

export function loadWorldCup(json) {
  return loadCup(json, createWorldCup, 'players', 'World Cup');
}

export function loadTeamCup(json) {
  return loadCup(json, createTeamCup, 'teams', 'Team Cup');
}
