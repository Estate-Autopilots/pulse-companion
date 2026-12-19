// VITALS-JOD (owner, 20 Dec 2026: "new brandkit is there, use that"): the Vitals OS mark is the Jod kit, never redrawn.
// The kit's SVGs are copied as they are into packages/design-system/brand/vitals-os (source: ~/vitals-brand/out4/jod,
// spec.md round 4, 22 Nov 2026). The icon scripts (apps/mobile/scripts/make-assets.mjs, apps/desktop/scripts/make-icons.mjs,
// apps/chrome-extension/scripts/make-icons.mjs) render those files with headless Chromium through these helpers.
// Which file at which size (spec sections 1, 6 and 9): app-tile from 32 px up, app-small from 16 to 31 px, the
// favicon-app-16/32/48 drawings 1 : 1 only, app-tile-reversed on dark grounds, app-store-square where a platform masks.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const KIT_DIR = fileURLToPath(new URL('../brand/vitals-os/', import.meta.url));
/** Jod colour tokens (spec section 7). */
export const JOD = Object.freeze({ neel: '#231F6E', bindu: '#E2491F', chalk: '#F5F1E8', night: '#0F0D2A', slate: '#5E5C80' });

/** A kit file as inline SVG drawn at `width` x `height` px (the viewBox keeps the drawing; nothing is changed inside). */
export function kitSvg(name, width, height = width) {
  const src = readFileSync(`${KIT_DIR}${name}.svg`, 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/<title>[\s\S]*?<\/title>/, '');
  return src.replace(/^<svg\b([^>]*)>/, (_, attrs) => `<svg${attrs.replace(/\s(width|height)="[^"]*"/g, '')} width="${width}" height="${height}" style="display:block">`).trim();
}

/** Every favicon drawing is fitted to one size and is never scaled (spec section 9). */
export function faviconSvg(size, dark = false) {
  if (![16, 32, 48].includes(size)) throw new Error(`no favicon drawing for ${size} px (16, 32 and 48 only; 20 px is forbidden)`);
  return kitSvg(`favicon-app-${size}${dark ? '-dark' : ''}`, size);
}

/** The app symbol for an icon of `size` px: the small master below 32 px, the tile master from 32 px up. */
export const tileFor = (size, reversed = false) => kitSvg(size < 32 ? 'app-small' : reversed ? 'app-tile-reversed' : 'app-tile', size);

/** Headless Chromium from the e2e package (as before); `shot(html, file, w, h, opaque)` screenshots one element. */
export async function renderer(requireFrom) {
  const { chromium } = requireFrom('@playwright/test');
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const shot = async (html, file, width, height = width, opaque = false) => {
    await page.setViewportSize({ width, height });
    await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}#x{width:${width}px;height:${height}px;overflow:hidden}</style><div id="x">${html}</div>`);
    return page.locator('#x').screenshot({ path: file, omitBackground: !opaque });
  };
  return { shot, close: () => browser.close() };
}

/** A Windows .ico of PNG entries: [{ size, png }]. */
export function ico(entries) {
  const head = Buffer.alloc(6 + 16 * entries.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(entries.length, 4);
  let offset = head.length;
  entries.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, at); head.writeUInt8(size >= 256 ? 0 : size, at + 1);
    head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8); head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...entries.map((e) => e.png)]);
}

/** A macOS .icns of PNG entries: [{ type: 'ic10', png }] (icp4 16, icp5 32, ic11 16@2x, ic12 32@2x, ic07 128,
 *  ic13 128@2x, ic08 256, ic14 256@2x, ic09 512, ic10 512@2x). */
export function icns(entries) {
  const parts = entries.map(({ type, png }) => { const h = Buffer.alloc(8); h.write(type, 0, 'ascii'); h.writeUInt32BE(png.length + 8, 4); return Buffer.concat([h, png]); });
  const head = Buffer.alloc(8); head.write('icns', 0, 'ascii'); head.writeUInt32BE(8 + parts.reduce((n, p) => n + p.length, 0), 4);
  return Buffer.concat([head, ...parts]);
}
