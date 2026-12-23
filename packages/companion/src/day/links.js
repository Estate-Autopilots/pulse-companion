// Made by packages/companion/scripts/take-phone-day.mjs from apps/mobile/spike/native/flows/links.ts (5df7b05a). Change it there, not here.
// The brief of a task as people write it: a few lines, some with links, often "Footage: https://…". This file finds what an
// editor looks for first (footage, script, references), keeps the rest as readable text and names every link in plain
// words. No React, no phone, no network. Nothing is opened, checked or fetched here.
const linkish = /\bhttps?:\/\/[^\s<>"'“”‘’`|\\^{}]+/giu;
/** Only a plain https (or http) address of a public host may be opened from a brief: no account in it, no odd scheme. */
export function safeUrl(raw) {
    try {
        const url = new URL(raw);
        if (!/^https?:$/.test(url.protocol) || url.username || url.password || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname) ||
            /(?:^|\.)(?:localhost|local|internal)$|^\d+(?:\.\d+){3}$/i.test(url.hostname))
            return null;
        return url;
    }
    catch {
        return null;
    }
}
// A sentence ends after the address, not inside it.
function trimmed(raw) {
    let url = raw.replace(/[.,;:!?…]+$/u, '');
    for (const [open, close] of ['()', '[]']) {
        while (url.endsWith(close) && url.split(close).length > url.split(open).length)
            url = url.slice(0, -1).replace(/[.,;:!?…]+$/u, '');
    }
    return url;
}
const named = [
    [/^drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?(?:mobile\/)?folders|folderview)/, 'Drive folder', 'folder'],
    [/^drive\.google\.com\//, 'Drive file', 'file'],
    [/^docs\.google\.com\/(?:a\/[^/]+\/)?document/, 'Google Doc', 'document'],
    [/^docs\.google\.com\/(?:a\/[^/]+\/)?spreadsheets/, 'Google Sheet', 'sheet'],
    [/^docs\.google\.com\/(?:a\/[^/]+\/)?presentation/, 'Google Slides', 'slides'],
    [/^photos\.(?:app\.goo\.gl|google\.com)\//, 'Google Photos', 'image'],
    [/^(?:app\.|next\.)?frame\.io\/|^f\.io\//, 'Frame.io', 'video'],
    [/^(?:www\.|m\.)?youtube\.com\/|^youtu\.be\//, 'YouTube', 'video'],
    [/^(?:www\.|player\.)?vimeo\.com\//, 'Vimeo', 'video'],
    [/^(?:www\.)?loom\.com\//, 'Loom', 'video'],
    [/^(?:www\.)?instagram\.com\/(?:reels?|tv)\//, 'Instagram reel', 'video'],
    [/^(?:www\.)?instagram\.com\//, 'Instagram', 'image'],
    [/^(?:www\.|m\.|web\.)?facebook\.com\/ads\/library/, 'Meta ad library', 'video'],
    [/^(?:www\.|m\.|web\.)?facebook\.com\/|^fb\.watch\//, 'Facebook', 'page'],
    [/^(?:www\.|dl\.)?dropbox\.com\/(?:sh|scl\/fo)\//, 'Dropbox folder', 'folder'],
    [/^(?:www\.|dl\.)?dropbox\.com\//, 'Dropbox file', 'file'],
    [/^(?:www\.)?wetransfer\.com\/|^we\.tl\//, 'WeTransfer', 'folder'],
    [/^(?:www\.)?figma\.com\//, 'Figma', 'design'],
    [/^(?:www\.)?canva\.com\//, 'Canva', 'design'],
    [/^(?:www\.)?notion\.so\/|^[a-z0-9-]+\.notion\.site\//, 'Notion', 'document'],
    [/^(?:1drv\.ms|onedrive\.live\.com|[a-z0-9-]+\.sharepoint\.com)\//, 'OneDrive', 'folder'],
    [/^app\.vitalsos\.ai\//, 'Vitals', 'vitals'],
    [/\.r2\.dev\/|\.r2\.cloudflarestorage\.com\//, 'R2 file', 'file'],
];
/** A link with a name a person knows. Anything unknown is named by its host, so nothing is hidden behind "link". */
export function linkOf(raw) {
    const url = safeUrl(raw);
    if (!url)
        return null;
    const host = url.hostname.toLowerCase(), path = host + url.pathname;
    const hit = named.find(([shape]) => shape.test(path));
    const ending = /\.(mp4|mov|mxf|mkv|webm|m4v)$/i.test(url.pathname) ? 'video' : /\.(jpe?g|png|webp|gif|heic)$/i.test(url.pathname) ? 'image'
        : /\.(pdf|docx?|txt|rtf|md)$/i.test(url.pathname) ? 'document' : null;
    return { url: url.href, host: host.replace(/^www\./, ''), label: hit?.[1] ?? host.replace(/^www\./, ''), kind: ending ?? hit?.[2] ?? 'page' };
}
/** A link that can be a cut: a video, a file or a folder. A page or a document is still accepted when a person insists. */
export const looksLikeCut = (link) => link.kind === 'video' || link.kind === 'file' || link.kind === 'folder';
// What the words right before a link, or the heading over it, say it is. English as it is typed at work, Hindi and Marathi.
const roles = [
    ['footage', /\b(?:raw\s*(?:files?|footages?|clips?|data)?|footages?|rushes|clips?|b[\s-]?rolls?|shoot\s*(?:files?|data|folder)|drone|assets?)\b|फुटेज|फूटेज|क्लिप|रॉ/iu],
    ['script', /\b(?:scripts?|copy|vo|voice[\s-]?over|captions?|dialogues?|hooks?|story\s*board|storyboard)\b|स्क्रिप्ट|पटकथा|संहिता|कॅप्शन|कैप्शन/iu],
    ['references', /\b(?:refs?|references?|sample|samples|examples?|inspo|inspiration|similar|style|mood\s*board|moodboard|like\s+this)\b|संदर्भ|रेफरन्स|रेफरेंस|नमुना|नमूना|उदाहरण/iu],
];
/** What these words are about, the nearest to their end first: "script is ready, footage:" is footage. Two that are joined
 *  ("footage and script are in …") both count. */
function rolesOf(words) {
    const hits = roles.flatMap(([role, shape]) => [...words.matchAll(new RegExp(shape.source, 'giu'))].map(hit => ({ role, from: hit.index, to: hit.index + hit[0].length })))
        .sort((a, b) => b.from - a.from);
    if (!hits.length)
        return [];
    const out = [hits[0].role];
    for (let i = 1; i < hits.length; i++) {
        if (!/^[\s,&+/]*(?:and|n|aur|ani|और|आणि)?[\s,&+/]*$/iu.test(words.slice(hits[i].to, hits[i - 1].from)))
            break;
        if (!out.includes(hits[i].role))
            out.push(hits[i].role);
    }
    return out;
}
const roleOf = (words) => rolesOf(words)[0] ?? null;
const bullet = /^\s*(?:[-*•–—▪◦·]|\(?\d{1,2}[.)]|[a-z][.)])\s+/iu;
const clean = (words) => words.replace(bullet, '').replace(/\*\*|__|^#+\s*/g, '').replace(/[ \t]+/g, ' ').trim();
/** Words that only announce a link: "Footage:", "Raw files -", "Link to the script". They are not needed beside a row. */
const announces = (words) => words.replace(/[\s:;,.()[\]–—>=→-]+/gu, ' ').trim().split(' ').length <= 5;
// "The logo pack is here:" names a logo pack, "and the old teaser:" an old teaser. Only a short name is taken, and only when
// nothing in it tells somebody to do something: then it is a sentence, and it stays one.
const lead = /^(?:(?:the|a|an|our|my|your|this|that|these|those|here|is|are|link|links|to|for|of|also|new|plus|और|आणि|हा|ही|हे)\s+)+/iu;
const tail = /(?:\s+(?:is|are|here|link|links|at|in|on|from|below|attached|available|to|for|of|yahan|hai|ithe|aahe|यहाँ|है|इथे|आहे))+$/iu;
const doing = /\b(?:please|pls|check|see|open|watch|use|upload|put|send|share|find|look|refer|follow|go|get|take|add|make|cut|edit|keep|download|click|visit|need|want|should|must|can|will|if|not|no|with|by)\b|कृपया|देखो|देखें|बघा|पहा|करो|करा/iu;
export function nameBefore(words) {
    const last = words.replace(/\*\*|__/g, '').split(/[.!?;,\n|()]|\s[-–—]\s|\b(?:and|aur|ani|or)\b|और|आणि/iu).map(item => item.replace(/^[\s:：=>–—-]+|[\s:：=>–—-]+$/gu, '')).filter(Boolean).at(-1) ?? '';
    const name = (' ' + last).replace(/\s+/g, ' ').trim().replace(lead, '').replace(tail, '').trim();
    if (!/[\p{L}\p{M}]{2}/u.test(name) || [...name].length > 32 || name.split(' ').length > 4 || doing.test(name) || /^(?:link|links|file|files|folder|here|this|that|it|url|page|the|a|an|is|are)$/iu.test(name))
        return null;
    return name.charAt(0).toUpperCase() + name.slice(1);
}
/** The two lines of a row: "Logo pack" and "Dropbox", or without a name of its own "Drive file" and "drive.google.com". */
export const namesOf = (link) => link.name ? [link.name, link.label.replace(/ (?:folder|file)$/, '')]
    : [link.label, link.label === link.host ? null : link.host];
/** A text exactly as it was written, in pieces: the words, and the links that can be opened. Together they are the text again. */
export function spansOf(text) {
    const out = [];
    let from = 0;
    for (const hit of text.matchAll(linkish)) {
        const raw = trimmed(hit[0]), link = linkOf(raw);
        if (!link)
            continue;
        if (hit.index > from)
            out.push({ words: text.slice(from, hit.index), url: null });
        out.push({ words: raw, url: link.url });
        from = hit.index + raw.length;
    }
    if (from < text.length || !out.length)
        out.push({ words: text.slice(from), url: null });
    return out;
}
export function readBrief(text) {
    const blocks = [], others = [];
    const got = { footage: null, script: null, references: null };
    const seen = new Set();
    const add = (role, link) => {
        const held = got[role] ??= { links: [], inText: false };
        if (!link)
            held.inText = true;
        else if (!held.links.some(item => item.url === link.url))
            held.links.push(link);
    };
    let heading = null, headAt = -1;
    /** Headings that became the name of the row their link went to. */ const spent = new Set();
    const lines = (text ?? '').replace(/\r\n?/g, '\n').split('\n');
    for (const [at, line] of lines.entries()) {
        if (!line.trim()) {
            if (blocks.length && blocks.at(-1).parts.length)
                blocks.push({ kind: 'text', parts: [] });
            continue;
        }
        const item = bullet.test(line), parts = [];
        let from = 0, kept = '', lastRole = [];
        const found = [];
        for (const hit of line.matchAll(linkish)) {
            const raw = trimmed(hit[0]), link = linkOf(raw);
            if (!link)
                continue;
            const before = line.slice(from, hit.index);
            const own = rolesOf(before.slice(-80));
            const said = own.length ? own
                : found.length ? !before.replace(/[\s,;|&+/·•-]|\b(?:and|or|aur|ani)\b|और|आणि/giu, '') ? lastRole : []
                    : heading ? [heading] : [];
            lastRole = said;
            found.push({ link, roles: said, name: nameBefore(before.replace(found.length ? /$^/ : bullet, '')) });
            if (clean(before))
                parts.push({ text: before.replace(parts.length ? /$^/ : bullet, '').replace(/\*\*|__/g, '') });
            parts.push({ link });
            kept += before;
            from = hit.index + raw.length;
        }
        const rest = line.slice(from);
        kept += rest;
        if (clean(rest) && (/[\p{L}\p{N}]/u.test(rest) || clean(kept.slice(0, -rest.length || undefined))))
            parts.push({ text: (parts.length ? rest : clean(rest)) });
        if (!found.length) {
            const words = clean(line), role = roleOf(words);
            const next = lines.slice(at + 1, at + 9).find(item => item.trim());
            const head = words.length <= 60 && (/^#+\s|[:：]\s*$|^\s*\*\*[^*]+\*\*\s*$/u.test(line.trim()) ||
                // "Raw files" or "Reference -" right over a link says what the link is.
                (!!role && words.split(' ').length <= 5 && (/[-–—>]\s*$/u.test(words) || /^\s*(?:[-*•]\s*)?https?:\/\//iu.test(next ?? ''))));
            if (head) {
                heading = role;
                headAt = blocks.length;
            }
            else if (heading && blocks.length === headAt + 1)
                add(heading);
            // "Script: Kya aapko pata hai …" is the script itself.
            const inline = /^([^:：]{2,40})[:：]\s*\S/u.exec(words);
            if (!head && inline && inline[1].split(/\s+/).length <= 4) {
                const own = roleOf(inline[1]);
                if (own === 'script')
                    add('script');
            }
            blocks.push({ kind: head ? 'head' : item ? 'item' : 'text', parts: [{ text: head ? words.replace(/[\s:：>–—-]+$/u, '') : words }] });
            continue;
        }
        // "Logo pack" over a link names it, like "Logo pack: " before it.
        const above = blocks.at(-1), title = above?.kind === 'head' && !heading && found.length === 1 && !clean(kept) ? nameBefore(above.parts.map(part => 'text' in part ? part.text : '').join('')) : null;
        if (title)
            spent.add(above);
        for (const { link, roles: said, name } of found) {
            if (said.length) {
                for (const role of said)
                    add(role, link);
                seen.add(link.url);
            }
            else if (!seen.has(link.url)) {
                seen.add(link.url);
                others.push({ ...link, name: name ?? title });
            }
        }
        // A line that only names what it links to is a row of the list, not text to read again.
        if (!clean(kept) || found.every(({ roles: said, name }) => said.length || name) && announces(kept.replace(bullet, '')))
            continue;
        blocks.push({ kind: item ? 'item' : 'text', parts });
    }
    // A heading left with nothing under it ("Footage:" whose links became a row) goes with them.
    const empty = (block) => !block || !block.parts.length;
    let out = blocks.filter((block, i) => {
        if (block.kind !== 'head')
            return true;
        const next = blocks.slice(i + 1).find(item => !empty(item));
        if (spent.has(block))
            return !(next === undefined || next.kind === 'head' || empty(blocks[i + 1]));
        return !(next === undefined || next.kind === 'head') || !roleOf(block.parts.map(part => 'text' in part ? part.text : '').join(' '));
    });
    while (out.length && empty(out[0]))
        out = out.slice(1);
    while (out.length && empty(out.at(-1)))
        out = out.slice(0, -1);
    out = out.filter((block, i) => !(empty(block) && empty(out[i + 1])));
    for (const role of Object.keys(got))
        if (got[role]?.links.length)
            got[role].inText = false;
    return { blocks: out, materials: got, others: others.filter(link => !Object.values(got).some(item => item?.links.some(own => own.url === link.url))) };
}
/** The brief as one spoken or copied text. */
export const briefWords = (brief) => brief.blocks.map(block => block.parts.map(part => 'text' in part ? part.text : part.link.label).join('')).join('\n').trim();
