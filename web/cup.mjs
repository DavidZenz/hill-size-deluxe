import { estimateJumpDistance, jumpPoints } from '../analysis/jump-judging.mjs';
import { createCpuProfile, cpuProfileForHill } from '../analysis/cpu-controls.mjs';
import { GameRandom } from '../analysis/game-random.mjs';
import { decodeWind, dosTimeSeed, encodeWind } from '../analysis/wind.mjs';
import { hills } from './hills.mjs';

const worldCupPoints = [100, 80, 60, 50, 45, 40, 36, 32, 29, 26, 24, 22, 20, 18, 16, 15];
const teamCupPoints = [200, 160, 120, 100];
const version = 3;
const kPoints = new Map(hills.map(hill => [hill.id, hill.kPoint]));

function validName(name) {
  return typeof name === 'string' && Boolean(name.trim()) && name.length <= 40;
}

function validLevel(level) {
  return Number.isInteger(level) && level >= 0 && level <= 4;
}

function validDifficulty(level) {
  return validLevel(level) || level === 5;
}

function restoreCpuProfiles(profiles, entrants) {
  if (!Array.isArray(profiles) || profiles.length !== entrants.length) throw new Error('Invalid saved CPU profiles.');
  return entrants.map((entrant, index) => {
    const group = profiles[index];
    const count = entrant.cpuLevel === undefined ? 0 : entrant.members.length;
    if (!Array.isArray(group) || group.length !== count) throw new Error('Invalid saved CPU profiles.');
    return group.map(profile => {
      const { takeoffBias, flightBias, level } = profile ?? {};
      if (!validLevel(level) || (entrant.cpuLevel !== 5 && level !== entrant.cpuLevel)
          || ![takeoffBias, flightBias].every(value => Number.isFinite(value) && Math.fround(value) === value)) {
        throw new Error('Invalid saved CPU profiles.');
      }
      return { takeoffBias, flightBias, level };
    });
  });
}

function rank(scores) {
  const order = scores.map((score, player) => ({ player, score })).sort((a, b) => b.score - a.score);
  let place = 0;
  return order.map((entry, index) => {
    if (index === 0 || entry.score !== order[index - 1].score) place = index + 1;
    return { ...entry, place };
  });
}

export function createWorldCup(names, hillIds, history = [], options = {}) {
  const { opponents = [], watchOpponents = true } = options;
  if (!Array.isArray(opponents) || opponents.length > 8 || opponents.some(opponent =>
    !validName(opponent?.name) || !validDifficulty(opponent.level))) {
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
  return createCup(entrants, hillIds, history, false, roster, options);
}

export function createTeamCup(teams, hillIds, history = [], options = {}) {
  const { watchOpponents = false } = options;
  if (!Array.isArray(teams) || teams.length < 1 || teams.length > 4 || teams.some(team => !validName(team?.name)
    || !Array.isArray(team.members) || team.members.length !== 4 || !team.members.every(validName))) {
    throw new Error('Enter one to four teams with four jumper names each. Names can be up to 40 characters.');
  }
  if (teams.some(team => team.cpuLevel !== undefined && !validDifficulty(team.cpuLevel))) throw new Error('Invalid CPU level.');
  const entrants = teams.map(team => ({
    name: team.name.trim(), members: team.members.map(name => name.trim()),
    ...(team.cpuLevel === undefined ? {} : { cpuLevel: team.cpuLevel }),
  }));
  const roster = entrants.some(team => team.cpuLevel !== undefined)
    ? { teams: entrants, watchOpponents } : { teams: entrants };
  return createCup(entrants, hillIds, history, true, roster, options);
}

function createCup(entrants, hillIds, history, teamCup, roster, {
  wind: initialWind, profileSeed = dosTimeSeed(new Date()), profileScratch = 0, cpuProfiles, legacyProfiles = false,
}) {
  const title = teamCup ? 'Team Cup' : 'World Cup';
  const pointsByPlace = teamCup ? teamCupPoints : worldCupPoints;
  const teamSize = entrants[0].members.length;
  if (!Array.isArray(hillIds) || !hillIds.length || hillIds.length > 2 * hills.length
      || hillIds.some(id => !kPoints.has(id))) {
    throw new Error(`Choose the hills for this ${title}.`);
  }
  const schedule = hillIds.slice();
  const jumpsPerHill = 2 * teamSize * entrants.length;
  // The native Team Cup stores jumper slots member-first, then by team.
  const cpuSlots = [];
  for (let member = 0; member < teamSize; member++) {
    for (const [player, entrant] of entrants.entries()) {
      if (entrant.cpuLevel !== undefined) cpuSlots.push([player, member]);
    }
  }
  const opponentRandom = new GameRandom(profileSeed);
  const baseProfiles = cpuProfiles ? restoreCpuProfiles(cpuProfiles, entrants) : entrants.map(() => []);
  if (legacyProfiles) {
    for (const [player, entrant] of entrants.entries()) {
      if (entrant.cpuLevel === 5) throw new Error('Invalid saved CPU profiles.');
      if (entrant.cpuLevel !== undefined) baseProfiles[player] = entrant.members.map(() => createCpuProfile(opponentRandom, entrant.cpuLevel));
    }
  } else if (!cpuProfiles) {
    for (const [player, member] of cpuSlots) {
      const difficulty = entrants[player].cpuLevel;
      if (difficulty === 5) profileScratch = opponentRandom.below(5);
      const level = difficulty === 5 ? profileScratch : difficulty;
      // The native Team Cup's fixed-level path uses the last random level for its noise span.
      baseProfiles[player][member] = createCpuProfile(opponentRandom, level, teamCup ? profileScratch : level);
    }
  }
  let profiles = baseProfiles;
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

  function beginHill(weather, tendencySeed = dosTimeSeed(new Date())) {
    if (!atHillBoundary() || wind !== undefined) throw new Error('The hill has already started.');
    wind = decodeWind(encodeWind(weather));
    const random = new GameRandom(tendencySeed);
    profiles = baseProfiles.map(group => group.slice());
    for (const [player, member] of cpuSlots) {
      profiles[player][member] = cpuProfileForHill(random, baseProfiles[player][member]);
    }
    return random.seed;
  }

  function nextJump() {
    if (events.length === schedule.length) return null;
    const player = order[turn];
    const entrant = entrants[player];
    const next = { player, name: entrant.members[member], hillId: schedule[events.length], event: events.length + 1, round,
      jumpNumber: jumps.length + 1 };
    if (teamCup) Object.assign(next, { teamName: entrant.name, member: member + 1 });
    if (profiles[player][member]) Object.assign(next, {
      cpu: { ...profiles[player][member] }, watchOpponent: roster.watchOpponents !== false,
    });
    if (wind) next.wind = { ...wind };
    return next;
  }

  function nextJumpTarget() {
    const next = nextJump();
    if (!next) return null;
    const leader = Math.max(...eventScores.filter((_, player) => attempts[player].length));
    // For a first attempt the current entrant has zero points at this hill.
    const points = Math.fround(leader - eventScores[next.player]);
    if (points <= 0) return null;
    const distance = estimateJumpDistance(kPoints.get(next.hillId), points);
    return { points, distance, meters: Math.round(distance) };
  }

  function hillScore({ player, hillId }, { scoringDistance, countedMarks }) {
    // DOS applies length and style to the existing entrant total before truncation.
    return jumpPoints(kPoints.get(hillId), scoringDistance, countedMarks, eventScores[player]);
  }

  function previewJump(result) {
    const next = nextJump();
    if (!next) throw new Error(`This ${title} is complete.`);
    const score = hillScore(next, result);
    const place = 1 + eventScores.filter((otherScore, player) =>
      player !== next.player && attempts[player].length && otherScore > score).length;
    return { score, place };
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
    const total = hillScore(next, jump);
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
    profiles = baseProfiles;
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
  if (legacyProfiles && events.length < schedule.length) {
    for (let event = 0; event <= events.length; event++) {
      profiles = baseProfiles.map(group => group.map(profile => cpuProfileForHill(opponentRandom, profile)));
    }
  }
  return {
    beginHill,
    nextJump,
    nextJumpTarget,
    previewJump,
    recordJump,
    get canSave() { return canSave(); },
    get rosterSeed() { return opponentRandom.seed; },
    get profileScratch() { return profileScratch; },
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
      return JSON.stringify({ version, ...roster, schedule, jumps, cpuProfiles: baseProfiles });
    },
  };
}

function loadCup(json, create, rosterKey, title) {
  const saved = JSON.parse(json);
  const invalid = `Invalid ${title} save.`;
  if (![1, 2, version].includes(saved?.version) || !Array.isArray(saved.jumps)
      || (saved.version === version && !Array.isArray(saved.cpuProfiles))) throw new Error(invalid);
  const wind = saved.version === 1 && saved.wind !== undefined ? decodeWind(saved.wind) : undefined;
  const cup = create(saved[rosterKey], saved.schedule, saved.jumps, {
    ...saved, wind, cpuProfiles: saved.version === version ? saved.cpuProfiles : undefined,
    legacyProfiles: saved.version < version, profileSeed: 502, profileScratch: 0,
  });
  if (saved.version >= 2 && !cup.canSave) throw new Error(invalid);
  return cup;
}

export function loadWorldCup(json) {
  return loadCup(json, createWorldCup, 'players', 'World Cup');
}

export function loadTeamCup(json) {
  return loadCup(json, createTeamCup, 'teams', 'Team Cup');
}
