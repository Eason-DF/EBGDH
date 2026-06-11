/**
 * socketHandlers — Wire all Socket.IO client→server events to RoomManager.
 */

const { RoomManager } = require('./RoomManager');

const roomManager = new RoomManager();

function setupSocketHandlers(io) {
  roomManager.setIO(io);

  io.on('connection', (socket) => {
    console.log(`[连接] ${socket.id}`);

    // ── Room Management ────────────────────────────────────

    socket.on('c_create_room', (data, callback) => {
      try {
        const playerName = (data && data.playerName) || `玩家${socket.id.slice(-4)}`;
        const { roomCode, player, room } = roomManager.createRoom(socket.id, playerName);

        // Join the socket.io room
        socket.join(roomCode);

        const roomState = roomManager.getRoomState(room, player.id);
        callback({ success: true, roomCode, playerId: player.id, roomState });
        console.log(`[房间] ${playerName} 创建了房间 ${roomCode}`);
      } catch (err) {
        callback({ success: false, error: err.message });
      }
    });

    socket.on('c_join_room', (data, callback) => {
      try {
        if (!data || !data.roomCode) {
          return callback({ success: false, error: '请输入房间码' });
        }
        const playerName = (data && data.playerName) || `玩家${socket.id.slice(-4)}`;
        const result = roomManager.joinRoom(socket.id, data.roomCode, playerName);

        if (result.error) {
          return callback({ success: false, error: result.error });
        }

        socket.join(result.room.code);

        // Notify everyone in the room
        roomManager.broadcastToRoom(result.room, 's_player_joined', {
          player: result.player.toPublic(),
        });

        const roomState = roomManager.getRoomState(result.room, result.player.id);
        callback({ success: true, playerId: result.player.id, roomState });
        console.log(`[房间] ${playerName} 加入了房间 ${result.room.code}`);
      } catch (err) {
        callback({ success: false, error: err.message });
      }
    });

    socket.on('c_leave_room', (data, callback) => {
      const result = roomManager.leaveRoom(socket.id);
      if (result) {
        socket.leave(result.room.code);
        roomManager.broadcastToRoom(result.room, 's_player_left', {
          playerId: result.playerId,
        });
        roomManager.broadcastToRoom(result.room, 's_room_state', {
          roomCode: result.room.code,
          seats: result.room.seats.map(pid => pid ? result.room.players.get(pid)?.toPublic() : null),
          gamePhase: result.room.gameEngine.phase,
          gameInProgress: result.room.gameInProgress,
        });
      }
      if (callback) callback({ success: true });
    });

    socket.on('c_player_ready', (data, callback) => {
      const result = roomManager.toggleReady(socket.id);
      if (result.error) {
        if (callback) callback({ success: false, error: result.error });
        return;
      }

      const playerId = roomManager.socketPlayers.get(socket.id);
      const roomCode = roomManager.playerRooms.get(playerId);
      const room = roomManager.rooms.get(roomCode);

      if (room) {
        roomManager.broadcastToRoom(room, 's_player_ready', {
          playerId,
          ready: result.ready,
          readyCount: result.readyCount,
          allReady: result.allReady,
        });
      }

      if (callback) callback({ success: true, ...result });
    });

    socket.on('c_start_game', (data, callback) => {
      const result = roomManager.startGame(socket.id);
      if (callback) callback(result);
    });

    socket.on('c_add_bot', (data, callback) => {
      const playerId = roomManager.socketPlayers.get(socket.id);
      if (!playerId) {
        if (callback) callback({ success: false, error: '未加入房间' });
        return;
      }
      const roomCode = roomManager.playerRooms.get(playerId);
      if (!roomCode) {
        if (callback) callback({ success: false, error: '未加入房间' });
        return;
      }
      const room = roomManager.rooms.get(roomCode);
      if (!room) {
        if (callback) callback({ success: false, error: '房间不存在' });
        return;
      }
      const result = roomManager.addBot(room, data?.playerName);
      // Include room state so frontend can update immediately
      if (result.success) {
        result.roomState = roomManager.getRoomState(room, playerId);
      }
      if (callback) callback(result);
    });

    // ── Bidding ────────────────────────────────────────────

    socket.on('c_bid', (data, callback) => {
      if (!data || data.bid === undefined) {
        if (callback) callback({ success: false, error: '请选择叫分' });
        return;
      }
      const result = roomManager.processBid(socket.id, data.bid);
      if (callback) callback(result);
    });

    // ── Playing ────────────────────────────────────────────

    socket.on('c_play_cards', (data, callback) => {
      if (!data || !data.cards) {
        if (callback) callback({ success: false, error: '请选择要出的牌' });
        return;
      }
      const result = roomManager.processPlay(socket.id, data.cards);
      if (callback) callback(result);
    });

    socket.on('c_pass', (data, callback) => {
      const result = roomManager.processPlay(socket.id, []);
      if (callback) callback(result);
    });

    // ── Chat ───────────────────────────────────────────────

    socket.on('c_chat_message', (data, callback) => {
      const playerId = roomManager.socketPlayers.get(socket.id);
      if (!playerId) {
        if (callback) callback({ success: false, error: '未加入房间' });
        return;
      }

      const roomCode = roomManager.playerRooms.get(playerId);
      const room = roomManager.rooms.get(roomCode);
      if (!room) {
        if (callback) callback({ success: false, error: '房间不存在' });
        return;
      }

      const player = room.players.get(playerId);
      const message = {
        playerId,
        playerName: player ? player.name : '未知',
        text: (data && data.message) || '',
        timestamp: Date.now(),
      };

      room.chatHistory.push(message);
      if (room.chatHistory.length > 100) room.chatHistory.shift();

      roomManager.broadcastToRoom(room, 's_chat_message', message);
      if (callback) callback({ success: true });
    });

    // ── Disconnect ─────────────────────────────────────────

    socket.on('disconnect', () => {
      console.log(`[断开] ${socket.id}`);
      roomManager.leaveRoom(socket.id);
    });

    // ── Utility ────────────────────────────────────────────

    socket.on('c_get_room_state', (data, callback) => {
      const playerId = roomManager.socketPlayers.get(socket.id);
      if (!playerId) {
        if (callback) callback({ success: false, error: '未加入房间' });
        return;
      }
      const roomCode = roomManager.playerRooms.get(playerId);
      const room = roomManager.rooms.get(roomCode);
      if (!room) {
        if (callback) callback({ success: false, error: '房间不存在' });
        return;
      }
      const state = roomManager.getRoomState(room, playerId);
      if (callback) callback({ success: true, roomState: state });
    });
  });
}

module.exports = { setupSocketHandlers };
