// The extension is loaded unpacked (no build step), so it carries a copy of the shared companion core in shared/:
// the modules and styles, and from the kit its style sheet with the fonts (the popup's typeface).
// node scripts/sync-shared.mjs          copy packages/companion/src → shared/
// node scripts/sync-shared.mjs --check  fail if the copy is out of date (CI)
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const src = fileURLToPath(new URL('../../../packages/companion/src/', import.meta.url));
const dest = fileURLToPath(new URL('../shared/', import.meta.url));
const check = process.argv.includes('--check');
/** Every file below a folder, as paths from there with "/". */
const list = async (dir) => (await readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile())
  .map((f) => relative(dir, join(f.parentPath, f.name)).split(sep).join('/')).sort();
await mkdir(dest, { recursive: true });
const files = (await list(src)).filter((f) => /^[^/]+\.(js|css)$/.test(f) || f === 'kit/kit.css' || f.startsWith('kit/fonts/'));
const stale = [];
for (const f of files) {
  const want = await readFile(src + f);
  const have = await readFile(dest + f).catch(() => null);
  if (have?.equals(want)) continue;
  if (check) stale.push(f); else { await mkdir(dirname(dest + f), { recursive: true }); await writeFile(dest + f, want); }
}
const extra = (await list(dest)).filter((f) => !files.includes(f));
if (check && (stale.length || extra.length)) { console.error(`shared/ is out of date: ${[...stale, ...extra].join(', ')}. Run node scripts/sync-shared.mjs`); process.exit(1); }
console.log(check ? 'shared/ matches packages/companion' : `copied ${files.length} files to shared/`);
