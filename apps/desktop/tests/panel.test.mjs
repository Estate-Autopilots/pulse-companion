import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import test from 'node:test';

const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');

test('the panel page loads only local modules and styles (CSP: no inline script or style)', async () => {
  const html = await read('../src/index.html');
  assert.match(html, /<script type="module" src="panel.js"><\/script>/);
  assert.doesNotMatch(html, /<script>(?!<\/script>)|style="/);
  for (const css of ['companion/pip.css', 'companion/panel.css', 'panel-window.css']) assert.match(html, new RegExp(`href="${css}"`));
  const js = await read('../src/panel.js');
  for (const m of js.matchAll(/from '\.\/companion\/([a-z]+)\.js'/g)) await stat(new URL(`../../../packages/companion/src/${m[1]}.js`, import.meta.url));
  assert.doesNotMatch(js, /innerHTML\s*=\s*[^;]*(state|session|payload|message)/, 'no server text through innerHTML');
});

test('the shell opens no window until it decides; versions agree; tray icons exist', async () => {
  const conf = JSON.parse(await read('../src-tauri/tauri.conf.json'));
  const pkg = JSON.parse(await read('../package.json'));
  const cargo = await read('../src-tauri/Cargo.toml');
  assert.deepEqual(conf.app.windows, []);
  assert.equal(conf.version, pkg.version);
  assert.match(cargo, new RegExp(`^version = "${pkg.version}"`, 'm'));
  assert.match(conf.app.security.csp, /script-src 'self'/);
  for (const f of ['tray.png', 'tray-in.png', 'tray-break.png', 'tray-alert.png', 'tray-template.png', 'icon.ico', 'icon.icns', '32x32.png', '128x128.png']) {
    assert.ok((await stat(new URL(`../src-tauri/icons/${f}`, import.meta.url))).size > 200, f);
  }
});

test('the Mac draws the small sizes of the icon: they are stored the way it reads them, never as pictures it shows as noise', async () => {
  const icns = await readFile(new URL('../src-tauri/icons/icon.icns', import.meta.url)), parts = new Map();
  assert.equal(icns.toString('latin1', 0, 4), 'icns'); assert.equal(icns.readUInt32BE(4), icns.length);
  for (let at = 8; at < icns.length; at += icns.readUInt32BE(at + 4)) parts.set(icns.toString('latin1', at, at + 4), icns.subarray(at + 8, at + icns.readUInt32BE(at + 4)));
  for (const small of ['ic04', 'ic05']) assert.equal(parts.get(small)?.toString('latin1', 0, 4), 'ARGB', small);
  for (const noise of ['icp4', 'icp5']) assert.equal(parts.has(noise), false, noise);
});

test('every command the panel calls is registered in the shell', async () => {
  const js = await read('../src/panel.js');
  const rust = await read('../src-tauri/src/lib.rs');
  const handler = rust.slice(rust.indexOf('generate_handler!['));
  for (const [, cmd] of js.matchAll(/invoke\('([a-z_]+)'/g)) assert.match(handler, new RegExp(`\\b${cmd}\\b`), cmd);
});

test('Settings and the Vitals OS window screens call only registered commands and load only local modules', async () => {
  const rust = await read('../src-tauri/src/lib.rs');
  const handler = rust.slice(rust.indexOf('generate_handler!['));
  for (const [page, script] of [['settings.html', 'settings.js'], ['app.html', 'app.js']]) {
    const html = await read(`../src/${page}`);
    assert.match(html, new RegExp(`<script type="module" src="${script}"></script>`));
    assert.doesNotMatch(html, /<script>(?!<\/script>)|style="/);
    const js = await read(`../src/${script}`);
    for (const [, cmd] of js.matchAll(/invoke\('([a-z_]+)'/g)) assert.match(handler, new RegExp(`\\b${cmd}\\b`), `${script}: ${cmd}`);
    for (const m of js.matchAll(/from '\.\/companion\/([a-z-]+)\.js'/g)) await stat(new URL(`../../../packages/companion/src/${m[1]}.js`, import.meta.url));
    assert.doesNotMatch(js, /innerHTML\s*=\s*[^;]*(state|session|payload|message|notice)/, `${script}: no server text through innerHTML`);
  }
});

test('the title bar has the colour of the page under it: the shell knows the grounds of our pages', async () => {
  const shell = await read('../src-tauri/src/appwin.rs'), lib = await read('../src-tauri/src/lib.rs'), app = await read('../src/app.css'), settings = await read('../src/settings.css');
  const colour = (pattern) => { const m = shell.match(pattern); assert.ok(m, String(pattern)); return `#${m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`.toUpperCase(); };
  const light = colour(/\(_, false\) => \((\d+), (\d+), (\d+)\)/);
  assert.match(app, new RegExp(`html, body \\{[^}]*background: ${light}`)); assert.match(settings, new RegExp(`--s-bg: ${light}`));
  assert.match(app, new RegExp(`:root\\[data-theme="dark"\\] body \\{ background: ${colour(/\(Ground::Own, true\) => \((\d+), (\d+), (\d+)\)/)}`));
  assert.match(settings, new RegExp(`--s-bg: ${colour(/\(Ground::Settings, true\) => \((\d+), (\d+), (\d+)\)/)}`));
  assert.match(settings, /\.side \{[^}]*background: var\(--s-bg\)/, 'the side column stands on the same ground as the title bar');
  assert.match(await read('../src/prefs.js'), /invoke\('window_ground', \{ dark \}\)/);
  assert.match(lib.slice(lib.indexOf('generate_handler![')), /\bappwin::window_ground\b/);
  for (const page of ['panel.js', 'app.js', 'settings.js']) assert.match(await read(`../src/${page}`), /followGround\(invoke\)/, page);
});

test('a state is a word, never a dot', async () => {
  for (const css of ['../../../packages/companion/src/panel.css', '../src/settings.css']) assert.doesNotMatch(await read(css), /\.(pc-chip|status) i\b/, css);
});

test('the Windows installer takes a copy with the old name along', async () => {
  const conf = JSON.parse(await read('../src-tauri/tauri.conf.json')), hooks = conf.bundle.windows.nsis.installerHooks;
  const script = await read(`../src-tauri/${hooks}`);
  assert.match(script, /!define OLD_NAME "Pulse"/); assert.match(script, /!macro NSIS_HOOK_PREINSTALL/); assert.match(script, /!macro NSIS_HOOK_POSTINSTALL/);
  assert.equal(conf.productName, 'Vitals OS'); assert.equal(conf.identifier, 'com.pulse.work', 'data and sign-ins of installed copies stay');
});

test('the old Settings & privacy window is gone and remote Vitals OS pages get no native commands', async () => {
  const rust = await read('../src-tauri/src/lib.rs');
  assert.doesNotMatch(rust, /privacy\.html/);
  await assert.rejects(stat(new URL('../src/privacy.html', import.meta.url)));
  const capability = JSON.parse(await read('../src-tauri/capabilities/local.json'));
  assert.equal(capability.remote, undefined, 'no capability may name a remote origin');
  assert.deepEqual(capability.permissions, ['core:event:default']);
});

test('optional activity metadata stays off: the shell starts the tracker paused', async () => {
  const rust = await read('../src-tauri/src/lib.rs');
  assert.match(rust, /if tracker\.status\(&core\)\.paused \{ core\.set_pause\("until-resumed"\)/);
});

test('desktop quiet hours and ping controls only send their own changes after a web mute', async () => {
  const source = (await read('../src/settings.js')).match(/async function notifications\(\) \{[\s\S]*?(?=  const minutes =)/)?.[0];
  assert.ok(source);
  const inputs = new Map(), controls = new Map(), requests = [];
  const noop = () => {};
  let settings = { start: '22:00', types: { task: true, update: true }, mute: { chats: false } };
  const request = async (path, patch) => {
    assert.equal(path, 'companion/notification-settings');
    if (patch) {
      requests.push(structuredClone(patch));
      settings = { ...settings, ...patch, types: { ...settings.types, ...patch.types } };
    }
    return { settings: structuredClone(settings) };
  };
  const el = () => ({
    append: noop,
    setAttribute(_name, label) { inputs.set(label, this); },
    addEventListener(_event, callback) { this.change = callback; },
  });
  const row = (label, _hint, control) => controls.set(label, control);
  const render = new Function('page', 'invoke', 'button', 'group', 'row', 'mac', 'status', 'state', 'request', 'el', 'toggle', 'PING_TYPES', 'toast', 'failure',
    `${source}\n}\nreturn notifications();`);
  await render(el, async () => ({}), noop, noop, row, () => true, noop, { session: { signedIn: true } }, request, el,
    (_checked, callback) => callback, { task: ['Tasks'], update: ['Updates'] }, assert.fail, (error) => error);
  settings.mute.chats = true;
  settings.types.update = false;
  const start = inputs.get('Quiet from');
  start.value = '23:00';
  await start.change();
  await controls.get('Tasks')(false);
  assert.deepEqual(requests, [{ start: '23:00' }, { types: { task: false } }]);
  assert.deepEqual(settings, { start: '23:00', types: { task: false, update: false }, mute: { chats: true } });
});
