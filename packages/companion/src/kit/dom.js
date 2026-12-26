// Small DOM helpers for the bundled pages. Text always goes in as text: nothing from a server is ever parsed as HTML.
const SVG = 'http://www.w3.org/2000/svg';

/** h('button', { class: 'v-btn', onclick: fn, 'aria-label': '…', dataset: { id } }, 'Open', node, null) */
export function h(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in node && !key.startsWith('aria') && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

/** Up to two letters for a person or project; Devanagari keeps its vowel signs. */
export function initials(name) {
  const cut = typeof Intl.Segmenter === 'function' ? (w) => [...new Intl.Segmenter('hi', { granularity: 'grapheme' }).segment(w)][0]?.segment ?? '' : (w) => Array.from(w)[0] ?? '';
  return String(name ?? '').trim().split(/\s+/).slice(0, 2).map(cut).join('').toLocaleUpperCase();
}
/** One of five quiet colour pairs, always the same one for the same name (the phone app's rule). */
export const pairOf = (name) => Array.from(String(name ?? '')).reduce((sum, c) => sum + (c.codePointAt(0) ?? 0), 0) % 5;
export function mark(name, shape = 'person') {
  return h('span', { class: 'v-mark', 'aria-hidden': 'true', dataset: { shape, pair: String(pairOf(name)) } }, initials(name));
}

/** A line icon on a 24 grid, drawn in the text colour. The path data is ours; nothing is taken from the network. */
export function icon(name, size = 20) {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': size <= 16 ? 2 : 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, v);
  for (const d of ICONS[name] ?? []) {
    const path = document.createElementNS(SVG, 'path');
    if (d.startsWith('!')) { path.setAttribute('fill', 'currentColor'); path.setAttribute('stroke', 'none'); }
    path.setAttribute('d', d.replace('!', '')); svg.append(path);
  }
  return svg;
}
const circle = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
export const ICONS = {
  in: ['M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4', 'M4 12h11', 'M11 8l4 4-4 4'],
  out: ['M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4', 'M9 12h11', 'M16 8l4 4-4 4'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  pause: ['M8.5 5.5v13', 'M15.5 5.5v13'],
  play: ['!M8 5.2c0-.9 1-1.5 1.8-1l9.6 6.1c.7.5.7 1.6 0 2.1l-9.6 6.1c-.8.5-1.8-.1-1.8-1z'],
  cup: ['M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z', 'M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16', 'M8 3v2.5', 'M12 3v2.5'],
  office: ['M5 21V5a1.5 1.5 0 0 1 1.5-1.5h7A1.5 1.5 0 0 1 15 5v16', 'M15 10h3a1.5 1.5 0 0 1 1.5 1.5V21', 'M3.5 21h17', 'M8.5 8h3', 'M8.5 12h3', 'M8.5 16h3'],
  home: ['M4 11.5L12 4.5l8 7', 'M6 10v9.5h12V10', 'M10 19.5V14h4v5.5'],
  pin: ['M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z', circle(12, 10, 2.4)],
  task: ['M4 6.5l1.5 1.5L8.5 5', 'M4 14.5L5.5 16l3-3', 'M12 7h8', 'M12 15h8'],
  edit: [circle(6.5, 7, 2.6), circle(6.5, 17, 2.6), 'M8.8 8.4L20 17', 'M8.8 15.6L20 7'],
  shoot: ['M4 10h16v8.5A1.5 1.5 0 0 1 18.5 20h-13A1.5 1.5 0 0 1 4 18.500z', 'M4 10l-.6-2.600 15.500-3.900.6 2.600z', 'M8.500 8.900L7.300 6.400', 'M13.700 7.600l-1.200-2.500'],
  people: [circle(9, 8.5, 3.2), 'M3 19.500c.5-3.300 2.900-5.300 6-5.300s5.500 2 6 5.300', 'M15.800 5.700a3.200 3.200 0 0 1 0 5.600', 'M18 14.800c1.700.8 2.700 2.400 3 4.700'],
  leave: ['M12 21V11', 'M12 11c0-4 3-7 8-7 0 5-3 8-8 8', 'M12 14c0-3-2.500-5.500-7-5.500 0 4 2.500 6.500 7 6.500'],
  chat: ['M20 11.500a7.500 7.500 0 0 1-10.900 6.700L4.500 19.500l1.300-4.200A7.500 7.500 0 1 1 20 11.500z'],
  bell: ['M6 10a6 6 0 0 1 12 0c0 5 2 6.500 2 6.500H4S6 15 6 10z', 'M10 20a2.200 2.200 0 0 0 4 0'],
  gear: [circle(12, 12, 3), 'M19.400 13.500a7.700 7.700 0 0 0 0-3l1.800-1.400-1.900-3.200-2.100.9a7.700 7.700 0 0 0-2.600-1.500L14.300 3h-3.700l-.3 2.300a7.700 7.700 0 0 0-2.600 1.500l-2.100-.9-1.900 3.200 1.800 1.400a7.700 7.700 0 0 0 0 3l-1.800 1.400 1.900 3.200 2.100-.9a7.700 7.700 0 0 0 2.600 1.500l.3 2.300h3.700l.3-2.300a7.700 7.700 0 0 0 2.600-1.500l2.100.9 1.900-3.200z'],
  window: ['M5.500 4.500h13A1.500 1.500 0 0 1 20 6v12a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18V6a1.500 1.500 0 0 1 1.500-1.500z', 'M4 9h16'],
  open: ['M9 5H6.500A1.500 1.500 0 0 0 5 6.500v11A1.500 1.500 0 0 0 6.500 19h11a1.500 1.500 0 0 0 1.500-1.500V15', 'M13 5h6v6', 'M19 5l-8 8'],
  plus: ['M12 5v14', 'M5 12h14'],
  more: ['!' + circle(6, 12, 1.4), '!' + circle(12, 12, 1.4), '!' + circle(18, 12, 1.4)],
  close: ['M6.500 6.500l11 11', 'M17.500 6.500l-11 11'],
  back: ['M14.500 5.500L8 12l6.500 6.500'],
  forward: ['M9.500 5.500L16 12l-6.500 6.500'],
  down: ['M5.500 9.500L12 16l6.500-6.500'],
  up: ['M5.500 14.500L12 8l6.500 6.500'],
  send: ['M12 19V5.500', 'M6 11l6-6 6 6'],
  spark: ['!M10 3.500c.6 4.700 2.300 6.700 7 7.500-4.700.8-6.400 2.800-7 7.500-.6-4.700-2.300-6.700-7-7.500 4.700-.8 6.400-2.800 7-7.500z', '!M18.500 13.500c.3 2.200 1.100 3.200 3.300 3.600-2.200.4-3 1.400-3.300 3.600-.3-2.200-1.100-3.200-3.300-3.600 2.200-.4 3-1.400 3.300-3.600z'],
  link: ['M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1', 'M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1'],
  film: ['M5.500 4.500h13A1.500 1.500 0 0 1 20 6v12a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18V6a1.500 1.500 0 0 1 1.500-1.500z', 'M8.500 4.500v15', 'M15.500 4.500v15', 'M4 9.500h4.500', 'M4 14.500h4.500', 'M15.500 9.500H20', 'M15.500 14.500H20'],
  folder: ['M4 7.500A1.500 1.500 0 0 1 5.500 6h4l2 2.500h7A1.500 1.500 0 0 1 20 10v7.500a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 17.500z'],
  file: ['M13.500 3.500H7A1.500 1.500 0 0 0 5.500 5v14A1.500 1.500 0 0 0 7 20.500h10a1.500 1.500 0 0 0 1.500-1.500V8.500z', 'M13.500 3.500v5h5'],
  retry: ['M19.500 12a7.500 7.500 0 1 1-2.300-5.400', 'M19.800 4v4h-4'],
  cloud: ['M7 18.500a4 4 0 0 1-.4-8 5.500 5.500 0 0 1 10.700-1A4.500 4.500 0 0 1 17 18.500z'],
  cut: ['M4 4l16 16', 'M7 18.500a4 4 0 0 1-.4-8c.1-.6.300-1.100.6-1.600', 'M10.500 5.900a5.500 5.500 0 0 1 6.800 3.600A4.500 4.500 0 0 1 20.300 16'],
  clock: [circle(12, 12, 8), 'M12 7.500V12l3 2'],
  eye: ['M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z', circle(12, 12, 2.8)],
  lock: ['M6.500 11h11A1.500 1.500 0 0 1 19 12.500v6a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 5 18.500v-6A1.500 1.500 0 0 1 6.500 11z', 'M8 11V8a4 4 0 0 1 8 0v3'],
  search: [circle(11, 11, 6), 'M15.500 15.500L20 20'],
};
