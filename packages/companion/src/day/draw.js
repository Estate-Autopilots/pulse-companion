// One part of a page that is drawn again only when what it says has changed, so nothing flickers while the day is read again and again.
// Who stands on something in it with the keyboard keeps standing there.
import { h } from '../kit/dom.js';

export function part(tag, props) {
  const node = h(tag, { ...props, hidden: true });
  let was = 'null';
  return { node,
    /** `model`: plain facts, or null for nothing. `make(model)` answers nodes. True: it was drawn. */
    draw(model, make) {
      const is = JSON.stringify(model ?? null);
      if (is === was) return false;
      was = is;
      const at = node.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      node.hidden = model === null || model === undefined;
      node.replaceChildren(...(node.hidden ? [] : [make(model)].flat(Infinity).filter(Boolean)));
      if (at) node.querySelector(`[data-key="${CSS.escape(at)}"]`)?.focus({ preventScroll: true });
      return true;
    } };
}
/** Up and Down go from one thing of a list to the next; Home and End to its ends. */
export function arrows(event, list) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key], all = [...list.querySelectorAll('button:not(:disabled)')], at = all.indexOf(document.activeElement);
  if (!all.length || (step === undefined && event.key !== 'Home' && event.key !== 'End')) return;
  event.preventDefault();
  const to = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : at < 0 ? 0 : Math.min(all.length - 1, Math.max(0, at + step));
  all[to].focus();
}
