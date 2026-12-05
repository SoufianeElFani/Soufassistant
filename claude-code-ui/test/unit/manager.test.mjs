/*
 * The manager's toolkit (1.9.1): follow-ups (followups.js), client fiches
 * (client-files.js), the tools Claude calls (manager.js) and short
 * conversation titles (auto-titles.js cleanTitle).
 */
import { register } from 'node:module';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

register(new URL('../helpers/sdk-hooks.mjs', import.meta.url));
// DATA_DIR and the workspace are read when config.js first loads.
const data = mkdtempSync(path.join(os.tmpdir(), 'manager-test-'));
process.env.DATA_DIR = data;
process.env.HOME = data;
process.env.WORKSPACE_DIR = path.join(data, 'workspace');

const followups = await import('../../server/lib/followups.js');
const fiches = await import('../../server/lib/client-files.js');
const { managerTools, managerPrompt, MANAGER_TOOLS } = await import('../../server/lib/manager.js');
const { cleanTitle } = await import('../../server/lib/auto-titles.js');
const vault = await import('../../server/lib/vault.js');
const { workspaceRoot } = await import('../../server/lib/workspace.js');

const call = async (tools, name, args) => {
  const r = await tools.find((t) => t.name === name).handler(args);
  return { error: !!r.isError, text: r.content.map((c) => c.text).join('\n') };
};

describe('follow-ups', () => {
  test('a follow-up is added, kept on disk, and the same open one is not added twice', () => {
    const { item } = followups.add({ kind: 'waiting', title: 'Devis révisé', who: 'Tom', due: '2026-12-10' });
    assert.equal(item.status, 'open');
    assert.match(item.id, /^[0-9a-f]{8}$/);
    const again = followups.add({ kind: 'waiting', title: 'devis révisé' });
    assert.equal(again.duplicate, true);
    assert.equal(followups.list().filter((x) => x.title === 'Devis révisé').length, 1);
    const saved = JSON.parse(readFileSync(path.join(data, 'followups.json'), 'utf8'));
    assert.ok(saved.items.some((x) => x.id === item.id));
  });

  test('bad input is refused with a reason', () => {
    assert.throws(() => followups.add({ kind: 'todo', title: '  ' }), /intitulé/);
    assert.throws(() => followups.add({ kind: 'nope', title: 'x y z' }), /Type inconnu/);
    assert.throws(() => followups.add({ kind: 'todo', title: 'x y z', due: 'pas une date' }), /illisible/);
  });

  test('buckets: overdue, today, this week, later, undated', () => {
    const today = '2026-12-05';
    assert.equal(followups.bucket({ due: '2026-12-01' }, today), 'overdue');
    assert.equal(followups.bucket({ due: today }, today), 'today');
    assert.equal(followups.bucket({ due: '2026-12-11' }, today), 'week');
    assert.equal(followups.bucket({ due: '2026-12-20' }, today), 'later');
    assert.equal(followups.bucket({ due: null }, today), 'undated');
  });

  test('closing one stamps when, reopening clears it', () => {
    const { item } = followups.add({ kind: 'todo', title: 'Envoyer le catalogue' });
    assert.ok(followups.update(item.id, { status: 'done' }).doneAt);
    assert.equal(followups.update(item.id, { status: 'open' }).doneAt, null);
    assert.throws(() => followups.update('nope', { status: 'done' }), /introuvable/);
  });

  test('the daily reminder fires once a day, after 8:30, only when something is due', async () => {
    followups.state.items = [{ id: 'x1', kind: 'todo', title: 'En retard', status: 'open', due: '2026-12-01' }];
    followups.state.lastReminder = '';
    assert.equal(await followups.remind(new Date(2026, 11, 5, 7, 0)), false, 'too early');
    assert.equal(followups.state.lastReminder, '');
    await followups.remind(new Date(2026, 11, 5, 9, 0));   // no notify service here: false, but the day is done
    assert.equal(followups.state.lastReminder, '2026-12-05');
    assert.equal(await followups.remind(new Date(2026, 11, 5, 10, 0)), false, 'once a day');
  });

  test('a known real name is stored as its pseudonym', () => {
    vault.addEntity({ real: 'Gérard Dupont', kind: 'personne' });
    const alias = vault.listEntities().find((e) => e.real === 'Gérard Dupont').alias;
    const { item } = followups.add({ kind: 'waiting', title: 'Réponse de Gérard Dupont sur le contrat', who: 'Gérard Dupont' });
    assert.equal(item.who, alias);
    assert.ok(!item.title.includes('Gérard'));
  });
});

describe('fiches', () => {
  test('a note creates the fiche from the template and goes on top of the Journal', () => {
    const rel = fiches.note('Client-B', 'Premier contact', { today: '2026-12-01' });
    assert.equal(rel, path.join('Confidentiel', 'Fiches', 'Client-B.md'));
    fiches.note('Client-B', 'Offre envoyée', { today: '2026-12-05' });
    const md = fiches.read('Client-B');
    assert.match(md, /^# Client-B/);
    assert.ok(md.indexOf('2026-12-05 — Offre envoyée') < md.indexOf('2026-12-01 — Premier contact'));
    assert.deepEqual(fiches.list().map((f) => f.name), ['Client-B']);
  });

  test('a protected real name cannot become a file name, and a path cannot escape', () => {
    vault.addEntity({ real: 'Acme Industries', kind: 'client' });
    assert.throws(() => fiches.fileName('Acme Industries'), /pseudonyme/);
    assert.equal(fiches.fileName('../../etc/passwd'), 'etc passwd.md');
    assert.ok(!existsSync(path.join(workspaceRoot(), 'etc')));
  });
});

describe('the tools Claude calls', () => {
  test('every tool listed is defined, and runs without asking', () => {
    assert.deepEqual(managerTools().map((t) => t.name), MANAGER_TOOLS);
  });

  test('followup_add / list / update, with the conversation it came from', async () => {
    followups.state.items = [];
    const tools = managerTools({ key: () => '11111111-2222-3333-4444-555555555555', reveal: false });
    const added = await call(tools, 'followup_add', { kind: 'money', title: 'Facture projet Client-B', who: 'Personne-41', amount: 50000, due: '2026-11-30' });
    assert.match(added.text, /Suivi ajouté .*à encaisser de Personne-41/);
    const item = followups.list()[0];
    assert.equal(item.sessionId, '11111111-2222-3333-4444-555555555555');
    assert.equal(item.source, 'claude');
    const listed = await call(tools, 'followup_list', {});
    assert.match(listed.text, /EN RETARD/);
    const done = await call(tools, 'followup_update', { id: item.id, status: 'done' });
    assert.match(done.text, /clôturé/);
    const bad = await call(tools, 'followup_update', { id: 'zzzzzzzz', status: 'done' });
    assert.equal(bad.error, true);
  });

  test('fiches are written only from a confidential conversation', async () => {
    const open = await call(managerTools({ confidential: false }), 'client_file_note', { name: 'Client-C', text: 'Un fait' });
    assert.equal(open.error, true);
    assert.match(open.text, /confidentielle/);
    const shielded = await call(managerTools({ confidential: true }), 'client_file_note', { name: 'Client-C', text: 'Un fait' });
    assert.equal(shielded.error, false);
    const read = await call(managerTools(), 'client_file_read', { name: 'Client-C' });
    assert.match(read.text, /Un fait/);
  });

  test('the prompt lists the fiches and says when they are read-only', () => {
    const p = managerPrompt({ confidential: false, today: '2026-12-05' });
    assert.match(p, /Aujourd'hui : 2026-12-05/);
    assert.match(p, /Client-B/);
    assert.match(p, /lecture seule/);
    assert.match(managerPrompt({ confidential: true }), /client_file_note pour un fait daté/);
    assert.match(p, /✉ Mail à traiter/);
  });
});

describe('cleanTitle', () => {
  test('keeps a short title, strips quotes, labels and the final dot', () => {
    assert.equal(cleanTitle('« Module de brainstorm vocal ».'), 'Module de brainstorm vocal');
    assert.equal(cleanTitle('Titre : Offre Client-WO\n'), 'Offre Client-WO');
    assert.equal(cleanTitle('**Batterie domestique**'), 'Batterie domestique');
    assert.equal(cleanTitle(''), null);
    assert.equal(cleanTitle('x'.repeat(90)), null);
  });
});

