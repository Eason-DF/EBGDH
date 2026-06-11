/**
 * Utility helpers — DOM shortcuts, formatting, etc.
 */

/** Shorthand for document.getElementById */
export function $(id) {
  return document.getElementById(id);
}

/** Shorthand for document.querySelector */
export function qs(sel, parent = document) {
  return parent.querySelector(sel);
}

/** Shorthand for document.querySelectorAll */
export function qsa(sel, parent = document) {
  return [...parent.querySelectorAll(sel)];
}

/** Create an element with optional class and text */
export function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Format a timestamp to HH:MM:SS */
export function formatTime(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

/** Clamp a value between min and max */
export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/** Linear interpolation */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Delay helper (Promise-based setTimeout) */
export function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** Debounce a function */
export function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/** Show a toast notification */
export function showToast(message, type = '') {
  const container = $('toast-container');
  if (!container) return;
  const toast = el('div', `toast ${type}`, message);
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

/** Panel switching */
export function showPanel(panelId) {
  qsa('.panel').forEach(p => p.classList.remove('active'));
  const panel = $(panelId);
  if (panel) panel.classList.add('active');
}
