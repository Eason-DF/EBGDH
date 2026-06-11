/**
 * Card Renderer — creates DOM elements for playing cards.
 *
 * Card keys from server: "{rank}:{suit}" e.g. "K:spades", "small_joker", "big_joker"
 */

// Suit symbols
const SUITS = {
  spades: '♠',
  hearts: '♥',
  clubs: '♣',
  diamonds: '♦',
  joker: '🃏',
};

// Suit colors
const SUIT_COLORS = {
  spades: 'black',
  hearts: 'red',
  clubs: 'black',
  diamonds: 'red',
  joker: 'purple',
};

// Rank display names
const RANK_NAMES = {
  '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9',
  '10': '10', 'J': 'J', 'Q': 'Q', 'K': 'K', 'A': 'A', '2': '2',
  'small_joker': '小王', 'big_joker': '大王',
};

/**
 * Parse a card key from server into display properties.
 * @param {string} key - e.g. "K:spades", "small_joker"
 * @returns {{ rank: string, suit: string, symbol: string, color: string, isJoker: boolean }}
 */
export function parseCardKey(key) {
  if (key === 'small_joker') {
    return { rank: 'small_joker', suit: 'joker', symbol: SUITS.joker, color: 'joker-red', isJoker: true, display: '小王' };
  }
  if (key === 'big_joker') {
    return { rank: 'big_joker', suit: 'joker', symbol: SUITS.joker, color: 'joker-black', isJoker: true, display: '大王' };
  }

  const [rank, suit] = key.split(':');
  return {
    rank,
    suit,
    symbol: SUITS[suit] || '',
    color: (suit === 'hearts' || suit === 'diamonds') ? 'red' : 'black',
    isJoker: false,
    display: rank + (SUITS[suit] || ''),
  };
}

/**
 * Create a card DOM element.
 * @param {string} key - card key
 * @param {object} opts - { compact, faceDown, onClick }
 * @returns {HTMLElement}
 */
export function createCardElement(key, opts = {}) {
  const card = parseCardKey(key);
  const div = document.createElement('div');
  div.className = 'card';
  div.dataset.key = key;

  if (opts.compact) div.classList.add('compact');

  if (opts.faceDown) {
    div.classList.add('card-back');
  } else {
    div.classList.add(card.color);
    if (card.isJoker) div.classList.add(card.color); // joker-red or joker-black

    const rankEl = document.createElement('span');
    rankEl.className = 'rank';
    rankEl.textContent = card.display;
    div.appendChild(rankEl);

    if (!card.isJoker) {
      const suitEl = document.createElement('span');
      suitEl.className = 'suit';
      suitEl.textContent = card.symbol;
      div.appendChild(suitEl);
    }
  }

  if (opts.onClick) {
    div.addEventListener('click', () => opts.onClick(key, div));
  }

  return div;
}

/**
 * Create a small card-back placeholder for opponent hands.
 * @returns {HTMLElement}
 */
export function createMiniCard() {
  const div = document.createElement('div');
  div.className = 'mini-card';
  return div;
}

/**
 * Sort card keys by rank (斗地主 ordering: 3 low, big_joker high).
 */
export function sortCardKeys(keys) {
  const RANK_ORDER = {
    '3': 0, '4': 1, '5': 2, '6': 3, '7': 4, '8': 5, '9': 6,
    '10': 7, 'J': 8, 'Q': 9, 'K': 10, 'A': 11, '2': 12,
    'small_joker': 13, 'big_joker': 14,
  };

  return [...keys].sort((a, b) => {
    const ra = a.includes(':') ? a.split(':')[0] : a;
    const rb = b.includes(':') ? b.split(':')[0] : b;
    return (RANK_ORDER[ra] ?? 99) - (RANK_ORDER[rb] ?? 99);
  });
}

/**
 * Get rank value from card key for comparison.
 */
export function getRankValue(key) {
  const RANK_VALUES = {
    '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
    '10': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14, '2': 15,
    'small_joker': 16, 'big_joker': 17,
  };
  const rank = key.includes(':') ? key.split(':')[0] : key;
  return RANK_VALUES[rank] ?? 0;
}
