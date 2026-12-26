// Which signature the Mac app gets (scripts/mac-signing.sh), with stand-ins for Apple's tools: no key and no certificate here.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/mac-signing.sh', import.meta.url)), b64 = (s) => Buffer.from(s).toString('base64');
const posix = { skip: process.platform === 'win32' && 'It runs on GitHub\'s Mac only' };
const own = { OWN_P12: b64('own'), OWN_P12_PASSWORD: 'invented' };
const apple = { DEVELOPER_ID_P12: b64('apple'), DEVELOPER_ID_P12_PASSWORD: 'invented', NOTARY_KEY: b64('invented key'), NOTARY_KEY_ID: 'INVENTEDID', NOTARY_ISSUER_ID: 'invented-issuer' };
const print = 'A'.repeat(40);

async function mac(t, { identities = `  1) ${print} "Developer ID Application: Asha Example (ABCDE12345)"`, refuse = '' } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'vitals-mac-signing-')); t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'bin')); await mkdir(path.join(root, 'bundle/macos/Vitals OS.app'), { recursive: true }); await mkdir(path.join(root, 'bundle/dmg'));
  await writeFile(path.join(root, 'bundle/dmg/Vitals OS.dmg'), 'invented');
  const tool = `#!/bin/bash
call="\${0##*/} $*"; echo "$call" >> "$ROOT/calls.txt"
if [ -n "$REFUSE" ] && [[ "$call" == *"$REFUSE"* ]]; then exit 1; fi
case "$call" in
  'security find-identity'*) printf '%s\\n' "$IDENTITIES" ;;
  'spctl '*) echo 'accepted, source=Notarized Developer ID' >&2 ;;
esac
`;
  for (const name of ['security', 'xcrun', 'codesign', 'spctl', 'sudo', 'curl']) await writeFile(path.join(root, 'bin', name), tool, { mode: 0o755 });
  const environment = path.join(root, 'environment.txt'); await writeFile(environment, '');
  const run = (env, ...args) => { const r = spawnSync('bash', [script, ...args], { encoding: 'utf8', env: { PATH: `${path.join(root, 'bin')}:/usr/bin:/bin`, ROOT: root, RUNNER_TEMP: root, GITHUB_ENV: environment, IDENTITIES: identities, REFUSE: refuse, ...env } }); return { ok: r.status === 0, said: r.stdout + r.stderr }; };
  return { run, bundle: path.join(root, 'bundle'), calls: () => readFile(path.join(root, 'calls.txt'), 'utf8').catch(() => ''),
    set: async () => Object.fromEntries((await readFile(environment, 'utf8')).trim().split('\n').map((line) => line.split(/=(.*)/s).slice(0, 2))), signature: () => readFile(path.join(root, 'bundle/dmg/mac-signature.txt'), 'utf8') };
}

test('without Apple\'s certificate the app carries our own stable signature, as before', posix, async (t) => {
  const m = await mac(t, { identities: `  1) ${print} "Pulse Code Signing"` }), r = m.run(own, 'load');
  assert.ok(r.ok, r.said); assert.deepEqual(await m.set(), { APPLE_SIGNING_IDENTITY: 'Pulse Code Signing', MAC_SIGNATURE: 'own' });
  const f = m.run({ MAC_SIGNATURE: 'own' }, 'finish', m.bundle); assert.ok(f.ok, f.said);
  assert.equal(await m.signature(), 'own\n'); assert.doesNotMatch(await m.calls(), /notarytool|stapler/);
  assert.equal(m.run({}, 'load').ok, false, 'no signature at all: no release');
});

test('with Apple\'s certificate the app and the disk image are checked by Apple, and no name stands in the log', posix, async (t) => {
  const m = await mac(t), r = m.run({ ...own, ...apple }, 'load'); assert.ok(r.ok, r.said);
  const set = await m.set(); assert.equal(set.APPLE_SIGNING_IDENTITY, print); assert.equal(set.MAC_SIGNATURE, 'developer-id');
  assert.deepEqual([set.APPLE_API_KEY, set.APPLE_API_ISSUER], ['INVENTEDID', 'invented-issuer']); assert.equal(await readFile(set.APPLE_API_KEY_PATH, 'utf8'), 'invented key');
  assert.doesNotMatch(r.said, /Asha/);
  const f = m.run(set, 'finish', m.bundle); assert.ok(f.ok, f.said); assert.equal(await m.signature(), 'developer-id\n');
  const calls = await m.calls();
  assert.match(calls, /xcrun notarytool history[\s\S]*xcrun notarytool submit .*Vitals OS\.dmg.* --wait[\s\S]*xcrun stapler staple .*Vitals OS\.dmg[\s\S]*xcrun stapler validate .*Vitals OS\.app[\s\S]*spctl/);
  await assert.rejects(readFile(set.APPLE_API_KEY_PATH), 'the key does not stay on the machine');
});

test('half a set of secrets, or a no from Apple, stops the release', posix, async (t) => {
  const half = await mac(t), h = half.run({ ...own, ...apple, NOTARY_KEY: '' }, 'load');
  assert.equal(h.ok, false); assert.match(h.said, /but not: NOTARY_KEY\./); assert.equal(await half.calls(), '', 'before anything was touched');
  const wrong = await mac(t, { identities: '     0 valid identities found' }); assert.equal(wrong.run(apple, 'load').ok, false);
  const key = await mac(t, { refuse: 'notarytool history' }), k = key.run(apple, 'load'); assert.equal(k.ok, false); assert.match(k.said, /Apple does not accept the key/);
  for (const refuse of ['notarytool submit', 'stapler staple', 'stapler validate', 'spctl --assess --type execute', 'spctl --assess --type open', 'codesign --verify']) {
    const m = await mac(t, { refuse }); assert.ok(m.run(apple, 'load').ok); assert.equal(m.run(await m.set(), 'finish', m.bundle).ok, false, refuse);
    await assert.rejects(m.signature(), refuse);
  }
});
