// A working day in the real panel page: what to do next, one task in its place, a version handed in while the connection is gone, the
// links that open outside. The shell is mocked; the server behind it is the invented day of the demo (src/demo-day.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let playwright;
try { playwright = createRequire(new URL('../package.json', import.meta.url))('@playwright/test'); }
catch { playwright = createRequire(new URL('../../../tests/e2e/package.json', import.meta.url))('@playwright/test'); }
/** What the shell lets through for the day (day_door in core/src/navigation.rs, with the same list in its own test). */
const door = (path, acts) => (acts ? /^tasks\/(my-day\/act|[0-9a-f-]{36}\/(start|blocked|versions))$/ : /^(me\/day|tasks\/(my-day|[0-9a-f-]{36}(\/versions)?))$/).test(path);

test('an editor works from the panel: next task, its links, a version without internet, and back', async () => {
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://localhost').pathname, base = path.startsWith('/companion/') ? resolve(desktop, '../../packages/companion/src') : resolve(desktop, 'src');
      const file = resolve(base, path === '/' ? 'index.html' : '.' + path.replace(/^\/companion/, ''));
      assert.ok(file.startsWith(base + sep));
      res.setHeader('Content-Type', ({ '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html' })[extname(file)] ?? 'text/plain');
      res.end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  let browser, page;
  const errors = [];
  try {
    browser = await playwright.chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 380, height: 680 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(() => {
      const at = Date.parse('2026-10-08T12:20:00+05:30'), began = Date.now(), clock = () => at + Date.now() - began, no = (o) => JSON.stringify(o);
      window.__web = []; window.__took = []; window.__links = []; window.__cut = false;
      const offline = no({ offline: true, status: 0, message: 'You’re offline. Vitals OS will catch up when you’re back online.' });
      window.__TAURI__ = { event: { listen: async () => {}, emit: async () => {} }, core: { invoke: async (cmd, args) => {
        if (cmd === 'app_info') return { version: '1.3.0', platform: 'windows', shortcut: 'Ctrl+Alt+P', launch: {} };
        if (cmd === 'companion_session') return { signedIn: true, deviceId: 'invented', base: 'https://vitals.example.com/api/native/v0', personName: 'Asha Example' };
        if (cmd === 'companion_ping_state') return { panelVisible: true, snapshot: null, pingIssue: null };
        if (cmd === 'open_link') { window.__links.push(args.url); if (window.__refuse) throw no({ status: 0, message: 'This link does not lead to a public web page.' }); return null; }
        if (cmd === 'companion_web') {
          const { demoDay } = await import('/demo-day.js');
          window.__day ??= demoDay({ clock, net: () => !window.__cut });
          window.__web.push([args.path, args.body ?? null]);
          return window.__day(args.path, args.body).then((answer) => { if (args.body) window.__took.push(args.path); return answer; }, () => { throw offline; });
        }
        if (cmd === 'companion_request') {
          if (window.__cut) throw offline;
          if (args.path === 'companion') return (await import('/companion/demo.js')).demoPayload('in', clock());
          // An AI employee that the company has switched off: the conversation stays, the server refuses a new message in words.
          if (args.path === 'chats/77777777-7777-4777-8777-777777777777/messages' && args.body) { window.__sent = [...window.__sent ?? [], args.body]; throw no({ status: 409, message: 'Reel Helper is switched off. Ask Vitals instead.' }); }
          if (args.path === 'chats') return { channels: [{ id: '77777777-7777-4777-8777-777777777777', name: 'Reel Helper', unread: 0, lastAt: null }], people: [], viewer: 'invented' };
          return { channels: [], rows: [], people: [], messages: [], members: [] };
        }
        return null;
      } } };
    });
    page = await ctx.newPage(); page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const row = (name) => page.getByRole('button', { name }), rows = () => page.locator('.vd-row .vd-title').allTextContents();

    // Today: the pill names only the place, the last line is silent, three things and the rest behind one word.
    await row(/^Teaser for the rooftop garden/).waitFor();
    assert.equal((await page.locator('.pc-chip').textContent()).trim(), 'Office');
    assert.equal(await page.getByRole('button', { name: 'Try again', exact: true }).count(), 0); assert.equal(await page.getByText(/^No connection/).count(), 0);
    assert.deepEqual(await rows(), ['Teaser for the rooftop garden', 'Reel 4: the flat at night', 'Review with Mira']);
    await page.getByRole('button', { name: '3 more' }).click(); assert.equal((await rows()).length, 6);
    await page.getByRole('button', { name: 'Show less' }).click(); assert.equal((await rows()).length, 3);

    // One tap opens the task in its place, one brings the day back to where it stood.
    await row(/^Teaser for the rooftop garden/).click(); await page.getByRole('heading', { name: 'Teaser for the rooftop garden' }).waitFor();
    await page.getByRole('button', { name: 'Start', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Back to today' }).click();
    assert.match(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''), /^Teaser/, 'the keyboard is where it was');

    // The materials open outside; a link that leads nowhere public is refused in one sentence.
    await row(/^Reel 4/).click(); await page.getByRole('heading', { name: 'Mira wants changes' }).waitFor();
    await page.getByRole('button', { name: /^Footage/ }).click();
    assert.deepEqual(await page.evaluate(() => window.__links), ['https://drive.google.com/drive/folders/gulmohar-night']);
    await page.evaluate(() => { window.__refuse = true; }); await page.getByRole('button', { name: /^Script/ }).click();
    await page.getByText('This link does not lead to a public web page.').waitFor();

    // A version: a wrong link says what is wrong; without a connection it is kept, and goes out once when the connection is back.
    await page.getByRole('button', { name: 'Hand in V2', exact: true }).click();
    await page.getByLabel('Link to the cut').fill('reel 4 final'); await page.locator('.vt-go').click();
    await page.getByText('This is not a link yet. It starts with https://').waitFor();
    await page.evaluate(() => { window.__cut = true; dispatchEvent(new Event('offline')); });
    await page.getByLabel('Link to the cut').fill('https://drive.google.com/file/d/gulmohar-reel-4-v2/view'); await page.locator('.vt-go').click();
    await page.getByRole('heading', { name: 'V2 is on this computer' }).waitFor();
    await page.keyboard.press('Escape'); await page.getByText(/^No connection since 12:2\d pm$/).waitFor();
    const line = await page.evaluate(() => [...document.querySelectorAll('.connection-status > *')].map((el) => { const r = el.getBoundingClientRect(); return { text: el.textContent, middle: r.top + r.height / 2, left: r.left, right: r.right }; }));
    assert.equal(line.length, 2); assert.equal(line[1].text, 'Try again');
    assert.ok(Math.abs(line[0].middle - line[1].middle) <= 2 && line[0].right <= line[1].left && line[1].right <= 380, `one line: ${JSON.stringify(line)}`);
    await page.evaluate(() => { window.__cut = false; dispatchEvent(new Event('online')); });
    await page.waitForFunction(() => window.__took.some((path) => path.endsWith('/versions')) && !document.querySelector('.connection-status')?.childElementCount);
    await page.waitForFunction(() => ![...document.querySelectorAll('.vd-row .vd-title')].some((el) => el.textContent.startsWith('Reel 4')));
    // The try without a connection never arrived; every try carries the same key, so the server can never count two versions.
    assert.equal(await page.evaluate(() => window.__took.filter((path) => path.endsWith('/versions')).length), 1, 'handed in once');
    assert.equal(await page.evaluate(() => new Set(window.__web.filter(([path, body]) => body && path.endsWith('/versions')).map(([, body]) => body.requestId)).size), 1, 'one key for every try');

    // Someone who can no longer answer: the server's sentence stands under the field, and what was written stays in it.
    await page.locator('#pc-tab-chats').click(); await page.getByRole('button', { name: 'Reel Helper', exact: true }).click();
    await page.getByLabel('Quick reply').fill('Can you cut the third reel?'); await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByText('Reel Helper is switched off. Ask Vitals instead.').waitFor();
    assert.equal(await page.getByLabel('Quick reply').inputValue(), 'Can you cut the third reel?');
    assert.deepEqual(await page.evaluate(() => window.__sent.map((body) => body.body)), ['Can you cut the third reel?'], 'not sent again by itself');

    const calls = await page.evaluate(() => window.__web);
    assert.deepEqual(calls.filter(([path, body]) => !door(path, body !== null)), [], 'nothing is asked that the shell would refuse');
    assert.deepEqual(errors, []);
  } catch (error) {
    throw new Error(`${error.message}\nOn the page: ${await page?.locator('body').innerText().catch(() => '')}\nIts errors: ${errors.join('; ')}\nAsked: ${JSON.stringify(await page?.evaluate(() => window.__web).catch(() => null))}`, { cause: error });
  } finally { await browser?.close(); await new Promise((r) => server.close(r)); }
});
