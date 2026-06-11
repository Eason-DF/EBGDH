/**
 * Game UI — card fan, play/pass, bidding, round end overlay.
 *
 * This is the main gameplay UI module. It receives server events
 * and updates the DOM accordingly.
 */

import { $, qs, qsa, el, showToast } from './utils.js';
import { on, emit, emitAsync, getPlayerId } from './socket.js';
import { createCardElement, createMiniCard, sortCardKeys } from './cardRenderer.js';
import { appState } from './app.js';
import { updateRoomUI } from './room.js';

// Local game state
let myHand = [];              // Card keys in my hand
let myRole = null;            // 'LANDLORD' | 'FARMER'
let selectedCards = new Set(); // Set of card keys currently selected
let isMyTurn = false;
let playerOrder = [];         // [seat0_id, seat1_id, seat2_id]
let currentTurnId = null;
let lastPlayInfo = null;      // Last play on table
let gameActive = false;

// Countdown timer
let countdownInterval = null;
let countdownEnd = 0;
const PLAY_TIMEOUT = 30000;
const BID_TIMEOUT = 20000;

export function initGame() {
  // Play button
  $('btn-play')?.addEventListener('click', handlePlay);
  // Pass button
  $('btn-pass')?.addEventListener('click', handlePass);
  // Bidding buttons
  qsa('.bid-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const bid = parseInt(btn.dataset.bid);
      handleBid(bid);
    });
  });

  // ── Server Event Handlers ──────────────────────────

  on('s_game_dealing', (data) => {
    gameActive = true;
    myHand = data.hand || [];
    myRole = null;
    selectedCards.clear();
    playerOrder = data.playerOrder || [];

    // Set up opponents
    setupOpponents();

    // Render hand
    renderHand();

    // Show dealing animation
    if (!data.spectating) {
      showToast('发牌中...');
    }
  });

  on('s_bidding_turn', (data) => {
    const myId = getPlayerId();
    const isMine = data.currentBidder === myId;

    const overlay = $('bidding-overlay');
    const prompt = $('bidding-prompt');

    if (overlay) {
      overlay.classList.remove('hidden');

      if (isMine) {
        startCountdown(BID_TIMEOUT);
        prompt.textContent = `轮到你了！当前最高: ${data.currentHighBid || 0}分`;
        qsa('.bid-btn').forEach(b => {
          const bidVal = parseInt(b.dataset.bid);
          b.disabled = bidVal > 0 && bidVal <= (data.currentHighBid || 0);
        });
      } else {
        stopCountdown();
        const bidderName = getPlayerName(data.currentBidder);
        prompt.textContent = `等待 ${bidderName} 叫地主...`;
        qsa('.bid-btn').forEach(b => b.disabled = true);
      }
    }
  });

  on('s_bid_made', (data) => {
    // Chat handles the system message
  });

  on('s_bidding_end', (data) => {
    $('bidding-overlay')?.classList.add('hidden');

    // Update all role badges
    const myId = getPlayerId();
    for (const pid of playerOrder) {
      const role = pid === data.landlordId ? 'LANDLORD' : 'FARMER';
      if (pid === myId) {
        myRole = role;
        updateMyRoleDisplay();
      } else {
        updateOpponentRole(pid, role);
      }
    }

    // Show kitty
    if (data.kitty && data.kitty.length) {
      showKitty(data.kitty);
    }
  });

  on('s_redeal', (data) => {
    $('bidding-overlay')?.classList.add('hidden');
    showToast(data.reason || '重新发牌');
  });

  on('s_hand_update', (data) => {
    // Update own card count in appState
    const myId = getPlayerId();
    const mySeat = appState.seats?.find(s => s?.id === myId);
    if (mySeat && data.hand) mySeat.cardCount = data.hand.length;

    if (data.hand) {
      myHand = sortCardKeys(data.hand);
    }
    if (data.role) {
      myRole = data.role;
      updateMyRoleDisplay();
    }
    renderHand();
    updateOpponentCardCounts();
  });

  on('s_turn_start', (data) => {
    currentTurnId = data.playerId;
    lastPlayInfo = data.lastPlay;
    isMyTurn = data.playerId === getPlayerId();

    updateTurnIndicator();
    updateTableCenter();

    if (isMyTurn) {
      startCountdown(PLAY_TIMEOUT);
      if (data.isNewTrick) {
        selectedCards.clear();
        renderHand();
      }
    } else {
      stopCountdown();
    }

    updateActionButtons();
  });

  on('s_play_result', (data) => {
    // Update card count in appState for the player who just played
    const seatData = appState.seats?.find(s => s?.id === data.playerId);
    if (seatData) seatData.cardCount = data.cardsRemaining;

    if (data.trickType === 'PASS') {
      if (data.playerId !== getPlayerId()) {
        showToast(`${getPlayerName(data.playerId)}: 不出`);
      }
    } else {
      if (data.playerId !== getPlayerId()) {
        showPlayedCards(data.playerId, data.cards, data.trickType);
      } else {
        selectedCards.clear();
      }
      lastPlayInfo = {
        cards: data.cards,
        type: data.trickType,
        playerId: data.playerId,
      };
    }

    updateTableCenter();
    updateOpponentCardCounts();
  });

  on('s_trick_end', (data) => {
    // Clear table
    lastPlayInfo = null;
    $('played-cards-row').innerHTML = '';
    updateTableCenter();
  });

  on('s_round_end', (data) => {
    stopCountdown();
    gameActive = false;
    isMyTurn = false;
    updateActionButtons();

    // Show round end overlay
    showRoundEnd(data);

    // After display period, go back to room
    setTimeout(() => {
      $('round-end-overlay')?.classList.add('hidden');
      // Update room state
      emit('c_get_room_state', {}, (resp) => {
        if (resp?.success && resp.roomState) {
          Object.assign(appState, resp.roomState);
          updateRoomUI(appState);
        }
      });
    }, 10000);
  });

  on('s_suggestions', (data) => {
    // Highlight suggested cards
    if (data.suggestions && data.suggestions.length > 0 && isMyTurn) {
      // Auto-select first suggestion
      const suggestion = data.suggestions[0];
      selectedCards = new Set(suggestion);
      renderHand();
    }
  });

  on('s_game_aborted', (data) => {
    stopCountdown();
    gameActive = false;
    isMyTurn = false;
    $('bidding-overlay')?.classList.add('hidden');
    $('round-end-overlay')?.classList.add('hidden');
  });
}

// ── Hand Rendering ─────────────────────────────────────

function renderHand() {
  const fan = $('card-fan');
  if (!fan) return;

  fan.innerHTML = '';

  const sorted = sortCardKeys(myHand);

  sorted.forEach((key, index) => {
    const isSelected = selectedCards.has(key);
    const cardEl = createCardElement(key, {
      compact: sorted.length > 15,
      onClick: () => {
        if (!isMyTurn || !gameActive) return;
        if (isSelected) {
          selectedCards.delete(key);
        } else {
          selectedCards.add(key);
        }
        renderHand();
        updateActionButtons();
      },
    });

    if (isSelected) cardEl.classList.add('selected');

    // Fan layout: slight rotation
    const total = sorted.length;
    const maxRotation = Math.min(15, total * 0.6);
    const mid = (total - 1) / 2;
    const rotation = total > 1 ? ((index - mid) / mid) * maxRotation : 0;

    cardEl.style.transform = isSelected
      ? `rotate(${rotation}deg) translateY(-18px)`
      : `rotate(${rotation}deg)`;

    cardEl.style.marginLeft = index > 0 ? `${total > 15 ? -22 : total > 10 ? -16 : -8}px` : '0';

    fan.appendChild(cardEl);
  });
}

// ── Opponents ──────────────────────────────────────────

function setupOpponents() {
  const myId = getPlayerId();
  const myIdx = playerOrder.indexOf(myId);
  if (myIdx < 0) return;

  // Determine opponent positions
  const leftIdx = (myIdx + 1) % 3;
  const rightIdx = (myIdx + 2) % 3;

  setupOpponentSlot('opponent-left', playerOrder[leftIdx], leftIdx);
  setupOpponentSlot('opponent-right', playerOrder[rightIdx], rightIdx);
}

function setupOpponentSlot(elementId, playerId, seatIdx) {
  const area = $(elementId);
  if (!area) return;

  const nameEl = area.querySelector('.player-name');
  if (nameEl) nameEl.textContent = getPlayerName(playerId);

  // Store playerId so we can update role later
  area.dataset.playerId = playerId;

  const roleEl = area.querySelector('.player-role-badge');
  if (roleEl) roleEl.textContent = '';
}

/** Update the role badge for a specific opponent player */
function updateOpponentRole(playerId, role) {
  const area = qs(`.opponent-area[data-player-id="${playerId}"]`);
  if (!area) return;

  const roleEl = area.querySelector('.player-role-badge');
  if (roleEl) {
    roleEl.textContent = role === 'LANDLORD' ? '👑 地主' : '🌾 农民';
    roleEl.className = `player-role-badge ${role === 'LANDLORD' ? 'landlord' : 'farmer'}`;
  }
}

function updateOpponentCardCounts() {
  const myId = getPlayerId();
  const myIdx = playerOrder.indexOf(myId);
  if (myIdx < 0) return;

  const leftPid = playerOrder[(myIdx + 1) % 3];
  const rightPid = playerOrder[(myIdx + 2) % 3];

  updateOpponentCards('opponent-left', leftPid);
  updateOpponentCards('opponent-right', rightPid);
}

function updateOpponentCards(elementId, playerId) {
  const area = $(elementId);
  if (!area) return;

  const cardsContainer = area.querySelector('.opponent-cards');
  const countBadge = area.querySelector('.card-count-badge');

  // We don't know the opponent's actual hand, just the count
  // The count comes from the public player data in appState
  const seatData = appState.seats?.find(s => s?.id === playerId);
  const count = seatData?.cardCount || 0;

  if (countBadge) countBadge.textContent = count <= 10 ? `${count}张` : '';
}

// ── Table Center ───────────────────────────────────────

function updateTableCenter() {
  const row = $('played-cards-row');
  const info = $('trick-info');
  if (!row) return;

  row.innerHTML = '';

  if (!lastPlayInfo) {
    if (info) info.textContent = '';
    return;
  }

  // Show last play
  const spot = el('div', 'played-spot');
  const label = el('span', 'spot-label', getPlayerName(lastPlayInfo.playerId));
  const cardsDiv = el('div', 'spot-cards');

  if (lastPlayInfo.cards && lastPlayInfo.cards.length > 0) {
    lastPlayInfo.cards.forEach(key => {
      cardsDiv.appendChild(createCardElement(key, { compact: true }));
    });
  }

  spot.appendChild(label);
  spot.appendChild(cardsDiv);
  row.appendChild(spot);

  if (info && lastPlayInfo.type) {
    const typeNames = {
      SINGLE: '单张', PAIR: '对子', TRIPLE: '三条', TRIPLE_ONE: '三带一', TRIPLE_TWO: '三带二',
      STRAIGHT: '顺子', CONSECUTIVE_PAIRS: '连对', AIRPLANE: '飞机', AIRPLANE_ONE: '飞机带单',
      AIRPLANE_TWO: '飞机带双', BOMB: '💣炸弹', ROCKET: '🚀火箭',
      QUAD_TWO_SINGLES: '四带二单', QUAD_TWO_PAIRS: '四带二对',
    };
    info.textContent = typeNames[lastPlayInfo.type] || lastPlayInfo.type;
  }
}

// ── Turn Indicator ─────────────────────────────────────

function updateTurnIndicator() {
  const indicator = qs('.turn-indicator');
  if (indicator) {
    if (isMyTurn) {
      indicator.textContent = '⚡ 轮到你了';
      indicator.style.display = '';
    } else if (currentTurnId) {
      indicator.textContent = `等待 ${getPlayerName(currentTurnId)}...`;
      indicator.style.display = '';
    } else {
      indicator.style.display = 'none';
    }
  }
}

function updateMyRoleDisplay() {
  const roleEl = qs('.my-role');
  if (roleEl) {
    roleEl.textContent = myRole === 'LANDLORD' ? '👑 地主' : myRole === 'FARMER' ? '🌾 农民' : '';
  }
  const roleBadge = roleEl;
  if (roleBadge) {
    roleBadge.className = `my-role player-role-badge ${myRole === 'LANDLORD' ? 'landlord' : 'farmer'}`;
  }
}

// ── Action Buttons ─────────────────────────────────────

function updateActionButtons() {
  const btnPlay = $('btn-play');
  const btnPass = $('btn-pass');

  if (!isMyTurn || !gameActive) {
    if (btnPlay) btnPlay.disabled = true;
    if (btnPass) btnPass.disabled = true;
  } else {
    if (btnPlay) btnPlay.disabled = selectedCards.size === 0;
    if (btnPass) btnPass.disabled = lastPlayInfo === null;
  }
}

// ── Play/Pass/Hint Handlers ────────────────────────────

async function handlePlay() {
  if (selectedCards.size === 0) return;
  stopCountdown();

  const cards = [...selectedCards];
  const resp = await emitAsync('c_play_cards', { cards });

  if (resp && !resp.success) {
    showToast(resp.error || '出牌无效', 'error');
  } else {
    // Success — hand will be updated via s_hand_update
    myHand = myHand.filter(k => !selectedCards.has(k));
    selectedCards.clear();
    renderHand();
    updateActionButtons();
  }
}

async function handlePass() {
  stopCountdown();
  const resp = await emitAsync('c_pass', {});

  if (resp && !resp.success) {
    showToast(resp.error || '无法过牌', 'error');
  }
}

async function handleBid(bid) {
  const resp = await emitAsync('c_bid', { bid });

  if (resp && !resp.success) {
    showToast(resp.error || '叫分无效', 'error');
  } else {
    $('bidding-overlay')?.classList.add('hidden');
    qsa('.bid-btn').forEach(b => b.disabled = true);
  }
}

// ── Kitty Display ──────────────────────────────────────

function showKitty(kittyKeys) {
  // Show kitty cards briefly in the table center
  const row = $('played-cards-row');
  if (!row) return;

  const spot = el('div', 'played-spot');
  const label = el('span', 'spot-label', '底牌');
  const cardsDiv = el('div', 'spot-cards');

  kittyKeys.forEach(key => {
    cardsDiv.appendChild(createCardElement(key, { compact: true }));
  });

  spot.appendChild(label);
  spot.appendChild(cardsDiv);
  row.innerHTML = '';
  row.appendChild(spot);

  // Clear after 3 seconds
  setTimeout(() => {
    if (row.querySelector('.spot-label')?.textContent === '底牌') {
      row.innerHTML = '';
    }
  }, 3000);
}

// ── Round End Overlay ──────────────────────────────────

function showRoundEnd(data) {
  const overlay = $('round-end-overlay');
  if (!overlay) return;

  overlay.classList.remove('hidden');

  const title = $('round-end-title');
  if (title) {
    title.textContent = data.isLandlordWin ? '👑 地主胜利！' : '🌾 农民胜利！';
  }

  const detail = $('round-end-detail');
  if (detail) {
    const parts = [];
    parts.push(`底分: ×${data.bidMultiplier}`);
    if (data.bombCount > 0) parts.push(`炸弹: ${data.bombCount}个 (×${Math.pow(2, data.bombCount)})`);
    if (data.isSpring) parts.push('春天! ×2');
    parts.push(`总倍数: ×${data.multiplier}`);
    detail.textContent = parts.join(' | ');
  }

  const scores = $('round-end-scores');
  if (scores && data.scores) {
    scores.innerHTML = data.scores.map(s => `
      <div class="round-end-score-row ${s.playerId === data.winnerId ? 'winner' : ''}">
        <span>${s.name} ${s.playerId === data.winnerId ? '🏆' : ''}</span>
        <span class="${s.roundScore >= 0 ? 'score-positive' : 'score-negative'}">
          ${s.roundScore >= 0 ? '+' : ''}${s.roundScore} (总: ${s.totalScore >= 0 ? '+' : ''}${s.totalScore})
        </span>
      </div>
    `).join('');
  }
}

// ── Helpers ────────────────────────────────────────────

function getPlayerName(playerId) {
  const myId = getPlayerId();
  if (playerId === myId) return '我';

  const seatData = appState.seats?.find(s => s?.id === playerId);
  return seatData?.name || `玩家${playerId?.slice(-4) || ''}`;
}

function showPlayedCards(playerId, cards, type) {
  // Cards are already shown via updateTableCenter
  // This can be enhanced with animations
  if (type === 'BOMB' || type === 'ROCKET') {
    showToast(`${getPlayerName(playerId)}: ${type === 'ROCKET' ? '🚀火箭！' : '💣炸弹！'}`);
  }
}

// ── Countdown Timer ────────────────────────────────────────────

function startCountdown(timeoutMs) {
  stopCountdown();
  const timerEl = $('countdown-timer');
  if (!timerEl) return;

  countdownEnd = Date.now() + timeoutMs;
  timerEl.classList.remove('hidden');

  updateCountdownDisplay();

  countdownInterval = setInterval(() => {
    updateCountdownDisplay();
    if (Date.now() >= countdownEnd) {
      stopCountdown();
    }
  }, 200);
}

function updateCountdownDisplay() {
  const timerEl = $('countdown-timer');
  if (!timerEl) return;

  const remaining = Math.max(0, countdownEnd - Date.now());
  const seconds = Math.ceil(remaining / 1000);
  timerEl.textContent = `${seconds}s`;

  timerEl.classList.toggle('urgent', seconds <= 5);
}

function stopCountdown() {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
  const timerEl = $('countdown-timer');
  if (timerEl) {
    timerEl.classList.add('hidden');
  }
}
