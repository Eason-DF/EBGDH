/**
 * Player model — represents a connected player in a room.
 */

const { v4: uuidv4 } = require('uuid');

class Player {
  /**
   * @param {string} socketId - Socket.IO connection ID
   * @param {string} name - Display name
   */
  constructor(socketId, name) {
    this.id = uuidv4();           // Stable player ID (persists across reconnects)
    this.socketId = socketId;     // Current socket connection ID (can change on reconnect)
    this.name = name || 'Player';
    this.seat = -1;               // Seat index (-1 = unassigned)
    this.isActive = false;        // True if in active seat (0-2), false if spectating
    this.isReady = false;         // Ready for next round
    this.connected = true;        // Currently connected
    this.isBot = false;           // True for AI-controlled bots

    // Game state (per round)
    this.hand = [];               // Card keys in hand
    this.role = null;             // 'LANDLORD' | 'FARMER'
    this.roundsPlayed = 0;        // Total rounds participated in
    this.totalScore = 0;          // Cumulative score
  }

  /** Reset per-round state */
  resetForRound() {
    this.hand = [];
    this.role = null;
    this.isReady = false;
  }

  /** Remove cards from hand by key */
  removeCards(cardKeys) {
    const keySet = new Set(cardKeys);
    this.hand = this.hand.filter(k => !keySet.has(k));
  }

  /** Add cards to hand */
  addCards(cardKeys) {
    this.hand.push(...cardKeys);
  }

  /** Check if player has specific cards */
  hasCards(cardKeys) {
    const handSet = new Set(this.hand);
    return cardKeys.every(k => handSet.has(k));
  }

  /** Serialize to safe object (no hand data for other players) */
  toPublic() {
    return {
      id: this.id,
      name: this.name,
      seat: this.seat,
      isActive: this.isActive,
      isReady: this.isReady,
      connected: this.connected,
      role: this.role,
      cardCount: this.hand.length,  // Only count, not contents
      roundsPlayed: this.roundsPlayed,
      totalScore: this.totalScore,
      isBot: this.isBot,
    };
  }

  /** Full serialization including hand (only for the player themselves) */
  toPrivate() {
    return {
      ...this.toPublic(),
      hand: [...this.hand],
    };
  }
}

module.exports = { Player };
