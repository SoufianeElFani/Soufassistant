/*
 * The manager's panel and readable steps (1.9.1), in a real browser: the
 * Suivis entry and its badge, ticking an item closed, the ✉ Mail dialog
 * building the message, and a failed step saying what failed and why.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { startServer } from '../helpers/server-harness.mjs';

const executablePath = [process.env.CHROME_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable']
  .filter(Boolean).find((p) => existsSync(p));

const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const items = [
  { id: 'late0001', kind: 'money', title: 'Invoice Client-B', who: 'Personne-41', amount: 50000, due: day(-3), status: 'open', createdAt: 1, updatedAt: 1 },
  { id: 'today001', kind: 'waiting', title: 'Revised quote', who: 'Tom', due: day(0), status: 'open', createdAt: 1, updatedAt: 1 },
  { id: 'later001', kind: 'todo', title: 'Send the catalogue', due: day(20), status: 'open', createdAt: 1, updatedAt: 1 },
];
const scenario = { runs: [
  { steps: [
    { tool: { name: 'Bash', input: { command: 'node --check x.js', description: 'Check the module syntax' }, id: 'b1',
      output: 'Exit code 1\nnode:internal/errors:496\n    ErrorCaptureStackTrace(err);\nError [ERR_MODULE_NOT_FOUND]: Cannot find package \'zod\' imported from x.js', isError: true } },
    { tool: { name: 'Read', input: { file_path: '/config/a.yaml' }, id: 'r1', output: 'a' } },
    { text: 'done' },
  ] },
  { steps: [{ text: 'triaged' }] },
] };

describe('manager panel and readable steps', { skip: executablePath ? false : 'no Chrome found (set CHROME_PATH)' }, () => {
  let h, browser, page, errors;

  before(async () => {
    h = await startServer({ scenario, data: { 'followups.json': { items } } });
    browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 860 });
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem('expertMode', 'on'); localStorage.setItem('permTrustMigrated', '1'); if (!localStorage.getItem('permMode')) localStorage.setItem('permMode', 'ask'); localStorage.setItem('confidential', JSON.stringify({ code: false, cowork: false, chat: false })); } catch { /* sandboxed */ } });
    errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(h.baseUrl, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.querySelector('#followups-btn .nav-badge')?.textContent === '2', { timeout: 5000 });
  });

  after(async () => {
    if (browser) await browser.close();
    if (h) await h.stop();
  });

  test('the Suivis entry counts what is overdue or due today, and the home screen lists them', async () => {
    const late = await page.$eval('#followups-btn .nav-badge', (b) => b.classList.contains('late'));
    assert.equal(late, true);
    const strip = await page.$eval('.home-today', (e) => e.textContent);
    assert.match(strip, /1 overdue/);
    assert.match(strip, /Invoice Client-B/);
  });

  test('the panel groups items by due date, and ticking one closes it', async () => {
    await page.click('#followups-btn');
    await page.waitForSelector('#work-panel:not(.hidden) .work-item');
    const groups = await page.$$eval('#work-panel .work-group', (g) => g.map((x) => x.textContent));
    assert.deepEqual(groups.slice(0, 3), ['Overdue · 1', 'Today · 1', 'Later · 1']);
    await page.click('#work-panel .work-item.b-today .work-tick');
    await page.waitForFunction(() => document.querySelector('#followups-btn .nav-badge')?.textContent === '1', { timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#work-panel.hidden');
  });

  test('a failed step says which step failed and why', async () => {
    await page.select('#perm-mode', 'bypass');
    await page.type('#prompt-input', 'check it');
    await page.click('#send-btn');
    await page.waitForSelector('.tool-call-why', { timeout: 8000 });
    const why = await page.$eval('.tool-call-why', (e) => e.textContent);
    assert.equal(why, 'Cannot find package \'zod\' imported from x.js');
    await page.waitForFunction(() => /Failed: Check the module syntax/.test(document.querySelector('.tool-group-summary')?.textContent || ''), { timeout: 5000 });
    const row = await page.$eval('.tool-call .tool-call-summary', (e) => [e.textContent, e.title]);
    assert.deepEqual(row, ['Check the module syntax', 'node --check x.js']);
  });

  test('✉ Mail builds the triage message and sends it like any prompt', async () => {
    await page.waitForFunction(() => !document.querySelector('.thinking'), { timeout: 8000 });
    await page.click('#mail-btn');
    await page.waitForSelector('#mail-overlay:not(.hidden)');
    await page.type('.mail-text', 'Hi, can you confirm Thursday? Tom');
    await page.click('#mail-overlay .btn-allow');
    await page.waitForFunction(() => [...document.querySelectorAll('.bubble-user')].some((b) => b.textContent.includes('✉ Mail à traiter')), { timeout: 5000 });
    const rec = await h.waitForRecord((r) => r.kind === 'query' && /✉ Mail à traiter — analyse et réponse/.test(r.prompt || ''));
    assert.match(rec.prompt, /"""\nHi, can you confirm Thursday\? Tom\n"""/);
    assert.deepEqual(errors, []);
  });
});
