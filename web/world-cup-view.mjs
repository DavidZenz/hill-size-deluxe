import { hills } from './hills.mjs';
import { createWorldCup, loadWorldCup } from './world-cup.mjs';

const storageKey = 'northline.world-cup.v1';
const hillNames = new Map(hills.map(hill => [hill.id, hill.name]));

function renderRows(table, rows) {
  const body = table.tBodies[0];
  body.replaceChildren();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
}

export function createWorldCupView(defaultHillId, { showDialog, startJump }) {
  const byId = id => document.getElementById(id);
  const dialog = byId('world-cup-dialog');
  const setup = byId('cup-setup');
  const progress = byId('cup-progress');
  const jumpButton = byId('cup-jump');
  const selectAll = byId('all-cup-hills');
  const notice = byId('cup-notice');
  let cup;
  let storageWarning = '';

  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) cup = loadWorldCup(saved);
  } catch {
    storageWarning = 'The saved World Cup could not be loaded.';
  }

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

  function save() {
    try {
      localStorage.setItem(storageKey, cup.save());
      storageWarning = '';
    } catch {
      storageWarning = 'The World Cup is available in this tab. The browser could not save it.';
    }
  }

  function render(showSetup = !cup) {
    setup.hidden = !showSetup;
    progress.hidden = showSetup;
    byId('cancel-cup-setup').hidden = !cup;
    showNotice(storageWarning);
    if (showSetup) return;

    const turn = cup.nextJump();
    byId('cup-next').textContent = turn
      ? `${hillNames.get(turn.hillId)} · Hill ${turn.event} of ${cup.eventCount} · Round ${turn.round}`
      : 'World Cup complete';
    jumpButton.hidden = !turn;
    jumpButton.textContent = turn ? `Jump as ${turn.name}` : '';

    const last = cup.lastEvent;
    const current = cup.eventResults;
    const results = current.length ? current : last?.results ?? [];
    const eventTable = byId('cup-event-results');
    eventTable.hidden = !results.length;
    byId('cup-event-title').textContent = `${hillNames.get(current.length ? turn?.hillId : last?.hillId) ?? ''} results`;
    renderRows(eventTable, results.map(row => {
      const distance = jump => jump ? `${jump.distance.toFixed(2)} m` : '—';
      return [row.place, row.name, distance(row.jumps[0]), distance(row.jumps[1]), row.score.toFixed(1)];
    }));
    renderRows(byId('cup-standings'), cup.standings.map(row => [row.place, row.name, row.score]));
  }

  byId('open-cup').addEventListener('click', () => {
    render();
    showDialog(dialog);
  });
  byId('new-cup').addEventListener('click', () => render(true));
  byId('cancel-cup-setup').addEventListener('click', () => render(false));
  setup.addEventListener('submit', event => {
    event.preventDefault();
    const players = byId('cup-names').value.split('\n').map(name => name.trim()).filter(Boolean);
    const selected = hillOptions.filter(option => option.checked).map(option => option.value);
    const schedule = byId('double-cup').checked ? [...selected, ...selected] : selected;
    try {
      cup = createWorldCup(players, schedule);
      save();
      render();
      jumpButton.focus();
    } catch (error) {
      showNotice(error.message);
    }
  });
  jumpButton.addEventListener('click', () => {
    const turn = cup.nextJump();
    if (!turn) return;
    dialog.close();
    startJump(turn);
  });

  return {
    finishJump(result, open) {
      const countedMarks = result.disqualified ? [] : result.marks.filter((_, index) => result.counted[index]);
      cup.recordJump({ ...result, countedMarks, scoringDistance: result.scoringDistance ?? 0 });
      save();
      if (open) {
        render();
        showDialog(dialog);
        if (!jumpButton.hidden) jumpButton.focus();
      }
    },
  };
}
