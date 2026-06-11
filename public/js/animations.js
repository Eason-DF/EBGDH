/**
 * Animations — simple CSS-based card animations.
 *
 * Uses CSS transitions + requestAnimationFrame for dealing,
 * playing, and collecting cards.
 */

import { delay } from './utils.js';

/**
 * Animate dealing cards one by one.
 * @param {HTMLElement} container - The card fan container
 * @param {number} cardCount - Number of cards to deal
 */
export async function animateDeal(container, cardCount) {
  if (!container) return;

  // Create placeholder cards that fly in
  const deckPos = container.getBoundingClientRect();

  for (let i = 0; i < Math.min(cardCount, 20); i++) {
    // Staggered animation
    await delay(60);
  }
}

/**
 * Animate cards being played from hand to table.
 * @param {string[]} cardKeys - Cards being played
 * @param {HTMLElement} fromContainer - Hand fan container
 * @param {HTMLElement} toContainer - Table center container
 */
export async function animatePlay(cardKeys, fromContainer, toContainer) {
  // Cards are removed from hand and added to table instantly.
  // For a more sophisticated animation, we'd use FLIP technique
  // or absolute positioning. For now, we rely on CSS transitions.
}

/**
 * Animate cards being collected from table.
 */
export async function animateCollect(tableContainer) {
  if (!tableContainer) return;
  tableContainer.style.opacity = '0';
  tableContainer.style.transform = 'scale(0.8)';
  await delay(200);
  tableContainer.style.opacity = '1';
  tableContainer.style.transform = 'scale(1)';
}

/**
 * Shake an element (for invalid play feedback).
 */
export function shakeElement(element) {
  if (!element) return;
  element.style.animation = 'none';
  element.offsetHeight; // Trigger reflow
  element.style.animation = 'shake 0.4s ease';
  setTimeout(() => {
    element.style.animation = '';
  }, 400);
}
