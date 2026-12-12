// Smoke test for Simple Todo. Usage: node smoke/smoke.mjs [outDir]
// BASE_URL points at a deployed copy; without it the repo root is served locally.
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = 'todos.v1';
const DEVICE = {
  viewport: { width: 402, height: 874 },
  deviceScaleFactor: 3,
  hasTouch: true,
  isMobile: true,
};
const MIME = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  webmanifest: 'application/manifest+json',
};

// Only plain files directly in the repo root are served. No separators, no
// escapes and no leading dot, so a request cannot leave the root.
function staticName(url) {
  const path = url.split('?')[0];
  if (path === '/') return 'index.html';
  const match = /^\/([A-Za-z0-9_-][A-Za-z0-9_.-]*)$/.exec(path);
  return match && Object.hasOwn(MIME, match[1].split('.').pop()) ? match[1] : null;
}

async function serve() {
  const server = createServer(async (req, res) => {
    const name = staticName(req.url);
    try {
      if (!name) throw new Error('not served');
      const body = await readFile(join(ROOT, name));
      res.writeHead(200, { 'content-type': MIME[name.split('.').pop()] });
      res.end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

const outDir = process.argv[2] ? resolve(process.argv[2]) : null;
const local = process.env.BASE_URL ? null : await serve();
const base = local ? local.url : process.env.BASE_URL.replace(/\/?$/, '/');
const browser = await chromium.launch();

const pageErrors = [];
let appLoaded = false;
let passed = 0;
let failed = 0;

const reason = (error) => String(error?.message ?? error).split('\n')[0];

async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}: ${reason(error)}`);
  }
}

// Polls until fn() is truthy.
async function until(fn, message, timeout = 2000) {
  const end = Date.now() + timeout;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > end) throw new Error(message);
    await new Promise((done) => setTimeout(done, 50));
  }
}

async function openPage(options = {}) {
  const context = await browser.newContext({ ...DEVICE, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(3000);
  page.setDefaultNavigationTimeout(15000);
  page.on('pageerror', (error) => pageErrors.push(reason(error)));
  return { context, page };
}

async function load(page) {
  const response = await page.goto(base);
  if (!response?.ok()) throw new Error(`GET ${base} returned ${response?.status()}`);
  appLoaded = true;
}

const items = (...specs) =>
  specs.map(([text, done = false], i) => ({ id: `seed-${i}`, text, done, ts: 1000 + i }));

async function seed(page, list) {
  await load(page);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify(list)]);
  await load(page);
}

const stored = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '[]'), KEY);
const texts = async (page) => (await page.locator('li.todo .text').allTextContents()).map((t) => t.trim());
const row = (page, text) => page.locator('li.todo').filter({ hasText: text });
const hasClass = (locator, name) => locator.evaluate((el, n) => el.classList.contains(n), name);
const rowCount = (page, n) =>
  until(async () => (await page.locator('li.todo').count()) === n, `expected ${n} rows`);

async function add(page, text) {
  await page.locator('input#new').fill(text);
  await page.locator('input#new').press('Enter');
}

async function replaceText(page, text, value) {
  const field = row(page, text).locator('.text');
  await field.click();
  await page.keyboard.press('ControlOrMeta+A');
  if (value) await page.keyboard.type(value);
  else await page.keyboard.press('Backspace');
  return field;
}

async function center(locator) {
  await locator.waitFor();
  const box = await locator.boundingBox();
  if (!box) throw new Error('element is not visible');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function runChecks() {
  const { context, page } = await openPage();

  await check('title', async () => {
    await load(page);
    const title = (await page.locator('h1').textContent())?.trim();
    if (title !== 'Todo') throw new Error(`h1 is "${title}"`);
  });

  await check('input-font', async () => {
    await load(page);
    const size = await page.locator('input#new').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    if (!(size >= 16)) throw new Error(`font-size is ${size}px`);
  });

  await check('tap-targets', async () => {
    await seed(page, items(['Milk']));
    for (const selector of ['#add', 'li.todo .check']) {
      const box = await page.locator(selector).first().boundingBox();
      if (!box) throw new Error(`${selector} is not visible`);
      if (box.width < 44 || box.height < 44) {
        throw new Error(`${selector} is ${box.width}x${box.height}`);
      }
    }
  });

  await check('add-enter', async () => {
    await seed(page, []);
    await add(page, 'Milk');
    await rowCount(page, 1);
    const value = await page.locator('input#new').inputValue();
    if (value !== '') throw new Error(`input still holds "${value}"`);
  });

  await check('add-button', async () => {
    await page.locator('input#new').fill('Eggs');
    await page.locator('button#add').click();
    await rowCount(page, 2);
  });

  await check('add-blank', async () => {
    await rowCount(page, 2);
    await add(page, '   ');
    await page.waitForTimeout(200);
    await rowCount(page, 2);
  });

  await check('persist', async () => {
    await load(page);
    await rowCount(page, 2);
    const shown = await texts(page);
    if (!shown.includes('Milk') || !shown.includes('Eggs')) throw new Error(`rows are ${shown}`);
    const list = await stored(page);
    const valid = (t) =>
      typeof t.id === 'string' && typeof t.text === 'string' &&
      typeof t.done === 'boolean' && typeof t.ts === 'number';
    if (list.length !== 2 || !list.every(valid)) throw new Error(`${KEY} is ${JSON.stringify(list)}`);
  });

  await check('toggle-sort', async () => {
    await seed(page, items(['Milk'], ['Eggs']));
    const milk = row(page, 'Milk');
    await milk.locator('.check').click();
    await until(() => hasClass(milk, 'done'), 'row has no class done');
    const checked = await milk.locator('.check').getAttribute('aria-checked');
    if (checked !== 'true') throw new Error(`aria-checked is ${checked}`);
    const last = (await page.locator('#list li').last().textContent()) ?? '';
    if (!last.includes('Milk')) throw new Error('done row is not last');
    await load(page);
    const saved = (await stored(page)).find((t) => t.text === 'Milk');
    if (saved?.done !== true) throw new Error('done was not saved');
  });

  await check('untoggle', async () => {
    await seed(page, items(['Milk', true], ['Eggs']));
    const milk = row(page, 'Milk');
    if (!(await hasClass(milk, 'done'))) throw new Error('seeded done row has no class done');
    await milk.locator('.check').click();
    await until(async () => !(await hasClass(milk, 'done')), 'row still has class done');
    const checked = await milk.locator('.check').getAttribute('aria-checked');
    if (checked !== 'false') throw new Error(`aria-checked is ${checked}`);
  });

  await check('edit', async () => {
    await seed(page, items(['Milk'], ['Eggs']));
    await replaceText(page, 'Eggs', 'Bread');
    await page.keyboard.press('Enter');
    await load(page);
    await rowCount(page, 2);
    const shown = await texts(page);
    if (!shown.includes('Bread') || shown.includes('Eggs')) throw new Error(`rows are ${shown}`);
  });

  await check('edit-empty-deletes', async () => {
    await seed(page, items(['Milk'], ['Eggs']));
    // Hold the row by id: once emptied it no longer matches by text.
    const field = page.locator('li.todo[data-id="seed-1"] .text');
    await replaceText(page, 'Eggs', '');
    await field.evaluate((el) => el.blur());
    await rowCount(page, 1);
    const list = await stored(page);
    if (list.length !== 1 || list[0].text !== 'Milk') throw new Error(`${KEY} is ${JSON.stringify(list)}`);
  });

  await check('long-press-delete', async () => {
    await seed(page, items(['Milk'], ['Eggs']));
    const eggs = row(page, 'Eggs');
    const at = await center(eggs.locator('.text'));
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    await until(() => hasClass(eggs, 'reveal'), 'row has no class reveal');
    await eggs.locator('.delete').click();
    await rowCount(page, 1);
    const list = await stored(page);
    if (list.length !== 1 || list[0].text !== 'Milk') throw new Error(`${KEY} is ${JSON.stringify(list)}`);
  });

  // A real touch drag, not a mouse drag: only touch shows whether the browser
  // cancels the pointer to scroll, which is what an iPhone would do.
  await check('swipe-delete', async () => {
    await seed(page, items(['Milk'], ['Eggs']));
    const eggs = row(page, 'Eggs');
    const { x, y } = await center(eggs);
    const cdp = await context.newCDPSession(page);
    const touch = (type, dx) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: dx === undefined ? [] : [{ x: x + 50 + dx, y }],
      });
    await touch('touchStart', 0);
    for (let dx = -10; dx >= -100; dx -= 10) {
      await touch('touchMove', dx);
      await page.waitForTimeout(16);
    }
    await touch('touchEnd');
    await cdp.detach();
    await until(() => hasClass(eggs, 'reveal'), 'row has no class reveal');
  });

  await check('confetti-calls', () =>
    withStub({}, async (stubbed) => {
      const button = row(stubbed, 'Milk').locator('.check');
      await button.click();
      await until(async () => (await calls(stubbed)).length === 1, 'confetti was not called once');
      const [first] = await calls(stubbed);
      const { x, y } = first?.origin ?? {};
      const inRange = (n) => typeof n === 'number' && n >= 0 && n <= 1;
      if (!inRange(x) || !inRange(y)) throw new Error(`origin is ${JSON.stringify(first?.origin)}`);
      await button.click();
      await until(async () => (await button.getAttribute('aria-checked')) === 'false', 'row did not uncheck');
      await stubbed.waitForTimeout(200);
      const count = (await calls(stubbed)).length;
      if (count !== 1) throw new Error(`${count} calls after uncheck`);
    }));

  await check('reduced-motion', () =>
    withStub({ reducedMotion: 'reduce' }, async (stubbed) => {
      const button = row(stubbed, 'Milk').locator('.check');
      await button.click();
      await until(async () => (await button.getAttribute('aria-checked')) === 'true', 'row did not check');
      await stubbed.waitForTimeout(200);
      const count = (await calls(stubbed)).length;
      if (count) throw new Error(`${count} confetti calls`);
    }));

  await check('dark-bg', async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await load(page);
    const color = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    if (color !== 'rgb(0, 0, 0)') throw new Error(`body background is ${color}`);
  });

  await context.close();
}

const calls = (page) => page.evaluate(() => window.__c ?? []);

// Runs fn on a page whose confetti CDN script is replaced by a recorder.
async function withStub(options, fn) {
  const { context, page } = await openPage(options);
  try {
    await context.route(/canvas-confetti/, (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: 'window.confetti=(o)=>(window.__c=(window.__c||[])).push(o);window.__stub=true;',
      }));
    await seed(page, items(['Milk']));
    if (!(await page.evaluate(() => window.__stub === true))) {
      throw new Error('page did not load the confetti script');
    }
    await fn(page);
  } finally {
    await context.close();
  }
}

async function screenshots() {
  await mkdir(outDir, { recursive: true });
  const { context, page } = await openPage({ colorScheme: 'light', reducedMotion: 'no-preference' });
  try {
    const view = items(['Buy milk'], ['Call the plumber'], ['Water the plants', true]);
    await seed(page, view);
    await rowCount(page, 3);
    await page.screenshot({ path: join(outDir, 'light.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await load(page);
    await rowCount(page, 3);
    await page.screenshot({ path: join(outDir, 'dark.png') });
    await page.emulateMedia({ colorScheme: 'light' });
    // The burst flies upward and is off screen within 300 ms when it starts at
    // the top rows, so check a row about halfway down a longer list.
    const longList = items(
      ['Buy milk'], ['Call the plumber'], ['Book the dentist'], ['Post the parcel'],
      ['Charge the bike'], ['Return library books'], ['Pay the gardener'], ['Pack gym bag'],
      ['Water the plants', true],
    );
    await seed(page, longList);
    await rowCount(page, longList.length);
    await page.waitForFunction(() => typeof window.confetti === 'function', null, { timeout: 10000 });
    await row(page, 'Pack gym bag').locator('.check').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(outDir, 'confetti.png') });
  } finally {
    await context.close();
  }
}

try {
  await runChecks();
  let shotError = null;
  if (outDir) {
    try {
      await screenshots();
    } catch (error) {
      shotError = reason(error);
    }
  }
  // Last, so it covers the whole run including the screenshots.
  await check('no-console-errors', async () => {
    if (!appLoaded) throw new Error('the app never loaded');
    if (pageErrors.length) throw new Error(pageErrors.join(' | '));
  });
  if (shotError) console.log(`FAIL screenshots: ${shotError}`);
  if (failed || shotError) {
    console.log(`${failed} FAILED, ${passed} passed`);
    process.exitCode = 1;
  } else {
    console.log(`ALL PASS (${passed})`);
  }
} finally {
  await browser.close();
  local?.server.close();
}
