// Made by packages/companion/scripts/take-phone-day.mjs from apps/mobile/spike/native/day/model.ts (c41900b). Change it there, not here.
// What the day view is given. Only plain facts and ready words: no network, no storage, no React. The rules behind them (what
// may be recorded, what is late, whose task it is) live where they always did; this is their picture.
export const placeName = { office: 'Office', home: 'Home', field: 'On duty' };
/** How long a ticked or cleared thing can be taken back. */
export const undoTime = 5000;
/** "9:52", "1:00", "6:30": the hour as people say it. Morning or afternoon is clear from the order; it is spoken in full. */
export const clock = (minutes) => ((Math.floor(minutes / 60) + 11) % 12 + 1) + ':' + String(minutes % 60).padStart(2, '0');
export const clockWords = (minutes) => (minutes % 60 ? clock(minutes) : String((Math.floor(minutes / 60) + 11) % 12 + 1)) +
    (minutes < 720 ? ' am' : ' pm');
/** Late first (oldest first), then by time; what has no time comes after what has one. Equal ones keep their order. */
export function dayOrder(lines) {
    const rank = (line) => line.late ? 0 : line.at === null ? 2 : 1;
    return lines.map((line, order) => ({ line, order })).sort((a, b) => rank(a.line) - rank(b.line) ||
        (a.line.late ? 0 : (a.line.at ?? 0) - (b.line.at ?? 0)) || a.order - b.order).map(({ line }) => line);
}
/** Where the "now" line goes: before the first line that is still to come today. -1: nothing has a time. */
export function nowPlace(lines, now) {
    const timed = lines.some(line => !line.late && line.at !== null);
    if (!timed)
        return -1;
    const next = lines.findIndex(line => !line.late && (line.at === null || line.at > now));
    return next < 0 ? lines.length : next;
}
