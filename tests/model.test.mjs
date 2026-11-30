import test from 'node:test';
import assert from 'node:assert/strict';

import {
  POSITIONS,
  RANKS,
  handAt,
  handCombos,
  rangeFor,
  tableEV,
  bankroll,
  styleHeuristic,
} from '../assets/model.mjs';

const HAND_RE = /^(?:[AKQJT98765432]{2}[so]|[AKQJT98765432]{2})$/;

function assertHand(hand) {
  assert.equal(typeof hand, 'string', `hand must be a string: ${hand}`);
  assert.match(hand, HAND_RE, `malformed hand: ${hand}`);
}

function isCanonical(hand) {
  if (hand.length === 2) return true;
  return RANKS.indexOf(hand[0]) < RANKS.indexOf(hand[1]);
}

// ---------------------------------------------------------------------------
// Table / grid
// ---------------------------------------------------------------------------

test('positions and ranks are the documented 9-max order', () => {
  assert.deepEqual(POSITIONS, [
    'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB',
  ]);
  assert.equal(RANKS, 'AKQJT98765432');
  assert.equal(RANKS.length, 13);
});

test('handAt labels suited above the diagonal, offsuit below, pairs on it', () => {
  assert.equal(handAt(0, 0), 'AA');
  assert.equal(handAt(12, 12), '22');
  assert.equal(handAt(0, 1), 'AKs'); // above diagonal => suited
  assert.equal(handAt(1, 0), 'AKo'); // below diagonal => offsuit
  assert.equal(handAt(0, 12), 'A2s');
  assert.equal(handAt(12, 0), 'A2o');
  assert.equal(handAt(1, 12), 'K2s');
  assert.equal(handAt(12, 1), 'K2o');
  assert.equal(handAt(3, 4), 'JTs'); // J is the higher rank
  assert.equal(handAt(4, 3), 'JTo');
});

test('handAt: the 13x13 board holds every canonical hand exactly once', () => {
  // "Board permutations": walk every row/col cell and check the invariants.
  const seen = new Set();
  let pairs = 0;
  let suited = 0;
  let offsuit = 0;
  let combos = 0;

  for (let row = 0; row < 13; row += 1) {
    for (let col = 0; col < 13; col += 1) {
      const hand = handAt(row, col);
      assertHand(hand);
      assert.ok(isCanonical(hand), `non-canonical ${hand} at ${row},${col}`);
      assert.ok(!seen.has(hand), `duplicate ${hand} at ${row},${col}`);
      seen.add(hand);

      if (row === col) {
        assert.equal(hand.length, 2);
        assert.equal(hand[0], hand[1]);
        pairs += 1;
      } else if (col > row) {
        assert.equal(hand.at(-1), 's');
        assert.equal(hand[0], RANKS[row]);
        assert.equal(hand[1], RANKS[col]);
        suited += 1;
      } else {
        assert.equal(hand.at(-1), 'o');
        assert.equal(hand[0], RANKS[col]);
        assert.equal(hand[1], RANKS[row]);
        offsuit += 1;
      }
      combos += handCombos(hand);
    }
  }

  assert.equal(seen.size, 169);
  assert.equal(pairs, 13);
  assert.equal(suited, 78);
  assert.equal(offsuit, 78);
  // 13*6 + 78*4 + 78*12 === C(52,2)
  assert.equal(combos, 1326);
});

test('handAt transposes a suited hand into the matching offsuit hand', () => {
  for (let row = 0; row < 13; row += 1) {
    for (let col = row + 1; col < 13; col += 1) {
      const s = handAt(row, col);
      const o = handAt(col, row);
      assert.equal(s.slice(0, 2), o.slice(0, 2));
      assert.equal(s.at(-1), 's');
      assert.equal(o.at(-1), 'o');
    }
  }
});

test('handAt rejects out-of-range coordinates', () => {
  assert.equal(handAt(-1, 0), null);
  assert.equal(handAt(0, 13), null);
  assert.equal(handAt(1.5, 0), null);
});

// ---------------------------------------------------------------------------
// Ranges
// ---------------------------------------------------------------------------

test('call vs 3-bet is a subset of the open and adapts to opponent/depth', () => {
  const call = (opponent, depth) => rangeFor({action:'call', position:'UTG', opponent, depth});
  assert.notDeepEqual(call('UTG+1', 200).hands, call('BB', 200).hands);
  assert.notDeepEqual(call('BB', 100).hands, call('BB', 200).hands);
  for (const [i, position] of POSITIONS.entries()) for (const depth of [100, 200]) {
    const ownOpen = rangeFor({action:'open', position, depth});
    for (const opponent of POSITIONS.slice(i + 1)) {
      const range = rangeFor({action:'call', position, opponent, depth});
      assert.ok(range.hands.length);
      assert.ok(range.hands.every(hand => ownOpen.hands.includes(hand)));
      assert.ok(range.hands.every(hand => !(hand in range.labels)));
    }
  }
});

test('bankroll rejects a scale outside the displayed zero-to-full Kelly range', () => {
  assert.equal(bankroll({bb:2,buyInBB:100,bankrollUSD:2000,hours:4,netBBHr:3,sdBB100:90,handsPerHour:30,targetPct:5,kellyScale:1.01}), null);
});

test('every position except BB has an unopened open range at 100 and 200bb', () => {
  for (const position of POSITIONS) {
    for (const depth of [100, 200]) {
      const range = rangeFor({ action: 'open', position, depth });
      if (position === 'BB') {
        assert.equal(range, null, 'BB must never have an unopened open range');
        continue;
      }
      assert.ok(range, `${position} open @${depth} should exist`);
      assert.ok(range.hands.length > 0);
      assert.ok(range.hands.includes('AA'), `${position} open should include AA`);
      assert.ok(range.combos > 0);
      for (const hand of range.hands) {
        assertHand(hand);
        assert.ok(isCanonical(hand), `non-canonical range hand ${hand}`);
      }
      assert.equal(new Set(range.hands).size, range.hands.length, 'duplicate hands');
      const sum = range.hands.reduce((n, h) => n + handCombos(h), 0);
      assert.equal(range.combos, sum);
    }
  }
});

test('open ranges widen from UTG to BTN and are deterministic', () => {
  const size = (position, depth = 100) =>
    rangeFor({ action: 'open', position, depth }).combos;
  const ladder = ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN'];
  for (let i = 1; i < ladder.length; i += 1) {
    assert.ok(
      size(ladder[i]) >= size(ladder[i - 1]),
      `${ladder[i]} should not be tighter than ${ladder[i - 1]}`,
    );
  }
  // SB steals wide, but plays the rest of the hand out of position, so the
  // baseline keeps it below BTN while still much wider than CO.
  assert.ok(size('SB') > size('CO'));
  assert.ok(size('SB') < size('BTN'));
  assert.deepEqual(
    rangeFor({ action: 'open', position: 'UTG', depth: 100 }),
    rangeFor({ action: 'open', position: 'UTG', depth: 100 }),
  );
  assert.notDeepEqual(
    rangeFor({ action: 'open', position: 'UTG', depth: 100 }).hands,
    rangeFor({ action: 'open', position: 'UTG', depth: 200 }).hands,
    'stack depth should change the baseline',
  );
});

test('3-bet needs an opener acting before the hero', () => {
  const ok = rangeFor({ action: 'three', position: 'BTN', opponent: 'UTG', depth: 100 });
  assert.ok(ok);
  assert.ok(ok.hands.includes('AA'));
  assert.ok(ok.hands.includes('AKs'));

  assert.equal(rangeFor({ action: 'three', position: 'UTG', opponent: 'BTN', depth: 100 }), null);
  assert.equal(rangeFor({ action: 'three', position: 'UTG', opponent: 'MP', depth: 100 }), null);
  assert.equal(rangeFor({ action: 'three', position: 'CO', opponent: 'BTN', depth: 100 }), null);
  assert.equal(rangeFor({ action: 'three', position: 'CO', opponent: 'CO', depth: 100 }), null);
  // BB is never an unopened opener, so it can never be the 3-bet target.
  assert.equal(rangeFor({ action: 'three', position: 'SB', opponent: 'BB', depth: 100 }), null);
  assert.equal(rangeFor({ action: 'three', position: 'BTN', opponent: 'BB', depth: 100 }), null);
});

test('3-bet range is positionally aware (early open gets more respect than late)', () => {
  const vsEarly = rangeFor({ action: 'three', position: 'CO', opponent: 'UTG', depth: 100 });
  const vsLate = rangeFor({ action: 'three', position: 'BTN', opponent: 'CO', depth: 100 });
  assert.ok(vsEarly && vsLate);
  assert.ok(vsLate.combos > vsEarly.combos);
  assert.ok(vsEarly.hands.includes('A5s'), 'should carry a wheel bluff at 100bb');
  const vsEarly200 = rangeFor({ action: 'three', position: 'CO', opponent: 'UTG', depth: 200 });
  assert.ok(vsEarly200.combos < vsEarly.combos, 'deeper stacks trim marginal 3-bet bluffs');
});

test('blind vs blind matchups exist in every direction', () => {
  const sbOpen = rangeFor({ action: 'open', position: 'SB', depth: 100 });
  assert.ok(sbOpen && sbOpen.hands.includes('AA'));
  assert.ok(sbOpen.combos > rangeFor({ action: 'open', position: 'CO', depth: 100 }).combos);

  const bbDefend = rangeFor({ action: 'call', position: 'BB', opponent: 'SB', depth: 100 });
  assert.ok(bbDefend, 'BB must be able to call a SB open');
  assert.ok(bbDefend.hands.includes('AA'));
  assert.ok(bbDefend.combos > rangeFor({ action: 'call', position: 'BB', opponent: 'UTG', depth: 100 }).combos);

  const bbThree = rangeFor({ action: 'three', position: 'BB', opponent: 'SB', depth: 100 });
  assert.ok(bbThree, 'BB must be able to 3-bet a SB open');
  assert.ok(bbThree.hands.includes('AA'));

  const sbVsThree = rangeFor({ action: 'call', position: 'SB', opponent: 'BB', depth: 100 });
  assert.ok(sbVsThree, 'SB opens, BB 3-bets, SB responds');
});

test('cold calls only make sense when an opponent has already opened', () => {
  const bbVsBtn = rangeFor({ action: 'call', position: 'BB', opponent: 'BTN', depth: 100 });
  assert.ok(bbVsBtn && bbVsBtn.hands.length > 0);
  const coVsUtg = rangeFor({ action: 'call', position: 'CO', opponent: 'UTG', depth: 100 });
  assert.ok(coVsUtg && coVsUtg.combos > 0);
  // UTG cannot cold-call (nobody acts before it), but UTG vs a later 3-bettor
  // is a legitimate response-to-3-bet spot and must not be rejected.
  const utgVsThreeBet = rangeFor({ action: 'call', position: 'UTG', opponent: 'BB', depth: 100 });
  assert.ok(utgVsThreeBet && !utgVsThreeBet.hands.includes('AA'));
  assert.equal(rangeFor({ action: 'call', position: 'CO', opponent: 'CO', depth: 100 }), null);
});

test('response to a 3-bet excludes AA from the call action and labels it as a 4-bet', () => {
  const response = rangeFor({ action: 'call', position: 'BTN', opponent: 'SB', depth: 100 });
  assert.ok(response);
  assert.ok(!response.hands.includes('AA'), 'AA 4-bets instead of flatting');
  assert.ok(!response.hands.includes('KK'), 'KK is a default 4-bet in this baseline');
  assert.equal(response.labels.AA, '4bet');
  assert.equal(response.labels.KK, '4bet');
  assert.ok(!('AA' in Object.fromEntries(response.hands.map((h) => [h, true]))));
  // Every labeled hand is a real hand and labels never contradict membership.
  for (const [hand, label] of Object.entries(response.labels)) {
    assertHand(hand);
    assert.equal(typeof label, 'string');
    assert.notEqual(label, 'call');
    assert.ok(!response.hands.includes(hand));
  }
});

test('rangeFor validates action, position, opponent and depth strictly', () => {
  assert.equal(rangeFor({ action: 'four', position: 'BTN', depth: 100 }), null);
  assert.equal(rangeFor({ action: 'open', position: 'MP+1', depth: 100 }), null);
  assert.equal(rangeFor({ action: 'open', position: 'BTN', depth: 150 }), null);
  assert.equal(rangeFor({ action: 'open', position: 'BTN', depth: '100' }), null);
  assert.equal(rangeFor({ action: 'open', position: 'BTN', depth: NaN }), null);
  assert.equal(rangeFor({ action: 'open', position: 'BTN', depth: Infinity }), null);
  assert.equal(rangeFor({ action: 'three', position: 'BTN', depth: 100 }), null);
  assert.equal(rangeFor(), null);
  assert.equal(rangeFor(null), null);
});

test('every range hand is inside the 169-hand universe and combos are consistent', () => {
  const actions = [
    { action: 'open', position: 'BTN' },
    { action: 'three', position: 'CO', opponent: 'UTG' },
    { action: 'call', position: 'BB', opponent: 'BTN' },
    { action: 'call', position: 'BTN', opponent: 'SB' },
  ];
  for (const action of actions) {
    for (const depth of [100, 200]) {
      const range = rangeFor({ ...action, depth });
      assert.ok(range);
      assert.equal(range.combos, range.hands.reduce((n, h) => n + handCombos(h), 0));
      for (const hand of range.hands) {
        const combos = handCombos(hand);
        assert.ok(combos === 6 || combos === 4 || combos === 12, `${hand} combos`);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// tableEV
// ---------------------------------------------------------------------------

const EV_BASE = {
  bb: 2,
  handsPerHour: 100,
  rakePct: 10,
  cap: 5,
  drop: 0.5,
  avgPot: 40,
  potsWonPct: 25,
  grossBBHr: 8,
  vpip: 24,
  pfr: 18,
};

test('tableEV: a fee-free table leaves gross EV untouched', () => {
  const out = tableEV({ ...EV_BASE, rakePct: 0, cap: 0, drop: 0 });
  assert.equal(out.feeHr, 0);
  assert.equal(out.netBBHr, EV_BASE.grossBBHr);
  assert.equal(out.hourlyEV, EV_BASE.grossBBHr * EV_BASE.bb);
  assert.equal(out.breakEvenBB100, 0);
  assert.equal(out.play, 'Play');
});

test('tableEV: fees are min(rate*avgPot, cap)+drop applied to the won-hand share', () => {
  const out = tableEV(EV_BASE);
  const perWonPot = Math.min((10 / 100) * 40, 5) + 0.5; // 4.5
  const expectedFeeHr = perWonPot * 0.25 * 100; // 112.5
  assert.equal(out.feeHr, expectedFeeHr);
  assert.equal(out.netBBHr, 8 - expectedFeeHr / 2);
  assert.equal(out.hourlyEV, out.netBBHr * 2);
  assert.equal(out.breakEvenBB100, (expectedFeeHr / 2) * 100 / 100);
});

test('tableEV: cap zero is honoured literally (no rake, drop still charged)', () => {
  const out = tableEV({
    ...EV_BASE, rakePct: 50, cap: 0, drop: 1, avgPot: 1000, potsWonPct: 100,
  });
  assert.equal(out.feeHr, 100); // only the drop
  const withDropOnly = tableEV({
    ...EV_BASE, rakePct: 0, cap: 0, drop: 1, avgPot: 1000, potsWonPct: 100,
  });
  assert.equal(out.feeHr, withDropOnly.feeHr);
});

test('tableEV: the cap binds on large pots', () => {
  const capped = tableEV({ ...EV_BASE, cap: 3, drop: 0, rakePct: 10, avgPot: 100, potsWonPct: 100 });
  assert.equal(capped.feeHr, 300); // 3 * 100
  const uncapped = tableEV({ ...EV_BASE, cap: 50, drop: 0, rakePct: 10, avgPot: 100, potsWonPct: 100 });
  assert.equal(uncapped.feeHr, 1000);
});

test('tableEV: break-even win rate produces exactly zero EV and Play is withheld', () => {
  const probe = tableEV(EV_BASE);
  const atBreakEven = tableEV({ ...EV_BASE, grossBBHr: probe.breakEvenBB100 * 100 / EV_BASE.handsPerHour });
  assert.ok(Math.abs(atBreakEven.netBBHr) < 1e-12);
  assert.ok(Math.abs(atBreakEven.hourlyEV) < 1e-12);
  assert.equal(atBreakEven.play, 'Do not play');

  const losing = tableEV({ ...EV_BASE, grossBBHr: -10 });
  assert.equal(losing.play, 'Do not play');
  assert.ok(losing.hourlyEV < 0);
});

test('tableEV: score is the documented 0-100 clamp of net bb/100 margin', () => {
  const out = tableEV(EV_BASE);
  const netBB100 = out.netBBHr * 100 / EV_BASE.handsPerHour;
  const expected = Math.max(0, Math.min(100, Math.round(50 + 1.5 * netBB100)));
  assert.equal(out.score, expected);
  assert.ok(out.score >= 0 && out.score <= 100);

  const crusher = tableEV({ ...EV_BASE, grossBBHr: 200, rakePct: 0, cap: 0, drop: 0 });
  assert.equal(crusher.score, 100);
  const disaster = tableEV({ ...EV_BASE, grossBBHr: -200, rakePct: 0, cap: 0, drop: 0 });
  assert.equal(disaster.score, 0);
});

test('tableEV: VPIP/PFR are display heuristics only and never move modelled EV', () => {
  const base = tableEV({ ...EV_BASE, vpip: 22, pfr: 18 });
  const other = tableEV({ ...EV_BASE, vpip: 40, pfr: 8 });
  assert.equal(base.hourlyEV, other.hourlyEV);
  assert.equal(base.netBBHr, other.netBBHr);
  assert.equal(base.feeHr, other.feeHr);

  const style = styleHeuristic({ vpip: 40, pfr: 8 });
  assert.ok(style && typeof style.note === 'string');
  assert.equal(style.gap, 32);
});

test('tableEV: strict validation returns null instead of NaN output', () => {
  const bad = [
    { ...EV_BASE, bb: 0 },
    { ...EV_BASE, bb: -2 },
    { ...EV_BASE, bb: NaN },
    { ...EV_BASE, bb: '2' },
    { ...EV_BASE, handsPerHour: 0 },
    { ...EV_BASE, rakePct: -1 },
    { ...EV_BASE, rakePct: 101 },
    { ...EV_BASE, cap: -1 },
    { ...EV_BASE, drop: -0.01 },
    { ...EV_BASE, avgPot: 0 },
    { ...EV_BASE, potsWonPct: 101 },
    { ...EV_BASE, grossBBHr: Infinity },
    { ...EV_BASE, vpip: 101 },
    { ...EV_BASE, pfr: -1 },
    { ...EV_BASE, vpip: 10, pfr: 20 },
    { ...EV_BASE, handsPerHour: undefined },
    {},
  ];
  for (const input of bad) {
    assert.equal(tableEV(input), null, JSON.stringify(input));
  }
  assert.equal(tableEV(), null);
  assert.equal(tableEV(null), null);
});

// ---------------------------------------------------------------------------
// bankroll
// ---------------------------------------------------------------------------

const BR_BASE = {
  bb: 2,
  buyInBB: 100,
  bankrollUSD: 5000,
  hours: 4,
  netBBHr: 4,
  sdBB100: 100,
  handsPerHour: 100,
  targetPct: 5,
  kellyScale: 0.5,
};

test('bankroll: fixed-stake exponential ruin risk matches the closed form', () => {
  const out = bankroll(BR_BASE);
  const mu100 = BR_BASE.netBBHr * 100 / BR_BASE.handsPerHour; // 4 bb/100
  const buyins = BR_BASE.bankrollUSD / (BR_BASE.buyInBB * BR_BASE.bb); // 25
  const expectedRisk = Math.exp(-2 * mu100 * buyins * BR_BASE.buyInBB / BR_BASE.sdBB100 ** 2);
  assert.ok(Math.abs(out.risk - expectedRisk) < 1e-12);
  assert.equal(out.availableBuyins, buyins);
  assert.equal(out.sessionEV, mu100 * BR_BASE.hours * BR_BASE.handsPerHour / 100);
  assert.equal(out.sessionSD, BR_BASE.sdBB100 * Math.sqrt(BR_BASE.hours * BR_BASE.handsPerHour / 100));
});

test('bankroll: no edge means certain ruin and no finite requirement', () => {
  for (const netBBHr of [0, -1, -10]) {
    const out = bankroll({ ...BR_BASE, netBBHr });
    assert.equal(out.risk, 1);
    assert.equal(out.requiredBuyins, Infinity);
    assert.equal(out.kellyFraction, 0);
    assert.equal(out.kellyBuyins, Infinity);
    assert.equal(out.kellyBuyIn, 0);
    assert.ok(out.sessionEV <= 0);
  }
});

test('bankroll: zero bankroll is certain ruin; more bankroll is safer', () => {
  assert.equal(bankroll({ ...BR_BASE, bankrollUSD: 0 }).risk, 1);
  const small = bankroll({ ...BR_BASE, bankrollUSD: 1000 }).risk;
  const large = bankroll({ ...BR_BASE, bankrollUSD: 10000 }).risk;
  assert.ok(small > large && large > 0 && small < 1);
});

test('bankroll: required buy-ins are whole and meet the target risk', () => {
  const out = bankroll(BR_BASE);
  assert.ok(Number.isInteger(out.requiredBuyins));
  assert.ok(out.requiredBuyins > 0);
  const buyInUSD = BR_BASE.buyInBB * BR_BASE.bb;
  const atRequired = bankroll({ ...BR_BASE, bankrollUSD: out.requiredBuyins * buyInUSD });
  assert.ok(atRequired.risk <= BR_BASE.targetPct / 100);
  const justBelow = bankroll({
    ...BR_BASE,
    bankrollUSD: (out.requiredBuyins - 1) * buyInUSD,
  });
  assert.ok(justBelow.risk > BR_BASE.targetPct / 100);
});

test('bankroll: Kelly is a scaled diffusion approximation for proportional stakes', () => {
  const out = bankroll(BR_BASE);
  const mu100 = BR_BASE.netBBHr * 100 / BR_BASE.handsPerHour;
  const rawKelly = mu100 / BR_BASE.sdBB100 ** 2;
  assert.ok(Math.abs(out.kellyFraction - rawKelly * BR_BASE.kellyScale) < 1e-15);
  assert.ok(out.kellyFraction > 0 && out.kellyFraction < 1);
  assert.ok(Math.abs(out.kellyBuyIn - BR_BASE.bankrollUSD * out.kellyFraction) < 1e-12);
  assert.ok(Math.abs(out.kellyBuyins - 1 / out.kellyFraction) < 1e-12);
  assert.notEqual(out.kellyBuyins, out.requiredBuyins); // distinct concepts, must not be conflated

  const unscaled = bankroll({ ...BR_BASE, kellyScale: 0 });
  assert.equal(unscaled.kellyFraction, 0);
  assert.equal(unscaled.kellyBuyins, Infinity);
});

test('bankroll: strict validation returns null for unusable inputs', () => {
  const bad = [
    { ...BR_BASE, bb: 0 },
    { ...BR_BASE, buyInBB: 0 },
    { ...BR_BASE, bankrollUSD: -1 },
    { ...BR_BASE, hours: 0 },
    { ...BR_BASE, netBBHr: NaN },
    { ...BR_BASE, sdBB100: 0 },
    { ...BR_BASE, sdBB100: -100 },
    { ...BR_BASE, handsPerHour: 0 },
    { ...BR_BASE, targetPct: 0 },
    { ...BR_BASE, targetPct: 100 },
    { ...BR_BASE, targetPct: 101 },
    { ...BR_BASE, kellyScale: -0.5 },
    { ...BR_BASE, kellyScale: NaN },
    { ...BR_BASE, hours: undefined },
    {},
  ];
  for (const input of bad) {
    assert.equal(bankroll(input), null, JSON.stringify(input));
  }
  assert.equal(bankroll(), null);
  assert.equal(bankroll(null), null);
});
