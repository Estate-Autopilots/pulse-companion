// Draws the Vitals OS app icons from the Jod brand kit (VITALS-JOD, owner 20 Dec 2026: navy tile, cream V hanging from
// one line, orange dot; the files in packages/design-system/brand/vitals-os, never redrawn; see
// packages/design-system/scripts/vitals-os-kit.mjs for which file at which size). It writes the phone shell's launcher icons
// (Android legacy, round, adaptive foreground and themed monochrome), the iPhone app icon and launch images, the desktop
// icon source (apps/desktop/icons-source/vitals-os-1024.png; apps/desktop/scripts/make-icons.mjs makes every desktop
// size) and the web app's icons (apps/web/public/icons/vitals-os-jod-*: tab, install, Add to Home Screen, launch images,
// notification badge). The web's older addresses (vitals-os-192.png and the rest) get the same pictures, so a phone or
// browser that kept one still sees the new mark. Headless Chromium; run from the repository root:
//   node apps/mobile/scripts/make-assets.mjs
import { createRequire } from 'node:module';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JOD, KIT_DIR, faviconSvg, ico, kitSvg, renderer } from '../../../packages/design-system/scripts/vitals-os-kit.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, '..');
const repo = resolve(app, '../..');
const require = createRequire(resolve(here, '../../../tests/e2e/package.json'));

/** Kept for callers of the old export: the Jod colours (tile Neel, line and V Chalk, dot Bindu, grounds Chalk and Night). */
export const VITALS = { tile: JOD.neel, line: JOD.chalk, dot: JOD.bindu, light: JOD.chalk, dark: JOD.night };
const centred = (w, h, bg, inner) => `<div style="width:${w}px;height:${h}px;display:grid;place-items:center;background:${bg}">${inner}</div>`;
// A platform that cuts its own shape (iOS, Android round, maskable) gets the full-bleed square: V and dot sit inside the
// 80 % circle, and the line runs off every edge as the kit draws it (spec section 9).
const round = (size) => `<div style="width:${size}px;height:${size}px;border-radius:50%;overflow:hidden">${kitSvg('app-store-square', size)}</div>`;

const res = resolve(app, 'android/app/src/main/res');
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const shots = [];
for (const [d, k] of Object.entries(densities)) {
  const legacy = Math.round(48 * k), fg = Math.round(108 * k);
  shots.push([`${res}/mipmap-${d}/ic_launcher.png`, legacy, kitSvg('app-tile', legacy)]);
  shots.push([`${res}/mipmap-${d}/ic_launcher_round.png`, legacy, round(legacy)]);
  // Adaptive (108 dp, 72 show): background @color/ic_launcher_background = Neel; themed icons use the monochrome layer.
  shots.push([`${res}/mipmap-${d}/ic_launcher_foreground.png`, fg, kitSvg('android-foreground', fg)]);
  shots.push([`${res}/mipmap-${d}/ic_launcher_monochrome.png`, fg, kitSvg('android-monochrome', fg)]);
}
shots.push([resolve(app, 'assets/icon.png'), 1024, kitSvg('app-store-square', 1024), true]);
shots.push([resolve(app, 'assets/adaptive-icon.png'), 1024, kitSvg('android-foreground', 1024)]);
const ios = resolve(app, 'ios/App/App/Assets.xcassets');
shots.push([`${ios}/AppIcon.appiconset/AppIcon-512@2x.png`, 1024, kitSvg('app-store-square', 1024), true]);
// Launch screens: the tile on Chalk; in dark mode the Chalk tile on Night (Neel on Night is forbidden, spec section 7).
for (const theme of ['light', 'dark']) {
  const html = theme === 'light' ? centred(2732, 2732, JOD.chalk, kitSvg('app-tile', 360)) : centred(2732, 2732, JOD.night, kitSvg('app-tile-reversed', 360));
  for (const name of theme === 'light' ? ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png'] : ['splash-dark-2732x2732.png', 'splash-dark-2732x2732-1.png', 'splash-dark-2732x2732-2.png'])
    shots.push([`${ios}/Splash.imageset/${name}`, 2732, html, true]);
}
// Desktop (make-icons.mjs makes .ico/.icns and every PNG size from the kit; this is the 1024 source it documents).
shots.push([resolve(repo, 'apps/desktop/icons-source/vitals-os-1024.png'), 1024, kitSvg('app-tile', 1024)]);
// Web: new names (the manifest and the page head name these, so nothing keeps the old picture), and the old addresses.
const web = resolve(repo, 'apps/web/public/icons');
for (const prefix of ['vitals-os-jod', 'vitals-os']) {
  shots.push([`${web}/${prefix}-192.png`, 192, kitSvg('app-tile', 192)]);
  shots.push([`${web}/${prefix}-512.png`, 512, kitSvg('app-tile', 512)]);
  shots.push([`${web}/${prefix}-maskable-512.png`, 512, kitSvg('app-store-square', 512), true]);
  shots.push([`${web}/${prefix}-apple-180.png`, 180, kitSvg('app-store-square', 180), true]);
}
// Tab icons: the favicon drawings at 1 : 1, light and dark tab bars (spec section 9).
for (const size of [16, 32, 48]) for (const dark of [false, true])
  shots.push([`${web}/vitals-os-jod-${size}${dark ? '-dark' : ''}.png`, size, faviconSvg(size, dark)]);
// Notification badge (Android uses its alpha only): the one-ink mark.
shots.push([`${web}/vitals-os-jod-badge-96.png`, 96, kitSvg('app-mono', 96)]);
// Add to Home Screen on iPhone: the touch icon (Next's file icon too), and a launch image per iPhone screen
// (layout.tsx names the same sizes).
shots.push([resolve(repo, 'apps/web/app/apple-icon.png'), 180, kitSvg('app-store-square', 180), true]);
for (const [w, h, r] of [[430, 932, 3], [393, 852, 3], [390, 844, 3], [428, 926, 3], [375, 812, 3], [414, 896, 2], [375, 667, 2], [440, 956, 3], [402, 874, 3]]) {
  const W = w * r, H = h * r;
  for (const prefix of ['vitals-os-jod', 'vitals-os'])
    shots.push([resolve(repo, `apps/web/public/splash/${prefix}-${W}x${H}.png`), [W, H], centred(W, H, JOD.chalk, kitSvg('app-tile', Math.round(W * 0.28))), true]);
}
// E-mail footer (services/api/src/mail-template.ts): the parent lockup, shown 161 x 24, drawn at 2x.
shots.push([resolve(repo, 'services/api/data/mail/vitals-logo.png'), [322, 48], kitSvg('lockup-parent', 322, 48)]);

const { shot, close } = await renderer(require);
try {
  for (const [file, size, html, opaque] of shots) {
    const [width, height] = Array.isArray(size) ? size : [size, size];
    await mkdir(dirname(file), { recursive: true });
    await shot(html, file, width, height, opaque);
  }
} finally { await close(); }
// /favicon.ico on the platform's addresses (proxy.ts): the 16, 32 and 48 px drawings.
await writeFile(`${web}/vitals-os-jod.ico`, ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, png: await readFile(`${web}/vitals-os-jod-${size}.png`) })))));
// The page's own tiles (shell rail, sign-in, Allow page, Get the apps) are the kit's SVGs, served as they are.
await copyFile(`${KIT_DIR}app-tile.svg`, `${web}/vitals-os-jod-tile.svg`);
await copyFile(`${KIT_DIR}app-tile-reversed.svg`, `${web}/vitals-os-jod-tile-reversed.svg`);

const image = (filename, scale, dark) => ({ idiom: 'universal', filename, scale, ...(dark ? { appearances: [{ appearance: 'luminosity', value: 'dark' }] } : {}) });
await writeFile(`${ios}/Splash.imageset/Contents.json`, JSON.stringify({ images: [
  image('splash-2732x2732-2.png', '1x'), image('splash-dark-2732x2732-2.png', '1x', true),
  image('splash-2732x2732-1.png', '2x'), image('splash-dark-2732x2732-1.png', '2x', true),
  image('splash-2732x2732.png', '3x'), image('splash-dark-2732x2732.png', '3x', true),
], info: { version: 1, author: 'xcode' } }, null, 2) + '\n');
console.log(`${shots.length + 3} images written`);
