// The Vitals OS app mark (Jod) for the small windows: the same drawings as packages/design-system/brand/vitals-os
// (app-tile.svg from 32 px, app-small.svg below), as a string built from constants only, so it is safe for innerHTML.
const TILE = '<path fill-rule="evenodd" fill="#F5F1E8" d="M0 22.5 L96 22.5 L96 31.5 L56.5 31.5 L37.89 78.02 A1.5 1.5 0 0 1 35.11 78.02 L16.5 31.5 L0 31.5 Z M28.5 31.5 L44.5 31.5 L37.43 49.18 A1 1 0 0 1 35.57 49.18 Z"/><circle cx="73" cy="45.5" r="8" fill="#E2491F"/>';
const SMALL = '<path fill-rule="evenodd" fill="#F5F1E8" d="M0 24 L96 24 L96 36 L60 36 L33 84 L6 36 L0 36 Z M18 36 L48 36 L33 62.67 Z"/><circle cx="75" cy="54" r="10" fill="#E2491F"/>';

/** The mark at a CSS size. It stands beside the name, so it is hidden from screen readers. */
export function markSvg(size = 44) {
  const px = Math.max(16, Math.round(Number(size) || 44));
  return `<svg class="vitals-mark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="${px}" height="${px}" aria-hidden="true" focusable="false"><rect width="96" height="96" rx="21.5" fill="#231F6E"/>${px < 32 ? SMALL : TILE}</svg>`;
}
