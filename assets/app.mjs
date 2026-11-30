// Poker Lab UI. The model owns every number; this file only moves inputs,
// renders ranges, and writes accessible output. No network, no storage, no ads.
import * as MODEL from './model.mjs';

const LANG = document.documentElement.lang.toLowerCase().startsWith('zh') ? 'zh' : 'en';
// The model may expose positions as `positions` or `POSITIONS`.
const MODEL_POSITIONS = MODEL.positions ?? MODEL.POSITIONS ?? [];
const POSITIONS = Array.from(MODEL_POSITIONS);
const handAt = MODEL.handAt;
const rangeFor = MODEL.rangeFor;
const tableEV = MODEL.tableEV;
const bankroll = MODEL.bankroll;
const styleHeuristic = MODEL.styleHeuristic;
const ACTIONS = ['open', 'three', 'call'];
const HANDS_TOTAL = 1326;

// UI copy used by this module. Page copy itself lives in each HTML file.
const STRINGS = {
  en: {
    locale: 'en-US',
    ready: 'Local model loaded. Every calculation stays in this browser.',
    modelError: 'The local model could not load. Reload the page; nothing has left your browser.',
    action: { open: 'Open', three: '3-bet', call: 'Call vs. 3-bet' },
    actionShort: { open: 'O', three: '3', call: 'C' },
    handType: { pair: 'pocket pair', suited: 'suited', offsuit: 'offsuit' },
    inRange: 'in range',
    notInRange: 'not in range',
    alsoIn: 'also in',
    rangeCount: (hands, combos, pct) => `${hands} hands · ${combos} combos · ${pct}% of all hands`,
    context: (pos, depth, opp) => `${pos} · ${depth} bb · opponent ${opp}`,
    openContext: (pos, depth) => `${pos} · ${depth} bb · unopened pot`,
    opponentOpen: 'not used for an open',
    opponentEarlier: 'Earlier for a 3-bet.',
    opponentLater: 'Later for a call.',
    bbNoOpen: 'The big blind has no open range. Pick another position, or use a 3-bet or call.',
    needEarlier: 'No opponent acted before this position, so there is no 3-bet range here.',
    needLater: 'No opponent acted after this position, so there is no call range here.',
    noRange: 'No hands in this bucket at these settings.',
    handDetail: (hand, type, action) => `${hand} · ${type} · ${action} range`,
    handDetailNone: (hand, type) => `${hand} · ${type} · no range for this action here`,
    combosLabel: (n) => `${n} combos`,
    primary: 'Primary',
    alternative: 'Alternative',
    notIncluded: 'Not in this range',
    notAny: 'This hand is outside all three buckets at these settings.',
    invalidTable: 'Check the table inputs: use a positive big blind and hands per hour, a positive average pot, and a VPIP at least as high as PFR.',
    fourBet: 'Baseline: 4-bet rather than call',
    tableStatus: (fee, gap) => `Estimated fees: ${fee}/hr. VPIP − PFR: ${gap} pp (a larger gap suggests more passive participation; no EV adjustment).`,
    play: { playable: 'Play', marginal: 'Marginal', avoid: 'Table Change' },
    bankrollInvalid: 'Check the linked net rate and bankroll inputs. Session length and SD must be positive; Kelly scale must be 0–1.',
    bankrollStatus: 'Long-run fixed-stake risk; session figures use the horizon you entered.',
    perHour: '/hr'
  },
  zh: {
    locale: 'zh-Hant-TW',
    ready: '本機模型已載入。所有計算都留在這個瀏覽器裡。',
    modelError: '本機模型無法載入。請重新整理；沒有任何資料離開你的瀏覽器。',
    action: { open: '開池加注', three: '再加注（3-bet）', call: '面對 3-bet 跟注' },
    actionShort: { open: '開', three: '3', call: '跟' },
    handType: { pair: '對子', suited: '同花', offsuit: '非同花' },
    inRange: '在範圍內',
    notInRange: '不在範圍內',
    alsoIn: '也屬於',
    rangeCount: (hands, combos, pct) => `${hands} 手牌 · ${combos} 種組合 · 占全部手牌 ${pct}%`,
    context: (pos, depth, opp) => `${pos} · ${depth} bb · 對手 ${opp}`,
    openContext: (pos, depth) => `${pos} · ${depth} bb · 無人開池`,
    opponentOpen: '開池時不使用',
    opponentEarlier: '三次加注選較早行動的對手。',
    opponentLater: '跟注選較晚行動的對手。',
    bbNoOpen: '大盲沒有開池範圍。請換位置，或改用三次加注／跟注。',
    needEarlier: '這個位置之前沒有對手行動，因此沒有三次加注範圍。',
    needLater: '這個位置之後沒有對手行動，因此沒有跟注範圍。',
    noRange: '在這些設定下，這個分組沒有手牌。',
    handDetail: (hand, type, action) => `${hand} · ${type} · ${action}範圍`,
    handDetailNone: (hand, type) => `${hand} · ${type} · 目前動作在此沒有範圍`,
    combosLabel: (n) => `${n} 種組合`,
    primary: '主要',
    alternative: '替代',
    notIncluded: '不在此範圍',
    notAny: '在這些設定下，這手牌不在三個分組裡。',
    invalidTable: '請檢查牌桌輸入：大盲與每小時手數需為正數，平均底池需為正數，且 VPIP 不可低於 PFR。',
    fourBet: '基準打法：4-bet，不跟注',
    tableStatus: (fee, gap) => `估計費用：每小時 ${fee}。VPIP − PFR：${gap} 個百分點（差距越大，入池行為越偏被動；不調整期望值）。`,
    play: { playable: '可打', marginal: '邊緣', avoid: '換桌' },
    bankrollInvalid: '請檢查連動的淨勝率與資金輸入。場次時長與標準差必須為正，凱利倍數須介於 0 至 1。',
    bankrollStatus: '長期固定注額風險；本局數字採用你輸入的期間。',
    perHour: '/小時'
  }
};


const $ = (id) => document.getElementById(id);
const state = {
  action: 'open',
  position: POSITIONS.includes('CO') ? 'CO' : POSITIONS[0],
  depth: 100,
  opponent: POSITIONS.includes('UTG') ? 'UTG' : POSITIONS[0],
  selectedHand: 'AA',
  ranges: {},
  lastEV: null
};

const S = STRINGS[LANG];

const numberFmt = (min, max = min) =>
  new Intl.NumberFormat(S.locale, { minimumFractionDigits: min, maximumFractionDigits: max });
const usdFmt = new Intl.NumberFormat(S.locale, {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
const nf0 = numberFmt(0);
const nf1 = numberFmt(1);
const nf2 = numberFmt(1, 2);

const money = (v) => (Number.isFinite(v) ? usdFmt.format(v) : '—');
const moneySigned = (v) => {
  if (!Number.isFinite(v)) return '—';
  return v > 0 ? `+${usdFmt.format(v)}` : usdFmt.format(v);
};
const bbRate = (v) => (Number.isFinite(v) ? `${v > 0 ? '+' : ''}${nf2.format(v)} bb/hr` : '—');
const pctOf = (v, digits = 1) =>
  Number.isFinite(v) ? `${numberFmt(digits).format(v * 100)}%` : '—';

function readNumber(id) {
  const el = $(id);
  if (!el) return NaN;
  const raw = String(el.value).trim();
  if (raw === '') return NaN;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}

function write(id, text, tone) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.classList.remove('pos', 'neg', 'warn');
  if (tone) el.classList.add(tone);
}

function signTone(v, strong = 0) {
  if (!Number.isFinite(v)) return '';
  if (v > strong) return 'pos';
  if (v < -strong) return 'neg';
  return '';
}

const PLAY_ALIASES = {
  Play: 'playable',
  playable: 'playable',
  'Do not play': 'avoid',
  avoid: 'avoid',
  Marginal: 'marginal',
  marginal: 'marginal'
};

function playKey(play) {
  if (play === true) return 'playable';
  if (play === false) return 'avoid';
  if (typeof play === 'string') return PLAY_ALIASES[play] || null;
  return null;
}

function playLabel(play) {
  const key = playKey(play);
  if (key) return S.play[key];
  return play == null ? '—' : String(play);
}

/* ------------------------------- table monitor ------------------------------- */

const TABLE_KEYS = [
  'bb', 'handsPerHour', 'rakePct', 'cap', 'drop',
  'avgPot', 'potsWonPct', 'grossBBHr', 'vpip', 'pfr'
];

function tableInputs() {
  const out = {};
  for (const key of TABLE_KEYS) out[key] = readNumber(key);
  return out;
}

function clearTableOutputs() {
  for (const id of ['out-hourlyEV', 'out-netBBHr', 'out-breakEvenBB100', 'out-feeHr', 'out-score', 'out-play']) {
    write(id, '—');
  }
}

function updateLinked() {
  const bb = readNumber('bb');
  const hph = readNumber('handsPerHour');
  $('link-bb').textContent = Number.isFinite(bb) && bb > 0 ? money(bb) : '—';
  $('link-handsPerHour').textContent =
    Number.isFinite(hph) && hph > 0 ? `${nf0.format(hph)}${S.perHour}` : '—';
  const net = state.lastEV ? state.lastEV.netBBHr : null;
  $('link-netBBHr').textContent = Number.isFinite(net) ? `${net > 0 ? '+' : ''}${nf2.format(net)} bb/hr` : '—';
}

function renderTable() {
  const section = $('table');
  const inputs = tableInputs();
  let ev = null;
  try {
    ev = tableEV(inputs);
  } catch (err) {
    ev = null;
  }
  if (!ev || !Number.isFinite(ev.netBBHr)) {
    state.lastEV = null;
    section.dataset.invalid = 'true';
    clearTableOutputs();
    $('table-status').textContent = S.invalidTable;
    updateLinked();
    renderBankroll();
    return;
  }
  state.lastEV = ev;
  section.dataset.invalid = 'false';
  write('out-hourlyEV', moneySigned(ev.hourlyEV), signTone(ev.hourlyEV));
  write('out-netBBHr', bbRate(ev.netBBHr), signTone(ev.netBBHr));
  write(
    'out-breakEvenBB100',
    Number.isFinite(ev.breakEvenBB100) ? `${nf1.format(ev.breakEvenBB100)} bb/100` : '—'
  );
  write('out-feeHr', money(ev.feeHr));
  write('out-score', Number.isFinite(ev.score) ? `${nf0.format(ev.score)}` : String(ev.score ?? '—'));
  const pKey = playKey(ev.play);
  write('out-play', playLabel(ev.play), pKey === 'avoid' ? 'neg' : pKey === 'playable' ? 'pos' : '');
  $('table-status').textContent = S.tableStatus(money(ev.feeHr), nf1.format(styleHeuristic(inputs).gap));
  updateLinked();
  renderBankroll();
}

/* --------------------------------- ranges ----------------------------------- */

function handTypeKey(hand) {
  if (hand.length === 2) return 'pair';
  return hand.endsWith('s') ? 'suited' : 'offsuit';
}

function handCombos(hand) {
  const t = handTypeKey(hand);
  if (t === 'pair') return 6;
  return t === 'suited' ? 4 : 12;
}

function buildSelect(select, values, selected) {
  select.innerHTML = '';
  for (const value of values) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    select.append(option);
  }
  if (selected != null) select.value = selected;
}

function buildGrid() {
  const grid = $('grid');
  const frag = document.createDocumentFragment();
  for (let row = 0; row < 13; row += 1) {
    const rowEl = document.createElement('div');
    rowEl.className = 'matrix-row';
    rowEl.setAttribute('role', 'row');
    rowEl.setAttribute('aria-rowindex', String(row + 1));
    for (let col = 0; col < 13; col += 1) {
      const hand = handAt(row, col);
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cell';
      cell.setAttribute('role', 'gridcell');
      cell.setAttribute('aria-colindex', String(col + 1));
      cell.dataset.hand = hand;
      cell.dataset.row = String(row);
      cell.dataset.col = String(col);
      cell.tabIndex = row === 0 && col === 0 ? 0 : -1;
      cell.setAttribute('aria-selected', 'false');
      const label = document.createElement('span');
      label.className = 'cell-hand';
      label.textContent = hand;
      const mark = document.createElement('span');
      mark.className = 'cell-mark';
      mark.setAttribute('aria-hidden', 'true');
      cell.append(label, mark);
      rowEl.append(cell);
    }
    frag.append(rowEl);
  }
  grid.append(frag);
}

function setRoving(cell) {
  $('grid').querySelectorAll('[role="gridcell"]').forEach((c) => {
    c.tabIndex = c === cell ? 0 : -1;
  });
}

function noRangeReason() {
  if (state.action === 'open' && state.position === 'BB') return S.bbNoOpen;
  if (state.action === 'three' && !state.opponent) return S.needEarlier;
  if (state.action === 'call' && !state.opponent) return S.needLater;
  return S.noRange;
}

function safeRange(action) {
  try {
    const r = rangeFor({
      action,
      position: state.position,
      opponent: state.opponent || '',
      depth: state.depth
    });
    if (!r || !Array.isArray(r.hands) || typeof r.combos !== 'number') return null;
    if (action === 'call' && POSITIONS.indexOf(state.opponent) <= POSITIONS.indexOf(state.position)) return null;
    return { hands: r.hands, combos: r.combos, set: new Set(r.hands), labels: r.labels };
  } catch (err) {
    return null;
  }
}

function syncOpponents() {
  const select = $('opponent');
  const hint = $('opponent-hint');
  const posIdx = POSITIONS.indexOf(state.position);
  let values;
  if (state.action === 'open') {
    values = POSITIONS.slice();
    hint.textContent = S.opponentOpen;
  } else if (state.action === 'three') {
    values = POSITIONS.filter((p, i) => i < posIdx);
    hint.textContent = S.opponentEarlier;
  } else {
    values = POSITIONS.filter((p, i) => i > posIdx);
    hint.textContent = S.opponentLater;
  }

  select.innerHTML = '';
  if (!values.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = '—';
    select.append(option);
    select.disabled = true;
    state.opponent = '';
    return;
  }
  for (const p of values) {
    const option = document.createElement('option');
    option.value = p;
    option.textContent = p;
    select.append(option);
  }
  select.disabled = state.action === 'open';
  if (state.action === 'open') {
    // Opponent is irrelevant to an open; keep the previous choice when possible.
    if (!values.includes(state.opponent)) state.opponent = values[0];
    select.value = state.opponent;
  } else {
    if (!values.includes(state.opponent)) state.opponent = values[0];
    select.value = state.opponent;
  }
}

function renderRanges() {
  const section = $('ranges');
  const grid = $('grid');
  section.dataset.action = state.action;
  grid.dataset.primary = state.action;

  const ranges = {};
  for (const action of ACTIONS) ranges[action] = safeRange(action);
  state.ranges = ranges;
  const selected = ranges[state.action];

  $('range-context').textContent = state.action === 'open'
    ? S.openContext(state.position, state.depth)
    : S.context(state.position, state.depth, state.opponent || '—');

  if (!selected) {
    $('range-count').textContent = noRangeReason();
  } else {
    const pct = (selected.combos / HANDS_TOTAL) * 100;
    $('range-count').textContent = S.rangeCount(
      nf0.format(selected.hands.length),
      nf0.format(selected.combos),
      nf1.format(pct)
    );
  }

  grid.querySelectorAll('[role="gridcell"]').forEach((cell) => {
    const hand = cell.dataset.hand;
    const inSelected = Boolean(selected && selected.set.has(hand));
    const alternatives = ACTIONS.filter(
      (a) => a !== state.action && ranges[a] && ranges[a].set.has(hand)
    );
    cell.classList.toggle('in-range', inSelected);
    cell.classList.toggle('alt', alternatives.length > 0);
    cell.classList.toggle('selected', hand === state.selectedHand);
    cell.dataset.primary = inSelected ? state.action : '';
    cell.setAttribute('aria-selected', hand === state.selectedHand ? 'true' : 'false');
    const fourBet = state.action === 'call' && selected?.labels?.[hand] === '4bet';
    cell.classList.toggle('four-bet', fourBet);
    cell.querySelector('.cell-mark').textContent = fourBet ? '4' : inSelected ? S.actionShort[state.action] : '';

    let label = `${hand}, ${S.handType[handTypeKey(hand)]}, ${inSelected ? S.inRange : S.notInRange}`;
    if (alternatives.length) {
      label += `; ${S.alsoIn} ${alternatives.map((a) => S.action[a]).join(', ')}`;
    }
    cell.setAttribute('aria-label', fourBet ? `${label}; ${S.fourBet}` : label);
  });

  $('range-list').textContent = selected && selected.hands.length
    ? selected.hands.join(', ')
    : noRangeReason();

  renderDetail();
}

function selectHand(hand, cell) {
  state.selectedHand = hand;
  const grid = $('grid');
  grid.querySelectorAll('.cell.selected').forEach((c) => {
    c.classList.remove('selected');
    c.setAttribute('aria-selected', 'false');
  });
  const target = cell || grid.querySelector(`[data-hand="${hand}"]`);
  if (target) {
    target.classList.add('selected');
    target.setAttribute('aria-selected', 'true');
  }
  renderDetail();
}

function renderDetail() {
  const hand = state.selectedHand || 'AA';
  const type = handTypeKey(hand);
  $('hand-title').textContent = hand;
  $('hand-type').textContent = `${S.handType[type]} · ${S.combosLabel(handCombos(hand))}`;
  const active = state.ranges[state.action];
  const detail = active ? S.handDetail(hand, S.handType[type], S.action[state.action]) : S.handDetailNone(hand, S.handType[type]);
  $('hand-detail').textContent = state.action === 'call' && active?.labels?.[hand] === '4bet'
    ? `${detail} · ${S.fourBet}` : detail;

  const list = $('hand-actions');
  list.innerHTML = '';
  let any = false;
  for (const action of ACTIONS) {
    const range = state.ranges[action];
    const included = Boolean(range && range.set.has(hand));
    if (included) any = true;
    const li = document.createElement('li');
    li.className = included ? 'included' : 'excluded';
    const name = document.createElement('span');
    name.textContent = S.action[action];
    const status = document.createElement('span');
    if (action === 'call' && range?.labels?.[hand] === '4bet') status.textContent = S.fourBet;
    else if (!included) status.textContent = S.notIncluded;
    else status.textContent = action === state.action ? S.primary : S.alternative;
    li.append(name, status);
    list.append(li);
  }
  if (!any) {
    const li = document.createElement('li');
    li.className = 'none';
    li.textContent = S.notAny;
    list.append(li);
  }
}

function moveFocus(row, col) {
  const clampedRow = Math.max(0, Math.min(12, row));
  const clampedCol = Math.max(0, Math.min(12, col));
  const target = $('grid').querySelector(`[data-row="${clampedRow}"][data-col="${clampedCol}"]`);
  if (!target) return;
  setRoving(target);
  target.focus();
}

function onGridKeydown(event) {
  const cell = event.target.closest('[data-hand]');
  if (!cell) return;
  const row = Number(cell.dataset.row);
  const col = Number(cell.dataset.col);
  let handled = true;
  switch (event.key) {
    case 'ArrowLeft': moveFocus(row, col - 1); break;
    case 'ArrowRight': moveFocus(row, col + 1); break;
    case 'ArrowUp': moveFocus(row - 1, col); break;
    case 'ArrowDown': moveFocus(row + 1, col); break;
    case 'Home': moveFocus(event.ctrlKey ? 0 : row, 0); break;
    case 'End': moveFocus(event.ctrlKey ? 12 : row, 12); break;
    default: handled = false;
  }
  if (handled) event.preventDefault();
}

/* --------------------------------- bankroll ---------------------------------- */

function clearBankrollOutputs() {
  for (const id of [
    'out-risk', 'out-requiredBuyins', 'out-sessionEV', 'out-sessionSD',
    'out-kellyFraction', 'out-kellyBuyIn', 'out-kellyBuyins', 'out-availableBuyins'
  ]) {
    write(id, '—');
  }
}

function renderBankroll() {
  const section = $('bankroll');
  const net = state.lastEV ? state.lastEV.netBBHr : NaN;
  const inputs = {
    bb: readNumber('bb'),
    buyInBB: readNumber('buyInBB'),
    bankrollUSD: readNumber('bankrollUSD'),
    hours: readNumber('hours'),
    netBBHr: net,
    sdBB100: readNumber('sdBB100'),
    handsPerHour: readNumber('handsPerHour'),
    targetPct: readNumber('targetPct'),
    kellyScale: readNumber('kellyScale')
  };

  let result = null;
  try {
    result = bankroll(inputs);
  } catch (err) {
    result = null;
  }

  if (!result) {
    section.dataset.invalid = 'true';
    clearBankrollOutputs();
    $('bankroll-status').textContent = S.bankrollInvalid;
    return;
  }

  section.dataset.invalid = 'false';
  write('out-risk', pctOf(result.risk, 1), result.risk * 100 > inputs.targetPct ? 'neg' : '');
  write(
    'out-requiredBuyins',
    Number.isFinite(result.requiredBuyins) ? nf0.format(result.requiredBuyins) : '∞'
  );
  write('out-sessionEV', moneySigned(result.sessionEV * inputs.bb), signTone(result.sessionEV));
  write('out-sessionSD', money(result.sessionSD * inputs.bb));
  write('out-kellyFraction', pctOf(result.kellyFraction, 2));
  write('out-kellyBuyIn', money(result.kellyBuyIn));
  write('out-kellyBuyins', Number.isFinite(result.kellyBuyins) ? nf2.format(result.kellyBuyins) : '∞');
  write('out-availableBuyins', Number.isFinite(result.availableBuyins) ? nf1.format(result.availableBuyins) : '∞');
  $('bankroll-status').textContent = S.bankrollStatus;
}

/* ----------------------------------- wiring ---------------------------------- */

function applyPreset(button) {
  $('bb').value = button.dataset.bb;
  $('drop').value = button.dataset.drop;
  $('cap').value = button.dataset.cap;
  $('rakePct').value = button.dataset.rake;
  document.querySelectorAll('[data-stakes]').forEach((b) => {
    b.setAttribute('aria-pressed', b === button ? 'true' : 'false');
  });
  renderTable();
}

function wire() {
  document.querySelectorAll('[data-stakes]').forEach((button) => {
    button.addEventListener('click', () => applyPreset(button));
  });

  $('table-form').addEventListener('submit', (event) => event.preventDefault());
  $('bankroll-form').addEventListener('submit', (event) => event.preventDefault());

  $('table-form').addEventListener('input', () => {
    document.querySelectorAll('[data-stakes]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    renderTable();
  });
  $('bankroll-form').addEventListener('input', renderBankroll);

  $('position').addEventListener('change', (event) => {
    state.position = event.target.value;
    syncOpponents();
    renderRanges();
  });
  $('depth').addEventListener('change', (event) => {
    state.depth = Number(event.target.value);
    renderRanges();
  });
  $('opponent').addEventListener('change', (event) => {
    state.opponent = event.target.value;
    renderRanges();
  });

  $('matrix').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    state.action = button.dataset.action;
    $('matrix').querySelectorAll('[data-action]').forEach((b) => {
      b.setAttribute('aria-pressed', b === button ? 'true' : 'false');
    });
    syncOpponents();
    renderRanges();
  });

  $('grid').addEventListener('click', (event) => {
    const cell = event.target.closest('[data-hand]');
    if (!cell) return;
    selectHand(cell.dataset.hand, cell);
  });
  $('grid').addEventListener('keydown', onGridKeydown);
  $('grid').addEventListener('focusin', (event) => {
    const cell = event.target.closest('[data-hand]');
    if (cell) setRoving(cell);
  });
}

function boot() {
  buildSelect($('position'), POSITIONS, state.position);
  syncOpponents();
  buildGrid();
  wire();
  renderTable();
  renderRanges();
  const defaultPreset = Array.from(document.querySelectorAll('[data-stakes]')).find(
    (b) => b.dataset.stakes === '1/2'
  );
  if (defaultPreset) defaultPreset.setAttribute('aria-pressed', 'true');
  $('app-status').textContent = S.ready;
  document.body.dataset.ready = 'true';
}

try {
  boot();
} catch (err) {
  console.error(err);
  $('app-status').textContent = S.modelError;
  document.body.dataset.ready = 'error';
}
