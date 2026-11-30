import { hills } from './hills.mjs';
import { createTeamCup, createWorldCup, loadTeamCup, loadWorldCup } from './cup.mjs';
import { teamCupCpuLevels, worldCupCpuLevels } from '../analysis/cpu-controls.mjs';
import { GameRandom } from '../analysis/game-random.mjs';
import { dosTimeSeed, drawInitialWind, initializeWind } from '../analysis/wind.mjs';

const modes = {
  world: { title: 'World Cup', storageKey: 'northline.world-cup.v1', create: createWorldCup, load: loadWorldCup },
  team: { title: 'Team Cup', storageKey: 'northline.team-cup.v1', create: createTeamCup, load: loadTeamCup },
};
const hillNames = new Map(hills.map(hill => [hill.id, hill.name]));
const readNames = field => field.value.split('\n').map(name => name.trim()).filter(Boolean);

function cupResult(result) {
  const countedMarks = result.disqualified ? [] : result.marks.filter((_, index) => result.counted[index]);
  return { ...result, countedMarks, scoringDistance: result.scoringDistance ?? 0 };
}

function renderRows(table, rows) {
  const body = table.tBodies[0];
  body.replaceChildren();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
}

export function createCupView(defaultHillId, { showDialog, startJump }) {
  const byId = id => document.getElementById(id);
  const dialog = byId('cup-dialog');
  const setup = byId('cup-setup');
  const progress = byId('cup-progress');
  const jumpButton = byId('cup-jump');
  const saveButton = byId('save-cup');
  const resumeButton = byId('resume-cup');
  const selectAll = byId('all-cup-hills');
  const opponentCount = byId('cup-opponents');
  const watchOpponents = byId('cup-watch-cpu');
  const notice = byId('cup-notice');
  const slots = new Map();
  let setupSeed;
  let profileScratch = 0;
  let slot;

  function refreshSetupSeed() {
    setupSeed = dosTimeSeed(new Date());
  }
  setup.addEventListener('change', refreshSetupSeed);

  function showNotice(message) {
    notice.textContent = message;
    notice.hidden = !message;
  }

  const hillOptions = hills.map(hill => {
    const option = document.createElement('input');
    option.type = 'checkbox';
    option.value = hill.id;
    option.checked = hill.id === defaultHillId;
    const label = document.createElement('label');
    label.className = 'switch-label';
    label.append(option, `${hill.name} · K${hill.kPoint}`);
    byId('cup-hills').append(label);
    return option;
  });

  function syncSelectAll() {
    selectAll.checked = hillOptions.every(option => option.checked);
    selectAll.indeterminate = !selectAll.checked && hillOptions.some(option => option.checked);
  }
  selectAll.addEventListener('change', () => {
    for (const option of hillOptions) option.checked = selectAll.checked;
    syncSelectAll();
  });
  byId('cup-hills').addEventListener('change', syncSelectAll);
  syncSelectAll();

  for (let count = 0; count <= 8; count++) opponentCount.add(new Option(String(count), String(count)));
  opponentCount.addEventListener('change', syncCpuOptions);
  const teamCount = byId('cup-team-count');
  const teamFields = Array.from({ length: 4 }, (_, index) => {
    const fields = byId('cup-team-fields').content.firstElementChild.cloneNode(true);
    const name = fields.querySelector('input[type="text"]');
    const jumpers = fields.querySelector('textarea');
    const cpu = fields.querySelector('input[type="checkbox"]');
    name.value = fields.querySelector('legend').textContent = `Team ${index + 1}`;
    jumpers.value = Array.from({ length: 4 }, (_, member) => `Jumper ${member + 1}`).join('\n');
    byId('cup-teams').append(fields);
    cpu.addEventListener('change', syncCpuOptions);
    return { fields, name, jumpers, cpu };
  });
  const activeTeamFields = () => teamFields.slice(0, Number(teamCount.value));
  function syncCpuOptions() {
    const hasOpponents = slot?.team ? activeTeamFields().some(({ cpu }) => cpu.checked) : Number(opponentCount.value) > 0;
    byId('cup-cpu-options').hidden = !hasOpponents;
  }
  function syncTeams() {
    teamFields.forEach(({ fields }, index) => { fields.hidden = index >= Number(teamCount.value); });
    syncCpuOptions();
  }
  teamCount.addEventListener('change', syncTeams);
  syncTeams();

  function beginHill(cup, resumedWind) {
    const seed = dosTimeSeed(new Date());
    if (resumedWind) {
      // DOS loads the hill, then the restored standings reseed the generator.
      cup.beginHill(resumedWind, seed);
      return;
    }
    const random = new GameRandom(seed);
    const wind = drawInitialWind(random);
    cup.beginHill(wind, random.seed);
  }

  function save() {
    if (!slot.cup?.canSave || progress.hidden) return;
    try {
      const saved = slot.cup.save();
      localStorage.setItem(slot.storageKey, saved);
      slot.saved = saved;
      slot.warning = `${slot.title} saved.`;
    } catch {
      slot.warning = `The browser could not save the ${slot.title}.`;
    }
    showNotice(slot.warning);
  }
  saveButton.addEventListener('click', save);
  dialog.addEventListener('keydown', event => {
    if (event.key.toLowerCase() === 's' && !event.repeat && !saveButton.hidden && !progress.hidden) {
      event.preventDefault();
      save();
    }
  });

  function render(showSetup = !slot.cup) {
    const { cup, team, title } = slot;
    setup.hidden = !showSetup;
    progress.hidden = showSetup;
    byId('cancel-cup-setup').hidden = !cup;
    byId('cancel-cup-setup').textContent = `Back to ${title}`;
    byId('cup-title').textContent = title;
    byId('close-cup').setAttribute('aria-label', `Close ${title}`);
    byId('start-cup').textContent = `Start ${title}`;
    resumeButton.textContent = `Resume saved ${title}`;
    resumeButton.hidden = !slot.saved;
    byId('new-cup').textContent = `New ${title}`;
    byId('world-cup-setup').hidden = team;
    byId('team-cup-setup').hidden = !team;
    syncCpuOptions();
    showNotice(slot.warning);
    if (showSetup) {
      // DOS preserves the last menu redraw's seed until the roster is generated.
      refreshSetupSeed();
      return;
    }

    const turn = cup.nextJump();
    const canSave = cup.canSave;
    const nextLabel = turn ? `${hillNames.get(turn.hillId)} · Hill ${turn.event} of ${cup.eventCount} · Round ${turn.round}`
      : `${title} complete`;
    byId('cup-next').textContent = turn && team ? `${nextLabel} · ${turn.teamName} · Jumper ${turn.member}` : nextLabel;
    jumpButton.hidden = !turn;
    saveButton.hidden = !canSave;
    const action = turn?.cpu ? (turn.watchOpponent ? 'Watch' : 'Simulate') : 'Jump as';
    jumpButton.textContent = canSave ? `Continue to ${hillNames.get(turn.hillId)}` : turn ? `${action} ${turn.name}` : '';

    const last = cup.lastEvent;
    const current = cup.eventResults;
    const results = current.length ? current : last?.results ?? [];
    const eventTable = byId('cup-event-results');
    eventTable.hidden = !results.length;
    byId('cup-event-title').textContent = `${hillNames.get(current.length ? turn?.hillId : last?.hillId) ?? ''} results`;
    const columns = team ? ['Place', 'Team', 'Jumps', 'Score'] : ['Place', 'Player', 'Jump 1', 'Jump 2', 'Score'];
    byId('cup-results-columns').replaceChildren(...columns.map(text => {
      const heading = document.createElement('th');
      heading.scope = 'col';
      heading.textContent = text;
      return heading;
    }));
    renderRows(eventTable, results.map(row => {
      if (team) return [row.place, row.name, `${row.jumps.length} / 8`, row.score.toFixed(1)];
      const distance = jump => jump ? `${jump.distance.toFixed(2)} m` : '—';
      return [row.place, row.name, distance(row.jumps[0]), distance(row.jumps[1]), row.score.toFixed(1)];
    }));
    byId('cup-standings-entrant').textContent = team ? 'Team' : 'Player';
    renderRows(byId('cup-standings'), cup.standings.map(row => [row.place, row.name, row.score]));
  }

  function open(mode) {
    if (!slots.has(mode)) {
      const entry = { ...modes[mode], team: mode === 'team', warning: '' };
      try {
        const saved = localStorage.getItem(entry.storageKey);
        if (saved) {
          entry.load(saved);
          entry.saved = saved;
        }
      } catch {
        entry.warning = `The saved ${entry.title} could not be loaded.`;
      }
      slots.set(mode, entry);
    }
    slot = slots.get(mode);
    watchOpponents.checked = !slot.team;
    render();
    showDialog(dialog);
  }
  byId('open-cup').addEventListener('click', () => open('world'));
  byId('open-team-cup').addEventListener('click', () => open('team'));
  byId('new-cup').addEventListener('click', () => render(true));
  byId('cancel-cup-setup').addEventListener('click', () => render(false));
  resumeButton.addEventListener('click', () => {
    if (!slot.saved) return;
    slot.cup = slot.load(slot.saved);
    slot.resumedWind = slot.cup.canSave ? initializeWind(dosTimeSeed(new Date())) : undefined;
    slot.warning = '';
    render();
    if (!jumpButton.hidden) jumpButton.focus();
  });
  setup.addEventListener('submit', event => {
    event.preventDefault();
    const selection = byId('cup-cpu-level').value;
    const level = selection === 'standard' ? undefined : Number(selection);
    const entrants = slot.team ? activeTeamFields().map(({ name, jumpers, cpu }, index) => ({
      name: name.value, members: readNames(jumpers), ...(cpu.checked ? { cpuLevel: level ?? teamCupCpuLevels[index] } : {}),
    })) : readNames(byId('cup-names'));
    const opponents = Array.from({ length: Number(opponentCount.value) }, (_, index) => ({
      name: `Opponent ${index + 1}`, level: level ?? worldCupCpuLevels[index],
    }));
    const selected = hillOptions.filter(option => option.checked).map(option => option.value);
    const schedule = byId('double-cup').checked ? [...selected, ...selected] : selected;
    try {
      const cup = slot.create(entrants, schedule, [], {
        opponents, watchOpponents: watchOpponents.checked, profileSeed: setupSeed, profileScratch,
      });
      beginHill(cup);
      profileScratch = cup.profileScratch;
      slot.cup = cup;
      slot.resumedWind = undefined;
      slot.warning = '';
      render();
      jumpButton.focus();
    } catch (error) {
      showNotice(error.message);
    }
  });
  jumpButton.addEventListener('click', () => {
    const turn = slot.cup.nextJump();
    if (!turn) return;
    if (slot.cup.canSave) {
      beginHill(slot.cup, slot.resumedWind);
      slot.resumedWind = undefined;
      slot.warning = '';
      render();
      jumpButton.focus();
      return;
    }
    dialog.close();
    startJump({ ...turn, target: slot.cup.nextJumpTarget() });
  });

  return {
    previewJump(result) { return slot.cup.previewJump(cupResult(result)); },
    abortJump() {
      slot.cup = undefined;
      slot.resumedWind = undefined;
      slot.warning = '';
    },
    finishJump(result, wind, open) {
      slot.cup.recordJump(cupResult(result), wind);
      if (open) {
        render();
        showDialog(dialog);
        if (!jumpButton.hidden) jumpButton.focus();
      }
    },
  };
}
