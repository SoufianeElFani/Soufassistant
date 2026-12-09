/*
 * Hub › Modèle in a real browser (1.11.0): pick a provider from the presets,
 * save it, and the model picker follows; back to Claude restores the list.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { startServer } from '../helpers/server-harness.mjs';

const executablePath = [process.env.CHROME_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable']
  .filter(Boolean).find((p) => existsSync(p));
const SHOTS = process.env.SHOTS_DIR || '';

describe('Hub › Modèle', { skip: executablePath ? false : 'no Chrome found (set CHROME_PATH)' }, () => {
  let h, browser, page, errors;
  const tab = async () => {
    await page.evaluate(() => [...document.querySelectorAll('.hub-tabs button')].find((b) => b.textContent === 'Modèle').click());
    await page.waitForFunction(() => document.querySelector('.hub-body')?.textContent.includes('Fournisseur du modèle'));
  };

  before(async () => {
    h = await startServer({ env: { GATEWAY_SETUP: '/nonexistent-setup.sh' } });
    browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 1100 });
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem('expertMode', 'on'); localStorage.setItem('model', 'claude-opus-5-5'); } catch { /* sandboxed */ } });
    errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(h.baseUrl, { waitUntil: 'networkidle0' });
    await page.click('#hub-btn');
    await tab();
  });
  after(async () => { if (browser) await browser.close(); if (h) await h.stop(); });

  test('starts on Claude, with the provider fields hidden', async () => {
    const txt = await page.$eval('.hub-body', (b) => b.textContent);
    assert.match(txt, /Actif : Claude/);
    assert.equal(await page.$eval('.hub-model-fields', (f) => f.classList.contains('hidden')), true);
  });

  test('choosing OpenRouter fills the address and models; saving switches the picker', async () => {
    await page.select('.hub-body select.hub-select', 'openrouter');
    const [base, main] = await page.$$eval('.hub-model-fields input', (i) => [i[0].value, i[2].value]);
    assert.equal(base, 'https://openrouter.ai/api');
    assert.equal(main, 'google/gemini-2.5-pro');
    await page.type('.hub-model-fields input.pass-field', 'sk-or-test-9876');
    if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/hub-modele-form.png` }); }
    await page.evaluate(() => [...document.querySelectorAll('.hub-body button')].find((b) => b.textContent === 'Enregistrer').click());
    await page.waitForFunction(() => document.querySelector('.hub-body')?.textContent.includes('Actif : google/gemini-2.5-pro'));
    await page.waitForFunction(() => document.getElementById('model-select').value === 'google/gemini-2.5-pro');
    const opts = await page.$$eval('#model-select option', (o) => o.map((x) => x.value));
    assert.deepEqual(opts, ['google/gemini-2.5-pro', 'google/gemini-2.5-flash']);
    const txt = await page.$eval('.hub-body', (b) => b.textContent);
    assert.ok(!txt.includes('sk-or-test-9876'), 'the key is never shown back');
    assert.match(await page.$eval('.hub-model-fields input.pass-field', (i) => i.placeholder), /…9876/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/hub-modele-actif.png` });
  });

  test('back to Claude restores the usual list and the remembered model', async () => {
    await page.select('.hub-body select.hub-select', 'claude');
    await page.evaluate(() => [...document.querySelectorAll('.hub-body button')].find((b) => b.textContent === 'Enregistrer').click());
    await page.waitForFunction(() => document.getElementById('model-select').value === 'claude-opus-5-5');
    assert.ok((await page.$$eval('#model-select option', (o) => o.map((x) => x.value))).includes('claude-sonnet-5-5'));
    assert.deepEqual(errors, []);
  });
});
