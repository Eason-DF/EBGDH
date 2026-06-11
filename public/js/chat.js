/**
 * Chat UI — toggle, send, receive messages.
 */

import { $, el, formatTime } from './utils.js';
import { on, emit, getPlayerId } from './socket.js';

let chatOpen = false;

export function initChat() {
  const toggle = $('chat-toggle');
  const body = $('chat-body');
  const input = $('chat-input');
  const sendBtn = $('chat-send');
  const messagesContainer = $('chat-messages');

  // Toggle chat panel
  toggle.addEventListener('click', () => {
    chatOpen = !chatOpen;
    body.classList.toggle('hidden', !chatOpen);
  });

  // Send message
  function sendMessage() {
    const text = input.value.trim();
    if (!text) return;
    emit('c_chat_message', { message: text }, (resp) => {
      if (resp && !resp.success) {
        console.warn('Chat send failed:', resp.error);
      }
    });
    input.value = '';
  }

  sendBtn.addEventListener('click', sendMessage);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendMessage();
  });

  // Receive messages
  on('s_chat_message', (data) => {
    const msgEl = el('div', 'chat-msg');
    const nameEl = el('span', 'msg-name', data.playerName);
    const timeEl = el('span', 'msg-time', formatTime(data.timestamp));
    const textEl = document.createTextNode(data.text);

    msgEl.appendChild(nameEl);
    msgEl.appendChild(textEl);
    msgEl.appendChild(timeEl);

    messagesContainer.appendChild(msgEl);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;

    // Limit messages
    while (messagesContainer.children.length > 100) {
      messagesContainer.firstChild.remove();
    }
  });

  // System messages for game events
  on('s_bid_made', (data) => {
    const playerName = getPlayerNameFromSeat(data.playerId);
    const bidText = data.bid === 0 ? '不叫' : `${data.bid}分`;
    addSystemMessage(`${playerName}: ${bidText}`);
  });

  on('s_bidding_end', (data) => {
    if (!data.landlordId) return;
    const playerName = getPlayerNameFromSeat(data.landlordId);
    addSystemMessage(`${playerName} 成为地主！`);
  });

  on('s_play_result', (data) => {
    const playerName = getPlayerNameFromSeat(data.playerId);
    if (data.trickType === 'PASS') {
      addSystemMessage(`${playerName}: 不出`);
    } else {
      addSystemMessage(`${playerName} 出了 ${data.trickType === 'ROCKET' ? '🚀火箭' : data.trickType === 'BOMB' ? '💣炸弹' : (data.cards?.length || 0) + '张牌'}`);
    }
  });

  on('s_round_end', (data) => {
    addSystemMessage(`🏆 ${data.winnerName} 获胜！倍数 ×${data.multiplier}`);
  });
}

function addSystemMessage(text) {
  const messagesContainer = $('chat-messages');
  if (!messagesContainer) return;
  const msgEl = el('div', 'chat-msg system', text);
  messagesContainer.appendChild(msgEl);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

/** Get player name from seat data (from appState) */
function getPlayerNameFromSeat(playerId) {
  // This is a simplified lookup — the full implementation would use appState
  return `玩家${playerId?.slice(-4) || ''}`;
}
