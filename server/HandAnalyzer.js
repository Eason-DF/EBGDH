/**
 * HandAnalyzer — the core trick-type detection and comparison engine.
 *
 * Supports 13 trick types defined in config.TRICK_TYPES.
 * All validation is authoritative (server-side) for anti-cheat.
 */

const { Card, RANK_VALUES } = require('./Card');
const { TRICK_TYPES, MIN_STRAIGHT_LENGTH, MIN_CONSECUTIVE_PAIRS, MIN_AIRPLANE_TRIPLETS } = require('./config');

// Ranks that can appear in straights (3–A only, excluding 2 and jokers)
const STRAIGHT_RANKS = ['3','4','5','6','7','8','9','10','J','Q','K','A'];
const STRAIGHT_VALUES = STRAIGHT_RANKS.map(r => RANK_VALUES[r]); // 3–14

// ── Internal helpers ────────────────────────────────────────────

/** Count cards by rank value. Returns Map<value, count>. */
function countByValue(cards) {
  const map = new Map();
  for (const c of cards) {
    map.set(c.value, (map.get(c.value) || 0) + 1);
  }
  return map;
}

/** Group card keys by rank value. Returns Map<value, string[]>. */
function groupByValue(cardKeys) {
  const map = new Map();
  for (const k of cardKeys) {
    const c = Card.from(k);
    if (!map.has(c.value)) map.set(c.value, []);
    map.get(c.value).push(k);
  }
  return map;
}

/** Check if an array of numbers forms a consecutive sequence */
function isConsecutive(vals) {
  if (vals.length < 2) return vals.length === 1;
  const sorted = [...vals].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] !== sorted[i - 1] + 1) return false;
  }
  return true;
}

/** Check that all values in the array are valid straight ranks (3–14) */
function allStraightRanks(vals) {
  return vals.every(v => STRAIGHT_VALUES.includes(v));
}

/** Extract the kicker cards (those NOT part of the core pattern) */
function getKickers(cardKeys, coreKeys) {
  const coreSet = new Set(coreKeys);
  return cardKeys.filter(k => !coreSet.has(k));
}

// ── Type Detection ──────────────────────────────────────────────

/**
 * Identify the trick type and key properties from a set of card keys.
 * Returns null if the cards do not form any valid trick.
 *
 * @param {string[]} cardKeys
 * @returns {{ type: string, keyRank: number, length: number, displayName: string } | null}
 */
function identifyTrickType(cardKeys) {
  if (!cardKeys || cardKeys.length === 0) return null;

  const cards = Card.fromList(cardKeys);
  const len = cards.length;
  const valCount = countByValue(cards);
  const values = [...valCount.keys()];
  const counts = [...valCount.values()];

  // ── ROCKET (2 cards: both jokers) ──
  if (len === 2 && cards.every(c => c.isJoker)) {
    return { type: TRICK_TYPES.ROCKET, keyRank: 99, length: 2, displayName: '火箭' };
  }

  // ── SINGLE (1 card) ──
  if (len === 1) {
    return { type: TRICK_TYPES.SINGLE, keyRank: cards[0].value, length: 1, displayName: '单张' };
  }

  // ── PAIR (2 same rank) ──
  if (len === 2 && counts.length === 1 && counts[0] === 2) {
    return { type: TRICK_TYPES.PAIR, keyRank: values[0], length: 2, displayName: '对子' };
  }

  // ── TRIPLE (3 same rank) ──
  if (len === 3 && counts.length === 1 && counts[0] === 3) {
    return { type: TRICK_TYPES.TRIPLE, keyRank: values[0], length: 3, displayName: '三条' };
  }

  // ── BOMB (4 same rank) ──
  if (len === 4 && counts.length === 1 && counts[0] === 4) {
    return { type: TRICK_TYPES.BOMB, keyRank: values[0], length: 4, displayName: '炸弹' };
  }

  // ── TRIPLE_ONE (4 cards: triple + 1 kicker) ──
  if (len === 4 && counts.includes(3) && counts.includes(1)) {
    const tripleVal = values[counts.indexOf(3)];
    return { type: TRICK_TYPES.TRIPLE_ONE, keyRank: tripleVal, length: 4, displayName: '三带一' };
  }

  // ── TRIPLE_TWO (5 cards: triple + pair) ──
  if (len === 5 && counts.includes(3) && counts.includes(2)) {
    const tripleVal = values[counts.indexOf(3)];
    return { type: TRICK_TYPES.TRIPLE_TWO, keyRank: tripleVal, length: 5, displayName: '三带二' };
  }

  // ── QUAD_TWO_SINGLES (6 cards: 4 + 2 singles) ──
  if (len === 6 && counts.includes(4)) {
    const nonQuad = counts.filter(c => c !== 4);
    if (nonQuad.length === 2 && nonQuad.every(c => c === 1)) {
      const quadVal = values[counts.indexOf(4)];
      return { type: TRICK_TYPES.QUAD_TWO_SINGLES, keyRank: quadVal, length: 6, displayName: '四带二单' };
    }
  }

  // ── QUAD_TWO_PAIRS (8 cards: 4 + 2 pairs) ──
  if (len === 8 && counts.includes(4)) {
    const nonQuad = counts.filter(c => c !== 4);
    if (nonQuad.length === 2 && nonQuad.every(c => c === 2)) {
      const quadVal = values[counts.indexOf(4)];
      return { type: TRICK_TYPES.QUAD_TWO_PAIRS, keyRank: quadVal, length: 8, displayName: '四带二对' };
    }
  }

  // ── Multi-card patterns: STRAIGHT, CONSECUTIVE_PAIRS, AIRPLANE variants ──

  // Try STRAIGHT: all singles, all consecutive, all straight-valid ranks, length >= 5
  if (counts.every(c => c === 1) && allStraightRanks(values)) {
    const sorted = [...values].sort((a, b) => a - b);
    if (isConsecutive(sorted) && sorted.length >= MIN_STRAIGHT_LENGTH) {
      return {
        type: TRICK_TYPES.STRAIGHT,
        keyRank: sorted[sorted.length - 1],
        length: len,
        displayName: '顺子',
      };
    }
  }

  // Try CONSECUTIVE_PAIRS: all pairs, all consecutive, straight-valid, >= 3 pairs
  if (counts.every(c => c === 2) && allStraightRanks(values)) {
    const sorted = [...values].sort((a, b) => a - b);
    if (isConsecutive(sorted) && sorted.length >= MIN_CONSECUTIVE_PAIRS) {
      return {
        type: TRICK_TYPES.CONSECUTIVE_PAIRS,
        keyRank: sorted[sorted.length - 1],
        length: len,
        displayName: '连对',
      };
    }
  }

  // Try AIRPLANE variants: find consecutive triples
  const tripleVals = values.filter((v, i) => counts[i] >= 3).sort((a, b) => a - b);
  if (tripleVals.length >= MIN_AIRPLANE_TRIPLETS && allStraightRanks(tripleVals)) {
    // Find the longest consecutive run of triples
    const run = findLongestConsecutiveRun(tripleVals);

    if (run.length >= MIN_AIRPLANE_TRIPLETS) {
      // Count total cards in the core triples
      const coreCardCount = run.length * 3;
      const kickerCount = len - coreCardCount;

      // AIRPLANE (no kickers): all cards are in the triples
      if (kickerCount === 0) {
        return {
          type: TRICK_TYPES.AIRPLANE,
          keyRank: run[run.length - 1],
          length: len,
          displayName: '飞机',
        };
      }

      // AIRPLANE_ONE: 1 kicker per triple, all kickers are singles
      if (kickerCount === run.length) {
        // Validate kickers: all must be singles, not overlapping with triple ranks
        const tripleValSet = new Set(run);
        const kickerVals = values.filter(v => !tripleValSet.has(v));
        const allKickerCounts = kickerVals.map(v => valCount.get(v));
        // each kicker is a single
        if (kickerVals.length === run.length && allKickerCounts.every(c => c === 1)) {
          return {
            type: TRICK_TYPES.AIRPLANE_ONE,
            keyRank: run[run.length - 1],
            length: len,
            displayName: '飞机带单',
          };
        }
        // Alternative: kickers could come from remaining cards of triple ranks
        // e.g. 333 444 with kickers 3 and 4 (using the extra cards from the triples as kickers... wait no)
        // Actually in 斗地主, one kicker per triple means we need exactly run.length additional singles
        // These singles must be DIFFERENT from each other and from the triple ranks
        // Let me check: if we have 333 444 and kickers 5 6, that's valid
        // If we have 333 444 and kickers 3 4 (extra singles from the triples themselves), that's also valid
        // Hmm, but the tripleVals have count >= 3, they could have count 4 and the extra is a kicker

        // Let me just check: the remaining cards after removing 3 from each triple rank form valid singles
        const tripleMap = new Map();
        for (const v of run) tripleMap.set(v, 3); // Take 3 from each triple

        const remaining = new Map();
        for (const [v, c] of valCount) {
          const taken = tripleMap.get(v) || 0;
          if (c > taken) remaining.set(v, c - taken);
        }

        const remainingKeys = [...remaining.keys()];
        if (remainingKeys.length === run.length && remainingKeys.every(k => remaining.get(k) === 1)) {
          return {
            type: TRICK_TYPES.AIRPLANE_ONE,
            keyRank: run[run.length - 1],
            length: len,
            displayName: '飞机带单',
          };
        }
      }

      // AIRPLANE_TWO: 1 pair per triple
      if (kickerCount === run.length * 2) {
        const tripleMap = new Map();
        for (const v of run) tripleMap.set(v, 3);

        const remaining = new Map();
        for (const [v, c] of valCount) {
          const taken = tripleMap.get(v) || 0;
          if (c > taken) remaining.set(v, c - taken);
        }

        const remainingEntries = [...remaining.entries()];
        if (remainingEntries.length === run.length && remainingEntries.every(([, c]) => c === 2)) {
          return {
            type: TRICK_TYPES.AIRPLANE_TWO,
            keyRank: run[run.length - 1],
            length: len,
            displayName: '飞机带双',
          };
        }
      }
    }
  }

  return null; // Not a valid trick
}

/** Find the longest consecutive run in a sorted array */
function findLongestConsecutiveRun(sortedArr) {
  if (sortedArr.length === 0) return [];
  let best = [sortedArr[0]];
  let current = [sortedArr[0]];

  for (let i = 1; i < sortedArr.length; i++) {
    if (sortedArr[i] === sortedArr[i - 1] + 1) {
      current.push(sortedArr[i]);
    } else {
      if (current.length > best.length) best = current;
      current = [sortedArr[i]];
    }
  }
  if (current.length > best.length) best = current;
  return best;
}

// ── Comparison Logic ────────────────────────────────────────────

/**
 * Check if `myCards` can beat `lastPlay`.
 *
 * @param {string[]} myCardKeys - The cards the player wants to play
 * @param {{ cards: string[], type: string, keyRank: number, length: number } | null} lastPlay - The last trick on the table (null if player is leading)
 * @returns {{ valid: boolean, error?: string, trickInfo?: object }}
 */
function canBeat(myCardKeys, lastPlay) {
  const myInfo = identifyTrickType(myCardKeys);

  if (!myInfo) {
    return { valid: false, error: '无效的牌型' };
  }

  // If leading (no last play), any valid trick is allowed
  if (!lastPlay) {
    return { valid: true, trickInfo: myInfo };
  }

  // If last play is ROCKET, nothing beats it
  if (lastPlay.type === TRICK_TYPES.ROCKET) {
    return { valid: false, error: '火箭最大，无法压制' };
  }

  // My ROCKET beats everything
  if (myInfo.type === TRICK_TYPES.ROCKET) {
    return { valid: true, trickInfo: myInfo };
  }

  // My BOMB beats anything that's not a bomb or rocket
  if (myInfo.type === TRICK_TYPES.BOMB) {
    if (lastPlay.type === TRICK_TYPES.BOMB) {
      // Bomb vs Bomb: higher rank wins
      if (myInfo.keyRank > lastPlay.keyRank) {
        return { valid: true, trickInfo: myInfo };
      }
      return { valid: false, error: '炸弹不够大' };
    }
    // Bomb beats any non-bomb, non-rocket
    if (lastPlay.type !== TRICK_TYPES.ROCKET) {
      return { valid: true, trickInfo: myInfo };
    }
  }

  // For normal tricks: must be same type AND same length
  if (myInfo.type !== lastPlay.type) {
    return { valid: false, error: `需要出${lastPlay.displayName || lastPlay.type}类型` };
  }

  if (myInfo.length !== lastPlay.length) {
    return { valid: false, error: `需要出${lastPlay.length}张牌` };
  }

  // For straights and consecutive pairs: same length, higher key rank
  if (myInfo.type === TRICK_TYPES.STRAIGHT || myInfo.type === TRICK_TYPES.CONSECUTIVE_PAIRS) {
    if (myInfo.keyRank > lastPlay.keyRank) {
      return { valid: true, trickInfo: myInfo };
    }
    return { valid: false, error: '点数不够大' };
  }

  // For airplane variants: same number of core triplets + same kicker type + higher key rank
  if ([TRICK_TYPES.AIRPLANE, TRICK_TYPES.AIRPLANE_ONE, TRICK_TYPES.AIRPLANE_TWO].includes(myInfo.type)) {
    if (myInfo.keyRank > lastPlay.keyRank) {
      return { valid: true, trickInfo: myInfo };
    }
    return { valid: false, error: '飞机不够大' };
  }

  // Default: higher key rank beats same type
  if (myInfo.keyRank > lastPlay.keyRank) {
    return { valid: true, trickInfo: myInfo };
  }

  return { valid: false, error: '出的牌不够大' };
}

// ── Utility ──────────────────────────────────────────────────────

/**
 * Auto-suggest playable cards from hand that beat the last play.
 * Returns a list of suggestions (each suggestion is an array of card keys).
 */
function suggestPlays(handKeys, lastPlay) {
  const suggestions = [];
  const hand = Card.fromList(handKeys);
  const valCount = countByValue(hand);
  const valGroups = groupByValue(handKeys);

  if (!lastPlay) {
    // Leading: suggest singles, pairs, triples, etc.
    // Just suggest all singles as a starting point
    for (const [val, keys] of valGroups) {
      if (keys.length >= 1) suggestions.push([keys[0]]);
    }
    return suggestions.slice(0, 8);
  }

  // Try to find plays of the same type
  const targetType = lastPlay.type;
  const targetLen = lastPlay.length;
  const targetKeyRank = lastPlay.keyRank;

  if (targetType === TRICK_TYPES.ROCKET) return []; // Can't beat rocket

  // Rocket beats everything
  const jokers = hand.filter(c => c.isJoker);
  if (jokers.length === 2) {
    suggestions.push(jokers.map(c => c.key));
  }

  // Bomb beats non-bomb
  if (targetType !== TRICK_TYPES.BOMB && targetType !== TRICK_TYPES.ROCKET) {
    for (const [val, keys] of valGroups) {
      if (keys.length >= 4) {
        suggestions.push(keys.slice(0, 4));
      }
    }
  }

  // Same type suggestions
  if (targetType === TRICK_TYPES.SINGLE) {
    for (const [val, keys] of valGroups) {
      if (val > targetKeyRank && keys.length >= 1) {
        suggestions.push([keys[0]]);
      }
    }
  } else if (targetType === TRICK_TYPES.PAIR) {
    for (const [val, keys] of valGroups) {
      if (val > targetKeyRank && keys.length >= 2) {
        suggestions.push(keys.slice(0, 2));
      }
    }
  } else if (targetType === TRICK_TYPES.TRIPLE) {
    for (const [val, keys] of valGroups) {
      if (val > targetKeyRank && keys.length >= 3) {
        suggestions.push(keys.slice(0, 3));
      }
    }
  } else if (targetType === TRICK_TYPES.BOMB) {
    for (const [val, keys] of valGroups) {
      if (val > targetKeyRank && keys.length >= 4) {
        suggestions.push(keys.slice(0, 4));
      }
    }
  }

  return suggestions.slice(0, 8);
}

module.exports = { identifyTrickType, canBeat, suggestPlays };
