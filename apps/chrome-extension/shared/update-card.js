import { markSvg } from './mark.js';
export function updateCard(root, { update, installLabel = 'Install and restart', onInstall, onLater, busy = false, hint = '', showPip = true }) {
  const card = document.createElement('section'); card.className = 'pc-update'; card.setAttribute('aria-label', 'Vitals OS update');
  const pip = document.createElement('div'); pip.innerHTML = markSvg(36);
  const text = document.createElement('p'); text.textContent = `A new version of Vitals OS is ready. What's new: ${update.notes}`;
  if (showPip) card.append(pip);
  card.append(text);
  if (hint) card.append(Object.assign(document.createElement('p'), { className: 'muted', textContent: hint }));
  for (const [label, handler, primary] of [[installLabel, onInstall, true], ['Later', onLater, false]]) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: primary ? 'pc-btn pc-primary' : 'pc-btn', textContent: label, disabled: busy });
    b.addEventListener('click', handler); card.append(b);
  }
  root.append(card);
}
