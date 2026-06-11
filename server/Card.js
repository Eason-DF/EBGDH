/**
 * Card model — represents a single playing card in the 54-card deck.
 *
 * 斗地主 uses a standard 52-card deck + 2 jokers.
 * Card ranking (low→high): 3,4,5,6,7,8,9,10,J,Q,K,A,2,SmallJoker,BigJoker
 * Suits are irrelevant for comparison in 斗地主.
 */

// Rank → numeric value mapping (for comparison)
const RANK_VALUES = {
  '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
  '10': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14, '2': 15,
  'small_joker': 16, 'big_joker': 17,
};

// Value back to rank
const VALUE_RANKS = {};
for (const [rank, value] of Object.entries(RANK_VALUES)) {
  VALUE_RANKS[value] = rank;
}

const SUIT_SYMBOLS = {
  spades: '♠',
  hearts: '♥',
  clubs: '♣',
  diamonds: '♦',
  joker: '🃏',
};

const SUIT_COLORS = {
  spades: 'black',
  hearts: 'red',
  clubs: 'black',
  diamonds: 'red',
  joker: 'purple',
};

// All 54 card definitions (static reference)
const ALL_CARDS = [];
for (const suit of ['spades', 'hearts', 'clubs', 'diamonds']) {
  for (const rank of ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2']) {
    ALL_CARDS.push({ suit, rank, value: RANK_VALUES[rank], key: `${rank}:${suit}` });
  }
}
ALL_CARDS.push({ suit: 'joker', rank: 'small_joker', value: 16, key: 'small_joker' });
ALL_CARDS.push({ suit: 'joker', rank: 'big_joker', value: 17, key: 'big_joker' });

class Card {
  /**
   * Create a Card instance from its key string.
   * @param {string} key - e.g. "K:spades", "small_joker", "3:hearts"
   */
  constructor(key) {
    const def = ALL_CARDS.find(c => c.key === key);
    if (!def) throw new Error(`Invalid card key: ${key}`);
    this.key = key;
    this.suit = def.suit;
    this.rank = def.rank;
    this.value = def.value;
  }

  /** Human-readable display, e.g. "K♠", "小王", "大王" */
  toString() {
    if (this.rank === 'small_joker') return '小王';
    if (this.rank === 'big_joker') return '大王';
    return this.rank + SUIT_SYMBOLS[this.suit];
  }

  /** Short rank-only string for compact display */
  rankString() {
    if (this.rank === 'small_joker') return '小';
    if (this.rank === 'big_joker') return '大';
    return this.rank;
  }

  get color() {
    return SUIT_COLORS[this.suit];
  }

  get symbol() {
    return SUIT_SYMBOLS[this.suit];
  }

  get isJoker() {
    return this.suit === 'joker';
  }

  /** Compare two cards by value. Returns negative if a < b, positive if a > b. */
  static compare(a, b) {
    return a.value - b.value;
  }

  /** Sort cards ascending by value */
  static sort(cards) {
    return [...cards].sort((a, b) => a.value - b.value);
  }

  /** Sort cards descending by value */
  static sortDesc(cards) {
    return [...cards].sort((a, b) => b.value - a.value);
  }

  /** Get the Card instance for a key string */
  static from(key) {
    return new Card(key);
  }

  /** Get a list of Card instances from key strings */
  static fromList(keys) {
    return keys.map(k => new Card(k));
  }

  /** All 54 card keys */
  static ALL_KEYS = ALL_CARDS.map(c => c.key);

  /** Rank value lookup */
  static RANK_VALUES = RANK_VALUES;

  /** Value to rank lookup */
  static VALUE_RANKS = VALUE_RANKS;
}

module.exports = { Card, RANK_VALUES, VALUE_RANKS, SUIT_SYMBOLS, SUIT_COLORS, ALL_CARDS };
