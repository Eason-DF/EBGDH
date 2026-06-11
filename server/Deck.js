/**
 * Deck operations — create, shuffle, and deal the 54-card deck.
 */

const { Card } = require('./Card');

class Deck {
  /**
   * Create a fresh 54-card deck (52 standard + 2 jokers).
   * @returns {Card[]}
   */
  static create() {
    return Card.ALL_KEYS.map(k => new Card(k));
  }

  /**
   * Fisher-Yates shuffle (in-place).
   * @param {Card[]} deck
   * @returns {Card[]} the same array, shuffled
   */
  static shuffle(deck) {
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }

  /**
   * Deal 17 cards to each of 3 players, set aside 3 kitty cards.
   * Cards are dealt counter-clockwise: player 0→1→2→0...
   *
   * @param {number} numPlayers - always 3 for 斗地主
   * @returns {{ hands: Card[][], kitty: Card[] }}
   */
  static deal(numPlayers = 3) {
    const deck = Deck.shuffle(Deck.create());
    const hands = Array.from({ length: numPlayers }, () => []);
    const CARDS_PER_HAND = 17;

    // Deal 17 cards to each player
    let idx = 0;
    for (let i = 0; i < numPlayers * CARDS_PER_HAND; i++) {
      hands[idx].push(deck[i]);
      idx = (idx + 1) % numPlayers;
    }

    // Remaining 3 cards are the kitty (底牌)
    const kitty = deck.slice(numPlayers * CARDS_PER_HAND);

    // Sort each hand for convenience
    for (const hand of hands) {
      Card.sort(hand);
    }
    Card.sort(kitty);

    return { hands, kitty };
  }
}

module.exports = { Deck };
