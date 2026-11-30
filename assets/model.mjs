/**
 * Poker Lab — pure, deterministic 9-max preflop model + two bankroll models.
 *
 * Educational baselines only. The ranges below are hand-authored, rule-of-thumb
 * "ABC" charts written for teaching position and matchup effects. They are NOT
 * solver output, GTO charts, or claims about any particular population. See the
 * VARIANT_LIMITATIONS section at the bottom of this file for the full list of
 * assumptions.
 *
 * Everything here is pure: same inputs -> same outputs, no randomness, no I/O.
 */

export const POSITIONS = Object.freeze([
  'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB',
]);

export const RANKS = 'AKQJT98765432';

const RANK_INDEX = new Map([...RANKS].map((rank, index) => [rank, index]));
const POSITION_INDEX = new Map(POSITIONS.map((position, index) => [position, index]));
const DEPTHS = Object.freeze([100, 200]);

const isRank = (rank) => typeof rank === 'string' && RANK_INDEX.has(rank);
const isPosition = (value) => typeof value === 'string' && POSITION_INDEX.has(value);
const isDepth = (value) => DEPTHS.includes(value);

/** Finite number guard. */
const isNum = (value) => typeof value === 'number' && Number.isFinite(value);
const inRange = (value, min, max) => isNum(value) && value >= min && value <= max;

/* -------------------------------------------------------------------------- */
/* 13x13 grid                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Hand at a grid cell.
 *
 * Rows and columns both run A,K,Q,...,2. Cells above the diagonal (col > row)
 * are suited, e.g. handAt(0, 1) === 'AKs'; cells below the diagonal are the
 * matching offsuit hand, e.g. handAt(1, 0) === 'AKo'; the diagonal holds pairs.
 * Returns null for non-integer or out-of-range coordinates.
 */
export function handAt(row, col) {
  if (!Number.isInteger(row) || !Number.isInteger(col)) return null;
  if (row < 0 || row > 12 || col < 0 || col > 12) return null;
  if (row === col) return RANKS[row] + RANKS[row];
  if (col > row) return RANKS[row] + RANKS[col] + 's';
  return RANKS[col] + RANKS[row] + 'o';
}

/** Combinatorial weight of a canonical hand: pair 6, suited 4, offsuit 12. */
export function handCombos(hand) {
  if (typeof hand !== 'string' || hand.length < 2) return 0;
  if (hand.length === 2) return hand[0] === hand[1] ? 6 : 16;
  if (hand[0] === hand[1]) return 0;
  if (hand.at(-1) === 's') return 4;
  if (hand.at(-1) === 'o') return 12;
  return 0;
}

/* -------------------------------------------------------------------------- */
/* Range notation                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Canonicalise "KAs" -> "AKs". Returns null when the token is not a real hand.
 * `s`/`o` suffixes on identical ranks are rejected.
 */
function canonicalHand(first, second, suffix = '') {
  if (!isRank(first) || !isRank(second)) return null;
  if (first === second) return suffix ? null : first + second;
  let high = first;
  let low = second;
  if (RANK_INDEX.get(high) > RANK_INDEX.get(low)) [high, low] = [low, high];
  if (!suffix) return high + low + 's'; // bare "AK" is handled by the parser
  return high + low + suffix;
}

function addToken(out, token) {
  const trimmed = token.trim();
  if (!trimmed) return;

  // Pairs: "77", "77+", "TT-77"
  let m = /^([AKQJT98765432])\1\+$/.exec(trimmed);
  if (m) {
    const start = RANK_INDEX.get(m[1]);
    for (let i = start; i >= 0; i -= 1) out.add(RANKS[i] + RANKS[i]);
    return;
  }
  m = /^([AKQJT98765432])\1$/.exec(trimmed);
  if (m) {
    out.add(m[1] + m[1]);
    return;
  }
  m = /^([AKQJT98765432])\1-([AKQJT98765432])\2$/.exec(trimmed);
  if (m) {
    const from = RANK_INDEX.get(m[1]);
    const to = RANK_INDEX.get(m[2]);
    const step = from <= to ? 1 : -1;
    for (let i = from; step > 0 ? i <= to : i >= to; i += step) out.add(RANKS[i] + RANKS[i]);
    return;
  }

  // "A5s-A3s" (same high card) or "T9s-54s" (fixed gap, descending).
  m = /^([AKQJT98765432])([AKQJT98765432])([so])-([AKQJT98765432])([AKQJT98765432])([so])$/.exec(trimmed);
  if (m) {
    if (m[3] !== m[6]) throw new Error(`Range slice mixes suits: ${trimmed}`);
    const h1 = RANK_INDEX.get(m[1]);
    const k1 = RANK_INDEX.get(m[2]);
    const h2 = RANK_INDEX.get(m[4]);
    const k2 = RANK_INDEX.get(m[5]);
    if (h1 === h2) {
      const step = k1 <= k2 ? 1 : -1;
      for (let i = k1; step > 0 ? i <= k2 : i >= k2; i += step) {
        const hand = canonicalHand(RANKS[h1], RANKS[i], m[3]);
        if (!hand) throw new Error(`Bad range token: ${trimmed}`);
        out.add(hand);
      }
      return;
    }
    if (k1 - h1 !== k2 - h2) throw new Error(`Range slice changes gap: ${trimmed}`);
    const step = h1 <= h2 ? 1 : -1;
    for (let i = h1; step > 0 ? i <= h2 : i >= h2; i += step) {
      const hand = canonicalHand(RANKS[i], RANKS[i + (k1 - h1)], m[3]);
      if (!hand) throw new Error(`Bad range token: ${trimmed}`);
      out.add(hand);
    }
    return;
  }

  // "A2s+": same high card, kicker climbs toward the high card.
  m = /^([AKQJT98765432])([AKQJT98765432])([so])\+$/.exec(trimmed);
  if (m) {
    const high = RANK_INDEX.get(m[1]);
    const kicker = RANK_INDEX.get(m[2]);
    if (high === kicker) throw new Error(`Pair cannot take a suit plus: ${trimmed}`);
    for (let i = kicker; i > high; i -= 1) {
      const hand = canonicalHand(RANKS[high], RANKS[i], m[3]);
      if (!hand) throw new Error(`Bad range token: ${trimmed}`);
      out.add(hand);
    }
    return;
  }

  // "22" handled above; "AKs" / "AKo"; bare "AK" = both.
  m = /^([AKQJT98765432])([AKQJT98765432])([so])$/.exec(trimmed);
  if (m) {
    if (m[1] === m[2]) throw new Error(`Suited/offsuit pair is invalid: ${trimmed}`);
    const hand = canonicalHand(m[1], m[2], m[3]);
    out.add(hand);
    return;
  }
  m = /^([AKQJT98765432])([AKQJT98765432])$/.exec(trimmed);
  if (m) {
    if (m[1] === m[2]) throw new Error(`Pair must be written as ${m[1]}${m[1]}: ${trimmed}`);
    out.add(canonicalHand(m[1], m[2], 's'));
    out.add(canonicalHand(m[1], m[2], 'o'));
    return;
  }

  throw new Error(`Unsupported range token: ${trimmed}`);
}

const rangeCache = new Map();

/** Parse a comma-separated range string into a de-duplicated, ordered hand list. */
export function parseRange(spec) {
  if (typeof spec !== 'string') return null;
  if (rangeCache.has(spec)) return rangeCache.get(spec).slice();
  const out = new Set();
  for (const token of spec.split(',')) addToken(out, token);
  const hands = [...out];
  rangeCache.set(spec, hands);
  return hands.slice();
}

function buildRange(spec, labels = {}) {
  const hands = parseRange(spec);
  return {
    hands,
    combos: hands.reduce((total, hand) => total + handCombos(hand), 0),
    labels: { ...labels },
  };
}

/* -------------------------------------------------------------------------- */
/* Educational range data                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Unopened open ranges. Wider toward the button; SB opens wide because it is a
 * steal spot, BB never opens unopened (it can only defend or 3-bet a SB open).
 * Deeper stacks (200bb) trade offsuit broadways for suited/connected hands.
 */
const OPEN = {
  100: {
    UTG: '22+, A9s+, KTs+, QTs+, JTs, T9s, 98s, AJo+, KQo',
    'UTG+1': '22+, A8s+, KTs+, QTs+, JTs, T9s, 98s, 87s, ATo+, KJo+, KQo',
    MP: '22+, A7s+, K9s+, Q9s+, J9s+, T8s+, 97s+, 87s, 76s, ATo+, KJo+, QJo',
    LJ: '22+, A5s+, K8s+, Q9s+, J9s+, T8s+, 97s+, 86s+, 76s, 65s, A9o+, KTo+, QTo+, JTo',
    HJ: '22+, A2s+, K7s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 75s+, 65s, 54s, A9o+, KTo+, QTo+, JTo',
    CO: '22+, A2s+, K5s+, Q7s+, J7s+, T7s+, 96s+, 85s+, 75s+, 64s+, 54s, A7o+, K9o+, Q9o+, J9o+, T9o',
    BTN: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 95s+, 84s+, 74s+, 63s+, 53s+, 43s, A2o+, K7o+, Q8o+, J8o+, T8o+, 98o, 87o',
    SB: '22+, A2s+, K5s+, Q6s+, J8s+, T8s+, 97s+, 86s+, 75s+, 65s, 54s, A2o+, K8o+, Q9o+, J9o+, T9o, 98o',
  },
  200: {
    UTG: '22+, A9s+, KTs+, QTs+, JTs, T9s, 98s, 87s, AQo+',
    'UTG+1': '22+, A8s+, KTs+, QTs+, JTs, T9s, 98s, 87s, 76s, AJo+, KQo',
    MP: '22+, A7s+, K9s+, Q9s+, J9s+, T8s+, 97s+, 86s+, 76s, 65s, AJo+, KQo, QJo',
    LJ: '22+, A5s+, K7s+, Q8s+, J8s+, T7s+, 96s+, 86s+, 75s+, 65s, 54s, ATo+, KJo+, QJo',
    HJ: '22+, A2s+, K6s+, Q7s+, J7s+, T7s+, 96s+, 85s+, 75s+, 64s+, 54s, 43s, A9o+, KTo+, QTo+',
    CO: '22+, A2s+, K4s+, Q6s+, J6s+, T6s+, 95s+, 85s+, 74s+, 64s+, 53s+, 43s, A8o+, K9o+, Q9o+, J9o+, T9o',
    BTN: '22+, A2s+, K2s+, Q2s+, J4s+, T5s+, 94s+, 84s+, 73s+, 63s+, 52s+, 43s, A2o+, K6o+, Q7o+, J8o+, T8o+, 98o, 87o',
    SB: '22+, A2s+, K3s+, Q4s+, J6s+, T6s+, 95s+, 84s+, 74s+, 63s+, 53s+, 43s, A2o+, K8o+, Q9o+, J9o+, T9o, 98o',
  },
};

function openerClass(position) {
  if (position === 'UTG' || position === 'UTG+1') return 'early';
  if (position === 'MP' || position === 'LJ') return 'middle';
  if (position === 'HJ' || position === 'CO' || position === 'BTN') return 'late';
  return 'blind'; // SB only; BB can never be an unopened opener
}

const THREE_BET = {
  early: {
    ip: 'QQ+, AKs, AKo, AQs, A5s-A3s, KQs',
    oop: 'QQ+, AKs, AKo, AQs',
  },
  middle: {
    ip: 'JJ+, AQs+, AKo, A5s-A4s, KQs, KJs',
    oop: 'TT+, AQs+, AKo, A5s-A4s',
  },
  late: {
    ip: '99+, AJs+, AQo+, KQs, KJs, QJs, A5s-A3s, 76s, 65s',
    oop: '77+, ATs+, AJo+, KQs, KQo, A5s-A2s, QJs, JTs',
  },
  blind: {
    // BB 3-betting a SB steal; wide because both players are out of line.
    ip: '77+, A9s+, ATo+, KTs+, KQo, QTs+, JTs, A5s-A2s, 76s',
    oop: '77+, A9s+, ATo+, KTs+, KQo, QTs+, JTs, A5s-A2s, 76s',
  },
};

// At 200bb marginal 3-bet bluffs are trimmed: the risk/reward of a light
// 3-bet worsens and the extra depth rewards calling in position instead.
const THREE_BET_TRIM_200 = new Set([
  'A5s', 'A4s', 'A3s', 'A2s', '76s', '65s', 'KJs', 'QJs', 'KTs', 'QTs',
]);

const BB_DEFEND = {
  early: '22+, A9s+, KTs+, QTs+, JTs, T9s, 98s, AQo+, KQo',
  middle: '22+, A7s+, K9s+, Q9s+, J9s+, T8s+, 97s+, 87s, 76s, ATo+, KJo+, QJo',
  late: '22+, A2s+, K7s+, Q7s+, J7s+, T7s+, 96s+, 85s+, 75s+, 64s+, 54s, A8o+, K9o+, Q9o+, J9o+, T9o',
  blind: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 95s+, 85s+, 74s+, 64s+, 53s+, A2o+, K7o+, Q8o+, J8o+, T8o+, 98o, 87o',
};

const SB_FLAT = {
  early: '22-77, AQs, AJs, ATs, KQs, KJs, QJs, JTs, T9s, AQo',
  middle: '22-88, AQs, AJs, ATs, KQs, KJs, QJs, JTs, T9s, AQo',
  late: '22-88, AQs, AJs, ATs, A9s, KQs, KJs, KTs, QJs, QTs, JTs, T9s, 98s, 87s, AQo, AJo, KQo',
};

const IP_FLAT = {
  early: '22+, A9s+, KTs+, QTs+, JTs, T9s, 98s, AQo+, KQo',
  middle: '22+, A7s+, K9s+, Q9s+, J9s+, T8s+, 97s+, 87s, 76s, ATo+, KJo+, QJo',
  late: '22+, A2s+, K7s+, Q7s+, J7s+, T7s+, 96s+, 85s+, 75s+, 64s+, 54s, A8o+, K9o+, Q9o+, J9o+, T9o',
};

// Hands that beat the call action: they 4-bet instead of flatting a 3-bet.
const FOUR_BET = ['AA', 'KK', 'QQ', 'AKs', 'AKo'];
const FOUR_BET_LABELS = Object.freeze(
  Object.fromEntries(FOUR_BET.map((hand) => [hand, '4bet'])),
);

const RESPONSE_TO_3BET = {
  early: 'TT-77, AQs, AJs, ATs, KQs, KJs, QJs, JTs, T9s, 98s, AQo, AJo, KQo',
  middle: 'JJ-77, AQs, AJs, ATs, KQs, KJs, QJs, JTs, T9s, 98s, 87s, AQo, AJo, KQo, QJo',
  late: 'TT-66, AQs, AJs, ATs, A9s, KQs, KJs, KTs, QJs, QTs, JTs, T9s, 98s, 87s, 76s, AQo, AJo, ATo, KQo, KJo, QJo',
  sb: 'TT-66, AJs+, ATs, KQs, KJs, KTs, QJs, QTs, JTs, T9s, 98s, AQo, AJo, KQo',
};

// Additional position/depth rules used only in the simplified call chart.
// A field 3-bettor has position on the opener; the blinds (except BB vs SB)
// give the opener position. The deep baseline substitutes some suited hands
// and pairs for offsuit hands; it is not an unconstrained set-mining rule.
const OOP_CALL_CORE = new Set(parseRange('JJ-99, AQs, AJs, KQs, QJs, JTs, T9s, AQo'));
const DEEP_CALL_IP = parseRange('77-55, T9s-76s');
const DEEP_CALL_OOP = parseRange('88, 98s');

function responseKey(position) {
  if (position === 'SB') return 'sb';
  if (position === 'BTN' || position === 'CO' || position === 'HJ') return 'late';
  if (position === 'MP' || position === 'LJ') return 'middle';
  return 'early';
}

/**
 * Preflop range for a spot.
 *
 * @param {{action:'open'|'three'|'call', position:string,
 *          opponent?:string, depth:100|200}} spot
 * @returns {{hands:string[], combos:number, labels:Object<string,string>}|null}
 *   null for impossible spots (BB opening unopened, an opener with nobody
 *   before the hero, unknown positions/actions/depths, duplicate seats).
 *
 * Semantics of `opponent`:
 *  - action 'three': the opener, who must act BEFORE the hero. 3-betting a BB
 *    "open" is impossible because BB never opens unopened.
 *  - action 'call' with the opponent acting AFTER the hero: the hero opened,
 *    the opponent 3-bet, and this is the hero's response (calling range, with
 *    AA/KK/QQ/AK labelled '4bet' because those hands 4-bet instead).
 *  - action 'call' with the opponent acting BEFORE the hero: a cold-call /
 *    blind-defend spot against that opener.
 */
export function rangeFor(spot) {
  if (!spot || typeof spot !== 'object') return null;
  const { action, position, opponent, depth } = spot;
  if (action !== 'open' && action !== 'three' && action !== 'call') return null;
  if (!isPosition(position) || !isDepth(depth)) return null;

  if (action === 'open') {
    if (position === 'BB') return null; // no BB unopened open
    return buildRange(OPEN[depth][position]);
  }

  if (!isPosition(opponent) || opponent === position) return null;
  const heroIndex = POSITION_INDEX.get(position);
  const openerIndex = POSITION_INDEX.get(opponent);

  if (action === 'three') {
    if (openerIndex >= heroIndex) return null; // opener must act before hero
    if (opponent === 'BB') return null; // BB cannot have opened
    const cls = openerClass(opponent);
    // Acting last preflop is not the same as being in position postflop.
    const inPosition = opponent === 'SB' || (position !== 'SB' && position !== 'BB');
    let hands = parseRange(THREE_BET[cls][inPosition ? 'ip' : 'oop']);
    if (depth === 200) {
      hands = hands.filter((hand) => !THREE_BET_TRIM_200.has(hand));
    }
    return {
      hands,
      combos: hands.reduce((total, hand) => total + handCombos(hand), 0),
      labels: {},
    };
  }

  // action === 'call'
  if (openerIndex > heroIndex) {
    // Hero opened; this opponent 3-bet; hero is responding.
    const hasPosition = position !== 'SB' && (opponent === 'SB' || opponent === 'BB');
    const opened = new Set(parseRange(OPEN[depth][position]));
    const base = parseRange(RESPONSE_TO_3BET[responseKey(position)]);
    const candidates = hasPosition || position === 'SB' ? base : base.filter(hand => OOP_CALL_CORE.has(hand));
    if (depth === 200) candidates.push(...(hasPosition ? DEEP_CALL_IP : DEEP_CALL_OOP));
    const hands = [...new Set(candidates)].filter(hand => opened.has(hand) && !(hand in FOUR_BET_LABELS));
    return { hands, combos: hands.reduce((n, hand) => n + handCombos(hand), 0), labels: { ...FOUR_BET_LABELS } };
  }

  // Opponent opened before the hero: cold call / blind defend.
  const cls = openerClass(opponent);
  if (position === 'BB') return buildRange(BB_DEFEND[cls]);
  if (position === 'SB') {
    if (opponent === 'BB') return null; // unreachable: BB cannot open
    return buildRange(SB_FLAT[cls]);
  }
  return buildRange(IP_FLAT[cls]);
}

/* -------------------------------------------------------------------------- */
/* tableEV                                                                     */
/* -------------------------------------------------------------------------- */

/** Clamp a number into [0, 100]. */
function clampScore(value) {
  return Math.max(0, Math.min(100, value));
}

/**
 * Approximate hourly table EV from a win rate plus a simple rake model.
 *
 * Charge per won pot:
 *   perWon = min(rakePct/100 * avgPot, cap) + drop
 *   feeHr  = perWon * (potsWonPct/100) * handsPerHour
 * `cap` and `drop` are in the same currency as `avgPot`/`bb`; cap=0 is a real
 * "no rake" cap, not a missing value. `potsWonPct` is the percentage of ALL
 * hands dealt that the hero wins (not a share of contested pots), so:
 *   netBBHr = grossBBHr - feeHr / bb
 *   hourlyEV = netBBHr * bb
 *   breakEvenBB100 = (feeHr / bb) * 100 / handsPerHour
 *   netBB100 = netBBHr * 100 / handsPerHour
 *   score = clamp(round(50 + 1.5 * netBB100), 0, 100)
 *   play = hourlyEV > 0 ? 'Play' : 'Do not play'
 *
 * The score is a presentation heuristic only; `play` is decided strictly by
 * positive EV, never by the score. VPIP/PFR are validated but deliberately do
 * not enter the EV math — see styleHeuristic() for the separate read.
 *
 * Percent inputs are 0..100 (10 means ten percent), not fractions.
 *
 * @returns {{hourlyEV:number, breakEvenBB100:number, feeHr:number,
 *            netBBHr:number, score:number, play:string}|null}
 */
export function tableEV(input) {
  if (!input || typeof input !== 'object') return null;
  const {
    bb, handsPerHour, rakePct, cap, drop, avgPot, potsWonPct,
    grossBBHr, vpip, pfr,
  } = input;

  if (!isNum(bb) || bb <= 0) return null;
  if (!isNum(handsPerHour) || handsPerHour <= 0) return null;
  if (!isNum(rakePct) || !inRange(rakePct, 0, 100)) return null;
  if (!isNum(cap) || cap < 0) return null;
  if (!isNum(drop) || drop < 0) return null;
  if (!isNum(avgPot) || avgPot <= 0) return null;
  if (!isNum(potsWonPct) || !inRange(potsWonPct, 0, 100)) return null;
  if (!isNum(grossBBHr)) return null;
  if (!isNum(vpip) || !inRange(vpip, 0, 100)) return null;
  if (!isNum(pfr) || !inRange(pfr, 0, 100)) return null;
  if (pfr > vpip) return null;

  const perWonPot = Math.min((rakePct / 100) * avgPot, cap) + drop;
  const feeHr = perWonPot * (potsWonPct / 100) * handsPerHour;
  const netBBHr = grossBBHr - feeHr / bb;
  const hourlyEV = netBBHr * bb;
  const breakEvenBB100 = (feeHr / bb) * (100 / handsPerHour);
  const netBB100 = netBBHr * (100 / handsPerHour);
  const score = clampScore(Math.round(50 + 1.5 * netBB100));

  return {
    hourlyEV,
    breakEvenBB100,
    feeHr,
    netBBHr,
    score,
    play: hourlyEV > 0 ? 'Play' : 'Do not play',
  };
}

/**
 * Display-only VPIP/PFR read. This is a style heuristic, not a model of edge:
 * it never feeds tableEV. Gap = vpip - pfr (percentage points).
 */
export function styleHeuristic(input) {
  if (!input || typeof input !== 'object') return null;
  const { vpip, pfr } = input;
  if (!isNum(vpip) || !inRange(vpip, 0, 100)) return null;
  if (!isNum(pfr) || !inRange(pfr, 0, 100)) return null;
  if (pfr > vpip) return null;

  const gap = vpip - pfr;
  let label;
  if (vpip <= 18 && gap <= 5) label = 'Tight and aggressive';
  else if (gap <= 5) label = 'Aggressive';
  else if (gap <= 12) label = 'Passive lean';
  else label = 'Very loose / passive';

  return {
    vpip,
    pfr,
    gap,
    label,
    note: 'Style read only: VPIP/PFR are not used in the EV or bankroll math.',
  };
}

/* -------------------------------------------------------------------------- */
/* bankroll                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Two deliberately distinct bankroll models.
 *
 * 1) Fixed-stake ultimate ruin (Brownian motion with drift, continuous
 *    approximation to a random walk). With per-100-hand win rate mu (bb/100),
 *    per-100-hand SD sigma (bb), and bankroll B expressed in buy-ins:
 *      risk = exp(-2 * mu * B * buyInBB / sigma^2)
 *    which is the standard exponential ruin result for a fixed bet size.
 *    Solving risk = target/100 for B and rounding UP to whole buy-ins gives
 *    requiredBuyins. No edge (mu <= 0) means risk 1 and requiredBuyins Infinity.
 *
 * 2) Kelly for PROPORTIONAL stakes only (diffusion approximation):
 *      f_raw = mu / sigma^2          (fraction of bankroll at risk)
 *      kellyFraction = clamp(kellyScale * f_raw, 0, 1)
 *      kellyBuyIn = bankrollUSD * kellyFraction
 *      kellyBuyins = 1 / kellyFraction
 *    This assumes the stake is resized continuously in proportion to the
 *    bankroll. It is NOT the fixed-stake ruin answer and the two numbers are
 *    not interchangeable.
 *
 * sessionEV / sessionSD are in big blinds over `hours`:
 *   mu100 = netBBHr * 100 / handsPerHour
 *   sessionEV = mu100 * hours * handsPerHour / 100
 *   sessionSD = sdBB100 * sqrt(hours * handsPerHour / 100)
 *
 * `risk` and `kellyFraction` are decimals (0.05 = 5%), `targetPct` is 0..100.
 * Invalid/unusable inputs return null; Infinity is returned where a finite
 * requirement does not exist (no edge, zero Kelly fraction).
 *
 * @returns {{risk:number, requiredBuyins:number, sessionEV:number,
 *            sessionSD:number, kellyFraction:number, kellyBuyIn:number,
 *            kellyBuyins:number, availableBuyins:number}|null}
 */
export function bankroll(input) {
  if (!input || typeof input !== 'object') return null;
  const {
    bb, buyInBB, bankrollUSD, hours, netBBHr, sdBB100,
    handsPerHour, targetPct, kellyScale,
  } = input;

  if (!isNum(bb) || bb <= 0) return null;
  if (!isNum(buyInBB) || buyInBB <= 0) return null;
  if (!isNum(bankrollUSD) || bankrollUSD < 0) return null;
  if (!isNum(hours) || hours <= 0) return null;
  if (!isNum(netBBHr)) return null;
  if (!isNum(sdBB100) || sdBB100 <= 0) return null;
  if (!isNum(handsPerHour) || handsPerHour <= 0) return null;
  if (!isNum(targetPct) || targetPct <= 0 || targetPct >= 100) return null;
  if (!isNum(kellyScale) || !inRange(kellyScale, 0, 1)) return null;

  const mu100 = netBBHr * (100 / handsPerHour); // bb/100
  const variance = sdBB100 ** 2;
  const buyInUSD = buyInBB * bb;
  const availableBuyins = bankrollUSD / buyInUSD;
  const bankrollBB = bankrollUSD / bb;
  const target = targetPct / 100;

  let risk;
  let requiredBuyins;
  if (mu100 <= 0) {
    risk = 1;
    requiredBuyins = Infinity;
  } else {
    risk = Math.exp((-2 * mu100 * bankrollBB) / variance);
    const exact = (Math.log(1 / target) * variance) / (2 * mu100 * buyInBB);
    requiredBuyins = Math.ceil(exact);
  }

  const rawKelly = mu100 / variance;
  const kellyFraction = Math.max(0, Math.min(1, kellyScale * rawKelly));
  const kellyBuyIn = bankrollUSD * kellyFraction;
  const kellyBuyins = kellyFraction > 0 ? 1 / kellyFraction : Infinity;

  const periods = (hours * handsPerHour) / 100;
  const sessionEV = mu100 * periods;
  const sessionSD = sdBB100 * Math.sqrt(periods);

  return {
    risk,
    requiredBuyins,
    sessionEV,
    sessionSD,
    kellyFraction,
    kellyBuyIn,
    kellyBuyins,
    availableBuyins,
  };
}

/* -------------------------------------------------------------------------- */
/* Variant limitations                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Exposed so the UI can state the model's boundaries honestly.
 */
export const VARIANT_LIMITATIONS = Object.freeze([
  '9-max no-limit hold’em preflop only; no postflop, board texture, or multiway equity is modelled.',
  'Ranges are hand-authored educational ABC baselines, not solver output, GTO charts, or population data.',
  'Assumes a full table with no ante and a single raise size per spot; no straddles, no rake-free rake, no time rake.',
  'The 100bb and 200bb charts are the only stack depths; other depths return null rather than interpolate.',
  '3-bet charts are keyed by opener class (early/middle/late/SB) and whether the hero is in position postflop; they are coarse on purpose.',
  'AA/KK/QQ/AK are assumed to 4-bet instead of flatting a 3-bet; the call range labels them "4bet" rather than pretending they fold.',
  'Blind vs blind is covered as SB open, BB defend, BB 3-bet, and SB response to a BB 3-bet; BB never opens unopened.',
  'tableEV treats pots won as a fixed percentage of all dealt hands and charges a linear rake capped at `cap` plus a flat `drop`; timing tells, jackpots, and uncalled bets are ignored.',
  'VPIP/PFR are display-only heuristics and never enter the modelled EV.',
  'The table score is a 0-100 presentation scale (50 + 1.5 * net bb/100, rounded and clamped); it is not used to decide Play.',
  'Bankroll ruin uses a fixed-stake Brownian exponential approximation with a known win rate and SD; real results are not independent and stakes change.',
  'Kelly is a diffusion approximation valid only when stakes resize proportionally to the bankroll; it is not the fixed-stake ruin number.',
  'No stop-loss, session length cap, table selection, or life expenses are modelled; bankrollUSD is the entire dedicated poker roll.',
]);
