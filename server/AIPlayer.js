/**
 * AIPlayer — AI decision engine for bot players.
 *
 * Handles bidding and playing decisions based on hand strength analysis.
 * Uses existing HandAnalyzer.suggestPlays() for following plays.
 */

const { Card } = require('./Card');
const { identifyTrickType, suggestPlays } = require('./HandAnalyzer');

// Rank values for straight-valid ranks only (3–A)
const STRAIGHT_VALUES = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]; // 3=3, A=14

// ── Internal helpers ────────────────────────────────────────────

function countByValue(cards) {
  const map = new Map();
  for (const c of cards) {
    map.set(c.value, (map.get(c.value) || 0) + 1);
  }
  return map;
}

function groupByValue(cardKeys) {
  const map = new Map();
  for (const k of cardKeys) {
    const c = Card.from(k);
    if (!map.has(c.value)) map.set(c.value, []);
    map.get(c.value).push(k);
  }
  return map;
}

// ── Hand Strength Evaluation ────────────────────────────────────

/**
 * Evaluate hand strength for bidding decisions.
 * Returns a numeric score.
 */
function evaluateHandStrength(handKeys) {
  const cards = Card.fromList(handKeys);
  const valCount = countByValue(cards);
  let score = 0;

  // Jokers and high cards
  for (const c of cards) {
    if (c.rank === 'big_joker') score += 6;
    else if (c.rank === 'small_joker') score += 5;
    else if (c.rank === '2') score += 3;
    else if (c.rank === 'A') score += 2;
  }

  // Bombs (4 of a kind)
  for (const [, count] of valCount) {
    if (count === 4) score += 5;
  }

  // Consecutive triples bonus
  const tripleVals = [];
  for (const [value, count] of valCount) {
    if (count >= 3 && STRAIGHT_VALUES.includes(value)) {
      tripleVals.push(value);
    }
  }
  tripleVals.sort((a, b) => a - b);
  let maxConsecTriples = 1;
  let curRun = 1;
  for (let i = 1; i < tripleVals.length; i++) {
    if (tripleVals[i] === tripleVals[i - 1] + 1) {
      curRun++;
      maxConsecTriples = Math.max(maxConsecTriples, curRun);
    } else {
      curRun = 1;
    }
  }
  if (maxConsecTriples >= 2) score += maxConsecTriples * 3;

  // Long straights bonus (5+ consecutive singles)
  const singleVals = [];
  for (const [value, count] of valCount) {
    if (count >= 1 && STRAIGHT_VALUES.includes(value)) {
      singleVals.push(value);
    }
  }
  singleVals.sort((a, b) => a - b);
  let maxStraight = 1;
  curRun = 1;
  for (let i = 1; i < singleVals.length; i++) {
    if (singleVals[i] === singleVals[i - 1] + 1) {
      curRun++;
      maxStraight = Math.max(maxStraight, curRun);
    } else {
      curRun = 1;
    }
  }
  if (maxStraight >= 5) score += maxStraight - 3; // 5→+2, 6→+3, etc.

  return score;
}

// ── Bidding Decision ─────────────────────────────────────────────

/**
 * Decide how much to bid (0-3).
 * @param {string[]} handKeys
 * @returns {number} 0=pass, 1/2/3=bid amount
 */
function decideBid(handKeys) {
  const score = evaluateHandStrength(handKeys);

  if (score >= 10) return 3;
  if (score >= 7) return 2;
  if (score >= 4) return 1;
  return 0;
}

// ── Playing Decision ─────────────────────────────────────────────

/**
 * Decide what to play.
 * @param {string[]} handKeys - Current hand
 * @param {{ cards: string[], type: string, keyRank: number, length: number } | null} lastPlay - Last trick on table (null if leading)
 * @param {boolean} isLeading - True if this player leads the trick
 * @returns {string[]} Card keys to play, or empty array to pass
 */
function decidePlay(handKeys, lastPlay, isLeading) {
  if (!handKeys || handKeys.length === 0) return [];

  // ── LEADING: play the weakest useful combination ──
  if (isLeading || !lastPlay) {
    return leadWeakestPlay(handKeys);
  }

  // ── FOLLOWING: use suggestPlays, then apply strategy ──
  const suggestions = suggestPlays(handKeys, lastPlay);

  // If no suggestions, must pass
  if (!suggestions || suggestions.length === 0) return [];

  // If hand is small (<= 4 cards), play the BIGGEST suggestion to finish fast
  if (handKeys.length <= 4) {
    return suggestions[suggestions.length - 1];
  }

  // Try to find a suggestion that doesn't break a bomb
  const safeSuggestion = findSafeSuggestion(handKeys, suggestions);
  if (safeSuggestion) return safeSuggestion;

  // If hand is getting small (<= 6), play the biggest
  if (handKeys.length <= 6) {
    return suggestions[suggestions.length - 1];
  }

  // Otherwise play the smallest (most conservative) suggestion
  return suggestions[0];
}

/**
 * When leading, play the weakest combination possible.
 */
function leadWeakestPlay(handKeys) {
  const cards = Card.fromList(handKeys);
  const sorted = Card.sort(cards); // ascending

  if (sorted.length === 0) return [];

  // Play the lowest single card
  return [sorted[0].key];
}

/**
 * Find a suggestion that doesn't break up a bomb (4-of-a-kind).
 * Returns null if all suggestions break bombs.
 */
function findSafeSuggestion(handKeys, suggestions) {
  const cards = Card.fromList(handKeys);
  const valCount = countByValue(cards);

  // Identify bomb ranks (exactly 4 of a kind in hand)
  const bombRanks = new Set();
  for (const [val, count] of valCount) {
    if (count === 4) bombRanks.add(val);
  }

  if (bombRanks.size === 0) return null; // No bombs to protect

  for (const sugg of suggestions) {
    const suggCards = Card.fromList(sugg);
    const suggValCount = countByValue(suggCards);
    let breaksBomb = false;

    for (const [val, count] of suggValCount) {
      if (bombRanks.has(val) && count < 4 && count > 0) {
        // Using 1-3 cards from a bomb rank — breaking the bomb
        breaksBomb = true;
        break;
      }
    }

    if (!breaksBomb) return sugg;
  }

  return null; // All suggestions break bombs
}

module.exports = { decideBid, decidePlay, evaluateHandStrength };
