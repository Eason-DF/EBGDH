/**
 * Socket.IO client wrapper — manages connection, reconnection, event dispatch.
 *
 * Exports a singleton `socket` and `emitAsync`/`on`/`off` helpers.
 * Server events are dispatched to the App module via a callback registry.
 */

import { showToast } from './utils.js';

// The Socket.IO client is loaded via <script> tag and available as global `io`
const socket = io({
  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 10000,
});

let playerId = null;

// Event callback registry: Map<eventName, Set<callback>>
const listeners = new Map();

// ── Connection events ───────────────────────────────────

socket.on('connect', () => {
  console.log('[Socket] Connected:', socket.id);
  updateConnectionStatus(true);
  dispatch('connection_ready');
});

socket.on('disconnect', () => {
  console.log('[Socket] Disconnected');
  updateConnectionStatus(false);
});

socket.on('connect_error', (err) => {
  console.error('[Socket] Connection error:', err.message);
});

// ── Server event relay ──────────────────────────────────

// All s_* events are relayed to registered listeners
socket.onAny((eventName, ...args) => {
  if (eventName.startsWith('s_')) {
    const handlerName = eventName; // Keep full event name e.g. 's_room_created'
    dispatch(handlerName, ...args);
  }
});

// ── Public API ──────────────────────────────────────────

/** Emit an event to server and await callback response */
export function emitAsync(event, data) {
  return new Promise((resolve) => {
    socket.emit(event, data, (response) => {
      resolve(response);
    });
  });
}

/** Emit an event to server (fire-and-forget) */
export function emit(event, data) {
  socket.emit(event, data);
}

/** Register a listener for a specific server event */
export function on(event, callback) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(callback);
  return () => listeners.get(event)?.delete(callback); // Return unsubscribe function
}

/** Remove a listener */
export function off(event, callback) {
  listeners.get(event)?.delete(callback);
}

/** Get current player ID */
export function getPlayerId() {
  return playerId;
}

/** Set player ID */
export function setPlayerId(id) {
  playerId = id;
}

// ── Internal ────────────────────────────────────────────

function dispatch(event, ...args) {
  const handlers = listeners.get(event);
  if (handlers) {
    for (const fn of handlers) {
      try { fn(...args); } catch (err) { console.error(`[Socket] Error in ${event}:`, err); }
    }
  }
}

function updateConnectionStatus(connected) {
  const dot = document.getElementById('connection-status');
  if (dot) {
    dot.classList.toggle('connected', connected);
    dot.classList.toggle('disconnected', !connected);
    dot.title = connected ? '已连接' : '连接断开';
  }
}

export { socket };
