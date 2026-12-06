/*
 * The assistant's interface (1.10) in a real browser: simple mode, the ✚ menu,
 * actions and feedback under a reply, cited sources, "/" templates, the
 * À valider panel.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { startServer } from '../helpers/server-harness.mjs';

const executablePath = [process.env.CHROME_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable']
  .filter(Boolean).find((p) => existsSync(p));

const scenario = { runs: [{ steps: [{ text: 'Here is the reply:\n\n```text\nHello Tom,\nThanks.\n```\n\nBased on [source : 03_Travail/offer.docx].' }] }] };
const delegations = { items: [{ id: 'd1', title: 'KUL offer', brief: 'x', status: 'review', plan: [], steps: 3, rounds: 1, createdAt: 1,
  review: { summary: 'Four lots, 412 h.', deliverables: ['Confidentiel/Client-B/offer.docx'], assumptions: ['98 €/h'], decisions: ['Lot 3 scope'] } }] };

describe('assistant interface', { skip: executablePath ? false : 'no Chrome found (set CHROME_PATH)' }, () => {
  let h, browser, page, errors;
  before(async () => {
    h = await startServer({ scenario, data: { 'delegations.json': delegations } });
    browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 860 });
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem('confidential', JSON.stringify({ code: false, cowork: false, chat: false })); } catch { /* sandboxed */ } });
    errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(h.baseUrl, { waitUntil: 'networkidle0' });
    await page.waitForSelector('#review-btn .nav-badge:not(.hidden)', { timeout: 5000 });
  });
  after(async () => { if (browser) await browser.close(); if (h) await h.stop(); });

  test('simple mode by default: no permission or mode picker, one ✚ with named actions', async () => {
    const shown = await page.evaluate(() => ({
      simple: document.body.classList.contains('simple-mode'),
      perm: getComputedStyle(document.getElementById('perm-mode')).display,
      attach: getComputedStyle(document.getElementById('attach-btn')).display,
      trust: document.getElementById('perm-mode').value,
    }));
    assert.deepEqual(shown, { simple: true, perm: 'none', attach: 'none', trust: 'trust' });
    await page.click('#toolbox-btn');
    const actions = await page.$$eval('.toolbox-action', (b) => b.map((x) => x.textContent));
    for (const a of ['Attach files', 'Handle a mail', 'Delegate a task', 'Record a meeting', 'Templates…']) assert.ok(actions.some((x) => x.includes(a)), a);
    await page.keyboard.press('Escape');
  });

  test('the home board lists what is waiting', async () => {
    const text = await page.$eval('.today-board', (e) => e.textContent);
    assert.match(text, /Review "KUL offer"/);
  });

  test('a reply gets its actions, its ready text and a cited source', async () => {
    await page.type('#prompt-input', 'draft it');
    await page.click('#send-btn');
    await page.waitForSelector('.bubble-assistant .reply-actions', { timeout: 8000 });
    const acts = await page.$$eval('.bubble-assistant .reply-act', (b) => b.map((x) => x.textContent));
    assert.ok(acts.includes('Copy the ready reply'));
    assert.ok(acts.includes('Check before sending'), 'an Office file is mentioned');
    const chip = await page.$eval('.source-chip', (a) => [a.textContent, a.title]);
    assert.deepEqual(chip, ['↗ offer.docx', '03_Travail/offer.docx']);
    await page.click('.reply-vote:last-child');
    await page.click('.reply-reason');
    await page.waitForSelector('.reply-thanks');
  });

  test('"/" offers the templates; picking one fills the box', async () => {
    await page.click('#prompt-input');
    await page.type('#prompt-input', '/rel');
    await page.waitForSelector('#cmd-menu .cmd-item');
    const first = await page.$eval('#cmd-menu .cmd-item', (e) => e.textContent);
    assert.match(first, /\/relance/);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.getElementById('prompt-input').value.startsWith('Rédige une relance'));
  });

  test('À valider shows the delegated result with its decisions', async () => {
    await page.evaluate(() => { document.getElementById('prompt-input').value = ''; });
    await page.click('#review-btn');
    await page.waitForSelector('#work-panel:not(.hidden) .deleg-card');
    const card = await page.$eval('.deleg-card', (e) => e.textContent);
    assert.match(card, /Four lots, 412 h\./);
    assert.match(card, /Lot 3 scope/);
    assert.deepEqual(errors, []);
  });
});
