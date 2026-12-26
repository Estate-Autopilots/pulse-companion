// Made by packages/companion/scripts/take-phone-day.mjs from apps/mobile/spike/native/day/now.ts (c41900b). Change it there, not here.
// What matters this minute. Plain rules, no React: the page asks here what its plum slab carries and in which order the day stands.
import { clock } from './model.js';
/** A fixed point leads from an hour before; what is mine to finish, until three quarters of an hour after. */
const before = 60, after = 45;
/** An end before the start is after midnight. */
const ends = (line) => line.until === undefined ? (line.at ?? 0) + 30 : line.until + (line.until < (line.at ?? 0) ? 1440 : 0);
/** Not told by the tick: a task that is blocked or with a reviewer has none, and is still open. */
const runs = (line) => line.kind === 'shoot' || line.kind === 'meeting';
/** What runs on its own clock (a shoot, a meeting) is over when its time is over. A task is open until it is ticked. */
export const isOver = (line, now) => !!line.done || (runs(line) && !line.late && line.at !== null && ends(line) <= now);
/** Late is late: since a day before, or since an hour today. What is blocked or with a reviewer says so (`stage`) and is not mine to miss. Without
 *  a tick a task can also be because it is finished on its own page: that one is missed like any other. */
export const isMissed = (line, now) => !line.done && (!!line.late || (!runs(line) && (!!line.tick || !line.stage) && line.at !== null && line.at < now));
/**
 * The next thing, the one that is worth the first place after the check-in: the fixed point nearest to this minute, else the next one
 * to come, else what was missed today, else what is late, else what can be done at any time. Null when nothing is left. `held` is a
 * thing just ticked there: it stays while it can be undone.
 */
export function nextOf(day, held) {
    const { now } = day, lines = day.lines ?? [];
    const kept = held ? lines.find(line => line.id === held) : undefined;
    if (kept)
        return kept;
    const timed = lines.filter((line) => !line.late && line.at !== null && !isOver(line, now));
    const far = (line) => line.at >= now ? line.at - now : now - line.at + 10;
    const near = timed.filter(line => line.at <= now + before && (runs(line) || line.at >= now - after)).sort((a, b) => far(a) - far(b))[0];
    return near ?? timed.filter(line => line.at > now).sort((a, b) => a.at - b.at)[0] ?? timed.filter(line => isMissed(line, now)).sort((a, b) => a.at - b.at)[0]
        ?? lines.find(line => line.late && !line.done) ?? lines.find(line => line.at === null && !line.done && !line.other) ?? null;
}
/** The day by its hours: what is late, what was done without an hour, what has one, what can still be done at any time. */
export function byHour(lines) {
    const rank = (line) => line.late ? 0 : line.at !== null ? 2 : line.done ? 1 : 3;
    return lines.map((line, order) => ({ line, order })).sort((a, b) => rank(a.line) - rank(b.line) ||
        (a.line.late ? 0 : (a.line.at ?? 0) - (b.line.at ?? 0)) || a.order - b.order).map(({ line }) => line);
}
/** Where this minute stands in that order: before the first line that is still to come. -1 when nothing has an hour. */
export function nowAt(lines, now) {
    if (!lines.some(line => !line.late && line.at !== null))
        return -1;
    const next = lines.findIndex(line => !line.late && (line.at === null ? !line.done : line.at > now));
    return next < 0 ? lines.length : next;
}
const length = (minutes) => minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '');
/** "in 46 min", "until 6:00", "11 min ago"; for what is late, the date it was due. */
export function away(line, now) {
    if (line.late)
        return line.late;
    if (line.at === null)
        return '';
    if (line.at > now)
        return 'in ' + length(line.at - now);
    if (!line.tick && line.until !== undefined)
        return 'until ' + clock(line.until);
    return line.at === now ? 'now' : length(now - line.at) + ' ago';
}
/** Three places. One that is cleared is taken by the next in the queue, or stays empty; the others stay where they are, so nothing moves
 *  under a finger. Only when something new belongs among the first three, they are set again in their right order. `count` without end:
 *  unfolded, everything has a place. */
export function places(before, needs, count = 3) {
    if (!before || needs.slice(0, Math.min(count, 3)).some(need => !before.known.includes(need.id)))
        return needs.slice(0, count);
    const was = before.shown.slice(0, count), queue = needs.filter(need => !was.includes(need.id));
    const kept = was.map(id => needs.find(need => need.id === id) ?? queue.shift() ?? null);
    return [...kept, ...queue.slice(0, Math.max(0, count - kept.length))];
}
/** "18:40" is said as "6:40"; "Tue, 7:12 pm" as "Tue 7:12 pm". */
export function short(checked) {
    const time = /^(\d{1,2}):(\d\d)$/.exec(checked ?? '');
    return time ? (Number(time[1]) + 11) % 12 + 1 + ':' + time[2] : (checked ?? '').replace(',', '');
}
