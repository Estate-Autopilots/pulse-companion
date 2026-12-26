// Made by packages/companion/scripts/take-phone-day.mjs from apps/mobile/spike/native/day/server-day.ts (c41900b). Change it there, not here.
// The server's one answer for the day: GET /native/my-day, version 1 (contract 4-my-day.md). It is read for exactly this company and this
// person. What the phone needs is checked. What it does not know is passed over, and a new kind of thing is still shown with its own
// words. No network, no React; the store for the kept copy is handed in.
import { fields, isRole, isScreen, keptFacts, label } from './facts.js';
import { dayFrom, dayOf } from './words.js';
export const myDayPath = '/native/my-day';
/** The contract gives at most 20 needs and 50 lines. Far more than that is not read. */
const most = 200;
/** A tag as HTTP writes it. Nothing else is kept, and nothing else is ever sent back. */
export const isTag = (value) => typeof value === 'string' && /^(?:W\/)?"[\x21\x23-\x7e]{1,128}"$/.test(value);
const short = (value, max = 200) => typeof value === 'string' && value.length > 0 && value.length <= max;
const count = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
export function instant(value) {
    const at = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(value) ? Date.parse(value) : NaN;
    return Number.isFinite(at) ? at : null;
}
function named(value) {
    const it = fields(value), name = label(it?.name);
    return it && short(it.id) && name ? { id: it.id, name } : null;
}
/** A screen this phone does not have leads to the inbox. The web address beside it is not for the phone. */
function openOf(value, project) {
    const it = fields(value), screen = isScreen(it?.screen) ? it.screen : 'inbox';
    return { screen, id: screen !== 'inbox' && short(it?.id) ? it.id : null, ...(project ? { project: project.id } : {}) };
}
function needOf(it) {
    const title = label(it.title), text = label(it.text), project = named(it.project);
    if (!short(it.id) || !short(it.what, 100) || (!text && !title))
        return null;
    return { id: it.id, what: it.what, person: label(fields(it.who)?.name), project, title, text: text ?? '', verb: label(it.verb, 40) ?? 'Open',
        since: instant(it.since), late: it.late === true, open: openOf(it.open, project) };
}
function lineOf(it, today, zone) {
    const name = label(it.title), project = named(it.project), at = instant(it.at), endsAt = instant(it.endsAt);
    if (!short(it.id) || !short(it.kind, 100) || !name)
        return null;
    const task = /^task:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(it.id)?.[1] ?? null;
    const state = it.state === 'late' || it.state === 'doing' ? it.state : 'today';
    const said = dayFrom(it.day) ?? (at === null ? null : dayOf(at, zone));
    // Without a day it stands in today's list for today, unless it is late or only being worked on. What is no task and has neither
    // hour nor end is of today as well when it began earlier: a leave of several days. A meeting stays on its own day.
    const day = task || state === 'late' ? said ?? (state === 'today' ? today : null) : at === null && endsAt === null ? Math.max(said ?? today, today) : said ?? today;
    return { id: it.id, kind: it.kind, title: task ? it.title : name, project, state, day, at, endsAt, status: short(it.status, 100) ? it.status : null,
        task, open: openOf(it.open, project) };
}
/** The things of one list, each once. `whole`: every one of them was there and could be read. */
function listOf(value, read) {
    const items = [], ids = new Set(), given = value.items;
    let whole = given.length <= most;
    for (const row of given.slice(0, most)) {
        const it = fields(row), item = it && read(it);
        if (!item)
            whole = false;
        else if (!ids.has(item.id)) {
            ids.add(item.id);
            items.push(item);
        }
    }
    const total = count(value.total) ? value.total : null;
    return { items, whole: whole && total !== null && total <= given.length, more: Math.max(0, (total ?? 0) - items.length) };
}
function checkInOf(value) {
    const it = fields(value), shift = fields(it?.shift);
    if (typeof it?.on !== 'boolean' || !short(it.state, 100))
        return null;
    return { on: it.on, state: it.state, since: instant(it.since), mode: short(it.mode, 100) ? it.mode : null, workedMinutes: count(it.workedMinutes) ? it.workedMinutes : null,
        checkedInAt: instant(it.checkedInAt), breakMinutes: count(it.breakMinutes) ? it.breakMinutes : null,
        shift: short(shift?.start, 20) && short(shift.end, 20) ? { start: shift.start, end: shift.end } : null,
        next: Array.isArray(it.next) ? it.next.filter((next) => short(next, 100)).slice(0, 10) : [] };
}
function unreadOf(value) {
    const it = fields(value);
    return count(it?.chats) && count(it.messages) && count(it.notices) ? { chats: it.chats, messages: it.messages, notices: it.notices } : null;
}
/**
 * 'mismatch': the answer is about another company or person, so nothing of it may be shown. Null: it is not the day of the contract.
 * `checkedAt`: the moment of the answer by this phone's clock.
 */
export function readServerDay(body, companyId, personId, checkedAt) {
    const it = fields(body), needsMe = fields(it?.needsMe), todayList = fields(it?.todayList), today = dayFrom(it?.today), role = fields(it?.me)?.kind;
    if (!it || it.version !== 1 || !short(it.companyId) || !short(it.personId))
        return null;
    if (it.companyId !== companyId || it.personId !== personId)
        return 'mismatch';
    if (instant(it.serverTime) === null || today === null || !short(it.timeZone, 100) || !Array.isArray(needsMe?.items) || !Array.isArray(todayList?.items))
        return null;
    const zone = it.timeZone, needs = listOf(needsMe, needOf), lines = listOf(todayList, row => lineOf(row, today, zone));
    return { from: 'server', companyId, personId, zone, role: isRole(role) ? role : 'staff', needs: needs.items, lines: lines.items,
        whole: { needs: needs.whole, lines: lines.whole }, more: needs.more, unread: unreadOf(it.unread), checkIn: checkInOf(it.checkIn), checkedAt };
}
/** The server said that nothing changed: the same day, checked now. */
export const renewed = (day, checkedAt) => ({ ...day, checkedAt });
const key = 'day', version = 1;
export function keptDay(store, companyId, personId) {
    try {
        const it = fields(store?.get(key)), day = it?.v === version ? keptFacts(it.day, companyId, personId) : null;
        return day?.from === 'server' ? { day, etag: isTag(it?.etag) ? it.etag : null, ...(Number.isFinite(it?.ahead) && it?.ahead ? { ahead: it.ahead } : {}) } : null;
    }
    catch {
        return null;
    }
}
/** Null: nothing of it stays on this phone. */
export function keepDay(store, kept) {
    try {
        store?.put(key, kept ? { v: version, day: kept.day, etag: kept.etag, ...(kept.ahead ? { ahead: kept.ahead } : {}) } : undefined);
    }
    catch { /* The page is on the screen anyway. */ }
}
