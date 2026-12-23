// One task on this computer: what the server says about it, kept as a small copy so that it stands there at once and also without
// internet, and what the page may say and do with it. The rules and the words are the phone's (task-model.js and the files beside it
// that take-phone-day.mjs makes). No DOM, no network of its own.
import { fields, instant, isId, parseTask, parseVersions } from './answers.js';
import { readBrief, safeUrl } from './links.js';
import { blockedCall, handInCall, inTheWay, readyReasons, refusedWords, standing, taskView, typedWords, versionName } from './task-model.js';
import { hour, since } from './task-words.js';
import { undoFor } from './taps.js';

const keepMost = 12, again = 60_000, slowAfter = 4000;
/** So old a copy is read once more before somebody opens it. */
const ripe = 10 * 60_000;
const who = { companyId: 'web', personId: 'web', deviceId: 'web' };
/** The phone's sentences name the phone. Here it is a computer. */
export const here = (text) => typeof text !== 'string' ? text : text.replace(/\bthis phone\b/g, 'this computer').replace(/\bThis phone\b/g, 'This computer').replace(/\bfrom the phone\b/g, 'from here').replace(/\bTap\b/g, 'Press').replace(/\btap\b/g, 'press');
const saidHere = (it) => it && Object.fromEntries(Object.entries(it).map(([key, value]) => [key, ['head', 'body', 'under'].includes(key) ? here(value) : value]));

const TASK = ['id', 'title', 'status', 'dueAt', 'dueLabel', 'projectId', 'projectName', 'parentTitle', 'type', 'category', 'reviewerId', 'reviewerName', 'createdBy', 'assigneeId', 'priority', 'notes', 'startedAt', 'doneAt', 'source'];
const named = (map, id, name) => { if (isId(id) && typeof name === 'string' && name.trim()) map[id] = name.trim(); };
/** What is kept of the server's long answer: the task, the links on it, who sent it back or blocked it, its clock, a few names. */
export function readAnswer(body, id) {
  const top = fields(body), task = fields(top?.task);
  if (task?.id !== id || !parseTask({ rows: [task] }, id)) return null;
  const people = {}, life = fields(top.life), back = fields(life?.returned), running = fields(fields(life?.clock)?.running);
  const events = Array.isArray(top.events) ? top.events.map(fields).filter(Boolean) : [];
  const wanted = [task.createdBy, task.reviewerId, back?.byId];
  for (const it of [...(Array.isArray(top.members) ? top.members.map(fields) : []), ...events.map((e) => ({ id: e.byId, name: e.by }))]) if (it && wanted.includes(it.id)) named(people, it.id, it.name);
  const stop = task.status === 'blocked' ? events.find((e) => e.to === 'blocked' && typeof e.note === 'string' && e.note.trim()) : null;
  return { task: Object.fromEntries(TASK.filter((key) => task[key] !== undefined).map((key) => [key, task[key]])), people,
    links: (Array.isArray(top.attachments) ? top.attachments : []).map(fields).filter((it) => typeof it?.url === 'string' && safeUrl(it.url)).slice(0, 20)
      .map((it) => ({ label: String(it.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 120), url: it.url })),
    back: back ? { by: typeof back.by === 'string' ? back.by : null, at: instant(back.at), note: typeof back.note === 'string' && back.note.trim() ? back.note.trim() : null } : null,
    blocked: stop ? { at: instant(stop.at) ?? new Date(0).toISOString(), reason: stop.note.trim(), told: null } : null,
    running: running && running.personId === (top.me ?? task.assigneeId) ? instant(running.startedAt) : null, mine: !task.assigneeId || !isId(top.me) || task.assigneeId === top.me };
}

/**
 * `call` as in desk.js. `store`: { get(), put(value or null) }. `taps`: what waits on this computer (taps.js). `person()`: the name of
 * who is signed in. `clock()`: this computer's, for how old a copy is; `now()`: the server's hour, for what the page says. `changed()`: something new can be drawn. `acted()`: the server took something, so the day is read again.
 */
export function createTask({ call, taps, store, person = () => '', newKey, clock = Date.now, now: hourNow = clock, online = () => true, changed = () => {}, later = (run, ms) => setTimeout(run, ms) }) {
  let owner = null, kept = [], open = null, life = 0;
  const reading = new Map(), touched = new Map();
  const save = () => store.put(owner && kept.length ? { owner, kept } : null);
  const copy = (id) => kept.find((it) => it.id === id) ?? null;
  function keep(id, next) {
    kept = [{ ...(copy(id) ?? { id, known: null, versions: null, ended: null, at: 0 }), ...next }, ...kept.filter((it) => it.id !== id)].slice(0, keepMost);
    save();
  }
  function use(next) {
    if (next === owner) return;
    const record = next && fields(store.get());
    owner = next; open = null; reading.clear(); touched.clear(); life++;
    kept = record?.owner === next && Array.isArray(record.kept) ? record.kept.filter((it) => isId(it?.id) && Number.isFinite(it.at)).slice(0, keepMost) : [];
    save();
  }

  /** Asks once for one task, whoever wants it. Answers what it says now: { status, versions, returnedAt }, { gone } or null. */
  function read(id) {
    if (reading.has(id)) return reading.get(id);
    const mine = owner, before = touched.get(id) ?? 0, run = (async () => {
      let first, second = null;
      try {
        first = await call(`tasks/${id}`, null, null);
        if (first.status === 200) second = await call(`tasks/${id}/versions`, null, null).catch((error) => { if (error?.offline) throw error; return null; });
      } catch (error) { return { lost: true, offline: !!error?.offline, signedOut: !!error?.signedOut }; }
      if (mine !== owner) return null;
      // Something was done to it while the question was out: this answer may be from before that, so it is asked once more.
      if ((touched.get(id) ?? 0) !== before) { reading.delete(id); return read(id); }
      if (first.status === 404 || first.status === 403) { keep(id, { gone: true }); return { gone: true }; }
      const known = first.status === 200 ? readAnswer(first.body, id) : null;
      if (!known) return { lost: true };
      const list = second?.status === 200 ? parseVersions({ ...fields(second.body), companyId: 'web', personId: 'web', deviceId: 'web' }, who, id) : null;
      const was = copy(id), versions = list ?? was?.versions ?? null;
      // This computer's own receipt counts until the server says something else.
      keep(id, { known, versions, at: clock(), gone: !known.mine, ended: was?.ended && known.task.status === was.ended.status ? was.ended : null });
      return { status: known.task.status, versions: versions?.list ?? [], returnedAt: known.back?.at ?? null, gone: !known.mine };
    })().finally(() => { if (reading.get(id) === run) reading.delete(id); });
    reading.set(id, run);
    return run;
  }
  /** For taps.js: null when the server could not be asked. */
  const look = async (id) => { const answer = await read(id); return !answer || answer.lost ? null : answer; };

  async function refresh() {
    if (!open) return;
    const mine = open, turn = ++life;
    mine.asked = clock(); mine.loading = true; mine.slow = false;
    if (!copy(mine.id)?.known) later(() => { if (turn === life && open === mine && mine.loading) { mine.slow = true; changed(); } }, slowAfter);
    changed();
    const answer = await read(mine.id);
    if (open !== mine || turn !== life) return;
    mine.loading = false; mine.slow = false; mine.failed = !answer || !!answer.lost; mine.offline = !!answer?.offline;
    changed();
  }
  /** `row`: what the list knows already: { title, project, dueAt, status }. */
  function show(id, row) { open = { id, row, loading: true, failed: false, offline: false, slow: false, asked: 0, note: null }; void refresh(); }
  function close() { open = null; life++; }
  function beat() { if (open && !open.loading && clock() - open.asked >= again) void refresh(); }
  /** The next things of the day are read before they are opened, one after the other. */
  async function ahead(ids) {
    for (const id of ids) if (online() && isId(id) && clock() - (copy(id)?.at ?? 0) > ripe && !(await look(id))) return;
  }

  function facts(id, row) {
    const it = copy(id), known = it?.known ?? null, name = person() ?? '';
    return { row: { id, title: row?.title ?? known?.task.title ?? '', status: row?.status ?? null, dueAt: row?.dueAt ?? null, projectId: null, project: row?.project ?? null },
      card: known && parseTask({ rows: [known.task] }, id), talk: null, versions: it?.versions ?? null, day: true, back: known?.back ?? null, blocked: known?.blocked ?? null, running: known?.running ?? null,
      ended: it?.ended ?? null, people: new Map(Object.entries(known?.people ?? {})), me: name, held: taps.about(id), finishes: true, changes: true, gone: it?.gone === true };
  }
  /** The links added to the task beside its text count like those in it. */
  function withLinks(view, known) {
    if (!known?.links.length) return view;
    const words = known.links.map((it) => `${it.label || 'Link'}: ${it.url}`).join('\n'), all = readBrief([known.task.notes, words].filter(Boolean).join('\n\n'));
    return { ...view, brief: { ...all, blocks: view.brief?.blocks ?? [] }, materials: view.materials.map((it) => { const found = all.materials[it.kind]; return found ? { ...it, links: found.links, inText: it.inText } : it; }) };
  }
  /** Everything the page draws, or null when no task is open. */
  function view() {
    if (!open) return null;
    const { id, row } = open, it = copy(id), now = hourNow(), fact = facts(id, row), seen = withLinks(taskView(fact, now), it?.known), closing = taps.closing(id);
    const stands = saidHere(closing ? null : standing(seen, now, online())), ready = !!it?.known, day = Math.floor((now + 330 * 60_000) / 86_400_000);
    const minutes = (at) => Math.floor((at + 330 * 60_000) / 60_000) % 1440, checked = it?.at ? (Math.floor((it.at + 330 * 60_000) / 86_400_000) === day ? hour(minutes(it.at)) : since(it.at, now)) : null;
    const said = open.note ?? (it?.gone ? 'This task is not on your list any more.' : !ready && open.failed ? online() && !open.offline ? 'This task could not be loaded.' : 'You are offline. What to do comes in when the connection is back.'
      : !ready && open.slow ? 'The connection is slow. Still loading.' : ready && open.failed ? online() && !open.offline ? `Could not be checked again. This is from ${checked}.` : `Offline. Checked ${checked}.` : null);
    return { id, now, view: seen, standing: stands, ready, loading: open.loading, failed: open.failed, gone: it?.gone === true, note: said, closing: closing ? { id: closing.id, until: closing.until, all: undoFor } : null, begun: startOf(seen),
      reasons: readyReasons(seen), next: versionName(seen.next), last: seen.versions[0]?.url ?? null, needsKey: taps.about(id).length };
  }
  const startOf = (seen) => { const version = seen.waiting.version, blocked = seen.waiting.blocked; return { ...typedWords(null), url: version?.payload.url ?? '', note: version?.payload.note ?? '', why: blocked?.state === 'failed' ? blocked.payload.reason : '' }; };

  // ------------------------------------------------------------------------------------------------ what a person does
  const now = () => open && taskView(facts(open.id, open.row), hourNow());
  const said = (note) => { if (open) { open.note = note; const mine = open; changed(); if (note) later(() => { if (mine.note === note) { mine.note = null; changed(); } }, 8000); } return note; };
  function start() { const seen = now(); if (seen && ['start', 'go-on'].includes(seen.step)) taps.add('start', { taskId: seen.id, requestId: newKey() }); }
  function finish() { const seen = now(); if (seen?.step === 'done') taps.add('complete', { taskId: seen.id, requestId: newKey(), title: seen.title }, { hold: undoFor }); }
  function undo() { const held = open && taps.closing(open.id); if (held) taps.drop(held.id); }
  /** Null: taken. Else one sentence for the sheet, and the words stay where they were typed. */
  function handIn(url, note) {
    const seen = now(), fact = seen && facts(seen.id, open.row);
    if (!seen) return refusedWords(null, { who: null });
    const held = seen.waiting.version;
    if (held && seen.canChange) return taps.change(held.id, { taskId: seen.id, url, note: note.trim() || null, review: true, older: held.payload.older ?? null }) ? null : 'It is on its way already. Hand in the next one.';
    const stop = inTheWay(seen, ['version', 'done']);
    if (stop) return here(stop);
    const made = handInCall(seen, fact, url, note, newKey);
    return made && taps.add('version', { ...made, older: { number: seen.next } }) ? null : here(refusedWords('invalid', seen));
  }
  function block(reason) {
    const seen = now(), made = seen && blockedCall(seen, facts(seen.id, open.row), reason, newKey);
    if (!made) return 'Say it in at least three letters and at most 500.';
    return taps.add('blocked', made) ? null : here(inTheWay(seen, ['blocked']) ?? refusedWords(null, seen));
  }
  /** The server took one of them: the page says so at once, and is read again after it. */
  function settled(row, body) {
    const id = row.payload.taskId, it = copy(id);
    touched.set(id, (touched.get(id) ?? 0) + 1);
    const at = instant(body.at) ?? new Date(clock()).toISOString();
    if (it?.known) {
      const status = typeof body.status === 'string' ? body.status : row.op === 'complete' ? it.known.task.reviewerId ? 'in_review' : 'done' : it.known.task.status;
      const known = { ...it.known, task: { ...it.known.task, status }, running: row.op === 'start' ? instant(body.since) ?? at : null, back: it.known.back,
        blocked: row.op === 'blocked' ? { at, reason: row.payload.reason, told: Number.isInteger(body.told) ? body.told : null } : null };
      const made = row.op === 'version' && Number.isInteger(body.number) ? { id: isId(body.versionId) ? body.versionId : row.id, number: body.number, label: 'V' + body.number, url: row.payload.url, note: row.payload.note ?? null, at, by: person() || null } : null;
      const list = made ? [made, ...(it.versions?.list ?? []).filter((version) => version.number !== made.number)] : it.versions?.list;
      keep(id, { known, at: clock(), versions: list ? { list, next: Math.max(it.versions?.next ?? 1, (list[0]?.number ?? 0) + 1) } : it.versions, ended: row.op === 'complete' ? { status, at } : null });
    }
    if (open?.id === id) void refresh();
  }

  return { use, show, close, beat, refresh, ahead, look, view, start, done: finish, undo, handIn, block, settled, again: taps.again, drop: taps.drop, say: said,
    id: () => open?.id ?? null, known: (id) => { const it = copy(id); return it?.known ? { status: it.known.task.status, at: it.at } : null; } };
}
