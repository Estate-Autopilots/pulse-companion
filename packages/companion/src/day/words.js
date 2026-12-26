// Made by packages/companion/scripts/take-phone-day.mjs from apps/mobile/spike/native/day/words.ts (5df7b05a). Change it there, not here.
// The few words for a time on Home, always by the company's clock and never by the phone's own. India has one offset all year, so its day
// is plain arithmetic; any other zone is asked of the phone, once per quarter of an hour. No network, no storage, no React.
import { clock, clockWords } from './model.js';
/** The zone of the company until the server names one. */
export const companyZone = 'Asia/Kolkata';
const minute = 60_000, day = 1440;
const fixed = new Map([[companyZone, 330], ['Asia/Calcutta', 330], ['UTC', 0]]);
const readers = new Map(), seen = new Map();
function asked(at, zone) {
    try {
        let reader = readers.get(zone);
        if (!reader)
            readers.set(zone, reader = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23',
                year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }));
        const part = {};
        for (const { type, value } of reader.formatToParts(at))
            part[type] = Number(value);
        const there = Date.UTC(part.year, part.month - 1, part.day, part.hour % 24, part.minute);
        return Number.isFinite(there) ? Math.round((there - at) / minute) : null;
    }
    catch {
        return null;
    }
}
/** Minutes ahead of UTC at this moment. A zone this phone cannot read counts as the usual one. */
export function eastOf(at, zone) {
    const known = fixed.get(zone);
    if (known !== undefined)
        return known;
    // Clocks only change at a quarter of an hour.
    const quarter = Math.floor(at / (15 * minute)), key = zone + ' ' + quarter;
    let found = seen.get(key);
    if (found === undefined) {
        found = asked(quarter * 15 * minute, zone) ?? fixed.get(companyZone);
        if (seen.size >= 400)
            seen.clear();
        seen.set(key, found);
    }
    return found;
}
/** The company's day at this moment, as a running number: tomorrow is one more, also over the end of a year. */
export const dayOf = (at, zone = companyZone) => Math.floor((at / minute + eastOf(at, zone)) / day);
/** Minutes since midnight, company time. */
export function minuteOf(at, zone = companyZone) {
    const all = Math.floor(at / minute + eastOf(at, zone));
    return all - Math.floor(all / day) * day;
}
/** The hour of a deadline, or null when it only names the day: midnight, or the last minute of the day. */
export function hourOf(at, zone = companyZone) {
    const found = minuteOf(at, zone);
    return found === 0 || found === day - 1 ? null : found;
}
/** "2026-12-23" as that running number. Null for anything that is not a real date. */
export function dayFrom(text) {
    if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text))
        return null;
    const at = Date.parse(text + 'T00:00:00.000Z');
    return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === text ? at / (day * minute) : null;
}
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (date) => date.getUTCDate() + ' ' + months[date.getUTCMonth()];
/** "Wed 23 Dec". More than half a year away the year says more than the weekday: "23 Dec 2025". */
export function dateWords(of, today = of) {
    const date = new Date(of * day * minute);
    return Math.abs(of - today) > 180 ? shortDate(date) + ' ' + date.getUTCFullYear() : weekdays[date.getUTCDay()] + ' ' + shortDate(date);
}
/** When a thing is due: "today, 1 pm", "tomorrow, 10 am", "Fri 25 Dec". Only today and tomorrow need the hour. */
export function dueWords(at, now, zone = companyZone) {
    const away = dayOf(at, zone) - dayOf(now, zone), hour = hourOf(at, zone);
    if (away !== 0 && away !== 1)
        return dateWords(dayOf(at, zone), dayOf(now, zone));
    return (away ? 'tomorrow' : 'today') + (hour === null ? '' : ', ' + clockWords(hour));
}
/** When a late thing was due: "Mon 21 Dec". */
export const lateWords = (at, now, zone = companyZone) => dateWords(dayOf(at, zone), dayOf(now, zone));
/** When something was last checked: "11:38" today, "Tue, 7:12 pm" in the six days before, then "15 Dec, 7:12 pm". */
export function checkedWords(at, now, zone = companyZone) {
    // A clock that was set back never makes a check of the future.
    const then = Math.min(at, now), of = dayOf(then, zone), today = dayOf(now, zone), hour = minuteOf(then, zone);
    // In the evening "9:05" could be either one. Only then it says which.
    if (of === today)
        return hour + day / 2 <= minuteOf(now, zone) ? clockWords(hour) : clock(hour);
    const date = new Date(of * day * minute);
    return (today - of < 7 ? weekdays[date.getUTCDay()] : today - of > 180 ? dateWords(of, today) : shortDate(date)) + ', ' + clockWords(hour);
}
/** Since when something waits: "9:10 am" today, before that "Tue 22 Dec". */
export const sinceWords = (at, now, zone = companyZone) => dayOf(at, zone) === dayOf(now, zone)
    ? clockWords(minuteOf(at, zone)) : dateWords(dayOf(at, zone), dayOf(now, zone));
