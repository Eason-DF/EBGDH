/**
 * App — main orchestrator.
 *
 * Coordinates: panel switching, socket events → UI modules, global state.
 * Each UI module (lobby, room, game, chat) manages its own DOM and state.
 */

import { $, showPanel, showToast } from './utils.js';
import { on, emit, getPlayerId } from './socket.js';
import { initLobby } from './lobby.js';
import { initRoom, updateRoomUI } from './room.js';
import { initGame } from './game.js';
import { initChat } from './chat.js';

// App state
export const appState = {
  roomCode: null,
  playerId: null,
  gamePhase: 'WAITING',
  gameInProgress: false,
  seats: [],
  spectators: [],
  readyPlayers: [],
};

/** Initialize the entire app */
function init() {
  console.log('[App] Initializing...');

  // Initialize UI modules
  initLobby();
  initRoom();
  initGame();
  initChat();

  // ── Server event listeners ──────────────────────────

  // Connection ready
  on('connection_ready', () => {
    showPanel('lobby-panel');
  });

  // Room created
  on('s_room_created', (data) => {
    // Handled by lobby.js callback
  });

  // Room joined
  on('s_room_joined', (data) => {
    // Handled by lobby.js callback
  });

  // Player joined room
  on('s_player_joined', (data) => {
    updateRoomFromEvent();
    showToast(`${data.player.name} 加入了房间`);
  });

  // Player left
  on('s_player_left', (data) => {
    updateRoomFromEvent();
  });

  // Player ready status changed
  on('s_player_ready', (data) => {
    appState.readyPlayers = appState.readyPlayers.filter(id => id !== data.playerId);
    if (data.ready) appState.readyPlayers.push(data.playerId);
    updateRoomUI(appState);
  });

  // Room state update
  on('s_room_state', (data) => {
    applyRoomState(data);
    if (!data.gameInProgress) {
      showPanel('room-panel');
    }
    updateRoomUI(appState);
  });

  // Game started
  on('s_game_started', (data) => {
    appState.gameInProgress = true;
    appState.gamePhase = 'DEALING';
    // Update seat card counts from initial deal
    if (data.players && appState.seats) {
      for (const p of data.players) {
        const seat = appState.seats.find(s => s?.id === p.id);
        if (seat) seat.cardCount = p.cardCount;
      }
    }
    showPanel('game-panel');
  });

  // Game aborted
  on('s_game_aborted', (data) => {
    appState.gameInProgress = false;
    appState.gamePhase = 'WAITING';
    showPanel('room-panel');
    showToast(data.reason || '游戏终止', 'error');
  });

  console.log('[App] Ready');
}

/** Apply room state from server */
function applyRoomState(data) {
  if (data.roomCode) appState.roomCode = data.roomCode;
  if (data.seats) appState.seats = data.seats;
  if (data.spectators) appState.spectators = data.spectators;
  if (data.readyPlayers) appState.readyPlayers = data.readyPlayers;
  if (data.gamePhase !== undefined) appState.gamePhase = data.gamePhase;
  if (data.gameInProgress !== undefined) appState.gameInProgress = data.gameInProgress;

  // Update room code display in header
  const codeDisplay = $('room-code-display');
  const codeStrong = codeDisplay?.querySelector('strong');
  if (codeDisplay && codeStrong && appState.roomCode) {
    codeDisplay.classList.remove('hidden');
    codeStrong.textContent = appState.roomCode;
  } else if (codeDisplay) {
    codeDisplay.classList.add('hidden');
  }
}

/** Request current room state from server and update UI */
function updateRoomFromEvent() {
  emit('c_get_room_state', {}, (resp) => {
    if (resp?.success && resp.roomState) {
      applyRoomState(resp.roomState);
      updateRoomUI(appState);
    }
  });
}

// ── Boot ──────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', init);
