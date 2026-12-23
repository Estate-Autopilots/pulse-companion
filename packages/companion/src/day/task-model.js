// Made by packages/companion/scripts/take-phone-day.mjs from apps/mobile/spike/native/task/model.ts (5df7b05a). Change it there, not here.
import { canComplete, openStatuses } from './task-completion.js';
import { noteLimit } from './task-completion.js';
import { versionsFromUpdates, versionWords } from './answers.js';
import { readBrief } from './links.js';
import { blockedWords } from './task-completion.js';
import { due, firstName, names, since, when } from './task-words.js';
export const materialWord = { footage: 'Footage', script: 'Script', references: 'References' };
/** Said on the task when a material is missing. The same words again mean it was asked already. */
export const askWords = (kind, to) => (to ? firstName(to) + ', ' : '') + (kind === 'references' ? 'which references should I follow? None are on this task yet.'
    : `where is the ${kind === 'footage' ? 'footage' : 'script'}? The link is not on this task yet.`);
const askedFor = (kind, body) => body.endsWith(kind === 'references' ? 'which references should I follow? None are on this task yet.'
    : `where is the ${kind}? The link is not on this task yet.`);
const same = (a, b) => !!a && !!b && a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
const payload = (row) => row.payload;
const latest = (held, op) => held.findLast(row => row.op === op) ?? null;
const words = (value) => value.replace(/\s+/g, ' ').trim();
/** On its way, kept on this phone, or perhaps already there: nothing new of the same kind may go beside it. */
export const unsettled = (item) => item !== null && (item.state !== 'failed' || (item.uncertain && !item.final));
/** The status as it will be once what waits on this phone has gone out. */
export function statusNow({ row, card, talk, held, ended }) {
    const read = ended?.status ?? talk?.status ?? card?.status ?? row.status ?? 'unknown';
    const open = held.filter(item => item.state !== 'failed' && (item.op === 'start' || item.op === 'blocked'));
    const last = open.at(-1);
    return !openStatuses.has(read) || !last ? read : last.op === 'start' ? 'in_progress' : read;
}
export function taskView(facts, now) {
    const { row, card, talk, day, people, me, held, finishes } = facts;
    const status = statusNow(facts), title = card?.title ?? talk?.title ?? row.title;
    const giverName = card?.giverId ? people.get(card.giverId) ?? null : null;
    const giver = same(giverName, me) ? null : giverName, reviewer = same(card?.reviewer?.name, me) ? null : card?.reviewer?.name ?? null;
    const who = reviewer ?? giver;
    // Newest first from the server; a conversation reads downwards.
    const updates = talk?.updates ?? [], whole = !!talk && !talk.partly && updates.length < 10;
    const list = facts.versions ?? (talk ? versionsFromUpdates(updates, whole) : null);
    const versions = list?.list ?? [], newest = versions[0] ?? null;
    const back = facts.back && openStatuses.has(status) && status !== 'in_review' ? facts.back : null;
    // Handed in and not sent back since: the next step is no longer to hand in.
    const handed = newest && !(back?.at && newest.at < back.at) ? newest : null;
    const stage = !openStatuses.has(status) ? 'done' : status === 'in_review' ? 'with' : status === 'blocked' ? 'blocked'
        : back && !handed ? 'back' : status === 'in_progress' ? 'doing' : 'ready';
    const kind = card?.kind ?? 'task';
    const gone = facts.gone === true, talking = !gone && (talk ? talk.open : true);
    const brief = card ? readBrief(card.brief) : null;
    const lines = [...updates].reverse().map((item) => {
        const version = versionsFromUpdates([item], true)?.list[0] ?? null;
        return { id: item.id, mine: same(item.author, me), author: item.author ?? 'Teammate', body: item.body, at: item.at, version,
            kind: version ? 'version' : item.body.startsWith('Blocked: ') ? 'blocked' : 'said', state: 'there', heldId: null, over: null };
    });
    for (const item of held) {
        if (item.op !== 'note')
            continue;
        const body = String(payload(item)?.body ?? '');
        if (!body || lines.some(line => line.state === 'there' && line.mine && line.body === body && line.at !== null && Date.parse(line.at) >= item.at - 60_000))
            continue;
        lines.push({ id: item.id, mine: true, author: me, body, at: new Date(item.at).toISOString(), kind: 'said', version: null, heldId: item.id,
            state: item.state === 'failed' ? item.uncertain ? 'unsure' : 'failed' : item.state,
            over: item.state !== 'failed' || !item.final ? null : item.uncertain ? 'It cannot go again. Look whether it stands above.' : refusedWords(item.why, { who }, true) });
    }
    const materials = kind !== 'edit' || !brief ? [] : ['footage', 'script', 'references'].map(name => {
        const found = brief.materials[name], asks = lines.filter(line => line.mine && line.kind === 'said' && askedFor(name, words(line.body))), last = asks.at(-1);
        return { kind: name, links: found?.links ?? [], inText: found?.inText ?? false,
            asked: last?.state === 'there' ? last.at : null, asking: last?.state === 'waiting' || last?.state === 'sending' };
    });
    // Only what can work is offered. An older server takes a version as an update, so it needs the conversation.
    const reach = !gone && (day || talking), finish = !gone && finishes && canComplete(status);
    const edit = kind === 'edit';
    const waiting = { start: latest(held, 'start'), blocked: latest(held, 'blocked'), version: latest(held, 'version'), done: latest(held, 'complete') };
    // On its way, kept on this phone or perhaps arrived: until that is settled there is nothing more to hand in or to finish.
    const going = unsettled(waiting.version) || unsettled(waiting.done);
    // A version that did not go out: finishing the task beside it would leave it behind.
    const missed = waiting.version !== null && !going && reach;
    const step = stage === 'done' || stage === 'with' || going || gone ? null
        : missed && stage !== 'blocked' ? 'hand-in'
            : stage === 'blocked' ? day ? 'go-on' : talking ? 'write' : null
                : stage === 'ready' && day ? 'start'
                    : edit && !handed && reach ? 'hand-in'
                        : finish ? 'done' : edit && reach ? 'hand-in' : talking ? 'write' : null;
    const told = facts.blocked?.told != null && facts.blocked.told > 2 ? facts.blocked.told + ' people' : names([reviewer, giver].filter((name) => !!name)
        .filter((name, i, all) => all.findIndex(other => same(other, name)) === i));
    return { id: row.id, title, kind, project: card?.project ?? row.project, parent: card?.parent ?? null, due: stage === 'done' ? null : due(card ? card.dueAt : row.dueAt, now), dueAt: stage === 'done' ? null : card ? card.dueAt : row.dueAt,
        giver, high: card?.high ?? false, stage, status, who, told, back: stage === 'back' ? back : null, blocked: stage === 'blocked' || (!day && stage !== 'done' && stage !== 'with') ? facts.blocked : null,
        running: stage === 'doing' || stage === 'back' ? facts.running : null, ended: facts.ended, approved: stage === 'done' && status !== 'cancelled' && !!handed && reviewer !== null && facts.ended?.status !== status, brief, materials, versions, next: list ? list.next : null, handed,
        read: { talk: !!talk, versions: list !== null }, lines, talking, quietWhy: talk && !talk.open ? talk.why : null, step, canBlock: (stage === 'ready' || stage === 'doing' || stage === 'back') && reach && !going && !unsettled(waiting.blocked),
        canChange: facts.changes === true && waiting.version?.state === 'waiting' && !waiting.version.uncertain,
        canAddVersion: reach && !going && (edit || versions.length > 0) && step !== 'hand-in' && (stage === 'with' || stage === 'doing' || stage === 'back'), waiting };
}
/** "V2", or "a version" while the number is not known. */
export const versionName = (next) => next === null ? 'a version' : 'V' + next;
// ------------------------------------------------------------------------------------------------ the calls of the page
/** What one tap on "Hand in" sends: the new address first, and for a server without it the link as an update and then, for
 *  a task that is not a step of a process, the same finish as "Done". A link too long for an update is only for the new one. */
export function handInCall(view, facts, url, note, newKey) {
    const said = note.trim() || null, number = view.next;
    const call = { taskId: view.id, requestId: newKey(), url, note: said, review: true };
    const fits = view.talking && versionWords(number, url, said).length <= noteLimit;
    if (!facts.day && !fits)
        return null;
    const status = view.status;
    return { ...call, older: !fits ? null : { number, noteId: newKey(), finish: facts.finishes && canComplete(status) && facts.card?.step !== true && view.stage !== 'with'
                ? { requestId: newKey(), status, title: view.title } : null } };
}
/** The same hand-in with another link or other words: only while the first ones have not left this phone. */
export function changedCall(call, facts, url, note) {
    const said = note.trim() || null, older = call.older && versionWords(call.older.number, url, said).length <= noteLimit ? call.older : null;
    return older || facts.day ? { ...call, url, note: said, older } : null;
}
/** Whether this read of the server shows what the phone is not sure of: the answer got lost, the thing itself did not. */
export function arrived(item, read) {
    const { status } = read, passed = status !== null && !['open', 'in_progress', 'blocked', 'unknown'].includes(status), since = item.at - 60_000;
    const said = (body) => read.updates.some(update => update.body === body && Date.parse(update.at) >= since);
    switch (item.op) {
        case 'note': return said(payload(item).body);
        case 'start': return status === 'in_progress';
        case 'blocked': return status === 'blocked' || said(blockedWords(payload(item).reason));
        case 'complete': return passed;
        case 'version': {
            const call = payload(item), older = call.older ?? null;
            const mine = (version) => version.url === call.url && (version.note ?? null) === (call.note ?? null) && Date.parse(version.at) >= since && version.number >= (older?.number ?? 0);
            // On an older server the link is only the first half of it: the task has to have gone on, too.
            return read.versions.some(mine) || ((!older?.finish || passed) && (versionsFromUpdates(read.updates, false)?.list ?? []).some(mine));
        }
        default: return false;
    }
}
/** Where the sheet starts: with what waits here, or with what was not taken. Nobody types the same thing twice. */
export function begun(view) {
    const { version, blocked } = view.waiting, call = version && !(version.state === 'failed' && version.uncertain) ? payload(version) : null;
    return { url: call?.url ?? '', note: call?.note ?? '', reason: blocked?.state === 'failed' ? payload(blocked)?.reason ?? '' : '' };
}
/** What was typed into the sheets and never sent, as it was kept. */
export function typedWords(text) {
    let kept = null;
    try {
        kept = JSON.parse(text || 'null');
    }
    catch { /* Nothing is made up from half a sentence. */ }
    const word = (value, most) => typeof value === 'string' ? value.slice(0, most) : '';
    return { url: word(kept?.url, 2000), note: word(kept?.note, 2000), why: word(kept?.why, 500) };
}
export function blockedCall(view, facts, reason, newKey) {
    const said = words(reason);
    return said.length >= 3 && said.length <= 500 && (facts.day || (view.talking && blockedWords(said).length <= noteLimit)) ? { taskId: view.id, requestId: newKey(), reason: said } : null;
}
/** Three reasons that are true most days, by the kind of work and by what is really missing. */
export function readyReasons(view) {
    const missing = view.materials.filter(item => !item.links.length && !item.inText).map(item => item.kind === 'footage' ? 'The footage is missing'
        : item.kind === 'script' ? 'The script is missing' : 'I need a reference to follow');
    const usual = view.kind === 'edit' ? ['Some clips are missing', 'I cannot open the footage', view.who ? `I need an answer from ${firstName(view.who)}` : 'I need an answer first', 'The script is not final']
        : view.kind === 'shoot' ? ['The model has not confirmed', 'The site is not ready', 'The client has not answered'] : ['I need an answer first', 'I need access to a file', 'Someone else has to finish first'];
    return [...missing, ...usual].filter((item, i, all) => all.indexOf(item) === i).slice(0, 3);
}
/** What a refusal means, in words with the way out. `over`: it cannot go again. */
export function refusedWords(why, view, over = false) {
    switch (why) {
        case 'closed': return 'This task is already finished, so nothing was changed.';
        case 'waiting':
        case 'prerequisite': return 'Another task has to be finished first.';
        case 'gone':
        case 'assignment': return 'This task is not yours any more. Nothing was changed.';
        case 'off': return 'Tasks are switched off for your company.';
        case 'changed':
        case 'conflict': return 'The task changed in the meantime. Look at it once more.';
        case 'audience': return 'People outside your team can read this task, so nothing is posted from the phone.';
        case 'paused': return 'Updates from the phone are paused on this task.';
        case 'denied': return 'This phone has to sign in again.';
        case 'invalid': return 'That was not accepted. Check the words and the link.';
        case 'late': return 'It lay here too long and would say something about yesterday. Say it again if it is still so.';
        case 'absent': return 'This does not work here yet. Nothing was changed.';
        default: return over ? 'Nothing was changed.' : view.who ? `Not sent. Try again, or tell ${firstName(view.who)}.` : 'Not sent. Try again.';
    }
}
const base = { body: null, under: null, version: null, again: null, over: null, working: false };
/** "V2", as this phone called it when it was handed in. What is handed in on a shoot is its footage. */
const heldName = (held, view) => { if (view.kind === 'shoot')
    return 'The footage link'; const number = payload(held)?.older?.number ?? view.next; return number ? 'V' + number : 'Your version'; };
/** What stands in the way of one more hand-in, finish or "Blocked", in one sentence. null: nothing. */
export function inTheWay(view, ops) {
    for (const op of ops) {
        const held = view.waiting[op];
        if (!held || !unsettled(held))
            continue;
        const what = op === 'version' ? heldName(held, view) : op === 'done' ? '“Done”' : '“Blocked”';
        return held.state === 'failed' ? `It is not sure that ${what} arrived. Tap “Try again” there first, it is never sent twice.`
            : held.state === 'waiting' && !held.uncertain ? `${what} is still on this phone. It goes out first.` : `${what} is still on its way. Wait until it is there.`;
    }
    return null;
}
/** On an older server the link can be on the task while the task itself did not go on. null: it did, or was not meant to. */
export const halfway = (receipt, view) => receipt.way !== 'older' || typeof receipt.finished !== 'string' ? null
    : `${receipt.number ? 'V' + receipt.number : 'The link'} is on the task, but ${view.who ? firstName(view.who) + ' does not have it' : 'the task is not finished'} yet. ` + refusedWords(receipt.finished, view, true);
export function newsOf(was, is, now) {
    const old = standing(was, now, true), next = standing(is, now, true), other = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
    if (next && (next.id !== old?.id || next.head !== old.head || next.body !== old.body))
        return { words: next.head, talk: false };
    const known = new Set(was.lines.map(line => line.id)), line = is.lines.findLast(item => !item.mine && !known.has(item.id));
    if (line)
        return { words: line.author ? firstName(line.author) + ' wrote an update' : 'There is a new update', talk: true };
    return { words: is.dueAt !== was.dueAt ? 'The due time changed' : other(is.brief, was.brief) || other(is.materials, was.materials) ? 'The brief changed' : 'This task changed', talk: false };
}
export function standing(view, now, online) {
    const { waiting, who, told } = view, to = who ? firstName(who) : null;
    const later = online ? 'It goes out by itself in a moment.' : `It goes ${to ? 'to ' + to : 'out'} by itself when you are online.`;
    const lost = ['version', 'done', 'blocked', 'start'].map(kind => ({ kind, held: waiting[kind] })).find(item => item.held?.state === 'failed');
    const name = (held) => heldName(held, view), hold = view.kind === 'shoot' ? 'On hold' : 'Blocked';
    if (lost?.held) {
        const { kind, held } = lost, unsure = held.uncertain;
        const what = { version: name(held), done: 'Done', blocked: hold, start: 'Start' }[kind];
        return { ...base, id: 'lost ' + held.id, tone: 'trouble', ...(held.final ? { over: held } : { again: held }), head: unsure ? `Not sure ${kind === 'version' ? what + ' arrived' : `“${what}” arrived`}` : `${kind === 'version' ? what : `“${what}”`} was not sent`,
            body: unsure ? held.final ? 'The connection broke while it was sent, and now it cannot go again. Look on this page whether it is there.' : 'The connection broke while it was sent. Trying again never sends it twice.'
                : kind === 'start' && held.why === 'late' ? 'It waited more than half an hour for a connection. Tap “Start” when you work on it.' : refusedWords(held.why, view, held.final).replace(/^Not sent\. /, ''),
            // What was typed for a task that ended meanwhile is still wanted somewhere else.
            under: kind === 'version' && held.final ? payload(held)?.note ?? null : null };
    }
    if (waiting.version) {
        const what = name(waiting.version), url = payload(waiting.version)?.url ?? null, sending = waiting.version.state === 'sending' || online;
        return { ...base, id: 'version ' + waiting.version.id, tone: 'calm', working: sending, head: sending ? `Handing in ${what}` : `${what} is on this phone`, body: sending ? null : later,
            version: url ? { id: waiting.version.id, number: view.next ?? 0, label: what, url, note: null, at: new Date(waiting.version.at).toISOString(), by: null } : null };
    }
    if (waiting.done) {
        const sending = waiting.done.state === 'sending' || online;
        return { ...base, id: 'done ' + waiting.done.id, tone: 'calm', working: sending, head: sending ? 'Marking it done' : 'Done is on this phone', body: sending ? null : later };
    }
    if (waiting.blocked) {
        const sending = waiting.blocked.state === 'sending' || online;
        return { ...base, id: 'blocked ' + waiting.blocked.id, tone: 'calm', working: sending, head: sending ? `Telling ${to ?? 'the others'}` : `“${hold}” is on this phone`,
            body: String(payload(waiting.blocked)?.reason ?? ''), under: sending ? null : later };
    }
    switch (view.stage) {
        case 'back': return { ...base, id: 'back', tone: 'back', head: `${view.back?.by ? firstName(view.back.by) : to ?? 'It'} ${view.back?.by || to ? 'wants changes' : 'came back'}`,
            body: view.back?.note ?? null, under: view.back?.at ? 'Sent back ' + when(view.back.at, now) : null, version: view.versions[0] ?? null };
        case 'with': {
            const at = view.handed?.at ?? view.ended?.at ?? null;
            return { ...base, id: 'with', tone: 'good', head: `${!view.handed ? 'It is' : view.kind === 'shoot' ? 'The footage is' : 'V' + view.handed.number} with ${to ?? 'the reviewer'}${at ? ' since ' + since(at, now) : ''}`,
                body: view.handed?.note ?? null, under: null, version: view.handed };
        }
        case 'blocked': return { ...base, id: 'blocked', tone: 'back', head: hold + (view.blocked ? ' since ' + since(view.blocked.at, now) : ''), body: view.blocked?.reason ?? null,
            under: view.blocked?.told === 0 ? 'Nobody could be told. Call them.' : view.blocked && told ? told + (told.includes(' and ') || /^\d/.test(told) ? ' know' : ' knows') : null };
        case 'done': return view.approved ? { ...base, id: 'done', tone: 'good', head: 'Approved', under: view.handed ? `${view.kind === 'shoot' ? 'The footage' : 'V' + view.handed.number}, handed in ${when(view.handed.at, now)}` : null, version: view.handed } : { ...base, id: 'done', tone: 'good', head: view.status === 'cancelled' ? 'This task was taken back' : view.ended ? 'Done, ' + when(view.ended.at, now) : 'Done', version: view.handed };
        // An older server has no such state: the people were told in the updates, and the task went on.
        default: return view.blocked ? { ...base, id: 'told', tone: 'calm', head: (told || 'The others') + (told && !told.includes(' and ') && !/^\d/.test(told) ? ' knows' : ' know') + ' it is blocked', body: view.blocked.reason,
            under: 'Said ' + when(view.blocked.at, now) } : null;
    }
}
