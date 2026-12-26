// Offers a published desktop release to the installed apps, after its self-update was proven on Windows and on a Mac.
// Only latest-desktop.json of the channel moves; the phones' latest.json must stay as it is, byte for byte.
import { writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { parseManifest, newer } from '../../../packages/companion/src/updates.js';
const repo = 'Estate-Autopilots/pulse-companion', tag = process.argv[2] ?? '';
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const read = (release, name) => gh('release', 'download', release, '-R', repo, '--pattern', name, '--output', '-');
if (process.env.GITHUB_REPOSITORY !== repo || process.env.GITHUB_REF !== 'refs/heads/main') throw Error('Only the reviewed main branch offers a release');
if (!/^companion-v\d+\.\d+\.\d+-[a-f0-9]{7}$/.test(tag)) throw Error('Use the exact release tag');
const text = read(tag, 'latest.json'), manifest = parseManifest(JSON.parse(text), 'test');
if (tag !== `companion-v${manifest.version}-${manifest.commit.slice(0, 7)}`) throw Error('Release tag and manifest differ');
const offered = parseManifest(JSON.parse(read('companion-test', 'latest-desktop.json')), 'test');
if (newer(offered.version, manifest.version)) throw Error(`${offered.version} is offered already and is newer than ${manifest.version}`);
await mkdir('release', { recursive: true }); await writeFile('release/latest-desktop.json', text);
const phonesBefore = read('companion-test', 'latest.json');
gh('release', 'upload', 'companion-test', 'release/latest-desktop.json', '-R', repo, '--clobber');
if (phonesBefore !== read('companion-test', 'latest.json')) throw Error('The phones\' channel changed during a desktop release');
gh('release', 'edit', tag, '-R', repo, '--latest');
console.log(`Offered: https://github.com/${repo}/releases/tag/${tag}`);
