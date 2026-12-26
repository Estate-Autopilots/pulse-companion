// Publishes one desktop release on GitHub's machine. Nobody is offered it yet: that is offer-desktop-release.mjs, after
// the self-update from the version people have now was proven.
import { readFile, readdir, writeFile, copyFile, mkdir, appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parseManifest, newer } from '../../../packages/companion/src/updates.js';
const repo = 'Estate-Autopilots/pulse-companion';
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const version = JSON.parse(await readFile('apps/desktop/package.json', 'utf8')).version;
const commit = process.env.GITHUB_SHA, runId = process.env.GITHUB_RUN_ID;
if (process.env.GITHUB_REPOSITORY !== repo || process.env.GITHUB_REF !== 'refs/heads/main' || !/^[a-f0-9]{40}$/.test(commit ?? '') || !/^\d+$/.test(runId ?? '')) throw Error('Missing reviewed hosted release provenance');
const tag = `companion-v${version}-${commit.slice(0, 7)}`, base = `https://github.com/${repo}/releases/download/${tag}/`;
const manifest = { version, channel: 'test', notes: (await readFile('apps/desktop/WHATS_NEW.md', 'utf8')).trim(), pub_date: new Date().toISOString(), builtAt: new Date().toISOString(), commit, runId, buildUrl: `https://github.com/${repo}/actions/runs/${runId}`, updaterSigned: true, signed: false, signing: { windows: 'OS distribution unsigned; updater signed', macos: '' }, platforms: {}, files: [] };
const sources = [];
async function walk(dir) { for (const e of await readdir(dir, { withFileTypes: true })) { const p = join(dir, e.name); if (e.isDirectory()) await walk(p); else sources.push(p); } }
await walk('artifacts'); await mkdir('release', { recursive: true });
// What people have now: the release whose self-update is proven next. A lower version is never published over it.
const offered = parseManifest(JSON.parse(gh('release', 'download', 'companion-test', '-R', repo, '--pattern', 'latest-desktop.json', '--output', '-')));
if (newer(offered.version, version)) throw Error(`${offered.version} is offered already and is newer than ${version}`);
const from = /\/(companion-v[^/]+)\//.exec(offered.platforms['windows-x86_64']?.url ?? '')?.[1];
if (!from) throw Error('The release people have now has no tag');
const one = (predicate) => { const found = sources.filter(predicate); if (found.length !== 1) throw Error(`Expected one artifact, found ${found.length}`); return found[0]; };
async function bundle(suffix, name, platform, kind, targets = []) {
  const source = one(p => p.endsWith(suffix)); const bytes = await readFile(source);
  await copyFile(source, join('release', name));
  manifest.files.push({ name, platform, kind, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), url: base + name });
  if (targets.length) {
    const signature = (await readFile(one(p => p === source + '.sig'), 'utf8')).trim();
    if (!signature) throw Error('Missing updater signature');
    await copyFile(source + '.sig', join('release', name + '.sig'));
    for (const target of targets) manifest.platforms[target] = { url: base + name, signature };
  }
}
// scripts/mac-signing.sh wrote down which signature the Mac app carries.
const macSignature = (await readFile(one((p) => p.endsWith('mac-signature.txt')), 'utf8')).trim();
if (!['own', 'developer-id'].includes(macSignature)) throw Error('Unknown Mac signature');
manifest.signing.macos = macSignature === 'developer-id' ? 'Apple Developer ID, notarised; updater signed' : 'stable own signature, not notarised; updater signed';
await bundle('.exe', `VitalsOS-${version}-windows-setup.exe`, 'windows', 'exe', ['windows-x86_64', 'windows-x86_64-nsis']);
await bundle('.msi', `VitalsOS-${version}-windows.msi`, 'windows', 'msi', ['windows-x86_64-msi']);
await bundle('.dmg', `VitalsOS-${version}-mac-universal.dmg`, 'macos', 'dmg');
await bundle('.app.tar.gz', `VitalsOS-${version}.app.tar.gz`, 'macos', 'updater', ['darwin-aarch64', 'darwin-x86_64']);
// Settings on the website offers only names that start with "Pulse-" until its own change (readDownloads) is live. For it
// the same three files stand in the list a second time; the address, and so the file a person gets, has the new name.
for (const file of manifest.files.filter((f) => f.kind !== 'updater')) manifest.files.push({ ...file, name: file.name.replace('VitalsOS-', 'Pulse-') });
parseManifest(manifest);
await writeFile('release/latest.json', JSON.stringify(manifest, null, 2) + '\n');
const sums = []; for (const f of await readdir('release')) sums.push(`${createHash('sha256').update(await readFile(join('release', f))).digest('hex')}  ${f}`);
await writeFile('release/SHA256SUMS.txt', sums.sort().join('\n') + '\n');
gh('release', 'create', tag, '-R', repo, '--target', commit, '--title', `Vitals OS ${version}`, '--notes-file', 'apps/desktop/WHATS_NEW.md', '--latest=false', ...(await readdir('release')).map(f => join('release', f)));
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `tag=${tag}\nfrom=${from}\n`);
console.log(`https://github.com/${repo}/releases/tag/${tag}`);
