/**
 * Room UI — seat grid, ready button, start game.
 */

import { $, qs, showPanel, showToast } from './utils.js';
import { emitAsync, emit, getPlayerId } from './socket.js';
import { appState } from './app.js';

const SEAT_LABELS = ['玩家1', '玩家2', '玩家3', '观战', '观战', '观战'];

export function initRoom() {
  const btnReady = $('btn-ready');
  const btnStart = $('btn-start');
  const btnLeave = $('btn-leave-room');

  btnReady.addEventListener('click', async () => {
    const myId = getPlayerId();
    const resp = await emitAsync('c_player_ready', {});
    console.log('[Ready] Response:', resp);
    if (resp && resp.success) {
      // Update local state directly (don't wait for broadcast)
      appState.readyPlayers = appState.readyPlayers.filter(id => id !== myId);
      if (resp.ready) appState.readyPlayers.push(myId);

      btnReady.textContent = resp.ready ? '取消准备' : '准备';
      btnReady.classList.toggle('btn-success', !resp.ready);
      btnReady.classList.toggle('btn-outline', resp.ready);
      updateRoomUI(appState);
      console.log('[Ready] Updated readyPlayers:', appState.readyPlayers, 'count:', appState.readyPlayers.length);
    }
  });

  btnStart.addEventListener('click', async () => {
    const resp = await emitAsync('c_start_game', {});
    if (resp && !resp.success) {
      showToast(resp.error || '无法开始游戏', 'error');
    }
  });

  const btnAddBot = $('btn-add-bot');
  btnAddBot?.addEventListener('click', async () => {
    const resp = await emitAsync('c_add_bot', {});
    if (resp && !resp.success) {
      showToast(resp.error || '无法添加机器人', 'error');
    } else if (resp && resp.success) {
      showToast('🤖 机器人已加入！', 'success');
      // Apply state from response immediately
      if (resp.roomState) {
        console.log('[Bot] Applying room state from addBot response:', resp.roomState);
        const { appState } = await import('./app.js');
        if (resp.roomState.seats) appState.seats = resp.roomState.seats;
        if (resp.roomState.readyPlayers) appState.readyPlayers = resp.roomState.readyPlayers;
        if (resp.roomState.gameInProgress !== undefined) appState.gameInProgress = resp.roomState.gameInProgress;
        if (resp.roomState.gamePhase) appState.gamePhase = resp.roomState.gamePhase;
        if (resp.roomState.roomCode) appState.roomCode = resp.roomState.roomCode;
        if (resp.roomState.roundCount !== undefined) appState.roundCount = resp.roomState.roundCount;
        console.log('[Bot] Updated appState:', {
          seats: appState.seats?.map(s => s?.name),
          readyPlayers: appState.readyPlayers,
          gameInProgress: appState.gameInProgress
        });
      }
      // Force UI update
      updateRoomUI(appState);
    }
  });

  btnLeave.addEventListener('click', async () => {
    await emitAsync('c_leave_room', {});
    // Clear state
    appState.roomCode = null;
    appState.seats = [];
    const codeDisplay = $('room-code-display');
    if (codeDisplay) codeDisplay.classList.add('hidden');
    showPanel('lobby-panel');
    showToast('已离开房间');
  });
}

/**
 * Render the room UI from appState.
 */
export function updateRoomUI(state) {
  const seatsGrid = qs('#room-panel .seats-grid');
  if (!seatsGrid) return;

  // Update room code title
  const codeTitle = $('room-code-title');
  if (codeTitle) codeTitle.textContent = state.roomCode || '';

  // Update round badge
  const roundBadge = $('room-round');
  if (roundBadge) {
    roundBadge.textContent = state.roundCount ? `第${state.roundCount}局` : '';
  }

  // Render seats
  seatsGrid.innerHTML = '';
  const myId = getPlayerId();
  const mySeat = state.seats?.findIndex(s => s?.id === myId) ?? -1;
  const isActive = mySeat >= 0 && mySeat < 3;

  for (let i = 0; i < 6; i++) {
    const seatData = state.seats?.[i];
    const seatEl = document.createElement('div');
    seatEl.className = 'seat';

    if (!seatData) {
      seatEl.classList.add('empty');
      seatEl.innerHTML = `
        <span class="seat-label">${SEAT_LABELS[i]}</span>
        <span class="seat-name" style="color:var(--text-dim)">空位</span>
      `;
    } else {
      if (i < 3) seatEl.classList.add('active-seat');
      else seatEl.classList.add('spectator-seat');
      if (seatData.isBot) seatEl.classList.add('bot-seat');

      const isMe = seatData.id === myId;
      const isBot = seatData.isBot || false;
      const readyMark = state.readyPlayers?.includes(seatData.id) ? ' ✅' : '';
      const botMark = isBot ? ' 🤖' : '';

      seatEl.innerHTML = `
        <span class="seat-label">${SEAT_LABELS[i]}${isMe ? ' (你)' : ''}</span>
        <span class="seat-name">${seatData.name}${readyMark}${botMark}</span>
        ${seatData.role ? `<span class="seat-role">${seatData.role === 'LANDLORD' ? '地主' : '农民'}</span>` : ''}
        ${seatData.totalScore !== undefined ? `<span style="font-size:0.8rem;color:var(--text-dim)">${seatData.totalScore >= 0 ? '+' : ''}${seatData.totalScore}分</span>` : ''}
      `;
    }

    seatsGrid.appendChild(seatEl);
  }

  // Show/hide controls based on active/spectator
  const btnReady = $('btn-ready');
  const btnStart = $('btn-start');
  const spectatorInfo = qs('#room-panel .spectator-info');

  if (isActive && !state.gameInProgress) {
    btnReady?.classList.remove('hidden');
    btnStart?.classList.remove('hidden');
    spectatorInfo?.classList.add('hidden');

    // If all active players ready and I'm one of them, enable start
    const readyCount = state.readyPlayers?.length || 0;
    console.log('[updateRoomUI] isActive:', isActive, 'gameInProgress:', state.gameInProgress, 'readyCount:', readyCount, 'readyPlayers:', state.readyPlayers);
    if (btnStart) {
      btnStart.disabled = readyCount < 3;
      console.log('[updateRoomUI] btnStart.disabled:', btnStart.disabled);
    }
  } else if (!isActive && !state.gameInProgress) {
    btnReady?.classList.add('hidden');
    btnStart?.classList.add('hidden');
    spectatorInfo?.classList.remove('hidden');
  } else {
    btnReady?.classList.add('hidden');
    btnStart?.classList.add('hidden');
  }

  // Bot button visibility
  const btnAddBot = $('btn-add-bot');
  if (btnAddBot) {
    const activeFilled = (state.seats || []).filter((s, i) => s && i < 3).length >= 3;
    btnAddBot.classList.toggle('hidden', activeFilled || state.gameInProgress);
  }
}
