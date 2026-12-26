// Made by packages/companion/scripts/take-phone-day.mjs from apps/mobile/spike/native/day/facts.ts (5df7b05a). Change it there, not here.
// The facts of one person's day, wherever they come from: the server's one answer (server-day.ts) or what this phone reads anyway
// (phone-day.ts). And how they read on Home at this moment. The time is always handed in. No network, no storage, no React.
import { canComplete, completionTitle } from './task-completion.js';
import { dayOrder } from './model.js';
import { checkedWords, companyZone, dateWords, dayOf, dueWords, hourOf, minuteOf, sinceWords } from './words.js';
export const dayRoles = ['founder', 'lead', 'coordinator', 'editor', 'sales', 'hr', 'staff'];
const screens = ['task', 'project', 'handover', 'shoot', 'chat', 'meeting', 'leave', 'approvals', 'time', 'inputs', 'inbox'];
export const isScreen = (value) => screens.includes(value);
export const isRole = (value) => dayRoles.includes(value);
export const fields = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
const oddMarks = /(?:(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\s])+/gu;
/** A name or a title as it is shown: one line, no hidden marks, at most `max` letters. The two joiners stay: Marathi and Hindi words
 *  are wrong without them. Null when nothing is left. */
export function label(value, max = 300) {
    if (typeof value !== 'string')
        return null;
    const text = value.normalize('NFC').replace(oddMarks, ' ').trim();
    if (!text.replace(/[\u200c\u200d\s]/g, ''))
        return null;
    if (text.length <= max)
        return text;
    const letters = [...text];
    return letters.length <= max ? text : letters.slice(0, max - 1).join('') + '…';
}
const ended = /[.!?…:।]$/u, inWord = /[\p{L}\p{M}\p{N}]/u;
/** Is it said there already, in whole words? "Reel 12" does not say "Reel 1". */
function says(text, part) {
    const all = text.toLocaleLowerCase('en'), it = part.toLocaleLowerCase('en');
    for (let at = all.indexOf(it); at >= 0; at = all.indexOf(it, at + 1))
        if (!inWord.test(all[at - 1] ?? '') && !inWord.test(all[at + it.length] ?? ''))
            return true;
    return false;
}
/** Who or which project, what happened, one verb. What is said once is not said again. */
export function needWords(fact, now, zone = companyZone) {
    // The text may hold a whole title and still has to end with its own words: "… was due Tue 22 Dec."
    const project = label(fact.project?.name), person = label(fact.person), title = label(fact.title), text = label(fact.text, 400) ?? '';
    const who = person ?? project ?? title ?? text;
    const about = [title, project].filter((part) => !!part && part !== who && !says(text, part)).join(', ');
    const what = [about && text && !ended.test(about) ? about + '.' : about, text === who ? '' : text].filter(Boolean).join(' ');
    return { id: fact.id, who, what, verb: label(fact.verb, 40) ?? 'Open', ...(person ? { person: true } : {}), ...(fact.late ? { late: true } : {}),
        ...(fact.since === null ? {} : { since: sinceWords(fact.since, now, zone) }), open: fact.open };
}
/** The facts of a need in a few letters. A cleared need stays away as long as this is the same. */
export function needKey(fact) {
    const text = JSON.stringify([fact.what, fact.person, fact.project?.id, fact.project?.name, fact.title, fact.text, fact.verb, fact.since, fact.late]);
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let at = 0; at < text.length; at++) {
        const code = text.charCodeAt(at);
        a = Math.imul(a ^ code, 2654435761);
        b = Math.imul(b ^ code, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (b >>> 0).toString(36) + (a >>> 0).toString(36);
}
/** A task or an edit of mine that can be finished from here: the existing call takes exactly this status and this title. */
export const canTick = (fact) => fact.task !== null && (fact.kind === 'task' || fact.kind === 'edit')
    && canComplete(fact.status) && completionTitle(fact.title);
/** A kept copy is read again for this moment: what was due yesterday is late now, and a meeting of yesterday is over. */
function stateNow(fact, now, today) {
    if (fact.task === null)
        return fact.state === 'late' ? 'late'
            : fact.day === null || fact.day === today || (fact.day < today && fact.endsAt !== null && fact.endsAt > now) ? 'today' : null;
    if (fact.day === null)
        return fact.state === 'today' ? 'doing' : fact.state;
    // What lies with a reviewer does not become late over night. The server may still call it so.
    if (fact.day < today && (fact.status !== 'in_review' || fact.state === 'late'))
        return 'late';
    // The server may call a thing late within its day. Later than today is only here because it is being worked on.
    return fact.day !== today ? fact.state === 'doing' ? 'doing' : null : fact.state === 'late' ? 'late' : 'today';
}
const kinds = { task: 'task', edit: 'edit', shoot: 'shoot', meeting: 'meeting' };
export const stages = { blocked: 'Blocked', in_review: 'In review' };
/** One line of the day, or null when it no longer belongs to today. */
export function lineWords(fact, now, zone = companyZone) {
    const today = dayOf(now, zone), state = stateNow(fact, now, today), title = label(fact.title);
    if (!state || !title)
        return null;
    const known = Object.hasOwn(kinds, fact.kind) ? kinds[fact.kind] : null, project = label(fact.project?.name);
    const other = known ? null : label(fact.kind.replace(/_/g, ' '), 40);
    // What has a time only counts it on its own day.
    const at = state === 'today' && fact.at !== null && dayOf(fact.at, zone) === today ? hourOf(fact.at, zone) : null;
    // An end after midnight is a smaller number than the start: a night shoot from 20:00 until 0:30.
    const until = at !== null && fact.endsAt !== null && fact.endsAt > fact.at && fact.endsAt - fact.at < 86_400_000 ? minuteOf(fact.endsAt, zone) : null;
    // Work of a later day is only here because it has been started. Its row says when it is due.
    const later = state === 'doing' && fact.day !== null && fact.day > today ? 'due ' + (fact.at === null ? dateWords(fact.day, today) : dueWords(fact.at, now, zone)) : null;
    const stage = [other && !says(title, other) ? other[0].toUpperCase() + other.slice(1) : null,
        Object.hasOwn(stages, fact.status ?? '') ? stages[fact.status] : null, later].filter(Boolean).join(', ');
    const late = state !== 'late' ? null : fact.day === null ? 'overdue' : fact.day === today && fact.at !== null ? dueWords(fact.at, now, zone) : dateWords(fact.day, today);
    return { id: fact.id, kind: known ?? (fact.task === null ? 'meeting' : 'task'), at, ...(until !== null ? { until } : {}), title,
        ...(project ? { project } : {}), ...(late ? { late } : {}), ...(stage ? { stage } : {}), ...(canTick(fact) ? { tick: true } : {}),
        ...(known ? {} : { other: other ?? fact.kind }), open: fact.open };
}
/** The lines of today, late first (oldest first), then by the hour, then what is being worked on. */
export function linesNow(facts, now, zone = companyZone) {
    const today = dayOf(now, zone), lines = [];
    for (const fact of facts) {
        const line = lineWords(fact, now, zone);
        // The day first, then its hour, both by the company's clock.
        if (line)
            lines.push({ line, late: line.late ? (fact.day ?? today) * 1440 + (fact.at === null ? 0 : minuteOf(fact.at, zone)) : 0 });
    }
    return dayOrder(lines.sort((a, b) => a.late - b.late).map(({ line }) => line));
}
/** A day of this age may still be called checked while the next answer is on its way. */
const stillGood = 600_000;
/** The day is read again and again. While that answer is on its way the page stays as it was, instead of blinking. */
export function settled(before, now, age) {
    if (now !== 'asking')
        return now;
    return before === 'old' || before === 'failed' || (before === 'confirmed' && age < stillGood) ? before : 'asking';
}
export const isCleared = (fact, cleared) => Object.hasOwn(cleared, fact.id) && cleared[fact.id] === needKey(fact);
/**
 * What Home may say. An empty list is only handed on when it is really empty, or with `offline`; until that is known it is null. An old
 * copy never says that nothing waits. Neither does a phone that cannot see everything, nor a list the person cleared himself, because
 * those things still wait: then `checked` stays null. `lines`: the day with the ticks of this phone in it.
 */
export function picture(facts, known, now, cleared = {}, lines) {
    if (!facts)
        return { needs: null, lines: null, checked: null, ...(known === 'failed' || known === 'old' ? { failed: true } : {}) };
    const open = facts.needs.filter(fact => !isCleared(fact, cleared)), away = facts.needs.length - open.length;
    const needs = open.map(fact => needWords(fact, now, facts.zone)), all = lines ?? linesNow(facts.lines, now, facts.zone);
    // One thing stands once: work that was sent back stands above with its button. Cleared there, it is in the list again.
    const back = new Set(open.flatMap(fact => fact.what === 'sent_back' && fact.open.screen === 'task' && fact.open.id ? [fact.open.id] : []));
    const day = back.size ? all.filter(line => line.open?.screen !== 'task' || !line.open.id || !back.has(line.open.id)) : all;
    const checked = checkedWords(facts.checkedAt, now, facts.zone);
    const rest = { ...(facts.more ? { more: facts.more } : {}), ...(away ? { cleared: away } : {}), ...(all.length && !day.length ? { above: true } : {}) };
    if (known === 'old')
        return { needs, lines: day, checked, offline: true, ...rest };
    if (known === 'failed')
        return { needs, lines: all.length ? day : null, checked, failed: true, ...rest };
    // The server's answer is about one day. Checked before midnight, it does not say what the new day holds.
    const another = facts.from === 'server' && dayOf(facts.checkedAt, facts.zone) !== dayOf(now, facts.zone);
    if (known === 'asking' || another)
        return { needs, lines: all.length ? day : null, checked: null, ...rest };
    // There is more than this phone could read, or what it read is of another day by its clock, and nothing of today is in it. That is not
    // "no work planned".
    if (!all.length && (!facts.whole.lines || (facts.lines.length > 0 && !linesNow(facts.lines, now, facts.zone).length)))
        return { needs, lines: null, checked: null, failed: true, ...rest };
    // A list that is cut, or has something in it this phone cannot read, is not handed on as if it were all of it.
    const cut = facts.whole.lines ? {} : { missing: { words: facts.from === 'server' ? 'Not all of today is here' : 'Not all tasks are here' } };
    return { needs, lines: day, checked: needs.length || (facts.whole.needs && !away) ? checked : null, ...(facts.from === 'phone' && !all.length ? { tasksOnly: true } : {}), ...cut, ...rest };
}
const text = (value, max = 4000) => typeof value === 'string' && value.length <= max;
const some = (value, max = 4000) => value === null || text(value, max);
const number = (value) => typeof value === 'number' && Number.isFinite(value);
const maybe = (value) => value === null || number(value);
const isNamed = (value) => { const it = fields(value); return value === null || (!!it && text(it.id, 200) && text(it.name)); };
function isOpen(value) {
    const it = fields(value);
    return !!it && isScreen(it.screen) && some(it.id, 200) && (it.project === undefined || text(it.project, 200));
}
const isNeed = (value) => {
    const it = fields(value);
    return !!it && text(it.id, 300) && text(it.what, 100) && some(it.person) && isNamed(it.project)
        && some(it.title) && text(it.text) && text(it.verb, 100) && maybe(it.since) && typeof it.late === 'boolean' && isOpen(it.open);
};
export const isLine = (value) => {
    const it = fields(value);
    return !!it && text(it.id, 300) && text(it.kind, 100) && text(it.title)
        && isNamed(it.project) && ['late', 'today', 'doing'].includes(it.state) && maybe(it.day) && maybe(it.at) && maybe(it.endsAt) && some(it.status, 100)
        && some(it.task, 200) && isOpen(it.open);
};
/** A day kept on this phone, only for exactly this company and person and only when every part of it is what it says it is. */
export function keptFacts(value, companyId, personId) {
    const it = fields(value), whole = fields(it?.whole), unread = fields(it?.unread), checkIn = fields(it?.checkIn), shift = fields(checkIn?.shift);
    if (!it || it.companyId !== companyId || it.personId !== personId || (it.from !== 'server' && it.from !== 'phone') || !text(it.zone, 100) || !isRole(it.role)
        || !Array.isArray(it.needs) || !it.needs.every(isNeed) || !Array.isArray(it.lines) || !it.lines.every(isLine) || !number(it.checkedAt) || !number(it.more)
        || typeof whole?.needs !== 'boolean' || typeof whole.lines !== 'boolean')
        return null;
    if (it.unread !== null && !(unread && number(unread.chats) && number(unread.messages) && number(unread.notices)))
        return null;
    if (it.checkIn !== null && !(checkIn && typeof checkIn.on === 'boolean' && text(checkIn.state, 100) && maybe(checkIn.since) && some(checkIn.mode, 100)
        && maybe(checkIn.workedMinutes) && maybe(checkIn.checkedInAt) && maybe(checkIn.breakMinutes) && (checkIn.shift === null || (shift && text(shift.start, 20) && text(shift.end, 20)))
        && Array.isArray(checkIn.next) && checkIn.next.every(next => text(next, 100))))
        return null;
    return value;
}
