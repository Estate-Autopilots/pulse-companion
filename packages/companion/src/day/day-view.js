// Today under the check-in: what to do next, late things first, three of them and "N more". A tap opens the task in its place.
import { h, icon } from '../kit/dom.js';
import { arrows, part } from './draw.js';
import { mountTask } from './task-view.js';

/**
 * `desk`: desk.js. `openPage(href)`: a page of Vitals OS in its own window. `openLink(url)`: a link of a task in the browser, a promise.
 * `layout(taskOpen)`: whether a task stands there alone. `resized()`: the page may have another height. `quiet()`: the card above says
 * already that there is no connection, or that it is still waiting for one; without anything to show the list then says nothing.
 * `told()`: another line of the page says that the connection is gone, so the list does not.
 */
export function mountDay(host, { desk, openPage, openLink, layout = () => {}, resized = () => {}, quiet = () => false, told = () => false }) {
  const spoken = h('p', { class: 'v-sr', role: 'status' });
  const head = part('header', { class: 'vd-head' }), rows = part('ul', { class: 'vd-list', onkeydown: (event) => arrows(event, rows.node) }), more = part('div', { class: 'vd-end' });
  const list = h('section', { class: 'v vd', 'aria-label': 'What to do next' }, head.node, rows.node, more.node), page = h('div');
  host.setAttribute('aria-live', 'off');
  host.replaceChildren(list, page, spoken);
  let open = null, from = null, top = 0;
  const say = (words) => { spoken.textContent = ''; requestAnimationFrame(() => { spoken.textContent = words; }); };
  const scroller = () => host.closest('#app') ?? document.scrollingElement;

  const task = mountTask(page, { say, resized, openLink,
    close: () => { desk.close(); draw(); }, page: (href) => openPage(href), show,
    start: () => desk.task.start(), done: () => desk.task.done(), undo: () => { desk.task.undo(); say('It is not marked as done.'); },
    handIn: (url, note) => desk.task.handIn(url, note), block: (reason) => desk.task.block(reason), again: (id) => desk.task.again(id), drop: (id) => desk.task.drop(id), refresh: () => void desk.task.refresh() });
  function show(id) { if (!open) { from = id; top = scroller()?.scrollTop ?? 0; } desk.show(id); draw(); }

  const ghost = () => [0, 1, 2].map((i) => h('li', { class: 'vd-row vd-coming', 'aria-hidden': 'true' }, h('span', { class: 'v-ghost vd-g-icon' }), h('span', { class: 'vd-text' }, h('span', { class: 'v-ghost vd-g-title', dataset: { i } }), h('span', { class: 'v-ghost vd-g-sub', dataset: { i } }))));
  function line(row) {
    const said = [row.title, row.sub, row.side].filter(Boolean).join(', ') + (row.task ? '' : ', opens in Vitals OS');
    return h('li', null, h('button', { class: 'vd-row', type: 'button', 'aria-label': said, dataset: { key: row.id }, onclick: () => row.task ? show(row.task) : openPage(row.href) },
      h('span', { class: 'vd-icon', dataset: { tone: row.tone } }, icon(row.icon, 20)),
      h('span', { class: 'vd-text' }, h('span', { class: 'v-title vd-title' }, row.title), row.sub ? h('span', { class: 'v-mute vd-sub' }, row.sub) : null),
      h('span', { class: 'vd-side v-num', dataset: { tone: row.tone } }, row.side)));
  }
  function draw() {
    const it = desk.view(), was = open, reading = !!it.task;
    open = it.task?.id ?? null;
    host.hidden = !it.shown || (!reading && !it.rows?.length && quiet());
    list.hidden = reading; page.hidden = !reading;
    layout(reading);
    if (reading) {
      task.draw(it.task);
      if (open !== was) { const at = scroller(); if (at) at.scrollTop = 0; task.focus(); }
    } else if (was) task.draw(null);
    if (!reading) {
      const fold = () => { const at = scroller()?.scrollTop; desk.unfold(); draw(); if (at !== undefined && scroller()) scroller().scrollTop = at; };
      head.draw({ note: it.note?.cut && told() ? null : it.note, more: it.rows?.length ? it.more : 0, whole: it.whole }, (its) => [h('h2', { class: 'v-head' }, 'Next'),
        its.note ? h('span', { class: 'v-mute vd-note' }, icon(its.note.cut ? 'cut' : 'clock', 16), its.note.text) : null,
        its.more ? h('button', { class: 'v-btn vd-more', type: 'button', 'aria-expanded': String(its.whole), dataset: { key: 'more' }, onclick: fold }, its.whole ? 'Show less' : `${its.more} more`, icon(its.whole ? 'up' : 'down', 16)) : null]);
      const all = it.rows?.map(({ id, title, sub, side, tone, icon: drawn, task: at, href }) => ({ id, title, sub, side, tone, icon: drawn, task: at, href })) ?? [];
      rows.node.setAttribute('aria-busy', String(!!it.loading));
      rows.draw(all.length ? all : it.loading ? 'loading' : null, (its) => its === 'loading' ? ghost() : its.map(line));
      more.draw(all.length ? it.beyond ? { beyond: it.beyond } : null : it.loading ? null : { empty: it.empty, failed: it.failed, offline: it.offline }, (its) => its.beyond
        ? h('button', { class: 'v-btn vd-beyond', type: 'button', dataset: { key: 'beyond' }, onclick: () => openPage('/my-day') }, 'The whole day in Vitals OS')
        : its.failed ? [h('p', { class: 'v-mute vd-empty' }, icon(its.offline ? 'cut' : 'task', 20), its.offline ? 'Today’s work comes in when you are online' : 'Today’s work could not be loaded'), its.offline ? null : h('button', { class: 'v-btn', type: 'button', dataset: { key: 'load' }, onclick: () => void desk.refresh() }, 'Load again')]
          : its.empty ? h('p', { class: 'v-mute vd-empty' }, icon('check', 20), its.empty) : null);
      if (was) {
        const at = scroller(); if (at) at.scrollTop = top;
        (rows.node.querySelector(`[data-key$="${CSS.escape(from ?? '')}"]`) ?? rows.node.querySelector('button'))?.focus({ preventScroll: true });
        list.classList.remove('vd-back'); void list.offsetWidth; list.classList.add('vd-back');
        from = null;
      }
    }
    if (open !== was || head.node.isConnected) resized();
  }
  return { draw,
    /** Escape: the sheet first, then the task. False: nothing of it was open. */
    escape() { if (!open) return false; if (!task.escape()) { desk.close(); draw(); } return true; } };
}
