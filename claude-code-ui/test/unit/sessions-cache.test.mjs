/*
 * Reading transcripts without reading them whole (server/lib/sessions.js):
 * titles from the head of the file, parsed transcripts topped up with only
 * what was appended — and neither fooled by a half-written or rewritten file.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const home = mkdtempSync(path.join(tmpdir(), 'sessions-cache-'));
process.env.HOME = home;
process.env.WORK_DIR = '/config';
const { parseSession, sessionTitle, listSessions, sessionFile, deleteSession } = await import('../../server/lib/sessions.js');
mkdirSync(path.dirname(sessionFile('x')), { recursive: true });

const user = (text) => JSON.stringify({ type: 'user', message: { content: text } }) + '\n';
const reply = (text) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } }) + '\n';
const texts = (id) => parseSession(id).map((i) => i.text);

test('appended lines are picked up, a half-written last line only once complete', () => {
  const f = sessionFile('a');
  writeFileSync(f, user('bonjour') + reply('salut'));
  assert.deepEqual(texts('a'), ['bonjour', 'salut']);
  const line = reply('suite');
  appendFileSync(f, line.slice(0, 10));
  assert.deepEqual(texts('a'), ['bonjour', 'salut']);
  appendFileSync(f, line.slice(10));
  assert.deepEqual(texts('a'), ['bonjour', 'salut', 'suite']);
});

test('a rewritten transcript is read again from the start', () => {
  const f = sessionFile('b');
  writeFileSync(f, user('un') + reply('deux') + reply('trois'));
  assert.deepEqual(texts('b'), ['un', 'deux', 'trois']);
  writeFileSync(f + '.tmp', user('autre') + reply('chose') + reply('encore') + reply('plus'));
  renameSync(f + '.tmp', f);
  assert.deepEqual(texts('b'), ['autre', 'chose', 'encore', 'plus']);
  writeFileSync(f, user('court'));
  assert.deepEqual(texts('b'), ['court']);
});

test('the returned items are a copy the caller may change', () => {
  writeFileSync(sessionFile('c'), user('x'));
  parseSession('c').push({ kind: 'text', text: 'intrus' });
  assert.deepEqual(texts('c'), ['x']);
});

test('a title is the first typed prompt, found even past lines longer than one read', () => {
  const big = JSON.stringify({ type: 'user', isMeta: true, message: { content: 'z'.repeat(600_000) } }) + '\n';
  writeFileSync(sessionFile('d'), big + user('  le   vrai  titre ') + reply('ok'));
  assert.equal(sessionTitle('d'), 'le vrai titre');
});

test('a conversation with no prompt yet gets its title once one is written', () => {
  const f = sessionFile('e');
  writeFileSync(f, JSON.stringify({ type: 'system' }) + '\n');
  assert.equal(sessionTitle('e'), null);
  assert.ok(!listSessions().some((s) => s.id === 'e'));
  appendFileSync(f, user('enfin'));
  assert.equal(sessionTitle('e'), 'enfin');
  assert.ok(listSessions().some((s) => s.id === 'e'));
});

test('a deleted conversation is forgotten', () => {
  writeFileSync(sessionFile('f'), user('éphémère'));
  assert.equal(sessionTitle('f'), 'éphémère');
  deleteSession('f');
  assert.equal(sessionTitle('f'), null);
  assert.deepEqual(parseSession('f'), []);
});
