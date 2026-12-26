// What a person does to a task on this computer: Start, Blocked, Hand in, Done. A tap is kept first and sent then, so one without
// internet goes out by itself later, also after a restart. Nothing is sent twice: what may have arrived is looked up before it goes
// again, and a version carries its own key. No DOM, no network of its own.
import { arrived } from './task-model.js';

/** The clock of a task starts when the server hears of it, and "Blocked" is about today. Older than this they would say something
 *  untrue, so they are not sent. The phone's own limits (core/phone/outbox.ts). */
export const startGood = 30 * 60_000, blockedGood = 12 * 60 * 60_000;
/** How long "Done" can be taken back before it goes out. */
export const undoFor = 5000;
/** What waited longer than this is looked up first: the task may have gone on without this computer. */
const lookAfter = 60_000, soon = 4000, most = 60_000, keep = 40;

const ops = {
  start: ({ taskId }) => [`tasks/${taskId}/start`, {}],
  blocked: ({ taskId, reason }) => [`tasks/${taskId}/blocked`, { reason }],
  version: ({ taskId, url, note, review, requestId }) => [`tasks/${taskId}/versions`, { url, note, review, requestId }],
  complete: ({ taskId }) => ['tasks/my-day/act', { task: taskId, action: 'done' }],
};
const fields = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
/** Why the server said no, as the phone's rules name it (task-model.js, refusedWords). */
export function whyOf(status, body) {
  const code = fields(body)?.code;
  if (code === 'closed' || code === 'waiting') return code;
  if (code === 'key_reused') return 'conflict';
  if (code === 'module_off') return 'off';
  return status === 404 || code === 'not_found' ? 'gone' : status === 401 ? 'denied' : status === 400 || status === 422 ? 'invalid' : status === 409 ? 'changed' : null;
}
/** The statuses a task can still be worked on in. */
const open = (status) => ['open', 'in_progress', 'blocked', 'unknown'].includes(status);

/**
 * `call(path, body, tag)` answers { status, body } or throws { status, offline, signedOut }. `store`: { get(), put(value or null) }.
 * `changed()`: something new can be drawn. `settled(row, body)`: the server took this one. `read(taskId)`: what it says about one
 * task now, as { status, versions, returnedAt }, or null when it cannot be asked.
 */
export function createTaps({ call, read, store, clock = Date.now, online = () => true, changed = () => {}, settled = () => {}, later = (run, ms) => setTimeout(run, ms) }) {
  let owner = null, rows = [], busy = false, tries = 0, nextAt = 0, timer = 0;
  const save = () => store.put(owner && rows.length ? { owner, rows } : null);
  const set = (id, next) => { rows = rows.map((row) => row.id === id ? { ...row, ...next } : row); save(); };
  const shown = (row) => ({ id: row.id, op: row.op, payload: row.payload, at: row.at, state: row.state, uncertain: row.uncertain, final: row.final, why: row.why });

  /** `next`: one sign-in on this computer. Another one never sends what this one kept. */
  function use(next) {
    if (next === owner) return;
    const record = next && fields(store.get());
    owner = next; tries = 0; nextAt = 0;
    rows = record?.owner === next && Array.isArray(record.rows)
      // It was on its way when the computer was switched off: perhaps it arrived.
      ? record.rows.filter((row) => fields(row?.payload)?.taskId && ops[row.op] && Number.isFinite(row.at)).slice(-keep)
        .map((row) => row.state === 'sending' ? { ...row, state: 'waiting', uncertain: true } : row)
      : [];
    save(); changed(); void flush();
  }
  const about = (task) => rows.filter((row) => row.payload.taskId === task);
  /** "Done" that can still be taken back. */
  const closing = (task) => about(task).find((row) => row.op === 'complete' && row.state === 'waiting' && row.until > clock()) ?? null;

  /** One tap. `hold`: so long it stays here and can be taken back. */
  function add(op, payload, { hold = 0 } = {}) {
    if (!owner || !ops[op]) return null;
    const task = payload.taskId, at = clock(), id = payload.requestId;
    if (about(task).some((row) => row.op === op && row.state !== 'failed')) return null;      // the second half of a double tap
    // What was not taken gives way to the new one of its kind.
    rows = rows.filter((row) => row.payload.taskId !== task || row.op !== op);
    rows = [...rows, { id, op, payload, at, state: 'waiting', uncertain: false, final: false, why: null, ...(hold ? { until: at + hold } : {}) }].slice(-keep);
    save(); changed();
    if (hold) later(() => { changed(); void flush(true); }, hold + 20); else void flush(true);
    return id;
  }
  const drop = (id) => { const had = rows.length; rows = rows.filter((row) => row.id !== id || row.state === 'sending'); if (rows.length !== had) { save(); changed(); } };
  /** Other words or another link for a version that has not left this computer. */
  function change(id, payload) {
    const row = rows.find((it) => it.id === id);
    if (!row || row.state !== 'waiting' || row.uncertain) return false;
    set(id, { payload: { ...payload, requestId: row.payload.requestId } }); changed();
    return true;
  }
  function again(id) {
    const row = rows.find((it) => it.id === id);
    if (!row || row.state !== 'failed' || row.final) return;
    set(id, { state: 'waiting', why: null }); changed(); void flush(true);
  }

  const old = (row) => clock() - row.at > (row.op === 'start' ? startGood : row.op === 'blocked' ? blockedGood : Infinity);
  const ready = (row) => row.state === 'waiting' && !(row.until > clock());
  /** Sends what waits, one after the other. `now`: the connection is back, or somebody asked. */
  async function flush(now = false) {
    if (busy || !owner || !rows.some(ready) || !online() || (!now && clock() < nextAt)) return;
    busy = true;
    const mine = owner;
    try {
      for (let row = rows.find(ready); row && mine === owner && online(); row = rows.find(ready)) if (!await send(row, mine)) break;
    } finally {
      busy = false;
      if (mine !== owner) void flush(true); else plan();
    }
  }
  function plan() {
    clearTimeout(timer);
    if (owner && rows.some(ready) && nextAt > clock()) timer = later(() => void flush(), nextAt - clock() + 20);
  }
  /** False: the server cannot be reached now. Everything that waits stays and is tried again. */
  async function send(row, mine) {
    const over = (why, final = true) => { set(row.id, { state: 'failed', final, why }); changed(); return true; };
    const wait = (next) => {
      if (mine !== owner) return false;
      set(row.id, { state: 'waiting', ...next });
      nextAt = clock() + Math.min(most, soon * 2 ** tries++); changed();
      return false;
    };
    // Perhaps it arrived, or the task went on meanwhile: that is looked up, never guessed.
    if (row.op !== 'version' && (row.uncertain || clock() - row.at > lookAfter)) {
      const seen = await read(row.payload.taskId);
      if (mine !== owner) return false;
      if (!seen) return wait({});
      if (!rows.some((it) => it.id === row.id)) return true;
      if (row.uncertain && arrived(shown(row), { status: seen.status, versions: seen.versions ?? [], updates: [] })) return done(row, { status: seen.status }, mine);
      if (seen.gone) return over('gone');
      if (row.op === 'complete' && (seen.status === 'done' || seen.status === 'in_review')) return done(row, { status: seen.status }, mine);
      if (!open(seen.status)) return over('closed');
      // Sent back since the tap: "Done" was said about the version before.
      if (row.op === 'complete' && seen.returnedAt && Date.parse(seen.returnedAt) > row.at) return over('changed');
    }
    if (old(row)) return over('late');
    if (!rows.some((it) => it.id === row.id)) return true;                                    // taken back meanwhile
    set(row.id, { state: 'sending' }); changed();
    let answer;
    try { const [path, body] = ops[row.op](row.payload); answer = await call(path, body, null); }
    catch (error) {
      if (mine !== owner) return false;
      if (error?.signedOut) { set(row.id, { state: 'waiting' }); changed(); return false; }
      const status = error?.status ?? 0;
      return status >= 400 && status < 500 && status !== 429 && status !== 408 ? over(whyOf(status, error)) : wait({ uncertain: true });
    }
    if (mine !== owner) return false;
    if (answer.status >= 200 && answer.status < 300) return done(row, fields(answer.body) ?? {}, mine);
    if (answer.status >= 500 || answer.status === 429 || answer.status === 408) return wait({ uncertain: true });
    if (answer.status === 401) { set(row.id, { state: 'waiting' }); changed(); return false; }
    return over(whyOf(answer.status, answer.body));
  }
  function done(row, body, mine) {
    if (mine !== owner) return false;
    tries = 0; nextAt = 0;
    rows = rows.filter((it) => it.id !== row.id); save();
    settled(shown(row), body); changed();
    return true;
  }

  return { use, add, drop, change, again, flush, closing, about: (task) => about(task).filter((row) => !(row.until > clock())).map(shown), size: () => rows.length,
    /** The tasks something waits for, for the list of the day. */
    waiting: () => new Map(rows.map((row) => [row.payload.taskId, row])) };
}
