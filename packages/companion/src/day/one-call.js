// Made by packages/companion/scripts/take-phone-day.mjs from apps/mobile/spike/native/day/one-call.ts (5df7b05a). Change it there, not here.
// When Home asks the server for the whole day (contract 4-my-day.md) and what stands on it meanwhile: once when it is looked at again, once
// a minute while it is open, at once after an own action, and never two questions at a time. The clock, the way to the server and the store
// are handed in. No React, no network, no storage.
import { settled } from './facts.js';
import { renewed } from './server-day.js';
const minute = 60_000;
/** Less than this is no difference between two clocks: the road takes a moment, and the page counts whole minutes. */
const near = 30_000;
/** How far the server's clock is ahead of this phone's. The server wrote its hour between the question and the answer. `before`: what was
 *  true until now, and stays as long as it fits, so that nothing on the page moves for a second more or less. */
export function aheadOf(serverAt, asked, at, before = 0) {
    const least = serverAt - at, road = at >= asked && at - asked <= minute ? at - asked : 0, fits = (is) => is >= least - near && is <= least + road + near;
    return fits(before) ? before : fits(0) ? 0 : Math.round(least + road / 2);
}
/** A server without this answer, or one that refuses it, is not asked again sooner. */
const rest = 10 * minute;
/** A question that failed sooner than this may go a second time before anything else is tried. */
const quick = 4_000;
export function createOneCall({ first, ask, keep, online, now }) {
    let tag = first?.etag ?? null, open = false, left = false, again = false, passed = 0, askedAt = -Infinity, restUntil = -Infinity;
    // `soft`: the last question got no word of the server. `came`: the way to it opened while a question was out.
    let soft = false, came = false;
    let state = { way: first ? 'server' : 'waiting', day: first?.day ?? null, known: 'asking', answered: null, turn: 0, ahead: first?.ahead ?? 0 };
    let out = null;
    const watchers = new Set();
    const become = (next) => {
        if (Object.keys(next).every(key => next[key] === state[key]))
            return;
        state = { ...state, ...next };
        for (const tell of [...watchers])
            tell();
    };
    function take(result, asked) {
        soft = unsaid(result);
        const at = now(), turn = state.turn + 1, ahead = typeof result.serverAt === 'number' ? aheadOf(result.serverAt, asked, at, state.ahead) : state.ahead;
        if (result.kind === 'ready' || (result.kind === 'unchanged' && state.day)) {
            const day = result.kind === 'ready' ? result.day : renewed(state.day, at);
            if (result.kind === 'ready')
                tag = result.etag;
            keep({ day, etag: tag, ...(ahead ? { ahead } : {}) });
            become({ way: 'server', day, known: 'confirmed', answered: { asked, at, serverAt: result.serverAt }, turn, ahead });
        }
        else if (result.kind === 'expired' || result.kind === 'needs-device') {
            // The sign-in itself is over, or was never one for this. Home's own list finds that out too, and Home says what to do about it.
            restUntil = at + rest;
            become({ way: 'phone', answered: null, turn, ahead });
        }
        else if (result.kind === 'unsupported' || result.kind === 'denied' || result.kind === 'changed') {
            restUntil = at + rest;
            tag = null;
            keep(null);
            // An older server takes nothing off the page: what stands there stays until this phone's own list is there. What this person may no
            // longer see, or what is of someone else, goes at once.
            become({ way: 'phone', answered: null, turn, ahead, ...(result.kind === 'unsupported' ? {} : { day: null }) });
        }
        else {
            if (result.kind === 'inactive')
                askedAt = -Infinity;
            become({ answered: null, turn, ahead, ...(state.day && state.way !== 'phone' ? { known: online() ? 'failed' : 'old' } : { way: 'phone' }) });
        }
    }
    // An answer that carries the server's hour is a word of the server, also when it says that it cannot now.
    const unsaid = ({ kind, serverAt }) => typeof serverAt !== 'number' && (kind === 'needs-device' || kind === 'unavailable' || kind === 'inactive');
    const may = () => open && now() >= restUntil;
    // `opening`: Home has just been opened. A phone that wakes up often loses its first request, so that one gets a second try at once, before
    // the phone puts the day together itself from four questions. A slow failure does not: nobody waits twice as long for it.
    function go(opening = false) {
        if (out)
            return out.ended;
        const mine = { stop: new AbortController(), ended: Promise.resolve() }, asked = now();
        out = mine;
        askedAt = asked;
        again = came = false;
        become({ known: settled(state.known, 'asking', asked - (state.day?.checkedAt ?? 0)) });
        mine.ended = ask(tag, mine.stop.signal).catch(() => ({ kind: 'unavailable' })).then(result => {
            if (out !== mine)
                return;
            out = null;
            // Something was done while the question was out, so its answer may be from before it. That older day paints over nothing and is not
            // kept: it is asked again at once. Not more than twice in a row, so who does one thing after the other sees an answer too.
            const older = again && may() && passed < 2 && (result.kind === 'ready' || result.kind === 'unchanged');
            passed = older ? passed + 1 : 0;
            // It left before the phone had its sign-in back: that says nothing about the day, so it goes once more and the page stays as it is.
            const early = unsaid(result) && (came || (opening && now() - asked < quick));
            if (!older && !early)
                take(result, asked);
            if ((again || early) && may())
                return go();
        });
        return mine.ended;
    }
    return {
        state: () => state,
        asking: () => out !== null || (left && now() >= restUntil),
        watch(tell) { watchers.add(tell); return () => { watchers.delete(tell); }; },
        // Also after a few seconds: meanwhile something may have been done on another page, or on another device.
        front() { open = true; left = false; if (may())
            void go(true); },
        away() {
            left ||= open;
            open = false;
            if (!out)
                return;
            // Nothing runs behind another page. The way back asks again.
            const { stop } = out;
            out = null;
            askedAt = -Infinity;
            stop.abort();
        },
        // The page counts whole minutes. A timer that is a little early does not cost a whole one.
        tick() { if (may() && now() - askedAt >= minute - 500)
            void go(); },
        acted() { if (out || !open)
            again = true;
        else if (may())
            void go(); },
        owed() { again = true; },
        back() {
            if (out) {
                came = true;
                return;
            }
            if (!soft)
                return;
            soft = false;
            restUntil = -Infinity;
            if (!open)
                return;
            // One question again instead of this phone's own four. What stands on the page stays.
            if (state.way === 'phone')
                become({ way: 'waiting' });
            void go();
        },
        refresh: () => may() ? go() : Promise.resolve(),
    };
}
