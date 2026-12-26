// The desktop quick panel (Windows tray / Mac menu bar). Uses the shared companion core; the Rust side keeps
// the device credential, talks to Vitals OS, positions the window, shows notifications and drives the tray.
// Settings live in their own window (settings.html); the full Vitals OS opens in the Vitals OS window.
import { applyLocal, badge, celebration, clockOffset, createWait, deriveView, demoClient, demoClock, dueReminders, prefsWith, shouldPopUp, projected, sinceClock, troubleView } from './companion/index.js';
import { DesktopSession } from './companion/desktop-session.js';
import { UpdateController, canOfferUpdate } from './companion/updates.js';
import { updateCard } from './update-card.js';
import { mountCommunications } from './companion/communications.js';
import { mountPanel, renderConnect } from './companion/panel.js';
import { mountFeatures } from './companion/features.js';
import { createDesk } from './companion/day/desk.js';
import { part } from './companion/day/draw.js';
import { mountDay } from './companion/day/day-view.js';
import { applyTheme, followGround, store } from './prefs.js';
import { addressHost, renderAddress, saveAddress } from './address.js';
import { ADMIN_WAIT, follow, learnCompany, place } from './pairing.js';
import { DEMO_CONVERSATION, demoChats } from './demo-comms.js';
import { demoDay, stage } from './demo-day.js';

const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const listen = (name, run) => { try { return window.__TAURI__.event?.listen(name, run)?.catch?.(() => {}); } catch { return null; } };
const root = document.getElementById('app');
const updateHost = document.getElementById('update-host');
const state = {
  session: null, payload: null, offset: 0, demo: null, screen: 'day', busy: false, status: null, celebrate: false,
  connect: { phase: 'start' }, address: {}, prefs: prefsWith(store.get('prefs', {})), mode: store.get('mode', null), queue: [], legacyQueue: store.get('queue', []).length > 0,
  drawn: 0, shown: new Set(store.get('shown', [])), info: { version: '', shortcut: 'Ctrl+Alt+P' }, lastTray: '', lastTrayMenu: '', stopPoll: () => {},
};
applyTheme(); followGround(invoke);
/** What this computer knows last about its connection, by its own clock: an answer came, or a call found no way out. */
const link = { heard: 0, lost: 0 };
const cut = () => !state.demo && link.lost > link.heard;
const through = (call) => call.then((answer) => { link.heard = Date.now(); return answer; }, (e) => { const f = failure(e); if (f.offline) link.lost = Date.now(); else if (f.status) link.heard = Date.now(); throw f; });
/** Chats, inbox and wallet of the invented person, or of the one who is signed in. */
const talk = (path, body) => state.demo ? state.demo.chats.call(path, body) : through(invoke('companion_request', { path, body: body ?? null }));
const openPage = (href) => void invoke('open_pulse', { path: href });
const communications = mountCommunications(root, {
  call: talk, clock: () => now(),
  onFixPings: () => void invoke('companion_ping_fix').then((r) => { communications.pingIssue(r?.ok ? null : r?.message ?? null); if (r?.ok) communications.status('Pings are on.', { transient: true }); }).catch((e) => communications.status(failure(e).message)),
  onOpen: openPage, onSwitch: () => void signOut(), onResize: fit,
  isVisible: () => state.panelVisible !== false && document.visibilityState === 'visible', store,
  tools: [
    { id: 'app', label: 'Open the Vitals OS window', icon: 'window', onClick: () => void invoke('open_app', { path: null }) },
    { id: 'settings', label: 'Settings', icon: 'settings', onClick: () => void invoke('open_settings', { section: null }) },
    { id: 'hide', label: 'Hide', icon: 'hide', onClick: () => void invoke('panel_hide') },
  ],
});
// Today: the day card, what to do next, then late-mark protection, "your day" and the time wallet; last, how fresh it all is.
const [panelHost, dayHost, featuresHost, lineHost] = [0, 1, 2, 3].map(() => document.createElement('div'));
communications.todayHost.append(panelHost, dayHost, featuresHost, lineHost);
const features = mountFeatures(featuresHost, { call: talk, onOpen: openPage, now: () => now() });
// What to do next, and one task in its place. It goes through the web sign-in of this computer (companion_web): the phone's own way to a
// day refuses computers. What is kept of the invented day never touches the real one.
const invented = new Map();
const shelf = (name) => ({
  get: () => state.demo ? invented.get(name) ?? null : store.get(name, null),
  put: (value) => { if (state.demo) invented.set(name, value); else if (value === null) localStorage.removeItem(`pulse.${name}`); else store.set(name, value); },
});
const desk = createDesk({
  call: (path, body, tag) => state.demo ? state.demo.day(path, body) : through(invoke('companion_web', { path, body: body ?? null, tag: tag ?? null })),
  // A computer that calls itself offline while answers come all the same is not believed.
  keep: shelf, clock: () => state.demo ? state.demo.clock() : Date.now(), online: () => state.demo ? state.demo.net : navigator.onLine !== false || !cut(), changed: () => { foot(); day.draw(); },
});
const day = mountDay(dayHost, {
  desk, openPage, resized: fit, quiet: () => !!state.trouble, told: cut,
  openLink: (url) => state.demo ? 'In the demo no links are opened.' : invoke('open_link', { url }).then(() => null, (e) => failure(e).message),
  layout: (task) => { panelHost.hidden = featuresHost.hidden = lineHost.hidden = task; },
});
const panel = mountPanel(panelHost, {
  onAction: (id) => void (id === 'retry' ? retry() : act(id)),
  onMode: (mode) => { state.mode = mode; store.set('mode', mode); render(); },
  onOpen: (href) => { recovery.notice = null; try { recovery.save(); } catch {} state.status = null; void invoke('open_pulse', { path: href }); render(); },
  onTool: () => {},
});
const wait = createWait(() => render());

const updateContext = () => ({ signedIn: !!state.session?.signedIn, demo: !!state.demo, busy: state.busy || state.installing, pending: state.queue.length > 0 || state.syncing, payload: state.payload });
const updates = new UpdateController({ check: () => invoke('update_check', { channel: store.get('updateChannel', 'test') }), prepare: () => invoke('update_prepare'), clock: Date.now, changed: () => updateUi() });
updates.laterUntil = store.get('updateLater', 0);
async function installUpdate() {
  if (!updates.offer(updateContext())) return;
  state.installing = true; render();
  try { await invoke('update_install', { safe: canOfferUpdate(updateContextForInstall()) }); }
  catch (e) { state.installing = false; state.status = { text: String(e), tone: 'warning' }; render(); }
}
function updateContextForInstall() { return { ...updateContext(), busy: state.busy }; }

function failure(e) {
  if (e && typeof e === 'object' && 'message' in e && !(e instanceof Error)) return e;
  try { return JSON.parse(String(e?.message ?? e)); } catch { return { message: String(e?.message ?? e ?? 'Something went wrong') }; }
}
const now = () => Date.now() + state.offset;
const client = () => state.demo ?? {
  companion: () => invoke('companion_request', { path: 'companion', body: null }),
  act: (id, extra = {}) => {
    const path = id === 'check-in' ? 'attendance/check-in' : id === 'check-out' ? 'attendance/check-out' : 'attendance/break';
    const body = { ...(id === 'check-in' ? { mode: 'office' } : id === 'break-start' ? { action: 'start' } : id === 'break-end' ? { action: 'end' } : {}), via: 'desktop', trigger: 'manual', ...extra };
    return invoke('companion_request', { path, body });
  },
};

const recovery = new DesktopSession({
  read: () => store.get('attendanceRecovery', null),
  write: (value) => { if (value) localStorage.setItem('pulse.attendanceRecovery', JSON.stringify(value)); else localStorage.removeItem('pulse.attendanceRecovery'); },
  client: () => ({
    companion: () => through(client().companion()),
    act: (id, extra) => through(client().act(id, extra)),
  }),
});
function restoreAttendance(session) {
  recovery.use(session);
  desk.use(session?.signedIn && session.deviceId ? `${session.base}|${session.deviceId}` : null, session?.personName ?? '');
  state.queue = recovery.queue; state.payload = recovery.payload;
  state.offset = recovery.offset;
}
/** What becomes of the attendance taps that did not go out: the shared queue sends them by itself, but nothing older than three hours. */
function kept() {
  const what = { 'check-in': 'Your check-in', 'check-out': 'Your check-out', 'break-start': 'The start of your break', 'break-end': 'The end of your break' }[state.queue[0].action];
  return state.queue.length > 1 ? `${state.queue.length} taps are kept for 3 hours and go out by themselves.` : `${what} is kept for 3 hours and goes out by itself.`;
}
/** The last line of the day. Connected it says nothing at all; without a connection since when, and the way back beside it. */
const lastLine = part('div', { class: 'connect-foot connection-status' });
lineHost.append(lastLine.node);
function foot() {
  const zone = state.payload?.utcOffsetMinutes ?? recovery.payload?.utcOffsetMinutes ?? 330, since = (at) => at ? sinceClock(at + recovery.offset, now(), zone) : null;
  const seen = since(recovery.confirmedAt), last = since(Math.max(link.heard, recovery.confirmedAt ?? 0));
  const text = state.demo ? 'Demo · nothing is saved' : state.trouble ? seen && `Last confirmed ${seen}` : cut() ? last && `No connection since ${last}` : recovery.error && !recovery.error.offline ? `No answer since ${seen}` : null;
  const legacy = state.legacyQueue && !state.demo, again = !!text && !state.demo && !state.trouble;
  lastLine.draw(text || legacy ? { text, legacy, again, trying: !!state.trying } : null, (its) => [
    its.legacy ? button('Review earlier taps on My desk', 'legacy', () => openPage('/me?tab=attendance')) : null,
    its.text ? Object.assign(document.createElement('span'), { textContent: its.text }) : null,
    its.again ? button(its.trying ? 'Trying…' : 'Try again', 'again', () => void retry()) : null]);
}
function button(text, key, run) {
  const node = Object.assign(document.createElement('button'), { type: 'button', textContent: text });
  node.dataset.key = key; node.addEventListener('click', run);
  return node;
}

// ---------------------------------------------------------------------------------------------------- render
function fit() {
  requestAnimationFrame(() => { const h = Math.ceil(root.scrollHeight + updateHost.getBoundingClientRect().height); if (h > 0) void invoke('panel_fit', { height: h }).catch(() => {}); });
}
function card(title, text, live = true) {
  const node = Object.assign(document.createElement('section'), { className: 'pc pc-notice' });
  if (live) { node.setAttribute('role', 'status'); node.setAttribute('aria-live', 'polite'); }
  node.append(Object.assign(document.createElement('h2'), { className: 'pc-title', textContent: title }), Object.assign(document.createElement('p'), { className: 'pc-sub', textContent: text }));
  return node;
}
function render() {
  if (state.session?.restoring && !state.demo) {
    root.replaceChildren(card('Opening your saved sign-in…', 'Your account stays protected on this computer. This takes a moment.'));
  } else if (state.screen === 'update-notes' && updates.candidate) {
    const notes = card(`What's new in Vitals OS ${updates.candidate.version}`, updates.candidate.notes, false);
    const back = Object.assign(document.createElement('button'), { type: 'button', className: 'pc-btn', textContent: 'Back to today' });
    back.addEventListener('click', () => { state.screen = 'day'; render(); });
    notes.append(back); root.replaceChildren(notes);
  } else if (state.screen === 'connect' && !state.session?.base) {
    // A new computer first learns which company it belongs to; sign-in appears once the address passes the probe.
    renderAddress(root, { ...state.address, still: !state.prefs.mascot }, addressHandlers);
    if (!state.prefs.mascot) root.querySelector('.pc-pip')?.remove();
  } else if (state.screen === 'connect') {
    renderConnect(root, { ...state.connect, place: place(state.session), still: !state.prefs.mascot }, connectHandlers);
    const asked = state.session;
    void learnCompany(invoke, asked).then((company) => { if (company && state.session === asked) { state.session = { ...asked, company }; render(); } });
    const foot = document.createElement('div');
    foot.className = 'connect-foot';
    foot.append(Object.assign(document.createElement('span'), { textContent: addressHost(state.session?.base) }));
    const settings = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Settings' });
    settings.addEventListener('click', () => void invoke('open_settings', { section: null }));
    foot.append(settings);
    root.append(foot);
    if (!state.prefs.mascot) root.querySelector('.pc-pip')?.remove();
  } else {
    const p = state.queue.length && state.payload ? projected(state.payload, state.queue) : state.payload;
    const trouble = state.trouble = state.demo ? null : wait.trouble(p, state.syncing ? null : recovery.error);
    const saved = state.queue.length ? `${cut() && !trouble ? 'No internet. ' : ''}${kept()}` : '';
    const said = trouble === 'offline' ? null : state.status; // "No connection" says it already
    communications.attach();
    panel.reset();
    panel.render(trouble ? troubleView(trouble) : deriveView(p, now(), { celebrate: state.celebrate }), {
      busy: state.busy || state.syncing || state.installing, status: said?.text ?? saved,
      statusTone: said?.tone ?? (saved ? 'warning' : undefined), mode: state.mode ?? p?.shift?.mode ?? 'office', showPip: state.prefs.mascot, openLabel: 'Open My desk', compact: !trouble,
    });
    foot();
    day.draw();
  }
  updateUi();
}
function updateUi() {
  const snapshot = { channel: store.get('updateChannel', 'test'), status: updates.status, running: updates.running, version: updates.candidate?.version ?? null };
  store.set('updateState', snapshot);
  void window.__TAURI__.event?.emit('pulse:update-state', snapshot)?.catch?.(() => {});
  const update = updates.offer(updateContext());
  if (!update) updateHost.replaceChildren();
  if (update) {
    if (updateHost.dataset.version !== update.version || !updateHost.firstElementChild) {
      updateHost.replaceChildren(); updateHost.dataset.version = update.version;
      updateCard(updateHost, { update, showPip: state.prefs.mascot, onResize: fit, onNotes: () => { state.screen = 'update-notes'; render(); }, onInstall: () => void installUpdate(), onLater: () => { updates.later(); store.set('updateLater', updates.laterUntil); } });
    }
    const announcement = `${store.get('updateChannel', 'test')}:${update.version}:${updates.laterUntil}`;
    if (store.get('updateAnnounced', '') !== announcement) { store.set('updateAnnounced', announcement); void invoke('panel_show').catch(() => {}); }
  }
  fit();
}
function tick() {
  if (state.screen !== 'day') return;
  desk.beat();
  if (Date.now() - state.drawn > 15_000) { state.drawn = Date.now(); foot(); day.draw(); } // "in work since", what became late meanwhile
  if (!state.demo && recovery.error?.offline && !cut()) void refresh(); // something else was answered since: the connection is back
  if (!state.payload) return;
  const p = state.queue.length ? projected(state.payload, state.queue) : state.payload;
  panel.tick(deriveView(p, now(), { celebrate: state.celebrate }));
}

// ---------------------------------------------------------------------------------------------------- data
/** `again`: the person asked once more (or the connection came back), so a call that still hangs is given up. */
async function refresh(again = false) {
  if ((state.session?.restoring && !state.demo) || state.busy || (state.syncing && !again) || (state.screen === 'connect' && !state.demo)) return;
  const session = state.session, demo = state.demo, run = state.run = {};
  const current = () => run === state.run && demo === state.demo && (demo || session === state.session), lost = cut(); // the demo needs no session
  if (again) { if (state.syncing) recovery.restart(); wait.reset(); state.status = null; }
  state.syncing = true;
  if (again) render();
  try {
    const result = demo ? { payload: await demo.companion() } : await recovery.refresh();
    if (!current() || !result) return;
    state.payload = result.payload; state.offset = clockOffset(result.payload);
    state.status = result.warning ? { text: result.warning, tone: 'warning' } : null;
    if (lost) desk.back();
  } catch (e) {
    if (!current()) return;
    const f = failure(e);
    if (f.signedOut) {
      updates.reset(); state.session = await invoke('companion_session'); restoreAttendance(state.session);
      state.screen = 'connect'; state.connect = { phase: 'start', message: f.message };
    } else { state.payload = recovery.payload; state.queue = recovery.queue; state.status = refusal(f, recovery.notice); }
  } finally {
    if (run === state.run) { state.syncing = false; state.queue = recovery.queue; render(); tray(); remind(); }
  }
  if (run !== state.run) return;
  if (state.payload) void features.refresh(state.payload.state).then(fit);
  void updates.poll(updateContext());
}
/** One sentence for a call that failed. Without a connection the last line and the kept tap say it already. */
function refusal(f, notice = null) {
  if (!notice && f.offline) return null;
  return { text: notice ?? (state.queue.length ? `${f.message} ${kept()}` : f.message), tone: 'warning' };
}
/** "Try again" answers at once, and for a moment also when the next no comes in a blink. */
async function retry() {
  state.trying = true; void desk.refresh();
  await Promise.all([refresh(true), new Promise((go) => setTimeout(go, 600))]);
  state.trying = false; foot(); fit();
}
async function act(id) {
  if (state.busy || state.syncing || state.installing || !state.payload) return;
  const before = state.payload, at = now(), extra = id === 'check-in' ? { mode: state.mode ?? before.shift?.mode ?? 'office' } : {};
  const session = state.session, demo = state.demo;
  state.busy = true; state.status = null;
  state.payload = applyLocal(before, id, at, extra);
  render();
  const slow = setTimeout(() => { state.status = { text: 'Sending…' }; render(); }, 1500);
  try {
    const result = demo ? (await demo.act(id, extra), { payload: await demo.companion() }) : await recovery.act(id, extra);
    if (session !== state.session || demo !== state.demo || !result) return;
    const p = result.payload;
    state.payload = p; state.offset = clockOffset(p); desk.acted();
    const party = id === 'check-in' && p.entry && !p.entry.late ? celebration(p) : null;
    const words = { 'check-in': 'Have a good day!', 'break-start': 'Enjoy your break', 'break-end': 'Welcome back' }[id]; // after the check-out the card says it all
    state.status = result.warning ? { text: result.warning, tone: 'warning' } : party || !words ? null : { text: words, tone: 'success' };
    if (party) { state.celebrate = true; setTimeout(() => { state.celebrate = false; render(); }, 4200); }
  } catch (e) {
    if (session !== state.session || demo !== state.demo) return;
    const f = failure(e); state.payload = recovery.payload ?? before;
    if (f.signedOut) {
      state.session = await invoke('companion_session'); restoreAttendance(state.session);
      state.screen = 'connect'; state.connect = { phase: 'start', message: f.message };
    } else { state.queue = recovery.queue; state.status = refusal(f); }
  } finally {
    clearTimeout(slow); state.busy = false; state.queue = recovery.queue; render(); tray();
    if (state.payload) void features.refresh(state.payload.state).then(fit);
  }
}
function tray() {
  const p = state.queue.length && state.payload ? projected(state.payload, state.queue) : state.payload;
  const b = state.session?.signedIn || state.demo ? badge(p, now()) : { text: '', tone: 'neutral', title: 'Vitals OS · sign in to check in' };
  const key = JSON.stringify(b);
  if (key !== state.lastTray) { state.lastTray = key; void invoke('set_tray', { text: b.text, tone: b.tone, title: b.title }).catch(() => {}); }
  // The tray menu carries the same one-click actions as the panel (Check in, Break, Back, Check out).
  // Rebuilt only when the state changes (not every minute), so an open menu is not pulled away.
  const signed = (state.session?.signedIn || state.demo) && p, view = signed ? deriveView(p, now()) : null;
  const actions = view && !state.busy && !state.queue.length ? view.actions.map(({ id, label }) => ({ id, label })) : [];
  const status = view ? (state.queue.length ? `${view.status} · not sent yet` : view.status) : !state.session?.signedIn ? 'Sign in to check in' : recovery.error ? 'No connection' : 'Connecting';
  const menu = JSON.stringify([status, actions]);
  if (menu !== state.lastTrayMenu) { state.lastTrayMenu = menu; void invoke('set_tray_actions', { status, actions }).catch(() => {}); }
}
function remind() {
  if (!state.payload || state.demo || state.queue.length || recovery.error || !recovery.fresh) return;
  const at = now();
  for (const r of dueReminders(state.payload, state.prefs, at, state.shown)) {
    state.shown.add(r.id);
    void invoke('notify', { title: r.title, body: r.body }).catch(() => {});
    if (r.kind === 'check-in' && state.prefs.popAtStart) void invoke('panel_show');
  }
  const pop = shouldPopUp(state.payload, state.prefs, at, state.shown);
  if (pop) { state.shown.add(pop); void invoke('panel_show'); }
  store.set('shown', [...state.shown].slice(-60));
}

// ---------------------------------------------------------------------------------------------------- sign-in
const connectHandlers = {
  async onPair() {
    state.connect = { phase: 'start', busy: true, message: 'Opening Vitals OS in your browser…' }; render();
    try {
      const started = await invoke('companion_pair_start', { expectedPerson: store.get('expectedPerson', null), base: state.session?.base });
      state.connect = { phase: 'code', code: started.code, url: started.verifyUrl, message: 'Waiting for your approval…' }; render();
      waitForApproval(started);
    } catch (e) { const f = failure(e); state.connect = { phase: f.gate ? 'gate' : 'error', message: f.message }; render(); }
  },
  onOpenUrl() { if (state.connect.code) void invoke('open_in_browser', { path: `/connect?code=${state.connect.code}` }); },
  onCancel() { state.stopPoll(); void invoke('companion_pair_cancel'); state.connect = { phase: 'start' }; render(); },
  onPasswordStart() { state.connect = { phase: 'password' }; render(); root.querySelector('input')?.focus(); },
  async onPassword({ username, password, code }) {
    state.connect = { ...state.connect, busy: true, message: 'Signing in…' }; render();
    try {
      const r = await invoke('companion_password', { base: state.session?.base, username, password, code: code || null });
      if (r.twoStep) { state.connect = { phase: 'password', twoStep: true, message: 'Enter the code from your authenticator app.' }; render(); return; }
      await signedIn(r);
    } catch (e) { const f = failure(e); state.connect = { phase: f.gate ? 'gate' : 'password', twoStep: state.connect.twoStep, message: f.message }; render(); }
  },
  onDemo() { startDemo('out', '9:46'); void refresh(true); },
};
const addressHandlers = {
  async onSave(value) {
    state.address = { value, busy: true }; render();
    try { state.session = await saveAddress(invoke, value); state.address = {}; state.connect = { phase: 'start' }; }
    catch (e) { state.address = { value, message: e.message }; }
    render();
  },
};
function waitForApproval(pairing) {
  state.stopPoll();
  state.stopPoll = follow(invoke, pairing, (connect) => { state.connect = connect; render(); }, (session) => void signedIn(session));
}
/** After a restart, a computer that waits for its admin keeps waiting (up to a day; the shell keeps the request). */
function resumeWait(session) {
  if (session.signedIn || !session.awaitingAdmin || state.demo) return;
  state.screen = 'connect'; state.connect = { phase: 'awaiting', code: session.awaitingAdmin.code, message: ADMIN_WAIT };
  waitForApproval(session.awaitingAdmin);
}
async function signedIn(session) {
  updates.reset();
  state.demo = null; state.session = session; restoreAttendance(session); state.screen = 'day'; state.connect = { phase: 'start' };
  await refresh(true); // never behind a call for the account before
  if (state.screen !== 'day' || recovery.error) return;
  state.status = { text: `Hello${session.personName ? `, ${session.personName.split(' ')[0]}` : ''}! You’re connected.`, tone: 'success' };
  state.celebrate = true; render();
  setTimeout(() => { state.celebrate = false; render(); }, 3500);
}
async function signOut() {
  updates.reset();
  state.session = await invoke('companion_sign_out');
  state.demo = null; restoreAttendance(state.session); state.payload = null; state.queue = []; state.screen = 'connect'; state.connect = { phase: 'start', message: 'Signed out of this computer.' };
  render(); tray();
}

/** The invented day of Asha Example: her card, her tasks and her chats on one clock. */
function startDemo(attendance, opens) {
  const clock = demoClock(opens), chats = demoChats(clock);
  invented.clear();
  state.demo = Object.assign(demoClient(attendance, clock), { clock, chats, net: true });
  state.demo.day = demoDay({ clock, net: () => state.demo?.net !== false });
  state.screen = 'day'; communications.snapshot(chats.snapshot());
  desk.use('demo', 'Asha Example'); desk.front();
}

// ---------------------------------------------------------------------------------------------------- start
/** The day is asked for only while the panel stands open; what was tapped goes out also behind closed doors. */
function seen(open) { if (state.seen !== open) { state.seen = open; if (open) desk.front(); else desk.away(); } }
window.pulsePanel = {
  hidden() { state.panelVisible = false; seen(false); },
  shown() { state.panelVisible = true; seen(true); root.firstElementChild?.classList.remove('pc-enter'); void root.offsetWidth; root.firstElementChild?.classList.add('pc-enter'); void refresh(); void communications.refresh(); },
};
// Escape goes back one step: a sheet, the task, then the panel.
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !(dayHost.offsetParent && day.escape())) void invoke('panel_hide'); });
addEventListener('online', () => { desk.back(); void refresh(true); });
addEventListener('offline', () => { link.lost = Date.now(); if (state.screen === 'day' && !state.session?.restoring) render(); });
const inboxTick = async () => {
  if (!state.session?.signedIn || state.demo) return;
  try {
    const s = await invoke('companion_ping_state');
    state.panelVisible = s.panelVisible; seen(s.panelVisible !== false);
    if (s.snapshot) { communications.snapshot(s.snapshot); if (s.snapshot.person?.id) store.set('expectedPerson', s.snapshot.person.id); }
    communications.pingIssue(s.pingIssue ?? null);
  } catch { /* native status unavailable */ }
};
async function boot() {
  try { state.info = await invoke('app_info'); } catch { /* defaults */ }
  const launch = state.info.launch ?? {};
  if (launch.theme) document.documentElement.dataset.theme = launch.theme;
  state.session = await invoke('companion_session');
  if (!state.session.restoring) restoreAttendance(state.session);
  state.screen = state.session.signedIn ? 'day' : 'connect';
  if (!state.session.signedIn && state.session.notice) state.connect = { phase: 'start', message: state.session.notice };
  if (!state.session.restoring) resumeWait(state.session);
  render();
  // A rendered, protected session-loading screen is healthy while saved credentials are restored.
  await invoke('update_healthy').catch(() => {});
  // Timers start before any network call, so one slow or failing request can never stop the clock or pings.
  setInterval(tick, 1000);
  setInterval(() => void inboxTick(), 2500);
  setInterval(() => { tray(); remind(); void desk.flush(); }, 30000);
  setInterval(() => void refresh(), 120000);
  setInterval(() => { void updates.poll(updateContext()); updateUi(); }, 60000);
  void listen('pulse:tray-action', ({ payload }) => { if (['check-in', 'break-start', 'break-end', 'check-out'].includes(payload?.action)) void act(payload.action); });
  void listen('pulse:open-conversation', ({ payload }) => {
    state.screen = state.session?.signedIn ? 'day' : 'connect'; if (payload.error && !state.session?.signedIn) state.connect = { phase: 'start', message: payload.error };
    render(); if (payload.channelId) communications.open(payload.channelId, payload.href); else if (payload.notificationId) communications.showInbox(); if (payload.error) communications.status(payload.error);
  });
  void listen('pulse:prefs', () => { state.prefs = prefsWith(store.get('prefs', {})); applyTheme(); panel.reset(); render(); });
  void listen('pulse:signed-in', async () => { const s = await invoke('companion_session'); if (s.signedIn && s.deviceId !== state.session?.deviceId) await signedIn(s); });
  void listen('pulse:signed-out', async () => { state.session = await invoke('companion_session'); if (!state.session.signedIn) { restoreAttendance(state.session); state.payload = null; state.screen = 'connect'; render(); tray(); } });
  void listen('pulse:address', async () => { const s = await invoke('companion_session'); if (!s.signedIn) { state.stopPoll(); state.session = s; restoreAttendance(s); state.payload = null; state.screen = 'connect'; state.connect = { phase: 'start' }; render(); tray(); } });
  void listen('pulse:presence', () => void refresh());
  void listen('pulse:install-update', () => void installUpdate());
  void listen('pulse:request-update-state', () => updateUi());
  void listen('pulse:check-updates', () => { if (store.get('updateState', {}).channel !== store.get('updateChannel', 'test')) updates.reset(); void updates.poll(updateContext(), true); });
  if (state.session.restoring) void finishSessionRestore();
  // --demo (runner screenshots, demos): synthetic day, inbox and chats on a chosen tab.
  if (launch.demo) {
    state.panelVisible = true; startDemo('in', '12:20');
    await refresh(true);
    if (launch.tab === 'inbox') communications.showInbox();
    else if (launch.tab === 'chats') communications.showChats();
    else if (launch.tab === 'conversation') communications.open(DEMO_CONVERSATION);
    else if (launch.tab === 'settings') await invoke('open_settings', { section: null }); // the way a person opens it: from the panel
    else await stage(launch.tab, { desk, demo: state.demo, host: dayHost });
    return;
  }
  void updates.poll(updateContext());
  void inboxTick();
  await refresh();
}

async function finishSessionRestore() {
  try {
    const session = await invoke('companion_session');
    if (!state.session?.restoring) return;
    if (session.restoring) { setTimeout(() => void finishSessionRestore(), 1000); return; }
    // A demo started meanwhile keeps its screen; the restored (signed-out) session only replaces the session.
    if (state.demo) { state.session = session; render(); return; }
    updates.reset(); updates.laterUntil = store.get('updateLater', 0);
    state.session = session; restoreAttendance(session); state.screen = session.signedIn ? 'day' : 'connect';
    if (!session.signedIn && session.notice) state.connect = { phase: 'start', message: session.notice };
    resumeWait(session);
    render(); await refresh(); void updates.poll(updateContext());
  } catch { if (state.session?.restoring) setTimeout(() => void finishSessionRestore(), 1000); }
}
void boot();
