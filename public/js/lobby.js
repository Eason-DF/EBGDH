/**
 * Lobby UI — create room, join room.
 */

import { $, showPanel, showToast } from './utils.js';
import { emitAsync, setPlayerId, getPlayerId } from './socket.js';
import { appState } from './app.js';

export function initLobby() {
  const btnCreate = $('btn-create');
  const btnJoin = $('btn-join');
  const createName = $('create-name');
  const joinName = $('join-name');
  const roomCodeInput = $('room-code-input');
  const errorEl = $('lobby-error');

  // Load saved name
  const savedName = localStorage.getItem('doudizhu_name');
  if (savedName) {
    createName.value = savedName;
    joinName.value = savedName;
  }

  // ── Create Room ──────────────────────────────────
  btnCreate.addEventListener('click', async () => {
    const name = createName.value.trim() || `玩家${Math.random().toString(36).slice(2, 6)}`;
    localStorage.setItem('doudizhu_name', name);
    errorEl.classList.add('hidden');

    btnCreate.disabled = true;
    btnCreate.textContent = '创建中...';

    const resp = await emitAsync('c_create_room', { playerName: name });

    btnCreate.disabled = false;
    btnCreate.textContent = '创建房间';

    if (!resp || !resp.success) {
      errorEl.textContent = resp?.error || '创建失败';
      errorEl.classList.remove('hidden');
      return;
    }

    setPlayerId(resp.playerId);
    appState.roomCode = resp.roomCode;
    appState.playerId = resp.playerId;

    if (resp.roomState) {
      Object.assign(appState, resp.roomState);
    }

    // Update header
    const codeDisplay = $('room-code-display');
    const codeStrong = codeDisplay?.querySelector('strong');
    if (codeDisplay && codeStrong) {
      codeDisplay.classList.remove('hidden');
      codeStrong.textContent = resp.roomCode;
    }

    showPanel('room-panel');
    showToast(`房间 ${resp.roomCode} 创建成功！`, 'success');

    // Import and update room UI
    const { updateRoomUI } = await import('./room.js');
    updateRoomUI(appState);
  });

  // ── Join Room ────────────────────────────────────
  btnJoin.addEventListener('click', async () => {
    const name = joinName.value.trim() || `玩家${Math.random().toString(36).slice(2, 6)}`;
    const code = roomCodeInput.value.trim().toUpperCase();
    localStorage.setItem('doudizhu_name', name);
    errorEl.classList.add('hidden');

    if (!code) {
      errorEl.textContent = '请输入房间码';
      errorEl.classList.remove('hidden');
      return;
    }

    btnJoin.disabled = true;
    btnJoin.textContent = '加入中...';

    const resp = await emitAsync('c_join_room', { roomCode: code, playerName: name });

    btnJoin.disabled = false;
    btnJoin.textContent = '加入房间';

    if (!resp || !resp.success) {
      errorEl.textContent = resp?.error || '加入失败';
      errorEl.classList.remove('hidden');
      return;
    }

    setPlayerId(resp.playerId);
    appState.roomCode = code;
    appState.playerId = resp.playerId;

    if (resp.roomState) {
      Object.assign(appState, resp.roomState);
    }

    // Update header
    const codeDisplay = $('room-code-display');
    const codeStrong = codeDisplay?.querySelector('strong');
    if (codeDisplay && codeStrong) {
      codeDisplay.classList.remove('hidden');
      codeStrong.textContent = code;
    }

    showPanel('room-panel');
    showToast('加入成功！', 'success');

    // Import and update room UI
    const { updateRoomUI } = await import('./room.js');
    updateRoomUI(appState);
  });

  // Enter key on room code input
  roomCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btnJoin.click();
  });
}
