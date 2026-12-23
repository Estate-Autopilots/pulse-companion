// My day on this computer: whose day it is, its kept copy, when the server is asked, and the one list of what to do next. A task of it
// opens in its place (task.js) and what is done to it is kept and sent by taps.js. The words and the rules are the phone's (the files
// that take-phone-day.mjs makes). The way to the server, the store and the clock are handed in. No DOM, no network of its own.
import { fields, label, linesNow, needWords, picture } from './facts.js';
import { clockWords } from './model.js';
import { byHour, isOver } from './now.js';
import { createOneCall } from './one-call.js';
import { instant, isTag, keepDay, keptDay, readServerDay } from './server-day.js';
import { createTaps } from './taps.js';
import { createTask } from './task.js';
import { eastOf, minuteOf } from './words.js';
import { sinceClock } from '../time.js';

/** So many things stand there before "N more". */
export const first = 3;
/** A web address of our own site: one slash, nothing that leads elsewhere. The shell checks it once more before it opens anything. */
export const ownPath = (value) => typeof value === 'string' && value.length <= 600 && /^\/(?![/\\])[^\\\s\u0000-\u001f]*$/.test(value) ? value : null;
/** What is only told, not asked, stands in the inbox beside the day. */
const told = new Set(['mention', 'notice']);
/** What the server calls a need, as a drawing: what was sent back is the work itself. */
const drawn = { review: 'eye', approval: 'check', time_confirm: 'clock', ask: 'chat', stuck: 'chat', shoot_step: 'shoot' };

function linksOf(body) {
  const links = {};
  for (const list of [body?.needsMe?.items, body?.todayList?.items]) for (const item of Array.isArray(list) ? list.slice(0, 200) : []) {
    const href = ownPath(item?.open?.href);
    if (href && typeof item.id === 'string') links[item.id] = href;
  }
  return links;
}

/**
 * `call(path, body, tag)` answers { status, etag, time, body, company, person } or throws { status, offline, signedOut, message }.
 * `keep(name)`: a store for one record, { get() → record or null, put(record or null) }. `changed()`: something new can be drawn.
 */
export function createDesk({ call, keep, newKey = () => crypto.randomUUID(), clock = Date.now, online = () => true, changed = () => {}, later = (run, ms) => setTimeout(run, ms) }) {
  const store = keep('day');
  /** `no`: how the last question ended when it brought no day: 'unavailable' can come back, the others mean that there is none for this sign-in. */
  let owner = null, one = null, unwatch = null, lost = false, open = false, whole = false, person = '', readAhead = 0, no = null;
  const connected = () => online() && !lost;
  const taps = createTaps({ call: reach, read: (id) => task.look(id), store: keep('dayTaps'), clock, online, changed, later,
    settled: (row, body) => { task.settled(row, body); one?.acted(); } });
  const task = createTask({ call: reach, taps, store: keep('dayTasks'), person: () => person, newKey, clock, now: () => clock() + (one?.state().ahead ?? 0), online: connected, changed, later });
  /** One way to the server for the day, its tasks and the taps, so that all of them know when it is gone. */
  async function reach(path, body, tag) {
    try { const answer = await call(path, body, tag); lost = false; return answer; }
    catch (error) { lost = !!error?.offline; throw error; }
  }

  // ---------------------------------------------------------------------------------------------- whose day it is
  /** `next` names one sign-in on this computer (its address and its device). Null: nobody is signed in, and nothing of a day stays. */
  function use(next, name = '') {
    person = label(name) ?? '';
    if (next === owner) return;
    unwatch?.(); one?.away();
    one = null; unwatch = null; lost = false; whole = false; readAhead = 0; no = null;
    owner = next;
    task.use(owner); taps.use(owner);
    if (!owner) { store.put(null); changed(); return; }
    const record = fields(store.get()), day = fields(fields(record?.kept)?.day);
    const kept = record?.owner === owner && day ? keptDay({ get: () => record.kept }, day.companyId, day.personId) : null;
    if (record && !kept) store.put(null);
    if (kept && label(record.name)) person = label(record.name);
    const mine = owner;
    one = createOneCall({ first: kept, ask: async (tag) => { const answer = await ask(tag); if (mine === owner) no = ['ready', 'unchanged'].includes(answer.kind) ? null : answer.kind; return answer; }, now: clock, online: connected,
      keep: (next) => { if (mine === owner) keepDay({ put: (_, value) => store.put(value ? { owner: mine, name: person, kept: value } : null) }, next); } });
    unwatch = one.watch(() => { ahead(); changed(); });
    if (open) front();
    changed();
  }

  async function ask(tag) {
    const mine = owner;
    let answer;
    try { answer = await reach('me/day', null, tag); }
    catch (error) {
      const status = error?.status;
      return { kind: error?.signedOut || status === 401 ? 'expired' : status === 409 ? 'changed' : status === 403 || status === 404 ? 'denied' : 'unavailable' };
    }
    if (mine !== owner) return { kind: 'inactive' };
    const { status, company, person: id } = answer ?? {}, serverAt = instant(answer?.time) ?? undefined, have = one.state().day;
    if (status === 304) return have && have.companyId === company && have.personId === id ? { kind: 'unchanged', serverAt } : { kind: 'changed' };
    if (status === 200) {
      // The web's answer names neither company nor person; the shell does (it asked for exactly this company). Should it name them one
      // day, they have to be the same.
      const day = readServerDay({ version: 1, companyId: company, personId: id, ...fields(answer.body) }, company, id, clock());
      if (day === 'mismatch') return { kind: 'changed' };
      if (day) person = label(fields(answer.body.me)?.name) ?? person;
      return day ? { kind: 'ready', day: { ...day, links: linksOf(answer.body) }, etag: isTag(answer.etag) ? answer.etag : null, serverAt } : { kind: 'unavailable' };
    }
    return { kind: status === 401 ? 'expired' : status === 403 || status === 404 ? 'denied' : 'unavailable' };
  }

  // ---------------------------------------------------------------------------------------------- when it is asked
  function front() { open = true; one?.front(); if (task.id()) void task.refresh(); void taps.flush(true); }
  /** The panel is closed: the day is not asked for any more. What was tapped still goes out (`flush`). */
  function hide() { open = false; whole = false; one?.away(); }
  function beat() { if (!open) return; one?.tick(); task.beat(); }
  /** What stands first is read before somebody opens it, so it opens at once and also without internet. */
  function ahead() {
    if (!open || !connected() || one?.state().known !== 'confirmed' || clock() - readAhead < 60_000) return;
    readAhead = clock();
    void task.ahead((list()?.rows ?? []).filter((row) => row.task).slice(0, first).map((row) => row.task));
  }

  // ---------------------------------------------------------------------------------------------- what stands there now
  /** What this computer knows newer than the day (`status`): a tap that waits, or another state than the day has, read or answered since. */
  function stateOf(id, status, checkedAt, waiting) {
    const row = waiting.get(id);
    if (row?.state === 'failed') return ['Not sent', 'trouble'];
    if (row) return { start: ['In work', 'doing'], blocked: ['Blocked', 'trouble'], version: ['Handed in', 'good'], complete: ['Done', 'good'] }[row.op];
    const seen = task.known(id);
    if (!seen || seen.at <= checkedAt || seen.status === status) return null;
    return { in_progress: ['In work', 'doing'], blocked: ['Blocked', 'trouble'], in_review: ['Handed in', 'good'], done: ['Done', 'good'] }[seen.status] ?? null;
  }
  function list() {
    const state = one?.state();
    if (!state || (state.way === 'phone' && no !== 'unavailable')) return null;
    const at = clock() + state.ahead, facts = state.day && { ...state.day, checkedAt: state.day.checkedAt + state.ahead }, zone = facts?.zone;
    if (!facts) return { rows: null, state, at, seen: { failed: state.way === 'phone' } };
    const all = linesNow(facts.lines, at, zone), seen = picture(facts, state.known, at, {}, all), minutes = minuteOf(at, zone), waiting = taps.waiting();
    const works = new Map(facts.lines.filter((fact) => fact.task).map((fact) => [fact.task, fact])), rows = [], taken = new Set();
    const add = (rank, row) => {
      const now = row.task ? stateOf(row.task, row.known.status, state.day.checkedAt, waiting) : null;
      rows.push({ rank, order: rows.length, ...row, ...(now ? { side: now[0], tone: now[1] } : {}) });
    };
    for (const fact of facts.needs) {
      if (told.has(fact.what)) continue;
      const words = needWords(fact, at, zone), id = fact.open.screen === 'task' ? fact.open.id : null, work = works.get(id);
      // The same task stands once, with what is asked of it. Only my own work opens in its place; the rest has its page in the window.
      if (id && taken.has(id)) continue;
      if (id) taken.add(id);
      const title = label(fact.title) ?? words.who, back = fact.what === 'sent_back', project = label(fact.project?.name);
      const sub = [label(fact.text, 400), title === words.who ? null : fact.text ? null : words.who].filter(Boolean).join(', ') || project || '';
      add(fact.late ? back ? 0 : 1 : back ? 3 : 4, { id: fact.id, title, sub: sub === title ? project ?? '' : sub, side: words.verb, tone: back || fact.late ? 'now' : 'calm', icon: back ? work?.kind === 'shoot' ? 'shoot' : 'edit' : drawn[fact.what] ?? 'link',
        task: back || work ? id : null, href: hrefOf(fact.id, id), known: { title, project, dueAt: work?.at ? new Date(work.at).toISOString() : null, status: work?.status ?? null } });
    }
    for (const line of byHour(all)) {
      const fact = facts.lines.find((it) => it.id === line.id), id = fact?.task ?? null;
      if ((id && taken.has(id)) || isOver(line, minutes)) continue;
      const doing = fact?.status === 'in_progress', blocked = fact?.status === 'blocked', review = fact?.status === 'in_review', late = !!line.late;
      const when = line.at !== null ? clockWords(line.at) : null, due = late ? `Due ${line.late}` : null;
      const [side, tone] = blocked ? ['Blocked', 'trouble'] : review ? ['In review', 'calm'] : late ? ['Late', 'now'] : when ? [when, 'calm'] : doing || fact?.state === 'doing' ? ['In work', 'doing'] : ['Today', 'calm'];
      const said = [due, doing && side !== 'In work' ? 'In work' : null, line.stage && !blocked && !review ? line.stage : null, line.project].filter(Boolean);
      add(late ? 2 : review ? 7 : line.at !== null ? 5 : 6, { id: line.id, title: line.title, sub: said.join(', '), side, tone, icon: { shoot: 'shoot', edit: 'edit', meeting: 'people' }[line.kind] ?? 'task', task: id, href: hrefOf(line.id, id),
        known: { title: line.title, project: line.project ?? null, dueAt: fact?.at ? new Date(fact.at).toISOString() : null, status: fact?.status ?? null } });
    }
    rows.sort((a, b) => a.rank - b.rank || a.order - b.order);
    return { rows, state, at, seen, facts, checked: sinceClock(facts.checkedAt, at, eastOf(at, zone)) };
  }
  /** The page of our own site behind a thing of the day. */
  const hrefOf = (id, taskId) => ownPath(one?.state().day?.links?.[id]) ?? (taskId ? `/tasks?task=${taskId}` : '/my-day');

  function view() {
    const it = owner ? list() : null;
    if (!it) return { shown: false, task: null };
    const { rows, state, seen } = it, page = task.view();
    if (!rows) return { shown: true, task: page, rows: null, loading: !seen.failed, failed: !!seen.failed, offline: !connected(), more: 0, whole: false, note: null, empty: null, checked: null };
    const old = seen.offline || seen.failed, empty = !rows.length && seen.lines !== null;
    const more = rows.length > first ? rows.length - first : 0;
    const next = page && rows.find((row) => row.task && row.task !== page.id && !['good', 'trouble'].includes(row.tone));
    return { shown: true, task: page ? { ...page, href: rows.find((row) => row.task === page.id)?.href ?? `/tasks?task=${page.id}`, following: next ? { id: next.task, title: next.title } : null } : null,
      rows: whole ? rows : rows.slice(0, first), more, whole: whole && more > 0, beyond: whole ? (seen.more ?? 0) + (seen.missing ? 1 : 0) : 0,
      loading: !rows.length && seen.lines === null && !old, failed: !rows.length && seen.lines === null && old, offline: !connected() || state.known === 'old',
      note: old && it.checked ? { cut: !!seen.offline, text: seen.offline ? `Offline, checked ${it.checked}` : `Checked ${it.checked}` } : null, empty: empty ? seen.needs?.length ? null : 'No work planned' : null, checked: it.checked };
  }
  function show(id) {
    const row = list()?.rows?.find((it) => it.task === id);
    if (owner) task.show(id, row?.known ?? { title: '', project: null, dueAt: null, status: null });
  }

  return { use, front, away: hide, beat, view, show, close: () => task.close(), unfold: (on = !whole) => { whole = on; changed(); }, task,
    /** What was kept goes out, also while the panel is closed. */
    flush: (now = false) => taps.flush(now), waits: () => taps.size(),
    acted: () => one?.acted(), back: () => { lost = false; one?.back(); if (task.id()) void task.refresh(); void taps.flush(true); },
    refresh: () => { lost = false; void taps.flush(true); if (task.id()) void task.refresh(); return one?.refresh() ?? Promise.resolve(); } };
}
