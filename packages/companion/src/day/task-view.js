// The page of one task inside the panel, in the order an editor needs it: what it is, what the reviewer wants or what stands in the way,
// what there is to open, what to do, the versions, and one big next step that stays in sight. The words are the phone's.
import { h, icon } from '../kit/dom.js';
import { part } from './draw.js';
import { linkOf, namesOf } from './links.js';
import { materialWord, versionName } from './task-model.js';
import { firstName, since, when } from './task-words.js';

const materialIcon = { footage: 'film', script: 'file', references: 'eye' };
const linkIcon = { video: 'film', folder: 'folder', file: 'file', document: 'file', sheet: 'file', slides: 'file', image: 'eye', design: 'edit' };
const noteMost = 700, reasonMost = 500;
const button = (label, onclick, { cls = 'v-btn', key = label, drawn = null, ...rest } = {}) => h('button', { class: cls, type: 'button', onclick, dataset: { key }, ...rest }, drawn ? icon(drawn, 16) : null, label);
/** The first link in what was pasted: "Look at this: https://…" is fine. */
export const linkIn = (text) => /https:\/\/[^\s<>"']+/i.exec(String(text ?? '').slice(0, 4000))?.[0] ?? null;
/** Why this cannot be handed in, or null. */
export function linkTrouble(url) {
  if (/^http:\/\//i.test(url)) return 'This link is not safe to open (http). Copy it again from the app.';
  if (!url.startsWith('https://')) return 'This is not a link yet. It starts with https://';
  return linkOf(url) ? null : 'This link cannot be used. Copy it again from the app.';
}
/** A long brief starts with its first lines. One last short piece is never folded away. */
export function shortened(blocks) {
  let count = 0;
  const cut = blocks.findIndex((block) => (count += block.parts.reduce((sum, it) => sum + ('text' in it ? it.text.length : it.link.label.length), 0) + 24) > 420);
  return cut <= 0 || cut >= blocks.length - 1 ? blocks.length : cut;
}

export function mountTask(host, acts) {
  const top = part('header', { class: 'vt-top' }), title = h('h2', { class: 'vt-title', tabindex: '-1' }), facts = part('p', { class: 'vt-facts' }), note = part('div', { class: 'vt-note', role: 'status' });
  const state = part('section', { class: 'vt-state' }), materials = part('div', { class: 'vt-materials' }), links = part('ul', { class: 'vt-links' }), coming = part('div', { class: 'vt-coming', 'aria-hidden': 'true' });
  const todo = part('section', { class: 'vt-part' }), versions = part('section', { class: 'vt-part' }), foot = part('footer', { class: 'vt-foot' }), sheets = h('div', { class: 'vt-sheets', hidden: true });
  const body = h('div', { class: 'vt-body' }, title, facts.node, note.node, state.node, materials.node, links.node, coming.node, todo.node, versions.node);
  const page = h('article', { class: 'v vt' }, top.node, body, foot.node, sheets);
  host.replaceChildren(page);
  let it = null, sheet = null, many = null, whole = false, said = null, refused = null;
  /** What was typed into the sheets and not sent, by task. */
  const drafts = new Map();
  const act = (run) => () => { run(); };
  const open = (url) => { void Promise.resolve(acts.openLink(url)).then((no) => { if (no) { refused = no; draw(it); } }); };

  function draw(next) {
    if (next?.id !== it?.id) { closeSheet(); many = null; whole = false; said = null; refused = null; }
    it = next;
    if (!it) return;
    const { view, standing: at, now } = it, who = view.who ? firstName(view.who) : null, edit = view.kind === 'edit';
    top.draw({ project: view.project, parent: view.parent, href: it.href }, (its) => [
      h('button', { class: 'v-icon', type: 'button', 'aria-label': 'Back to today', title: 'Back to today', dataset: { key: 'back' }, onclick: () => acts.close() }, icon('back', 20)),
      h('p', { class: 'vt-where v-mute' }, [its.project, its.parent].filter(Boolean).join(', ')),
      h('button', { class: 'v-icon', type: 'button', 'aria-label': 'Open this task in Vitals OS', title: 'Open in Vitals OS', dataset: { key: 'window' }, onclick: () => acts.page(its.href) }, icon('open', 20))]);
    if (title.textContent !== view.title) title.textContent = view.title;
    title.hidden = !view.title;
    facts.draw([view.due ? { words: view.due.words, tone: view.due.tone === 'late' ? 'danger' : view.due.tone === 'today' ? 'now' : 'ink' } : null, view.giver ? { words: 'From ' + firstName(view.giver) } : null, view.high ? { words: 'High priority', tone: 'now' } : null,
      view.running ? { words: 'In work since ' + since(view.running, now) } : null].filter(Boolean), (all) => all.map((fact) => h('span', { dataset: { tone: fact.tone ?? 'mute' } }, fact.words)));
    const words = refused ?? it.note;
    note.draw(words ? { words, again: it.failed && !refused } : null, (its) => [h('span', null, its.words), its.again ? button('Try again', () => acts.refresh(), { key: 'reload' }) : null]);

    state.draw(at && it.ready ? { at, more: view.canAddVersion ? versionName(view.next) : null, change: view.canChange } : null, () => stands(at, view, who));
    state.node.dataset.tone = at?.tone ?? '';
    coming.draw(it.ready || it.failed || it.gone ? null : { edit }, () => [edit ? h('div', { class: 'vt-materials' }, [0, 1, 2].map(() => h('span', { class: 'v-ghost vt-g-tile' }))) : null, h('span', { class: 'v-ghost vt-g-head' }), [0, 1, 2].map((i) => h('span', { class: 'v-ghost vt-g-line', dataset: { i } }))]);
    materials.draw(it.ready && view.materials.length ? { rows: view.materials.map((row) => [row.kind, row.links, row.inText]), many } : null, () => view.materials.map(material));
    const others = view.brief?.others ?? [], picked = view.materials.find((row) => row.kind === many)?.links ?? [], few = many === 'others' || others.length <= 3 ? others : others.slice(0, 2);
    links.draw(it.ready && (picked.length || few.length) ? { picked, few, rest: others.length - few.length } : null, (its) => [...its.picked, ...its.few].map(linkRow).concat(its.rest > 0 ? h('li', null, h('button', { class: 'vt-link', type: 'button', dataset: { key: 'others' }, onclick: () => { many = 'others'; draw(it); acts.resized(); } }, icon('link', 20), h('span', { class: 'vt-link-name' }, `${its.rest} more links`), icon('down', 16))) : []));
    const blocks = view.brief?.blocks ?? [];
    todo.draw(it.ready && (blocks.length || !(others.length || view.materials.some((row) => row.links.length))) ? { blocks, whole, giver: view.giver } : null, brief);
    const list = view.versions.filter((version) => version.id !== at?.version?.id);
    versions.draw(it.ready && list.length ? { list, earlier: !!at?.version, more: !at && view.canAddVersion ? versionName(view.next) : null, day: Math.floor(now / 3_600_000) } : null, (its) => [
      h('div', { class: 'vt-head' }, h('h3', { class: 'v-head' }, its.earlier ? 'Earlier versions' : 'Versions'), its.more ? button('Hand in ' + its.more, () => openSheet('hand-in')) : null),
      h('ul', { class: 'vt-links' }, its.list.map((version) => h('li', null, h(version.url ? 'button' : 'div', { class: 'vt-link', ...(version.url ? { type: 'button', 'aria-label': `Open ${version.label}, ${when(version.at, now)}`, onclick: () => open(version.url) } : {}), dataset: { key: version.id } },
        h('span', { class: 'vt-number v-num' }, version.label), h('span', { class: 'vt-link-name' }, version.note ?? '', h('span', { class: 'v-mute vt-link-where' }, when(version.at, now))), version.url ? icon('open', 16) : null))))]);

    drawFoot(view);
    if (sheet) sheet.draw();
    // Said once, for who cannot see it: what the task stands at now.
    const head = it.closing ? 'Marking it done. Undo is beside it.' : it.ready ? at?.head ?? '' : '';
    if (said !== null && head && head !== said) acts.say(head);
    said = head;
  }

  function stands(at, view, who) {
    const held = at.again ?? at.over, url = at.version?.url ?? null, name = at.version?.number && view.kind !== 'shoot' ? 'V' + at.version.number : 'the link';
    const chips = [at.again ? [button('Try again', act(() => acts.again(at.again.id)), { drawn: 'retry' }), button('Remove', act(() => acts.drop(at.again.id)))] : null,
      at.over ? button('OK', act(() => acts.drop(at.over.id)), { 'aria-label': 'OK, take this away' }) : null,
      !held && url ? button('Open ' + name, () => open(url), { drawn: 'open' }) : null,
      !held && view.canChange && !at.working ? button('Change ' + (at.version?.label.startsWith('V') ? at.version.label : 'it'), () => openSheet('hand-in')) : null,
      !held && view.canAddVersion && !at.working ? button(view.kind === 'shoot' ? 'Add another link' : 'Hand in ' + versionName(view.next), () => openSheet('hand-in')) : null].flat().filter(Boolean);
    return [h('h3', { class: 'v-title vt-state-head' }, at.working ? h('span', { class: 'vt-turn', 'aria-hidden': 'true' }) : null, at.head), at.body ? h('p', { class: 'vt-said' }, at.body) : null, at.under ? h('p', { class: 'v-mute' }, at.under) : null, chips.length ? h('div', { class: 'vt-chips' }, chips) : null];
  }
  /** Footage, Script, References: three of one size. Each opens, or says plainly that it is not there. */
  function material(row) {
    const name = materialWord[row.kind], [link] = row.links, count = row.links.length, under = count > 1 ? count + ' links' : link ? link.label : row.inText ? 'Written below' : 'Not here yet';
    const inner = [icon(materialIcon[row.kind], 20), h('span', { class: 'vt-tile-name' }, name), h('span', { class: 'vt-tile-where' }, under)];
    if (!link) return h('div', { class: 'vt-tile', dataset: { there: row.inText ? 'text' : 'no' } }, inner);
    return h('button', { class: 'vt-tile', type: 'button', 'aria-label': `${name}, ${under}${count > 1 ? '' : ', opens it'}`, 'aria-expanded': count > 1 ? String(many === row.kind) : null, dataset: { key: row.kind, there: 'yes' },
      onclick: () => { if (count > 1) { many = many === row.kind ? null : row.kind; draw(it); acts.resized(); } else open(link.url); } }, inner);
  }
  function linkRow(link) {
    const [name, where] = namesOf(link);
    return h('li', null, h('button', { class: 'vt-link', type: 'button', 'aria-label': [name, where].filter(Boolean).join(', ') + ', opens it', dataset: { key: link.url }, onclick: () => open(link.url) }, icon(linkIcon[link.kind] ?? 'link', 20),
      h('span', { class: 'vt-link-name' }, name, where ? h('span', { class: 'v-mute vt-link-where' }, where) : null), icon('open', 16)));
  }
  function brief({ blocks, whole: all, giver }) {
    const some = shortened(blocks), seen = all ? blocks : blocks.slice(0, some);
    const words = (block) => block.parts.map((it) => 'text' in it ? it.text : h('button', { class: 'vt-inline', type: 'button', title: it.link.host, onclick: () => open(it.link.url) }, it.link.label));
    return [h('div', { class: 'vt-head' }, h('h3', { class: 'v-head' }, 'What to do'), some < blocks.length ? button(all ? 'Show less' : 'Show all', () => { whole = !whole; draw(it); acts.resized(); }, { key: 'whole', 'aria-expanded': String(!!all) }) : null),
      seen.length ? h('div', { class: 'vt-brief' }, seen.map((block) => h('p', { dataset: { kind: block.kind } }, words(block)))) : h('p', { class: 'v-mute' }, `${giver ? firstName(giver) + ' wrote' : 'There are'} no details for this one.`)];
  }

  // ------------------------------------------------------------------------------------------------ the next step
  function drawFoot(view) {
    const main = !it.ready ? null : { start: ['Start', 'play', () => acts.start()], 'go-on': ['Go on', 'play', () => acts.start()], 'hand-in': [view.kind === 'shoot' ? 'Hand in the footage' : 'Hand in ' + versionName(view.next), 'send', () => openSheet('hand-in')], done: ['Done', 'check', () => acts.done()] }[view.step] ?? null;
    const following = !main && it.following && !it.standing?.working && view.waiting.version?.state !== 'failed' ? it.following : null, model = sheet ? null : it.closing ? { closing: it.closing.id } : main || view.canBlock || following ? { main: main?.[0] ?? null, block: it.ready && view.canBlock ? view.kind === 'shoot' ? 'On hold' : 'Blocked' : null, following } : null;
    foot.draw(model, (its) => its.closing ? [h('div', { class: 'vt-closing' }, h('span', { class: 'vt-fill' }), h('span', null, 'Marking it done')), button('Undo', () => { acts.undo(); }, { key: 'undo' })]
      : [its.block ? button(its.block, () => openSheet('blocked'), { key: 'blocked' }) : null,
        its.main ? button(its.main, main[2], { cls: 'v-btn v-btn-main', key: 'main', drawn: main[1] }) : its.following ? button('Next task', () => acts.show(its.following.id), { cls: 'v-btn v-btn-main', key: 'main', drawn: 'forward', title: its.following.title, 'aria-label': 'Next task: ' + its.following.title }) : null]);
  }

  // ------------------------------------------------------------------------------------------------ the sheets
  /** They keep their words when they are closed by accident, and close only after the words were taken. */
  function draft() { if (!drafts.has(it.id)) drafts.set(it.id, { url: '', note: '', why: '', ...it.begun }); return drafts.get(it.id); }
  function closeSheet(back = false) {
    if (!sheet) return;
    const kind = sheet.kind;
    sheet = null; sheets.hidden = true; sheets.replaceChildren();
    if (!back || !it) return;
    draw(it); acts.resized();
    (foot.node.querySelector(`[data-key="${kind === 'blocked' ? 'blocked' : 'main'}"]`) ?? title).focus({ preventScroll: true });
  }
  function openSheet(kind) {
    refused = null;
    sheet = (kind === 'blocked' ? blockedSheet : handInSheet)();
    sheets.replaceChildren(sheet.node); sheets.hidden = false;
    draw(it); acts.resized();
    sheet.first.focus({ preventScroll: true });
  }
  function frame(kind, name, children, send) {
    const heading = h('h3', { class: 'v-title', id: 'vt-sheet-title' }, name()), say = h('p', { class: 'vt-say v-mute', role: 'status' });
    const go = h('button', { class: 'v-btn v-btn-main vt-go', type: 'submit' });
    const node = h('form', { class: 'vt-sheet', novalidate: true, 'aria-labelledby': 'vt-sheet-title', onsubmit: (event) => { event.preventDefault(); if (!go.disabled) send(); }, onkeydown: (event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); node.requestSubmit(); } } },
      h('div', { class: 'vt-head' }, heading, h('button', { class: 'v-icon', type: 'button', 'aria-label': 'Close', title: 'Close', onclick: () => closeSheet(true) }, icon('close', 20))), children, say, go);
    const tell = (words, bad = false) => { say.textContent = words; say.dataset.tone = bad ? 'danger' : ''; acts.resized(); };
    return { kind, node, heading, go, tell, taken: () => { drafts.delete(it.id); closeSheet(true); } };
  }
  function handInSheet() {
    const id = it.id, words = draft(), shoot = it.view.kind === 'shoot', called = () => shoot ? 'the footage' : it.view.canChange ? versionName(it.view.waiting.version?.payload.older?.number ?? it.view.next).replace('a version', 'it') : versionName(it.view.next), name = () => (it.view.canChange ? 'Change ' : 'Hand in ') + called();
    const link = h('input', { class: 'vt-field', id: 'vt-link', type: 'text', inputmode: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: '2000', placeholder: 'https://', value: words.url, 'aria-describedby': 'vt-same' }), same = h('p', { class: 'v-late', id: 'vt-same', hidden: true });
    const text = h('textarea', { class: 'vt-field', id: 'vt-words', rows: '2', maxlength: String(noteMost), placeholder: it.view.back ? 'What did you change?' : 'A note, if you like' });
    link.value = words.url; text.value = words.note;
    const to = it.view.who ? firstName(it.view.who) : null, usual = (to ? `${to} gets it to check.` : 'It goes on this task for the person who checks it.') + ' Anyone on this task can read it, also a client who is added later.';
    const sheet = frame('hand-in', name, [h('label', { class: 'v-head', for: 'vt-link' }, shoot ? 'Link to the footage' : 'Link to the cut'), link, same, h('label', { class: 'v-sr', for: 'vt-words' }, 'What is new in it, if you want to say something'), text], () => {
      const url = link.value.trim(), no = linkTrouble(url) ?? acts.handIn(url, text.value);
      if (no) { sheet.tell(no, true); link.focus(); } else sheet.taken();
    });
    const typed = () => {
      Object.assign(words, { url: link.value.trim(), note: text.value }); drafts.set(id, words);
      const found = words.url.startsWith('https://') ? linkOf(words.url)?.url : null, before = found && it.view.versions.find((version) => version.url === found);
      same.hidden = !before; same.textContent = before ? `The same link as ${before.label}. That is fine when the file behind it is new.` : '';
      sheet.tell(usual); sheet.draw();
    };
    link.addEventListener('input', typed); text.addEventListener('input', typed);
    link.addEventListener('paste', (event) => { const found = linkIn(event.clipboardData?.getData('text')); if (found) { event.preventDefault(); link.value = found; typed(); } });
    sheet.draw = () => { sheet.heading.textContent = name(); sheet.go.textContent = name(); sheet.go.disabled = !link.value.trim(); };
    sheet.first = link; sheet.tell(usual); typed();
    return sheet;
  }
  function blockedSheet() {
    const id = it.id, words = draft(), to = it.view.who ? firstName(it.view.who) : null, reasons = it.reasons, does = to ? 'Tell ' + to : 'Say it is blocked';
    const text = h('textarea', { class: 'vt-field', id: 'vt-why', rows: '1', maxlength: String(reasonMost), placeholder: 'Or in your own words', 'aria-label': 'Or say it in your own words' });
    const radios = reasons.map((reason) => h('input', { type: 'radio', name: 'vt-reason', value: reason, onchange: () => { words.why = reason; text.value = ''; drafts.set(id, words); sheet.tell(usual); sheet.draw(); } }));
    const usual = 'Anyone on this task can read it, also a client who is added later.';
    const rows = reasons.map((reason, i) => h('label', { class: 'vt-reason' }, radios[i], h('span', null, reason), icon('check', 20)));
    const sheet = frame('blocked', () => 'What is in the way?', [h('div', { class: 'vt-reasons', role: 'radiogroup', 'aria-labelledby': 'vt-sheet-title' }, rows), text], () => { const no = acts.block(words.why); if (no) sheet.tell(no, true); else sheet.taken(); });
    if (!reasons.includes(words.why)) text.value = words.why;
    text.addEventListener('input', () => { words.why = text.value; drafts.set(id, words); sheet.tell(usual); sheet.draw(); });
    sheet.draw = () => { rows.forEach((row, i) => { radios[i].checked = words.why === reasons[i]; row.dataset.on = String(radios[i].checked); }); sheet.go.textContent = does; sheet.go.disabled = words.why.trim().length < 3; };
    sheet.first = radios.find((radio) => radio.value === words.why) ?? radios[0] ?? text; sheet.tell(usual); sheet.draw();
    return sheet;
  }

  return { draw, focus: () => title.focus({ preventScroll: true }), escape: () => { if (!sheet) return false; closeSheet(true); return true; } };
}
