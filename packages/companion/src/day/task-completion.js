// Made by packages/companion/scripts/take-phone-day.mjs from apps/mobile/spike/native/shift/task-completion.ts (5df7b05a). Change it there, not here.
/** The statuses the phone offers to finish. 'blocked' and 'in_review' never are (the server refuses them too). */
export const completableStatuses = Object.freeze(['open', 'in_progress', 'unknown']);
export const completionTitleLimit = 1000;
const loneSurrogate = /\p{Cs}/u;
const among = (list, value) => list.includes(value);
export const canComplete = (status) => among(completableStatuses, status);
/** A title the server can compare exactly: 1..1000 UTF-16 units, well-formed. */
export const completionTitle = (value) => typeof value === 'string' && value.length >= 1
    && value.length <= completionTitleLimit && !loneSurrogate.test(value);
export const openStatuses = new Set(['open', 'in_progress', 'blocked', 'in_review', 'unknown']);
export const noteLimit = 1000;
export const blockedWords = (reason) => 'Blocked: ' + reason;
