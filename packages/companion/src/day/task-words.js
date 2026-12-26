// Made by packages/companion/scripts/take-phone-day.mjs from apps/mobile/spike/native/flows/words.ts (5df7b05a). Change it there, not here.
// Days, hours, names and counts as people at work say them. No React, no phone, no network. The day is the company's day:
// an assignment carries no time zone of its own, and every date in Work is already shown in this one (core/work-due.ts).
const dayMs = 86_400_000;
/** Kolkata, five and a half hours ahead all year. */
const ahead = 330 * 60_000;
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The day and minute of an instant in the company's day. null for anything that is not an instant. */
export function moment(value) {
    const at = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN;
    if (!Number.isFinite(at))
        return null;
    const local = new Date(at + ahead);
    return { day: local.toISOString().slice(0, 10), serial: Math.floor((at + ahead) / dayMs), week: weekdays[local.getUTCDay()],
        minutes: local.getUTCHours() * 60 + local.getUTCMinutes(), date: local.getUTCDate() + ' ' + months[local.getUTCMonth()], year: local.getUTCFullYear() };
}
/** "1 pm", "1:05 pm": the hour as people say it. */
export const hour = (minutes) => ((Math.floor(minutes / 60) + 11) % 12 + 1) +
    (minutes % 60 ? ':' + String(minutes % 60).padStart(2, '0') : '') + (minutes < 720 ? ' am' : ' pm');
/** "Wed 23 Dec", with the year only when it is another one. */
export const dayName = (at, now) => `${at.week} ${at.date}${at.year === now.year ? '' : ' ' + at.year}`;
/** When something happened: "1:12 pm" today, "yesterday, 1:12 pm", else "Mon 21 Dec, 1:12 pm". "" when it is not known. */
export function when(value, now) {
    const at = moment(value), today = moment(now);
    if (!at)
        return '';
    const ago = today.serial - at.serial;
    return ago === 0 ? hour(at.minutes) : (ago === 1 ? 'yesterday' : dayName(at, today)) + ', ' + hour(at.minutes);
}
/** The same for "since …" and "… ago" lines that need no minute after a day: "1:12 pm", "yesterday", "Mon 21 Dec". */
export function since(value, now) {
    const at = moment(value), today = moment(now);
    if (!at)
        return '';
    const ago = today.serial - at.serial;
    return ago === 0 ? hour(at.minutes) : ago === 1 ? 'yesterday' : dayName(at, today);
}
/** One short word for a narrow column: "1:12 pm" today, "Tue" in the last days, else "14 Dec". */
export function short(value, now) {
    const at = moment(value), today = moment(now);
    if (!at)
        return '';
    const ago = today.serial - at.serial;
    return ago === 0 ? hour(at.minutes) : ago > 0 && ago < 7 ? at.week : at.date + (at.year === today.year ? '' : ' ' + at.year);
}
/** "Today, 1 pm", "Tomorrow, 11 am", "Fri 25 Dec, 6 pm"; late: "Late since 1 pm", "Late since yesterday", "3 days late". */
export function due(value, now) {
    const at = moment(value), today = moment(now);
    if (!at)
        return null;
    const days = at.serial - today.serial;
    if (Date.parse(value) < now)
        return { tone: 'late',
            words: days === 0 ? 'Late since ' + hour(at.minutes) : days === -1 ? 'Late since yesterday' : count(-days, 'day') + ' late' };
    const time = ', ' + hour(at.minutes);
    return days === 0 ? { tone: 'today', words: 'Today' + time } : { tone: 'calm', words: (days === 1 ? 'Tomorrow' : dayName(at, today)) + time };
}
/** "1 day", "3 days", "1,25,000 views": Indian grouping. */
export const count = (n, one, many = one + 's') => n.toLocaleString('en-IN') + ' ' + (n === 1 ? one : many);
/** "28 min", "1 h 5 min", "8 h". */
export function span(minutes) {
    const whole = Math.max(0, Math.round(minutes)), h = Math.floor(whole / 60), m = whole % 60;
    return h ? h + ' h' + (m ? ' ' + m + ' min' : '') : m + ' min';
}
/** The name people call someone by. A title stays with its name ("Dr Mehta"). */
export function firstName(name) {
    const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
    return words.length > 1 && /^(?:dr|mr|mrs|ms|shri|smt|adv|ca)\.?$/i.test(words[0]) ? words[0] + ' ' + words[1] : words[0] ?? '';
}
/** "Kavya", "Kavya and Ravi", "Kavya, Ravi and 2 more". */
export function names(list) {
    const all = list.map(firstName).filter(Boolean);
    return all.length < 2 ? all[0] ?? '' : all.length === 2 ? all.join(' and ') : `${all[0]}, ${all[1]} and ${all.length === 3 ? all[2] : all.length - 2 + ' more'}`;
}
/** The company's day of an instant, "2026-12-23". */
export const dayOf = (at) => moment(at).day;
/** An instant from a company day and a minute of it. Kolkata has one offset all year. */
export const instantOf = (day, minutes) => new Date(Date.parse(day + 'T00:00:00+05:30') + minutes * 60_000).toISOString();
export const dayAfter = (day, days) => new Date(Date.parse(day + 'T00:00:00Z') + days * dayMs).toISOString().slice(0, 10);
