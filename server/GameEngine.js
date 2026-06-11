/**
 * GameEngine — 斗地主 state machine.
 *
 * Phases: DEALING → BIDDING → PLAYING → ROUND_END → (back to WAITING)
 *
 * This engine is instantiated per room and holds all per-game mutable state.
 * It calls back to the room via an event emitter pattern (callbacks object).
 */

const { Deck } = require('./Deck');
const { Card } = require('./Card');
const { identifyTrickType, canBeat, suggestPlays } = require('./HandAnalyzer');
const {
  PHASES, TRICK_TYPES,
  KITTY_SIZE, MAX_BID, BID_MULTIPLIER,
  BID_TIMEOUT_MS, PLAY_TIMEOUT_MS, ROUND_END_DISPLAY_MS,
} = require('./config');

class GameEngine {
  /**
   * @param {object} callbacks - { onPhaseChange, onDeal, onBidStart, onBidMade, onBiddingEnd,
   *                               onTurnStart, onPlayResult, onTrickEnd, onRoundEnd, onTimeout }
   */
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.reset();
  }

  reset() {
    this.phase = PHASES.WAITING;
    this.players = [];            // Array of 3 Player objects (active players)
    this.playerOrder = [];       // Player IDs in seat order [seat0, seat1, seat2]
    this.hands = {};             // playerId → Card[]
    this.kitty = [];             // 3 kitty cards
    this.landlordId = null;
    this.bidMultiplier = 1;
    this.currentTurn = null;     // playerId whose turn it is
    this.lastPlay = null;        // { cards: Card[], type, keyRank, length, playerId }
    this.trickPassCount = 0;     // consecutive passes in current trick
    this.trickWinner = null;     // playerId who last played (and won current trick)
    this.isNewTrick = true;      // true when a new trick starts (leader needs to play)
    this.bombCount = 0;          // total bombs/rockets played this round
    this.rocketCount = 0;
    this.bidState = null;        // { currentBidder, currentHighBid, currentHighBidder, bidOrder, bidIndex, passCount }
    this.timers = {};            // timeout references
    this.farmerTrickCount = {};  // playerId → tricks won (for spring detection)
  }

  /** Clear any active timer */
  clearTimer(name) {
    if (this.timers[name]) {
      clearTimeout(this.timers[name]);
      delete this.timers[name];
    }
  }

  /** Clear all timers */
  clearAllTimers() {
    for (const key of Object.keys(this.timers)) {
      clearTimeout(this.timers[key]);
    }
    this.timers = {};
  }

  // ── Phase: Deal ────────────────────────────────────────────

  /**
   * Start a new round: shuffle, deal, begin.
   * @param {Player[]} activePlayers - 3 Player objects in seats 0, 1, 2
   */
  startDeal(activePlayers) {
    this.reset();
    this.players = activePlayers;
    this.playerOrder = activePlayers.map(p => p.id);
    for (const p of activePlayers) {
      p.resetForRound();
      this.farmerTrickCount[p.id] = 0;
    }

    this.phase = PHASES.DEALING;

    // Deal
    const { hands, kitty } = Deck.deal(3);
    this.kitty = kitty;
    for (let i = 0; i < 3; i++) {
      this.players[i].hand = hands[i].map(c => c.key);
      this.hands[this.players[i].id] = [...hands[i]];
    }

    // Notify callback — each player gets only their own hand
    if (this.callbacks.onDeal) {
      this.callbacks.onDeal(this.players, this.kitty);
    }

    // Transition to bidding after a short delay
    this.clearTimer('deal');
    this.timers.deal = setTimeout(() => this.startBidding(), 800);
  }

  // ── Phase: Bidding ─────────────────────────────────────────

  startBidding() {
    this.phase = PHASES.BIDDING;

    // Random first bidder
    const firstIdx = Math.floor(Math.random() * 3);
    const bidOrder = [
      this.playerOrder[firstIdx],
      this.playerOrder[(firstIdx + 1) % 3],
      this.playerOrder[(firstIdx + 2) % 3],
    ];

    this.bidState = {
      currentBidder: bidOrder[0],
      currentHighBid: 0,
      currentHighBidder: null,
      bidOrder,
      bidIndex: 0,
      passCount: 0,
      totalPassed: 0,
    };

    // If first bidder is a bot, delegate to bot handler
    const firstBidder = this.players.find(p => p.id === bidOrder[0]);
    if (firstBidder && firstBidder.isBot && this.callbacks.onBotTurnNeeded) {
      this.callbacks.onBotTurnNeeded(bidOrder[0], {
        phase: 'BIDDING',
        bidState: { ...this.bidState },
      });
      return;
    }

    if (this.callbacks.onBidStart) {
      this.callbacks.onBidStart(bidOrder, bidOrder[0]);
    }

    this.setBidTimeout();
  }

  setBidTimeout() {
    this.clearTimer('bid');
    this.timers.bid = setTimeout(() => {
      // Auto-pass on timeout
      this.processBid(this.bidState.currentBidder, 0);
    }, BID_TIMEOUT_MS);
  }

  /**
   * Process a bid from a player.
   * @param {string} playerId
   * @param {number} bid - 0 (pass) | 1 | 2 | 3
   * @returns {{ success: boolean, error?: string }}
   */
  processBid(playerId, bid) {
    if (this.phase !== PHASES.BIDDING) {
      return { success: false, error: '当前不在叫地主阶段' };
    }
    if (playerId !== this.bidState.currentBidder) {
      return { success: false, error: '还没轮到你叫' };
    }
    if (bid < 0 || bid > MAX_BID) {
      return { success: false, error: `叫分范围为0-${MAX_BID}` };
    }
    if (bid > 0 && bid <= this.bidState.currentHighBid) {
      return { success: false, error: '必须叫更高的分' };
    }

    this.clearTimer('bid');

    if (bid === 0) {
      // Pass
      this.bidState.passCount++;
      this.bidState.totalPassed++;
    } else {
      this.bidState.currentHighBid = bid;
      this.bidState.currentHighBidder = playerId;
      this.bidState.passCount = 0; // Reset pass count on new bid
    }

    if (this.callbacks.onBidMade) {
      this.callbacks.onBidMade(playerId, bid, this.bidState.currentHighBid, this.bidState.currentHighBidder);
    }

    // Check termination conditions
    if (bid === MAX_BID) {
      // Someone bid 3 — immediate landlord
      this.endBidding(playerId, MAX_BID);
      return { success: true };
    }

    this.bidState.bidIndex++;

    // If we've gone through all 3 players
    if (this.bidState.bidIndex >= 3) {
      if (this.bidState.totalPassed >= 3) {
        // All 3 passed — re-deal
        if (this.callbacks.onBiddingEnd) {
          this.callbacks.onBiddingEnd(null, 0, true); // reDeal=true
        }
        this.startDeal(this.players);
        return { success: true };
      }

      if (this.bidState.currentHighBidder) {
        // At least one person bid, and we've gone around once
        // Two consecutive passes after the high bid
        if (this.bidState.passCount >= 2) {
          this.endBidding(this.bidState.currentHighBidder, this.bidState.currentHighBid);
          return { success: true };
        }
      }
    } else {
      // Check for two consecutive passes after someone has bid
      if (this.bidState.currentHighBidder && this.bidState.passCount >= 2) {
        this.endBidding(this.bidState.currentHighBidder, this.bidState.currentHighBid);
        return { success: true };
      }
    }

    // Move to next bidder
    const nextIdx = this.bidState.bidIndex % 3;
    this.bidState.currentBidder = this.bidState.bidOrder[nextIdx];

    // If next bidder is a bot, delegate to bot handler
    const nextBidder = this.players.find(p => p.id === this.bidState.currentBidder);
    if (nextBidder && nextBidder.isBot && this.callbacks.onBotTurnNeeded) {
      this.callbacks.onBotTurnNeeded(this.bidState.currentBidder, {
        phase: 'BIDDING',
        bidState: { ...this.bidState },
      });
      return { success: true };
    }

    if (this.callbacks.onBidStart) {
      // Notify about next bidder (reuse same event with updated current)
      this.callbacks.onBidStart(this.bidState.bidOrder, this.bidState.currentBidder);
    }

    this.setBidTimeout();
    return { success: true };
  }

  endBidding(landlordId, bidAmount) {
    this.clearTimer('bid');
    this.landlordId = landlordId;
    this.bidMultiplier = BID_MULTIPLIER[bidAmount] || 1;

    // Give kitty to landlord
    const landlord = this.players.find(p => p.id === landlordId);
    if (landlord) {
      landlord.addCards(this.kitty.map(c => c.key));
      landlord.role = 'LANDLORD';
      Card.sort(Card.fromList(landlord.hand));
      landlord.hand = Card.fromList(landlord.hand).map(c => c.key); // Re-sort
    }

    // Mark others as farmers
    for (const p of this.players) {
      if (p.id !== landlordId) p.role = 'FARMER';
    }

    if (this.callbacks.onBiddingEnd) {
      this.callbacks.onBiddingEnd(landlordId, this.kitty.map(c => c.key), bidAmount, false);
    }

    // Start playing phase
    this.startPlaying();
  }

  // ── Phase: Playing ─────────────────────────────────────────

  startPlaying() {
    this.phase = PHASES.PLAYING;
    this.currentTurn = this.landlordId; // Landlord leads first
    this.lastPlay = null;
    this.trickPassCount = 0;
    this.isNewTrick = true;
    this.bombCount = 0;
    this.rocketCount = 0;

    // If landlord is a bot, delegate to bot handler
    const landlord = this.players.find(p => p.id === this.landlordId);
    if (landlord && landlord.isBot && this.callbacks.onBotTurnNeeded) {
      this.callbacks.onBotTurnNeeded(this.landlordId, {
        phase: 'PLAYING',
        lastPlay: null,
        isNewTrick: true,
      });
      return;
    }

    if (this.callbacks.onTurnStart) {
      this.callbacks.onTurnStart(this.currentTurn, true);
    }

    this.setPlayTimeout();
  }

  setPlayTimeout() {
    this.clearTimer('play');
    this.timers.play = setTimeout(() => {
      // Auto-pass on timeout
      this.processPlay(this.currentTurn, []);
    }, PLAY_TIMEOUT_MS);
  }

  /**
   * Process a play from a player.
   * @param {string} playerId
   * @param {string[]} cardKeys - card keys to play, or empty array to pass
   * @returns {{ success: boolean, error?: string, result?: object }}
   */
  processPlay(playerId, cardKeys) {
    if (this.phase !== PHASES.PLAYING) {
      return { success: false, error: '当前不在出牌阶段' };
    }
    if (playerId !== this.currentTurn) {
      return { success: false, error: '还没轮到你出牌' };
    }

    const player = this.players.find(p => p.id === playerId);
    if (!player) {
      return { success: false, error: '找不到玩家' };
    }

    // ── Passing ──
    if (!cardKeys || cardKeys.length === 0) {
      // Cannot pass if leading a new trick
      if (this.isNewTrick) {
        return { success: false, error: '新一轮必须出牌' };
      }

      this.trickPassCount++;

      if (this.callbacks.onPlayResult) {
        this.callbacks.onPlayResult(playerId, [], 'PASS', player.hand.length);
      }

      // Check if trick ends (2 consecutive passes)
      if (this.trickPassCount >= 2) {
        this.resolveTrick(this.trickWinner);
      } else {
        // Move to next player
        this.advanceTurn();
      }
      return { success: true, result: { action: 'pass' } };
    }

    // ── Validating the play ──
    // Verify player has these cards
    if (!player.hasCards(cardKeys)) {
      return { success: false, error: '你没有这些牌' };
    }

    // Build last play info for comparison
    const lastPlayInfo = this.lastPlay ? {
      cards: this.lastPlay.cards.map(c => c.key),
      type: this.lastPlay.type,
      keyRank: this.lastPlay.keyRank,
      length: this.lastPlay.length,
      displayName: this.lastPlay.displayName,
    } : null;

    const result = canBeat(cardKeys, lastPlayInfo);

    if (!result.valid) {
      return { success: false, error: result.error };
    }

    // ── Play accepted ──
    const playedCards = Card.fromList(cardKeys);
    player.removeCards(cardKeys);

    // Track bombs for scoring
    if (result.trickInfo.type === TRICK_TYPES.BOMB) {
      this.bombCount++;
    } else if (result.trickInfo.type === TRICK_TYPES.ROCKET) {
      this.rocketCount++;
      this.bombCount++; // Rocket also counts as a bomb for doubling
    }

    this.lastPlay = {
      cards: playedCards,
      type: result.trickInfo.type,
      keyRank: result.trickInfo.keyRank,
      length: result.trickInfo.length,
      displayName: result.trickInfo.displayName,
      playerId,
    };

    this.trickWinner = playerId;
    this.trickPassCount = 0;
    this.isNewTrick = false;

    if (this.callbacks.onPlayResult) {
      this.callbacks.onPlayResult(playerId, cardKeys, result.trickInfo.type, player.hand.length);
    }

    // Track farmer trick count (for spring detection)
    if (player.role === 'FARMER') {
      this.farmerTrickCount[playerId] = (this.farmerTrickCount[playerId] || 0) + 1;
    }

    // Check for win
    if (player.hand.length === 0) {
      this.endRound(playerId);
      return { success: true, result: { action: 'win' } };
    }

    // Move to next player
    this.advanceTurn();
    return { success: true, result: { action: 'play' } };
  }

  advanceTurn() {
    const currentIdx = this.playerOrder.indexOf(this.currentTurn);
    const nextIdx = (currentIdx + 1) % 3;
    this.currentTurn = this.playerOrder[nextIdx];

    // If next player is a bot, delegate to bot handler
    const nextPlayer = this.players.find(p => p.id === this.currentTurn);
    if (nextPlayer && nextPlayer.isBot && this.callbacks.onBotTurnNeeded) {
      this.callbacks.onBotTurnNeeded(this.currentTurn, {
        phase: 'PLAYING',
        lastPlay: this.lastPlay ? {
          cards: this.lastPlay.cards.map(c => c.key),
          type: this.lastPlay.type,
          keyRank: this.lastPlay.keyRank,
          length: this.lastPlay.length,
          displayName: this.lastPlay.displayName,
        } : null,
        isNewTrick: this.isNewTrick,
      });
      return;
    }

    if (this.callbacks.onTurnStart) {
      this.callbacks.onTurnStart(this.currentTurn, this.isNewTrick);
    }

    this.setPlayTimeout();
  }

  resolveTrick(winnerId) {
    this.lastPlay = null;
    this.trickPassCount = 0;
    this.isNewTrick = true;
    this.currentTurn = winnerId;
    this.trickWinner = winnerId;

    if (this.callbacks.onTrickEnd) {
      this.callbacks.onTrickEnd(winnerId);
    }

    // If winner is a bot, delegate to bot handler
    const winner = this.players.find(p => p.id === winnerId);
    if (winner && winner.isBot && this.callbacks.onBotTurnNeeded) {
      this.callbacks.onBotTurnNeeded(winnerId, {
        phase: 'PLAYING',
        lastPlay: null,
        isNewTrick: true,
      });
      return;
    }

    if (this.callbacks.onTurnStart) {
      this.callbacks.onTurnStart(this.currentTurn, true);
    }

    this.clearTimer('play');
    this.setPlayTimeout();
  }

  // ── Phase: Round End ───────────────────────────────────────

  endRound(winnerId) {
    this.clearAllTimers();
    this.phase = PHASES.ROUND_END;

    const winner = this.players.find(p => p.id === winnerId);
    const isLandlordWin = winner.role === 'LANDLORD';

    // Spring detection
    let isSpring = false;
    if (isLandlordWin) {
      // Landlord spring: farmers never played a trick
      const farmerIds = this.players.filter(p => p.role === 'FARMER').map(p => p.id);
      isSpring = farmerIds.every(fid => (this.farmerTrickCount[fid] || 0) === 0);
    } else {
      // Farmer spring: landlord only played one trick (the opening lead)
      // (The landlord played first but never won another trick)
      // Simplified: if landlord only had 1 trick recorded
      const landlordTrickCount = this.bombCount + (this.lastPlay ? 1 : 0);
      // Actually, let's track landlord tricks too
      // Simple definition: landlord never played after their first trick was done
      // For now: if a farmer wins and landlord still has most of their cards
      const landlord = this.players.find(p => p.role === 'LANDLORD');
      isSpring = landlord && landlord.hand.length >= 17; // Landlord barely played anything
    }

    // Calculate score
    let multiplier = this.bidMultiplier;
    if (this.bombCount > 0) {
      multiplier *= Math.pow(2, this.bombCount);
    }
    if (isSpring) {
      multiplier *= 2;
    }

    const scorePerOpponent = multiplier;
    const losers = this.players.filter(p => p.id !== winnerId);
    const winnerScore = scorePerOpponent * losers.length;
    const loserScore = -scorePerOpponent;

    // Update player scores
    winner.totalScore += winnerScore;
    for (const loser of losers) {
      loser.totalScore += loserScore;
    }

    const roundResult = {
      winnerId,
      winnerName: winner.name,
      winnerRole: winner.role,
      isLandlordWin,
      isSpring,
      bidMultiplier: this.bidMultiplier,
      bombCount: this.bombCount,
      rocketCount: this.rocketCount,
      multiplier,
      scores: this.players.map(p => ({
        playerId: p.id,
        name: p.name,
        roundScore: p.id === winnerId ? winnerScore : loserScore,
        totalScore: p.totalScore,
      })),
      cards: this.players.map(p => ({
        playerId: p.id,
        name: p.name,
        remainingHand: [...p.hand],
        cardCount: p.hand.length,
        role: p.role,
      })),
    };

    if (this.callbacks.onRoundEnd) {
      this.callbacks.onRoundEnd(roundResult);
    }

    // After display time, room manager will call startDeal for next round
    this.timers.roundEnd = setTimeout(() => {
      if (this.callbacks.onReadyForNextRound) {
        this.callbacks.onReadyForNextRound();
      }
    }, ROUND_END_DISPLAY_MS);
  }

  /** Get current game state (for reconnection sync) */
  getState() {
    return {
      phase: this.phase,
      playerOrder: this.playerOrder,
      landlordId: this.landlordId,
      currentTurn: this.currentTurn,
      lastPlay: this.lastPlay ? {
        cards: this.lastPlay.cards.map(c => c.key),
        type: this.lastPlay.type,
        keyRank: this.lastPlay.keyRank,
        length: this.lastPlay.length,
        displayName: this.lastPlay.displayName,
        playerId: this.lastPlay.playerId,
      } : null,
      trickPassCount: this.trickPassCount,
      isNewTrick: this.isNewTrick,
      bombCount: this.bombCount,
      bidMultiplier: this.bidMultiplier,
      kitty: this.kitty.map(c => c.key),
      bidState: this.bidState ? {
        currentBidder: this.bidState.currentBidder,
        currentHighBid: this.bidState.currentHighBid,
        currentHighBidder: this.bidState.currentHighBidder,
      } : null,
    };
  }

  /** Get private state for a specific player (includes their hand) */
  getPrivateState(playerId) {
    const player = this.players.find(p => p.id === playerId);
    return {
      ...this.getState(),
      myHand: player ? [...player.hand] : [],
      myRole: player ? player.role : null,
    };
  }
}

module.exports = { GameEngine };
