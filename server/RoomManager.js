/**
 * RoomManager — room lifecycle, seat assignment, auto-rotation.
 * Acts as the bridge between Socket.IO events and GameEngine.
 */

const { Player } = require('./Player');
const { GameEngine } = require('./GameEngine');
const { Card } = require('./Card');
const { decideBid, decidePlay } = require('./AIPlayer');
const {
  ROOM_CODE_LENGTH, ROOM_CODE_CHARS,
  MAX_PLAYERS_PER_ROOM, ACTIVE_PLAYER_COUNT,
  BOT_TURN_DELAY_MS, PHASES,
} = require('./config');

class RoomManager {
  constructor() {
    /** Map<roomCode, Room> */
    this.rooms = new Map();
    /** Map<playerId, roomCode> — reverse lookup */
    this.playerRooms = new Map();
    /** Map<socketId, playerId> */
    this.socketPlayers = new Map();
  }

  /** Generate a unique 4-character room code */
  generateCode() {
    const chars = ROOM_CODE_CHARS;
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Unable to generate unique room code');
  }

  /** Create a room and add the creator as first player */
  createRoom(socketId, playerName) {
    const code = this.generateCode();
    const player = new Player(socketId, playerName);
    player.seat = 0;
    player.isActive = true;

    // Game engine callbacks — bound to this room
    const room = {
      code,
      players: new Map(),          // playerId → Player
      seats: new Array(MAX_PLAYERS_PER_ROOM).fill(null), // seat → playerId
      activeSeats: [0, 1, 2],
      spectatorQueue: [],          // FIFO queue of playerIds waiting to play
      readyPlayers: new Set(),     // set of playerIds who are ready
      gameEngine: null,
      gameInProgress: false,
      roundCount: 0,
      chatHistory: [],
      createdAt: Date.now(),
      hostId: player.id,
    };

    // Set up game engine with callbacks
    room.gameEngine = new GameEngine({
      onDeal: (players, kitty) => this._onDeal(room, players, kitty),
      onBidStart: (bidOrder, currentBidder) => this._onBidStart(room, bidOrder, currentBidder),
      onBidMade: (playerId, bid, highBid, highBidder) => this._onBidMade(room, playerId, bid, highBid, highBidder),
      onBiddingEnd: (landlordId, kittyKeys, bidAmount, reDeal) => this._onBiddingEnd(room, landlordId, kittyKeys, bidAmount, reDeal),
      onTurnStart: (playerId, isNewTrick) => this._onTurnStart(room, playerId, isNewTrick),
      onPlayResult: (playerId, cards, trickType, remaining) => this._onPlayResult(room, playerId, cards, trickType, remaining),
      onTrickEnd: (winnerId) => this._onTrickEnd(room, winnerId),
      onRoundEnd: (result) => this._onRoundEnd(room, result),
      onReadyForNextRound: () => this._onReadyForNextRound(room),
      onBotTurnNeeded: (playerId, context) => this._onBotTurnNeeded(room, playerId, context),
    });

    room.players.set(player.id, player);
    room.seats[0] = player.id;
    this.rooms.set(code, room);
    this.playerRooms.set(player.id, code);
    this.socketPlayers.set(socketId, player.id);

    return { roomCode: code, player, room };
  }

  /** Join an existing room */
  joinRoom(socketId, roomCode, playerName) {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) return { error: '房间不存在' };
    if (room.players.size >= MAX_PLAYERS_PER_ROOM) return { error: '房间已满' };
    if (room.gameInProgress) return { error: '游戏进行中，请等待下一局' };

    const player = new Player(socketId, playerName);

    // Assign seat: fill active seats 0-2 first, then spectator seats 3-5
    let assigned = false;
    for (let i = 0; i < MAX_PLAYERS_PER_ROOM; i++) {
      if (!room.seats[i]) {
        room.seats[i] = player.id;
        player.seat = i;
        player.isActive = i < ACTIVE_PLAYER_COUNT;
        assigned = true;
        break;
      }
    }

    if (!assigned) {
      // Room is full (shouldn't reach here due to check above)
      return { error: '房间已满' };
    }

    if (!player.isActive) {
      room.spectatorQueue.push(player.id);
    }

    room.players.set(player.id, player);
    this.playerRooms.set(player.id, roomCode);
    this.socketPlayers.set(socketId, player.id);

    return { player, room };
  }

  /** Add an AI bot player to a room */
  addBot(room, playerName) {
    if (room.gameInProgress) return { error: '游戏进行中，无法添加机器人' };

    const botCount = [...room.players.values()].filter(p => p.isBot).length;
    const botName = playerName || `机器人${botCount + 1}号`;

    // Try to fill active seats 0-2 first
    let seatAssigned = -1;
    for (let i = 0; i < ACTIVE_PLAYER_COUNT; i++) {
      if (!room.seats[i]) {
        seatAssigned = i;
        break;
      }
    }

    if (seatAssigned === -1) {
      return { error: '游戏座位已满，无法添加机器人' };
    }

    const bot = new Player('', botName);
    bot.isBot = true;
    bot.connected = false;
    bot.seat = seatAssigned;
    bot.isActive = true;

    room.players.set(bot.id, bot);
    room.seats[seatAssigned] = bot.id;

    // Bots are always ready
    room.readyPlayers.add(bot.id);
    console.log(`[Bot] ${botName} added to room ${room.code}, readyPlayers now:`, [...room.readyPlayers]);

    this.broadcastToRoom(room, 's_player_joined', {
      player: bot.toPublic(),
    });

    // Broadcast updated room state so frontend knows bot is ready
    this.broadcastToRoom(room, 's_room_state', {
      roomCode: room.code,
      seats: room.seats.map(pid => pid ? room.players.get(pid)?.toPublic() : null),
      gamePhase: room.gameEngine.phase,
      gameInProgress: room.gameInProgress,
      readyPlayers: [...room.readyPlayers],
      roundCount: room.roundCount,
      hostId: room.hostId,
    });

    return { success: true, bot };
  }

  /** Leave a room */
  leaveRoom(socketId) {
    const playerId = this.socketPlayers.get(socketId);
    if (!playerId) return null;

    const roomCode = this.playerRooms.get(playerId);
    if (!roomCode) return null;

    const room = this.rooms.get(roomCode);
    if (!room) return null;

    this._removePlayer(room, playerId);

    // Clean up room if empty
    if (room.players.size === 0) {
      this.rooms.delete(roomCode);
    }

    this.socketPlayers.delete(socketId);
    this.playerRooms.delete(playerId);

    return { room, playerId };
  }

  /** Internal: remove a player from room */
  _removePlayer(room, playerId) {
    const player = room.players.get(playerId);
    if (!player) return;

    const seat = player.seat;

    // If game in progress, handle forfeit
    if (room.gameInProgress && player.isActive) {
      this._handleForfeit(room, playerId);
    }

    // Free the seat
    if (seat >= 0) room.seats[seat] = null;

    // Remove from spectator queue
    const qIdx = room.spectatorQueue.indexOf(playerId);
    if (qIdx >= 0) room.spectatorQueue.splice(qIdx, 1);

    // Remove from ready set
    room.readyPlayers.delete(playerId);

    // If active seat vacated and spectators exist, promote one
    if (seat < ACTIVE_PLAYER_COUNT && room.spectatorQueue.length > 0 && !room.gameInProgress) {
      const promotedId = room.spectatorQueue.shift();
      const promoted = room.players.get(promotedId);
      if (promoted) {
        room.seats[seat] = promotedId;
        promoted.seat = seat;
        promoted.isActive = true;
      }
    }

    room.players.delete(playerId);
  }

  /** Handle a player forfeiting mid-game */
  _handleForfeit(room, playerId) {
    // For now: if an active player leaves, the round is voided
    // and we go back to waiting
    room.gameEngine.clearAllTimers();
    room.gameInProgress = false;
    room.gameEngine.phase = PHASES.WAITING;
    this.broadcastToRoom(room, 's_game_aborted', {
      reason: '玩家离开，游戏终止',
      playerId,
    });
  }

  /** Toggle player ready status */
  toggleReady(socketId) {
    const playerId = this.socketPlayers.get(socketId);
    if (!playerId) return { error: '未加入房间' };

    const roomCode = this.playerRooms.get(playerId);
    if (!roomCode) return { error: '未加入房间' };

    const room = this.rooms.get(roomCode);
    const player = room.players.get(playerId);
    if (!player.isActive) return { error: '观战者无需准备' };

    if (room.readyPlayers.has(playerId)) {
      room.readyPlayers.delete(playerId);
    } else {
      room.readyPlayers.add(playerId);
    }

    return {
      ready: room.readyPlayers.has(playerId),
      readyCount: room.readyPlayers.size,
      allReady: room.readyPlayers.size >= ACTIVE_PLAYER_COUNT,
    };
  }

  /** Start game if all active players are ready */
  startGame(socketId) {
    const playerId = this.socketPlayers.get(socketId);
    if (!playerId) return { error: '未加入房间' };

    const roomCode = this.playerRooms.get(playerId);
    const room = this.rooms.get(roomCode);

    if (room.gameInProgress) return { error: '游戏已在进行中' };

    // Get 3 active players
    const activePlayers = [];
    for (let i = 0; i < ACTIVE_PLAYER_COUNT; i++) {
      const pid = room.seats[i];
      if (!pid) return { error: `座位${i + 1}空缺` };
      const p = room.players.get(pid);
      if (!p) return { error: `座位${i + 1}空缺` };
      if (!p.isBot && !p.connected) return { error: `座位${i + 1}玩家不在线` };
      if (!room.readyPlayers.has(pid)) return { error: `${p.name}还未准备` };
      activePlayers.push(p);
    }

    room.gameInProgress = true;
    room.roundCount++;
    room.readyPlayers.clear();
    room.gameEngine.startDeal(activePlayers);

    this.broadcastToRoom(room, 's_game_started', {
      players: activePlayers.map(p => p.toPublic()),
      round: room.roundCount,
    });

    return { success: true };
  }

  /** Process a bid from a player */
  processBid(socketId, bid) {
    const playerId = this.socketPlayers.get(socketId);
    if (!playerId) return { error: '未加入房间' };

    const roomCode = this.playerRooms.get(playerId);
    const room = this.rooms.get(roomCode);

    return room.gameEngine.processBid(playerId, bid);
  }

  /** Process a play from a player */
  processPlay(socketId, cardKeys) {
    const playerId = this.socketPlayers.get(socketId);
    if (!playerId) return { error: '未加入房间' };

    const roomCode = this.playerRooms.get(playerId);
    const room = this.rooms.get(roomCode);

    return room.gameEngine.processPlay(playerId, cardKeys);
  }

  /** Get room state for a player */
  getRoomState(room, playerId) {
    const player = room.players.get(playerId);
    return {
      roomCode: room.code,
      roundCount: room.roundCount,
      gameInProgress: room.gameInProgress,
      gamePhase: room.gameEngine.phase,
      seats: room.seats.map(pid => pid ? room.players.get(pid)?.toPublic() : null),
      spectators: room.spectatorQueue.map(pid => room.players.get(pid)?.toPublic()).filter(Boolean),
      readyPlayers: [...room.readyPlayers],
      hostId: room.hostId,
      // Include private game state if game is in progress
      gameState: room.gameInProgress ? room.gameEngine.getPrivateState(playerId) : null,
    };
  }

  /** Broadcast to all sockets in a room */
  broadcastToRoom(room, event, data) {
    const io = this._io;
    if (!io) return;

    for (const player of room.players.values()) {
      if (player.connected) {
        io.to(player.socketId).emit(event, data);
      }
    }
  }

  /** Send to a specific player */
  sendToPlayer(playerId, event, data) {
    const roomCode = this.playerRooms.get(playerId);
    if (!roomCode) return;
    const room = this.rooms.get(roomCode);
    if (!room) return;
    const player = room.players.get(playerId);
    if (!player || !player.connected) return;
    if (this._io) this._io.to(player.socketId).emit(event, data);
  }

  /** Send only to specific players */
  sendToPlayers(playerIds, event, data) {
    for (const pid of playerIds) {
      this.sendToPlayer(pid, event, data);
    }
  }

  /** Inject IO instance (called by socketHandlers) */
  setIO(io) {
    this._io = io;
  }

  // ── GameEngine Callbacks ────────────────────────────────────

  _onDeal(room, players, kitty) {
    // Send each player only their own hand
    for (const player of players) {
      this.sendToPlayer(player.id, 's_game_dealing', {
        hand: player.hand,
        playerOrder: room.gameEngine.playerOrder,
      });
    }
    // Also send spectators the public state
    for (const pid of room.spectatorQueue) {
      this.sendToPlayer(pid, 's_game_dealing', {
        hand: [], // Spectators don't get a hand
        playerOrder: room.gameEngine.playerOrder,
        spectating: true,
      });
    }
  }

  _onBidStart(room, bidOrder, currentBidder) {
    this.broadcastToRoom(room, 's_bidding_turn', {
      currentBidder,
      bidOrder,
      currentHighBid: room.gameEngine.bidState.currentHighBid,
      currentHighBidder: room.gameEngine.bidState.currentHighBidder,
    });
  }

  _onBidMade(room, playerId, bid, highBid, highBidder) {
    this.broadcastToRoom(room, 's_bid_made', {
      playerId,
      bid,
      currentHighBid: highBid,
      currentHighBidder: highBidder,
    });
  }

  _onBiddingEnd(room, landlordId, kittyKeys, bidAmount, reDeal) {
    if (reDeal) {
      this.broadcastToRoom(room, 's_redeal', { reason: '无人叫地主，重新发牌' });
      return;
    }

    const landlord = room.players.get(landlordId);
    this.broadcastToRoom(room, 's_bidding_end', {
      landlordId,
      landlordName: landlord ? landlord.name : '',
      kitty: kittyKeys,
      bidAmount,
    });

    // Send each player their updated hand (landlord got kitty)
    for (const player of room.gameEngine.players) {
      this.sendToPlayer(player.id, 's_hand_update', {
        hand: player.hand,
        role: player.role,
      });
    }
  }

  _onTurnStart(room, playerId, isNewTrick) {
    this.broadcastToRoom(room, 's_turn_start', {
      playerId,
      isNewTrick,
      lastPlay: room.gameEngine.lastPlay ? {
        cards: room.gameEngine.lastPlay.cards.map(c => c.key),
        type: room.gameEngine.lastPlay.type,
        displayName: room.gameEngine.lastPlay.displayName,
        playerId: room.gameEngine.lastPlay.playerId,
      } : null,
    });

    // If it's this player's turn, send hints
    if (isNewTrick) {
      const player = room.players.get(playerId);
      if (player) {
        const { suggestPlays } = require('./HandAnalyzer');
        const suggestions = suggestPlays(player.hand, null);
        this.sendToPlayer(playerId, 's_suggestions', { suggestions });
      }
    }
  }

  _onPlayResult(room, playerId, cards, trickType, remaining) {
    this.broadcastToRoom(room, 's_play_result', {
      playerId,
      cards,
      trickType,
      cardsRemaining: remaining,
    });

    // Update hand for the playing player
    const player = room.players.get(playerId);
    if (player) {
      this.sendToPlayer(playerId, 's_hand_update', {
        hand: player.hand,
        role: player.role,
      });
    }

    // Send suggestions to next player
    if (trickType !== 'PASS') {
      const nextId = room.gameEngine.currentTurn;
      const next = room.players.get(nextId);
      if (next) {
        const { suggestPlays } = require('./HandAnalyzer');
        const lastPlayInfo = room.gameEngine.lastPlay ? {
          cards: room.gameEngine.lastPlay.cards.map(c => c.key),
          type: room.gameEngine.lastPlay.type,
          keyRank: room.gameEngine.lastPlay.keyRank,
          length: room.gameEngine.lastPlay.length,
          displayName: room.gameEngine.lastPlay.displayName,
        } : null;
        const suggestions = suggestPlays(next.hand, lastPlayInfo);
        this.sendToPlayer(nextId, 's_suggestions', { suggestions });
      }
    }
  }

  _onTrickEnd(room, winnerId) {
    this.broadcastToRoom(room, 's_trick_end', { winnerId });
  }

  _onRoundEnd(room, result) {
    this._lastWinnerId = result.winnerId;
    this.broadcastToRoom(room, 's_round_end', result);
    // Reveal all remaining hands
    for (const p of room.gameEngine.players) {
      this.sendToPlayer(p.id, 's_hand_update', {
        hand: p.hand,
        role: p.role,
      });
    }
  }

  _onReadyForNextRound(room) {
    room.gameInProgress = false;
    room.gameEngine.phase = PHASES.WAITING;

    // Auto-rotate: winners stay, losers rotate
    this._rotatePlayers(room);

    this.broadcastToRoom(room, 's_room_state', {
      // Full state will be rebuilt on client from seats
      roomCode: room.code,
      seats: room.seats.map(pid => pid ? room.players.get(pid)?.toPublic() : null),
      gamePhase: PHASES.WAITING,
      gameInProgress: false,
    });
  }

  /** Auto-rotate: losers go to spectator queue, spectators promoted */
  _rotatePlayers(room) {
    const engine = room.gameEngine;
    if (!engine || engine.phase !== PHASES.ROUND_END) return;

    const lastResult = engine; // We track winners via the roundEnd result

    // Get active players and their roles
    const activePlayers = [];
    for (let i = 0; i < ACTIVE_PLAYER_COUNT; i++) {
      const pid = room.seats[i];
      if (pid) activePlayers.push(room.players.get(pid));
    }

    if (activePlayers.length < ACTIVE_PLAYER_COUNT) return;

    // Determine who stays and who rotates out
    // For now: random 2 players rotate out, 1 stays (simplified rotation)
    // In practice: landlord wins → landlord stays, both farmers rotate
    //              farmers win → winning farmer stays, other 2 rotate

    const winnerId = this._lastWinnerId;
    if (!winnerId) {
      // If no winner tracked, rotate randomly
      const stayIdx = Math.floor(Math.random() * ACTIVE_PLAYER_COUNT);
      for (let i = 0; i < ACTIVE_PLAYER_COUNT; i++) {
        if (i !== stayIdx) {
          const player = activePlayers[i];
          if (player && room.spectatorQueue.length > 0) {
            // Move to spectator
            player.isActive = false;
            room.spectatorQueue.push(player.id);
            // Promote spectator
            const promotedId = room.spectatorQueue.shift();
            const promoted = room.players.get(promotedId);
            if (promoted) {
              promoted.seat = i;
              promoted.isActive = true;
              room.seats[i] = promotedId;
            }
          }
        }
      }
    }
  }

  /** Track last winner for rotation (set in _onRoundEnd) */
  setLastWinner(winnerId) {
    this._lastWinnerId = winnerId;
  }

  // ── Bot Turn Handlers ──────────────────────────────────

  /** Called by GameEngine when it's a bot's turn */
  _onBotTurnNeeded(room, playerId, context) {
    const bot = room.players.get(playerId);
    if (!bot || !bot.isBot) return;

    setTimeout(() => {
      if (!room.gameInProgress) return;

      if (context.phase === 'BIDDING') {
        this._handleBotBid(room, bot);
      } else if (context.phase === 'PLAYING') {
        this._handleBotPlay(room, bot, context);
      }
    }, BOT_TURN_DELAY_MS);
  }

  _handleBotBid(room, bot) {
    const engine = room.gameEngine;
    if (engine.phase !== PHASES.BIDDING) return;
    if (engine.bidState.currentBidder !== bot.id) return;

    const bid = decideBid(bot.hand);
    const currentHighBid = engine.bidState.currentHighBid;
    let actualBid = bid;
    if (bid > 0 && bid <= currentHighBid) {
      actualBid = 0; // Can't bid lower than current high, so pass
    }

    console.log(`[Bot] ${bot.name} bids ${actualBid} (wanted ${bid}, highBid=${currentHighBid})`);
    engine.processBid(bot.id, actualBid);
  }

  _handleBotPlay(room, bot, context) {
    const engine = room.gameEngine;
    if (engine.phase !== PHASES.PLAYING) return;
    if (engine.currentTurn !== bot.id) return;

    const hand = [...bot.hand];

    let lastPlayInfo = null;
    if (context.lastPlay) {
      lastPlayInfo = {
        cards: context.lastPlay.cards,
        type: context.lastPlay.type,
        keyRank: context.lastPlay.keyRank,
        length: context.lastPlay.length,
        displayName: context.lastPlay.displayName,
      };
    }

    const isLeading = context.isNewTrick || !lastPlayInfo;
    const cardKeys = decidePlay(hand, lastPlayInfo, isLeading);

    console.log(`[Bot] ${bot.name} plays ${cardKeys.length} cards${cardKeys.length === 0 ? ' (PASS)' : ''}`);

    const result = engine.processPlay(bot.id, cardKeys);

    if (!result.success) {
      console.log(`[Bot] ${bot.name} play failed: ${result.error}, passing instead`);
      engine.processPlay(bot.id, []);
    }
  }
}

module.exports = { RoomManager };
