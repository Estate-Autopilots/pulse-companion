// The invented work of one video editor, for "Try it without signing in", the pictures and the tests: a small server in memory that answers
// the same addresses as Vitals OS (me/day, tasks/<id>, its versions, Start, Blocked, Done). Nothing is sent anywhere, all names are invented.
const minute = 60_000, dayMs = 1440 * minute, ist = 330 * minute;
const ASHA = { id: 'd0000000-0000-4000-8000-000000000001', name: 'Asha Example' }, MIRA = { id: 'd0000000-0000-4000-8000-000000000002', name: 'Mira Kapoor' }, ARJUN = { id: 'd0000000-0000-4000-8000-000000000003', name: 'Arjun Mehta' };
const id = (n) => `a0000000-0000-4000-8000-00000000000${n}`, version = (n) => `e0000000-0000-4000-8000-0000000000${n}`;
const GULMOHAR = { id: 'b0000000-0000-4000-8000-000000000001', name: 'Gulmohar Terraces' }, MORPANKH = { id: 'b0000000-0000-4000-8000-000000000002', name: 'Morpankh Films' }, KAVERI = { id: 'b0000000-0000-4000-8000-000000000003', name: 'Kaveri Courtyard' };
/** The tasks the pictures open by name. */
export const DEMO_TASKS = { back: id(1), late: id(2), doing: id(3), blocked: id(4), plain: id(5) };

function work(at) {
  const today = Math.floor((at + ist) / dayMs) * dayMs - ist, on = (day, hour, min = 0) => new Date(today + day * dayMs + (hour * 60 + min) * minute).toISOString(), was = (iso) => new Date(Math.min(Date.parse(iso), at - 2 * minute)).toISOString(), past = (hour, min) => at > Date.parse(on(0, hour, min));
  return [
    { id: id(1), title: 'Reel 4: the flat at night', project: GULMOHAR, status: past(17, 30) ? 'in_review' : 'in_progress', dueAt: on(0, 18), type: 'edit', priority: 'high', reviewer: MIRA, giver: MIRA,
      notes: 'Footage: https://drive.google.com/drive/folders/gulmohar-night\nScript: https://docs.google.com/document/d/gulmohar-reel-4\nReference: https://www.instagram.com/reel/night-walk\n\nStart on the balcony, then through the living room to the kitchen.\n- Under 30 seconds, upright\n- Price only on the last card\n- Captions in Marathi and English',
      versions: [{ id: version(11), number: 1, url: 'https://drive.google.com/file/d/gulmohar-reel-4-v1/view', note: 'First cut, music from the list', at: on(-1, 17, 20), by: ASHA }], back: past(17, 30) ? null : { note: 'The music is too loud at 0:12, and the last shot is too short.', at: was(on(0, 11, 5)), byId: MIRA.id, by: MIRA.name }, since: null },
    { id: id(2), title: 'Teaser for the rooftop garden', project: MORPANKH, status: past(15, 0) ? 'in_review' : 'open', dueAt: on(-1, 18), type: 'edit', priority: 'normal', reviewer: MIRA, giver: ARJUN,
      notes: 'Footage: https://drive.google.com/drive/folders/rooftop-day-1 and https://drive.google.com/drive/folders/rooftop-drone\nLogo pack: https://www.dropbox.com/scl/fo/morpankh-logo\n\nFifteen seconds. Begin with the drone.\n\nScript:\nEvery evening has a place. Yours is on the seventh floor.', versions: [], back: null, since: null },
    { id: id(3), title: 'Captions for Reel 9', project: GULMOHAR, status: past(15, 50) ? 'done' : past(11, 45) ? 'in_progress' : 'open', dueAt: on(0, 16), type: 'edit', priority: 'normal', reviewer: null, giver: MIRA,
      notes: 'Footage: https://drive.google.com/file/d/gulmohar-reel-9/view\n\nMarathi first, English under it. Names stay in English.', versions: [], back: null, since: past(11, 45) && !past(15, 50) ? on(0, 11, 32) : null },
    { id: id(4), title: 'Walk-through of the sample flat', project: KAVERI, status: past(18, 45) ? 'in_review' : 'open', dueAt: on(0, 19), type: 'edit', priority: 'normal', reviewer: MIRA, giver: ARJUN,
      notes: 'Reference: https://www.youtube.com/watch?v=courtyard-walk\n\nTwo minutes, sideways, for the web page.', versions: [], back: null, since: null },
    { id: id(5), title: 'Sort last week’s footage into its folders', project: null, status: 'open', dueAt: on(0, 23, 59), type: null, priority: 'normal', reviewer: null, giver: ARJUN, notes: null, versions: [], back: null, since: null },
  ];
}

/** `clock()`: the hour of the invented day. `net()`: whether the invented computer is online. `ways`: { slow: ms, refuse: code, empty: true, down: true } for tests and pictures. */
export function demoDay({ clock = Date.now, net = () => true, ways = {} } = {}) {
  const tasks = ways.empty ? [] : work(clock()), find = (task) => tasks.find((it) => it.id === task), iso = () => new Date(clock()).toISOString();
  const answer = (status, body) => ({ status, body, etag: null, time: iso(), company: 'demo-company', person: ASHA.id });
  const day = () => {
    const at = clock(), today = new Date(at + ist).toISOString().slice(0, 10), open = tasks.filter((it) => ['open', 'in_progress', 'blocked'].includes(it.status));
    const page = (it) => ({ screen: 'task', id: it.id, href: `/tasks/${it.id}` });
    const meeting = new Date(Date.parse(today + 'T15:00:00+05:30')), needs = open.filter((it) => it.back).map((it) => ({ id: 'sent_back:' + it.id, what: 'sent_back', who: MIRA, project: it.project, title: it.title, text: 'Sent back: ' + it.back.note, verb: 'Fix', open: page(it), since: it.back.at, late: false }));
    const items = open.map((it) => ({ id: 'task:' + it.id, kind: it.type === 'edit' ? 'edit' : 'task', title: it.title, project: it.project, state: it.dueAt && Date.parse(it.dueAt) < at ? 'late' : it.dueAt ? 'today' : 'doing', status: it.status, priority: it.priority, day: it.dueAt ? new Date(Date.parse(it.dueAt) + ist).toISOString().slice(0, 10) : null, at: it.dueAt, endsAt: null, open: page(it) }));
    if (tasks.length) items.push({ id: 'meeting:review', kind: 'meeting', title: 'Review with Mira', project: null, state: 'today', status: null, priority: null, day: today, at: meeting.toISOString(), endsAt: new Date(+meeting + 30 * minute).toISOString(), open: { screen: 'meeting', id: 'review', href: '/calendar' } });
    items.sort((a, b) => (a.state === 'late' ? 0 : 1) - (b.state === 'late' ? 0 : 1));
    return { version: 1, serverTime: iso(), today, timeZone: 'Asia/Kolkata', me: { name: ASHA.name, kind: 'editor' }, checkIn: null, needsMe: { total: needs.length, items: needs }, todayList: { total: items.length, late: items.filter((it) => it.state === 'late').length, items }, unread: { chats: 0, messages: 0, notices: 0 }, waitingForMe: needs.length, iWaitFor: 0 };
  };
  const one = (it) => ({ task: { id: it.id, title: it.title, status: it.status, priority: it.priority, projectId: it.project?.id ?? null, projectName: it.project?.name ?? null, assigneeId: ASHA.id, reviewerId: it.reviewer?.id ?? null, reviewerName: it.reviewer?.name ?? null, createdBy: it.giver.id, dueAt: it.dueAt, type: it.type, notes: it.notes, source: 'pulse' },
    attachments: [], members: [], me: ASHA.id, events: [...(it.blocked ? [{ kind: 'status', from: 'in_progress', to: 'blocked', note: it.blocked.reason, at: it.blocked.at, by: ASHA.name, byId: ASHA.id }] : []), { kind: 'created', to: 'open', at: new Date(clock() - 2 * dayMs).toISOString(), by: it.giver.name, byId: it.giver.id }],
    life: { returned: ['open', 'in_progress', 'blocked'].includes(it.status) ? it.back : null, clock: { running: it.since ? { startedAt: it.since, personId: ASHA.id } : null } } });
  const versions = (it) => ({ taskId: it.id, nextNumber: (it.versions[0]?.number ?? 0) + 1, versions: it.versions.map((v) => ({ ...v, label: 'V' + v.number })) });
  const move = (it, status) => { const from = it.status; it.status = status; if (status !== 'in_progress') it.since = null; return from; };
  function take(path, body) {
    if (ways.down) return answer(503, { error: 'Try again in a moment.' });
    if (path === 'me/day') return answer(200, day());
    if (path === 'tasks/my-day/act') { const it = find(body?.task); if (!it) return answer(404, { error: 'Task not found', code: 'not_found' }); move(it, it.reviewer ? 'in_review' : 'done'); return answer(200, { id: it.id, status: it.status, at: iso() }); }
    const [, task, what] = /^tasks\/([0-9a-f-]{36})(?:\/(start|blocked|versions))?$/.exec(path) ?? [], it = find(task);
    if (!it) return answer(404, { error: 'Task not found', code: 'not_found' });
    if (body && ways.refuse) return answer(409, { error: 'This task is already finished.', code: ways.refuse });
    if (!what) return answer(200, one(it));
    if (what === 'start') { const from = move(it, 'in_progress'); it.blocked = null; it.since = iso(); return answer(200, { id: it.id, from, status: it.status, at: iso(), since: it.since }); }
    if (what === 'blocked') { const from = move(it, 'blocked'); it.blocked = { reason: body.reason, at: iso() }; return answer(200, { id: it.id, from, status: it.status, at: iso(), told: 1 }); }
    if (!body) return answer(200, versions(it));
    const from = it.status, made = { id: version(20 + it.versions.length), number: (it.versions[0]?.number ?? 0) + 1, url: body.url, note: body.note, at: iso(), by: ASHA };
    it.versions = [made, ...it.versions]; it.back = null;
    if (it.reviewer) move(it, 'in_review');
    return answer(200, { id: it.id, versionId: made.id, number: made.number, label: 'V' + made.number, from, status: it.status, at: iso(), told: it.reviewer ? 1 : 0 });
  }
  return async (path, body) => {
    if (ways.slow) await new Promise((go) => setTimeout(go, ways.slow));
    if (!net()) throw { offline: true, status: 0, message: 'You’re offline. Vitals OS will catch up when you’re back online.' };
    return take(path, body);
  };
}

/** Brings the panel into one state for the pictures (--demo --tab=…): one task, a sheet, a tap that waits for the connection. */
export async function stage(name, { desk, demo, host }) {
  const wait = (ms) => new Promise((go) => setTimeout(go, ms)), press = (key) => host.querySelector(`.vt-foot [data-key="${key}"]`)?.click();
  const open = async (task) => { desk.show(DEMO_TASKS[task]); await wait(120); };
  if (name === 'more') desk.unfold(true);
  if (name === 'task') await open('late');
  if (name === 'work') await open('doing');
  if (name === 'back' || name === 'hand-in' || name === 'kept') await open('back');
  if (name === 'hand-in') press('main');
  if (name === 'blocked') { await open('late'); press('blocked'); }
  if (name === 'kept') { demo.net = false; desk.task.handIn('https://drive.google.com/file/d/gulmohar-reel-4-v2/view', 'Music down, last shot two seconds longer'); }
  if (name === 'review') { await open('back'); desk.task.handIn('https://drive.google.com/file/d/gulmohar-reel-4-v2/view', 'Music down, last shot two seconds longer'); }
}
