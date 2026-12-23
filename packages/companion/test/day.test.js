// My day on the computer (src/day): what stands first, what is kept without internet, and that nothing is sent twice. The server here is
// invented: it can be cut off, say no, or take a request and lose the answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDesk } from '../src/day/desk.js';
import { undoFor } from '../src/day/taps.js';
import { here } from '../src/day/task.js';
import { refusedWords } from '../src/day/task-model.js';

const uuid = (kind, n) => `${kind}0000000-0000-4000-8000-00000000000${n}`;
const REEL = uuid('a', 1), TEASER = uuid('a', 2), CAPTIONS = uuid('a', 3), FOLDERS = uuid('a', 4), ASHA = uuid('d', 1), MIRA = uuid('d', 2);
const IST = (hhmm, date = '2026-12-23') => Date.parse(`${date}T${hhmm}:00+05:30`), iso = (at) => new Date(at).toISOString();
const LINK = 'https://drive.google.com/file/d/reel-4-v2/view';
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((go) => setImmediate(go)); };

/** A computer (`it`), its store and the server behind it. `it.wifi`: what the system says; `it.net`: whether the server can be reached. */
function bench({ at = IST('12:20'), store = new Map(), server = null } = {}) {
  const it = { at, net: true, wifi: null, lose: false, refuse: null, hold: null, sent: [], store, timers: [], down: false };
  it.server = server ?? {
    versions: [{ id: uuid('e', 1), number: 1, label: 'V1', url: 'https://drive.google.com/file/d/reel-4-v1/view', note: null, at: iso(IST('17:20', '2026-12-22')), by: { id: ASHA, name: 'Asha Example' } }],
    keys: new Set(), back: { note: 'The music is too loud at 0:12', at: iso(IST('10:30')), byId: MIRA, by: 'Mira Kapoor' }, gone: new Set(),
    tasks: { [REEL]: { title: 'Reel 4: the flat at night', status: 'in_progress', due: IST('18:00'), reviewer: MIRA }, [TEASER]: { title: 'Teaser for the rooftop garden', status: 'open', due: IST('18:00', '2026-12-22'), reviewer: MIRA },
      [CAPTIONS]: { title: 'Captions for Reel 9', status: 'open', due: IST('16:00'), reviewer: null }, [FOLDERS]: { title: 'Sort the footage', status: 'open', due: null, reviewer: null, type: null } },
    meetings: [['Morning call', '11:00', '11:30'], ['Review with Mira', '15:00', '15:30']],
  };
  const world = it.server, open = (id) => ['open', 'in_progress', 'blocked'].includes(world.tasks[id].status) && !world.gone.has(id);
  const project = { id: uuid('b', 1), name: 'Gulmohar Terraces' }, page = (id) => ({ screen: 'task', id, href: `/tasks?task=${id}` });
  const day = () => {
    const items = Object.entries(world.tasks).filter(([id]) => open(id)).map(([id, task]) => ({ id: 'task:' + id, kind: task.type === null ? 'task' : 'edit', title: task.title, project, state: !task.due ? 'doing' : task.due < it.at ? 'late' : 'today', status: task.status, priority: 'normal',
      day: task.due ? iso(task.due).slice(0, 10) : null, at: task.due ? iso(task.due) : null, endsAt: null, open: page(id) }));
    for (const [title, from, to] of world.meetings) items.push({ id: 'meeting:' + from, kind: 'meeting', title, project: null, state: 'today', status: null, priority: null, day: '2026-12-23', at: iso(IST(from)), endsAt: iso(IST(to)), open: { screen: 'meeting', id: null, href: '/calendar' } });
    const needs = world.back && open(REEL) ? [{ id: 'sent_back:' + REEL, what: 'sent_back', who: { id: MIRA, name: 'Mira Kapoor' }, project, title: world.tasks[REEL].title, text: 'Sent back: ' + world.back.note, verb: 'Fix', open: page(REEL), since: world.back.at, late: false }] : [];
    return { version: 1, serverTime: iso(it.at), today: '2026-12-23', timeZone: 'Asia/Kolkata', me: { name: 'Asha Example', kind: 'editor' }, checkIn: null, needsMe: { total: needs.length, items: needs },
      todayList: { total: items.length, late: items.filter((x) => x.state === 'late').length, items }, unread: { chats: 0, messages: 0, notices: 0 }, waitingForMe: 0, iWaitFor: 0 };
  };
  const one = (id) => ({ task: { id, title: world.tasks[id].title, status: world.tasks[id].status, priority: 'normal', projectId: project.id, projectName: project.name, assigneeId: ASHA, reviewerId: world.tasks[id].reviewer, reviewerName: world.tasks[id].reviewer ? 'Mira Kapoor' : null,
    createdBy: MIRA, dueAt: world.tasks[id].due ? iso(world.tasks[id].due) : null, type: world.tasks[id].type === null ? null : 'edit', notes: 'Footage: https://drive.google.com/drive/folders/night\nScript: https://docs.google.com/document/d/reel-4\n\nUnder thirty seconds.' },
    attachments: [], events: [], members: [], me: ASHA, life: { clock: { running: null }, returned: id === REEL && open(REEL) ? world.back : null } });
  const answer = (status, body) => ({ status, body, etag: null, time: iso(it.at), company: 'c1', person: ASHA });
  function take(path, body) {
    if (it.down) return answer(503, { error: 'Try again in a moment.' });
    if (path === 'me/day') return answer(200, day());
    if (path === 'tasks/my-day/act') { const task = world.tasks[body.task]; task.status = task.reviewer ? 'in_review' : 'done'; return answer(200, { id: body.task, status: task.status, at: iso(it.at) }); }
    const [, id, what] = /^tasks\/([^/]+)(?:\/(\w+))?$/.exec(path), task = world.tasks[id];
    if (!task || world.gone.has(id)) return answer(404, { error: 'Task not found', code: 'not_found' });
    if (body && it.refuse) return answer(409, { error: 'No', code: it.refuse });
    if (!what) return answer(200, one(id));
    if (what === 'start') { task.status = 'in_progress'; return answer(200, { id, status: 'in_progress', at: iso(it.at), since: iso(it.at) }); }
    if (what === 'blocked') { task.status = 'blocked'; return answer(200, { id, status: 'blocked', at: iso(it.at), told: 1 }); }
    const mine = id === REEL ? world.versions : [];
    if (!body) return answer(200, { taskId: id, nextNumber: (mine[0]?.number ?? 0) + 1, versions: mine });
    if (!world.keys.has(body.requestId)) { world.keys.add(body.requestId); mine.unshift({ id: uuid('e', mine.length + 1), number: (mine[0]?.number ?? 0) + 1, label: 'V' + ((mine[0]?.number ?? 0) + 1), url: body.url, note: body.note, at: iso(it.at), by: { id: ASHA, name: 'Asha Example' } }); world.back = null; task.status = 'in_review'; }
    return answer(200, { id, versionId: mine[0].id, number: mine[0].number, label: mine[0].label, status: task.status, at: iso(it.at), told: 1 });
  }
  const call = async (path, body) => {
    if (!it.net) throw { offline: true, status: 0 };
    if (body) it.sent.push([path, body]);
    const said = JSON.parse(JSON.stringify(take(path, body)));
    if (body && it.lose) throw { offline: true, status: 0 };
    if (it.hold) await it.hold;
    return said;
  };
  const keep = (name) => ({ get: () => store.has(name) ? JSON.parse(store.get(name)) : null, put: (value) => { if (value === null) store.delete(name); else store.set(name, JSON.stringify(value)); } });
  let keys = store.size * 100;
  it.desk = createDesk({ call, keep, newKey: () => `f0000000-0000-4000-8000-${String(++keys).padStart(12, '0')}`, clock: () => it.at, online: () => it.wifi ?? it.net, later: (run, ms) => { it.timers.push([it.at + ms, run]); return it.timers.length; } });
  /** Time goes by: what was planned for it happens. */
  it.pass = async (ms) => { it.at += ms; for (let due; (due = it.timers.findIndex(([at]) => at <= it.at)) >= 0;) { const [[, run]] = it.timers.splice(due, 1); run(); await settle(); } await settle(); };
  it.open = async (owner = 'vitals.example|1') => { it.desk.use(owner, 'Asha Example'); it.desk.front(); await settle(); };
  it.titles = () => it.desk.view().rows?.map((row) => row.title) ?? null;
  it.posts = (what) => it.sent.filter(([path]) => path.endsWith(what));
  return it;
}

test('the day stands in the order somebody works: late, sent back, then by the hour; three lines and the rest on request', async () => {
  const it = bench(); await it.open();
  let view = it.desk.view();
  assert.deepEqual(view.rows.map((row) => [row.title, row.side]), [['Teaser for the rooftop garden', 'Late'], ['Reel 4: the flat at night', 'Fix'], ['Review with Mira', '3 pm']]);
  assert.equal(view.more, 2);
  assert.match(view.rows[1].sub, /The music is too loud at 0:12/, 'what the reviewer wants stands in the list already');
  it.desk.unfold(true); view = it.desk.view();
  assert.deepEqual(it.titles().slice(3), ['Captions for Reel 9', 'Sort the footage']);
  assert.ok(!it.titles().includes('Morning call'), 'a meeting that is over is not next');
  assert.equal(new Set(it.titles()).size, 5, 'a task that was sent back stands once');
  assert.deepEqual(view.rows.map((row) => !!row.task), [true, true, false, true, true], 'a task opens here, a meeting has its page');
});

test('after the last meeting and the last task nothing stands under "Next" any more', async () => {
  const it = bench({ at: IST('19:30') });
  for (const task of Object.values(it.server.tasks)) task.status = 'done';
  await it.open();
  assert.deepEqual(it.titles(), []);
  assert.equal(it.desk.view().empty, 'No work planned');
});

test('the last known day stands there at once and without internet, and never for another sign-in', async () => {
  const store = new Map(), first = bench({ store }); await first.open();
  const known = first.titles();
  const again = bench({ store, at: IST('12:50') }); again.net = false; again.desk.use('vitals.example|1');
  assert.deepEqual(again.titles(), known, 'before anything was asked');
  again.desk.front(); await settle();
  assert.deepEqual(again.titles(), known);
  assert.deepEqual(again.desk.view().note, { cut: true, text: 'Offline, checked 12:20 pm' });
  again.desk.show(REEL); await settle();
  assert.equal(again.desk.view().task.ready, true, 'the first tasks were read ahead, so they open without internet too');
  assert.match(again.desk.view().task.note, /^Offline\. Checked 12:20 pm\.$/);
  const other = bench({ store }); other.net = false; other.desk.use('vitals.example|2'); other.desk.front(); await settle();
  assert.equal(other.titles(), null);
  assert.equal([...store.values()].some((text) => text.includes('Reel 4')), false, 'nothing of the other person stays');
});

test('a version handed in without internet is kept over a restart and goes out once', async () => {
  const it = bench(); await it.open(); it.desk.show(REEL); await settle(); it.net = false;
  assert.equal(it.desk.view().task.next, 'V2');
  assert.equal(it.desk.task.handIn(LINK, 'Music down'), null); await settle();
  let { standing } = it.desk.view().task;
  assert.equal(standing.head, 'V2 is on this computer');
  assert.equal(standing.body, 'It goes to Mira by itself when you are online.');
  assert.equal(it.desk.waits(), 1);
  const next = bench({ store: it.store, server: it.server, at: IST('14:05') }); await next.open();
  assert.equal(next.posts('/versions').length, 1);
  assert.deepEqual([next.posts('/versions')[0][1].url, next.posts('/versions')[0][1].note, next.posts('/versions')[0][1].review], [LINK, 'Music down', true]);
  next.desk.back(); await settle(); await next.pass(120_000);
  assert.equal(next.posts('/versions').length, 1); assert.equal(next.desk.waits(), 0); assert.equal(it.server.versions.length, 2);
  next.desk.show(REEL); await settle(); ({ standing } = next.desk.view().task);
  assert.match(standing.head, /^V2 with Mira since 2:05 pm$/);
  assert.ok(!next.titles().includes('Reel 4: the flat at night'), 'the next thing moves up');
});

test('what may have arrived is looked up, never sent a second time', async () => {
  const it = bench(); await it.open(); it.desk.show(TEASER); await settle();
  it.lose = true; it.desk.task.start(); await settle();
  assert.equal(it.server.tasks[TEASER].status, 'in_progress'); assert.equal(it.desk.waits(), 1);
  it.lose = false; await it.pass(10_000);
  assert.equal(it.posts('/start').length, 1); assert.equal(it.desk.waits(), 0);
  assert.equal(it.desk.view().task.view.stage, 'doing');
  // A version goes again, with the key it had: the server knows it.
  it.desk.show(REEL); await settle(); it.lose = true; it.desk.task.handIn(LINK, ''); await settle();
  it.lose = false; await it.pass(10_000); await it.pass(10_000);
  const keys = it.posts('/versions').map(([, body]) => body.requestId);
  assert.equal(new Set(keys).size, 1); assert.equal(it.server.versions.length, 2); assert.equal(it.desk.waits(), 0);
});

test('without internet although the system says there is some: the tap waits and is not lost', async () => {
  const it = bench(); await it.open(); it.desk.show(TEASER); await settle();
  it.wifi = true; it.net = false; it.desk.task.block('The drone footage is missing'); await settle();
  assert.equal(it.desk.waits(), 1); assert.match(it.desk.view().task.standing.under, /by itself when you are online/);
  it.net = true; it.desk.back(); await settle(); await it.pass(10_000);
  assert.deepEqual(it.posts('/blocked').map(([, body]) => body), [{ reason: 'The drone footage is missing' }]); assert.equal(it.desk.waits(), 0);
});

test('a Start that waited more than half an hour is not sent, because it would be untrue', async () => {
  const it = bench(); await it.open(); it.desk.show(TEASER); await settle();
  it.net = false; it.desk.task.start(); await settle(); await it.pass(31 * 60_000);
  it.net = true; it.desk.back(); await settle();
  assert.equal(it.posts('/start').length, 0); assert.equal(it.server.tasks[TEASER].status, 'open');
  assert.equal(it.desk.view().task.standing.body, 'It waited more than half an hour for a connection. Press “Start” when you work on it.');
});

test('Done waits five seconds and can be taken back', async () => {
  const it = bench(); it.server.tasks[FOLDERS].status = 'in_progress'; await it.open(); it.desk.show(FOLDERS); await settle();
  it.desk.task.done(); await settle();
  assert.equal(it.desk.view().task.closing.until, it.at + undoFor); assert.equal(it.posts('/act').length, 0);
  it.desk.task.undo(); await it.pass(undoFor + 1000);
  assert.equal(it.posts('/act').length, 0); assert.equal(it.server.tasks[FOLDERS].status, 'in_progress');
  it.desk.task.done(); it.desk.task.done(); await it.pass(undoFor + 1000);
  assert.deepEqual(it.posts('/act').map(([, body]) => body), [{ task: FOLDERS, action: 'done' }], 'a double press is one');
  assert.equal(it.server.tasks[FOLDERS].status, 'done');
});

test('a refusal is one plain sentence, and none of them speaks of a phone', async () => {
  const it = bench(); await it.open(); it.desk.show(TEASER); await settle();
  it.refuse = 'closed'; it.desk.task.start(); await settle();
  const { standing } = it.desk.view().task;
  assert.equal(standing.tone, 'trouble'); assert.equal(standing.body, 'This task is already finished, so nothing was changed.');
  assert.equal(it.desk.view().rows.find((row) => row.task === TEASER).side, 'Not sent');
  for (const why of ['closed', 'waiting', 'gone', 'off', 'changed', 'conflict', 'denied', 'invalid', 'late', 'absent', null]) for (const who of ['Mira Kapoor', null]) {
    const words = here(refusedWords(why, { who }));
    assert.ok(words.length > 5 && !/phone|\btap\b/i.test(words), words);
  }
});

test('another sign-in on this computer never sends what the one before kept', async () => {
  const it = bench(); await it.open(); it.desk.show(TEASER); await settle();
  it.net = false; it.desk.task.block('Waiting for the logo'); await settle(); it.net = true;
  await it.open('vitals.example|2'); await it.pass(120_000);
  assert.equal(it.posts('/blocked').length, 0); assert.equal(it.desk.waits(), 0);
});

test('an answer that was on its way when somebody pressed Start does not take it back', async () => {
  const it = bench(); await it.open(); await it.pass(11 * 60_000);
  let go; it.hold = new Promise((r) => { go = r; });
  it.desk.show(TEASER); await settle();                       // the question is out, its answer still says "open"
  it.desk.task.start(); await settle(); it.hold = null; go(); await settle();
  assert.equal(it.posts('/start').length, 1); assert.equal(it.desk.view().task.view.stage, 'doing');
});

test('a day that does not come says so with a way out; a task that is gone says that', async () => {
  const it = bench(); it.down = true; await it.open();
  assert.deepEqual([it.desk.view().rows, it.desk.view().failed, it.desk.view().offline], [null, true, false]);
  it.down = false; await it.desk.refresh(); await settle();
  assert.equal(it.titles().length, 3);
  it.server.gone.add(TEASER); it.desk.show(TEASER); await settle();
  assert.equal(it.desk.view().task.gone, true); assert.equal(it.desk.view().task.note, 'This task is not on your list any more.');
});
