// Made by packages/companion/scripts/take-phone-day.mjs from apps/mobile/spike/native/flows/answers.ts (5df7b05a). Change it there, not here.
// What the server says about one task, its versions, the inbox, colleagues and the week, as plain facts. Every reader here
// takes the fields it needs and leaves the rest alone, because these answers grow (V/contracts/README.md). An answer about
// another company, person, phone or task is nothing. No React, no phone, no network.
export const fields = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isId = (value) => typeof value === 'string' && uuid.test(value);
const text = (value) => typeof value === 'string' && value.trim() ? value.trim() : null;
const number = (value) => typeof value === 'number' && Number.isFinite(value) ? value : 0;
/** An instant as ISO text, or null. The older reads send PostgreSQL's own spelling. */
export function instant(value) {
    if (typeof value !== 'string')
        return null;
    const at = Date.parse(value.replace(/^(\d{4}-\d{2}-\d{2}) (?=\d)/, '$1T').replace(/([+-]\d{2})$/, '$1:00'));
    return Number.isFinite(at) ? new Date(at).toISOString() : null;
}
const editing = /\b(?:edit(?:s|ing|ed)?|re-?edit|cut|cuts|rough cut|reels?|teasers?|trailers?|montage|colou?r\s*(?:grade|grading|correction)|sound\s*mix|captions?|subtitles?|motion\s*graphics?|vfx|walk\s?through|testimonial|film|video|videos|short|shorts|thumbnail(?:s)?|version\s*\d+|v\d+)\b|एडिट|एडिटिंग|संपादन|संकलन|रील|व्हिडि?ओ|वीडियो|फिल्म|टीझर/iu;
const shooting = /\b(?:shoots?|shooting|call\s*sheet|location\s*(?:recce|visit)|recce|models?|casting|videographer|crew|drone\s*shoot|raw\s*(?:files|footage)|outfit|makeup)\b|शूट|चित्रीकरण|मॉडेल|कॉल शीट/iu;
/** The word of the server for it. "Shoot edit" is an edit. */
export function calledOf(type, category) {
    const given = [type, category].filter(Boolean).join(' ');
    return !given ? null : /\bshoot|शूट|चित्रीकरण/iu.test(given) && !/\b(?:re-?)?edit/iu.test(given) ? 'shoot' : 'other';
}
/** What kind of work it is, from the kind it was given and, without one, from its words. Only decides which next step comes first. */
export function kindOf(title, type, category) {
    const given = [type, category].filter(Boolean).join(' ');
    if (calledOf(type, category) === 'shoot')
        return 'shoot';
    if (/\b(?:edit|editing|video|reel|film|post[\s_-]?production)/iu.test(given))
        return shooting.test(title) && !editing.test(title.replace(/\b(?:video|film|reel)s?\b/giu, '')) ? 'shoot' : 'edit';
    if (/\bshoot/iu.test(given))
        return 'shoot';
    // "Upload the raw footage of the reel shoot" is the shoot's own work, "Edit the shoot footage" is an edit.
    if (/\b(?:edit|editing|re-?edit|cut|version\s*\d+)\b|एडिट|संपादन|संकलन/iu.test(title))
        return 'edit';
    if (shooting.test(title))
        return 'shoot';
    return editing.test(title) ? 'edit' : 'task';
}
/** GET tasks?task=<id>: this one task, or null (not there, not mine to see, or not readable). */
export function parseTask(body, taskId) {
    const rows = fields(body)?.rows;
    const row = Array.isArray(rows) ? fields(rows.find(item => fields(item)?.id === taskId)) : null;
    const title = text(row?.title);
    if (!row || !title || typeof row.status !== 'string')
        return null;
    const type = text(row.type) ?? text(row.deliverable_type), reviewerId = isId(row.reviewerId) ? row.reviewerId : null;
    const reviewer = text(row.reviewerName);
    return { id: taskId, title, status: row.status, dueAt: instant(row.dueAt), dueLabel: text(row.dueLabel),
        projectId: isId(row.projectId) ? row.projectId : null, project: text(row.projectName), parent: text(row.parentTitle),
        kind: kindOf(title, type, text(row.category)), called: calledOf(type, text(row.category)), type, high: row.priority === 'high' || row.priority === 'urgent',
        brief: text(row.notes), giverId: isId(row.createdBy) ? row.createdBy : null,
        reviewer: reviewerId && reviewer ? { id: reviewerId, name: reviewer } : null, doerId: isId(row.assigneeId) ? row.assigneeId : null,
        startedAt: instant(row.startedAt), doneAt: instant(row.doneAt), comments: number(row.comments), blockers: number(row.openBlockers),
        step: row.source === 'flow' };
}
const owned = (body, who) => !!body && body.companyId === who.companyId && body.personId === who.personId &&
    (body.nativeDevice === who.deviceId || body.deviceId === who.deviceId);
/** GET native/task-versions/<id>, newest first. */
export function parseVersions(body, who, taskId) {
    const top = fields(body);
    if (!top || !owned(top, who) || top.taskId !== taskId || !Array.isArray(top.versions))
        return null;
    const list = [];
    for (const item of top.versions) {
        const row = fields(item), at = instant(row?.at), n = row?.number;
        if (!row || !isId(row.id) || !at || typeof n !== 'number' || !Number.isInteger(n) || n < 1)
            continue;
        list.push({ id: row.id, number: n, label: text(row.label) ?? 'V' + n, url: text(row.url), note: text(row.note), at, by: text(fields(row.by)?.name) });
    }
    list.sort((a, b) => b.number - a.number);
    const next = top.nextNumber;
    return { list, next: typeof next === 'number' && Number.isInteger(next) && next > (list[0]?.number ?? 0) ? next : (list[0]?.number ?? 0) + 1 };
}
// Until the server keeps versions, a hand-in is an update on the task in these exact words, so that the web, the reviewer
// and this phone all read the same thing, and so that this file finds it again.
const handed = /^V(\d{1,3}): (https:\/\/\S+)(?:\n([\s\S]+))?$/;
/** Without a number when this phone cannot know it: a made-up one would be read as a fact by everybody. */
export const versionWords = (n, url, note) => (n === null ? 'New version' : 'V' + n) + `: ${url}` + (note ? '\n' + note : '');
/** The versions told as updates, newest first. `whole` is false when older updates may exist that this phone was not given. */
export function versionsFromUpdates(updates, whole) {
    const list = updates.flatMap((item) => {
        const hit = handed.exec(item.body.trim());
        return hit ? [{ id: item.id, number: Number(hit[1]), label: 'V' + Number(hit[1]), url: hit[2], note: text(hit[3]), at: item.at, by: item.author }] : [];
    }).sort((a, b) => b.number - a.number || (a.at < b.at ? 1 : -1));
    // Without any in sight and with older updates unread, the number is not known. It is never guessed.
    return list.length || whole ? { list, next: (list[0]?.number ?? 0) + 1 } : null;
}
/** The receipt of exactly this request of exactly this phone, or null: then it is not known what happened. */
export function parseReceipt(body, who, action, taskId, requestId) {
    const top = fields(body), receipt = fields(top?.receipt);
    if (!top || !receipt || receipt.action !== action || receipt.taskId !== taskId || receipt.requestId !== requestId ||
        receipt.companyId !== who.companyId || receipt.personId !== who.personId || receipt.deviceId !== who.deviceId)
        return null;
    const at = instant(receipt.at);
    if (!at)
        return null;
    const count = (value) => typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
    return { action, taskId, requestId, at, status: text(fields(top.task)?.status) ?? text(receipt.status), told: count(receipt.told),
        number: count(receipt.number), since: instant(fields(top.clock)?.since), dayMinutes: count(top.dayMinutes) ?? count(receipt.dayMinutes),
        replayed: top.replayed === true };
}
/** GET people?lite=1: active colleagues, each once. */
export function parsePeople(body) {
    const rows = fields(body)?.people;
    if (!Array.isArray(rows))
        return null;
    const seen = new Set(), out = [];
    for (const item of rows) {
        const row = fields(item), name = text(row?.name);
        if (!row || !isId(row.id) || !name || seen.has(row.id) || (row.status !== undefined && row.status !== null && row.status !== 'active'))
            continue;
        seen.add(row.id);
        out.push({ id: row.id, name, team: text(row.pod) ?? text(row.department) });
    }
    return out;
}
/** POST tasks answers {id}. GET tasks?q=<title> finds the one this phone may already have made. */
export const parseMade = (body) => { const id = fields(body)?.id; return isId(id) ? id : null; };
export function findMade(body, made) {
    const rows = fields(body)?.rows;
    if (!Array.isArray(rows))
        return null;
    const same = (value) => typeof value === 'string' && value.replace(/\s+/g, ' ').trim() === made.title.replace(/\s+/g, ' ').trim();
    for (const item of rows) {
        const row = fields(item), at = instant(row?.createdAt);
        if (row && isId(row.id) && row.createdBy === made.byId && same(row.title) && at && Date.parse(at) >= made.after - 60_000)
            return row.id;
    }
    return null;
}
