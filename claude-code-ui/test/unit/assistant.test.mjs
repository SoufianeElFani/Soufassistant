/*
 * The personal assistant (1.10): templates, profile and learned preferences
 * (assistant.js), delegated tasks (delegations.js), the offers memory and the
 * Dutch notebook (memoirs.js), Assist (assist.js), dossiers (auto-titles.js),
 * meeting briefs (meetings.js).
 */
import { register } from 'node:module';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

register(new URL('../helpers/sdk-hooks.mjs', import.meta.url));
const data = mkdtempSync(path.join(os.tmpdir(), 'assistant-test-'));
process.env.DATA_DIR = data;
process.env.HOME = data;
process.env.WORKSPACE_DIR = path.join(data, 'workspace');

const assistant = await import('../../server/lib/assistant.js');
const { parseReview, delegatedCanUseTool } = await import('../../server/lib/delegations.js');
const memoirs = await import('../../server/lib/memoirs.js');
const { packageYaml, plausible, checkToken } = await import('../../server/lib/assist.js');
const { parseNaming } = await import('../../server/lib/auto-titles.js');
const { related } = await import('../../server/lib/meetings.js');
const vault = await import('../../server/lib/vault.js');

describe('templates', () => {
  test('seeded with the everyday jobs, each with a unique slug', () => {
    const slugs = assistant.recipes().map((r) => r.slug);
    for (const s of ['mom', 'relance', 'challenge', 'gonogo', 'gaz']) assert.ok(slugs.includes(s), s);
    assert.equal(new Set(slugs).size, slugs.length);
  });
  test('a new one gets a free slug; edit and delete', () => {
    assistant.saveRecipe({ name: 'Compte rendu', text: 'MoM de …' });
    const r = assistant.recipes().find((x) => x.name === 'Compte rendu');
    assert.equal(r.slug, 'compte-rendu');
    assistant.saveRecipe({ name: 'MoM', text: 'autre' });
    assert.ok(assistant.recipes().some((x) => x.slug === 'mom-2'));
    assistant.saveRecipe({ id: r.id, name: 'Compte rendu client', text: 'x' });
    assert.equal(assistant.recipes().find((x) => x.id === r.id).name, 'Compte rendu client');
    assistant.deleteRecipe(r.id);
    assert.ok(!assistant.recipes().some((x) => x.id === r.id));
    assert.throws(() => assistant.saveRecipe({ name: '', text: '' }), /requis/);
  });
});

describe('profile and feedback', () => {
  test('the profile goes in the prompt, masked for a confidential run', () => {
    vault.addEntity({ real: 'Thomas Verbeke', kind: 'personne' });
    assistant.saveProfile({ team: 'Thomas Verbeke, ingénieur SCADA', role: 'Manager Digital Solutions' });
    const open = assistant.profilePrompt();
    assert.match(open, /Thomas Verbeke/);
    const conf = assistant.profilePrompt({ confidential: true });
    assert.ok(!conf.includes('Thomas Verbeke'));
    assert.match(conf, /Manager Digital Solutions/);
  });
  test('the same reason three times becomes a learned preference', () => {
    const list = [1, 2, 3].map(() => ({ value: 'down', reason: 'long' })).concat([{ value: 'down', reason: 'tone' }, { value: 'up', reason: 'good' }]);
    assert.deepEqual(assistant.learned(list), [{ reason: 'long', wish: 'plus court', count: 3 }]);
    for (let i = 0; i < 3; i++) assistant.addFeedback({ value: 'down', reason: 'vague' });
    assert.match(assistant.profilePrompt(), /plus concret/);
    assert.throws(() => assistant.addFeedback({ value: 'meh' }), /up \| down/);
  });
});

describe('delegated tasks', () => {
  test('the "À valider" block is read into its parts', () => {
    const r = parseReview(`J'ai tout fait.\n\n## À valider\n**Résumé** — Offre en 4 lots, 412 h.\n**Livrables**\n- Confidentiel/Client-B/2026-12-06_Offre.docx\n- \`Confidentiel/Client-B/deck.pptx\`\n**Hypothèses prises**\n- Taux 98 €/h\n**Points à trancher**\n- Périmètre du lot 3\n- …`);
    assert.equal(r.found, true);
    assert.equal(r.summary, 'Offre en 4 lots, 412 h.');
    assert.deepEqual(r.deliverables, ['Confidentiel/Client-B/2026-12-06_Offre.docx', 'Confidentiel/Client-B/deck.pptx']);
    assert.deepEqual(r.assumptions, ['Taux 98 €/h']);
    assert.deepEqual(r.decisions, ['Périmètre du lot 3']);
  });
  test('without the block, the end of the reply is the summary', () => {
    const r = parseReview('Ligne 1\nLigne 2\nC\'est terminé.');
    assert.equal(r.found, false);
    assert.match(r.summary, /C'est terminé\./);
  });
  test('reads and workspace writes go ahead; actions and questions are refused with a note', async () => {
    const can = delegatedCanUseTool('/ws');
    assert.equal((await can('Read', { file_path: '/config/x' })).behavior, 'allow');
    assert.equal((await can('Write', { file_path: '/ws/a.docx' })).behavior, 'allow');
    const act = await can('Bash', { command: 'ha-tools call light turn_on' });
    assert.equal(act.behavior, 'deny');
    assert.match(act.message, /Points à trancher/);
    assert.match((await can('AskUserQuestion', {})).message, /Hypothèses prises/);
  });
});

describe('offers memory and Dutch notebook', () => {
  test('an offer is stored once, updated by name, and found with its lots\' history', () => {
    memoirs.saveOffer({ name: 'EMS Client-B', client: 'Client-B', domain: 'EMS bâtiment', lots: [{ name: 'Audit et cadrage', hours: 190, rate: 100 }, { name: 'Déploiement', hours: 300 }], status: 'en cours' });
    memoirs.saveOffer({ name: 'EMS Client-C', client: 'Client-C', domain: 'EMS', lots: [{ name: 'Audit et cadrage', hours: 110 }], status: 'gagnée' });
    memoirs.saveOffer({ name: 'EMS Client-B', status: 'perdue', feedback: 'trop cher' });
    assert.equal(memoirs.offers().length, 2);
    const b = memoirs.offers().find((o) => o.name === 'EMS Client-B');
    assert.equal(b.status, 'perdue');
    assert.equal(b.lots.length, 2, 'an update without lots keeps them');
    assert.equal(b.lots[0].amount, 19000);
    const r = memoirs.searchOffers('audit EMS');
    assert.equal(r.offers.length, 2);
    const audit = r.stats.find((x) => x.lot.startsWith('audit'));
    assert.deepEqual([audit.avg, audit.min, audit.max, audit.n], [150, 110, 190, 2]);
    assert.equal(r.winRate, 50);
  });
  test('Dutch entries are added once', () => {
    assert.equal(memoirs.addDutch([{ wrong: 'ik heb gegaan', right: 'ik ben gegaan', why: 'gaan prend zijn' }]), 1);
    assert.equal(memoirs.addDutch([{ right: 'Ik ben gegaan' }]), 0);
    assert.equal(memoirs.dutch().length, 1);
  });
});

describe('Assist', () => {
  test('the package calls the app with the token and answers out loud', () => {
    const y = packageYaml({ target: 'http://abc-soufassistant:7681', token: 'tok123' });
    assert.match(y, /url: http:\/\/abc-soufassistant:7681\/assist/);
    assert.match(y, /X-Soufassistant-Token: tok123/);
    assert.match(y, /trigger: conversation/);
    assert.match(y, /"Soufassistant \{demande\}"/);
    assert.match(y, /set_conversation_response/);
  });
  test('the token is checked, a gas reading must be plausible', () => {
    assert.equal(checkToken('nope'), false);
    assert.equal(plausible(1678.2, 1690.5), true);
    assert.equal(plausible(1678.2, 16905), false);
    assert.equal(plausible(1678.2, 1600), false);
    assert.equal(plausible(NaN, 12), true);
  });
});

describe('dossiers and meeting briefs', () => {
  test('a conversation is filed under a known client, a pseudonym, or a category', () => {
    assert.deepEqual(parseNaming('{"title": "Offre EMS", "dossier": "client-b"}', ['Client-B']), { title: 'Offre EMS', folder: 'Client-B' });
    assert.deepEqual(parseNaming('{"title": "Batterie", "dossier": "maison"}'), { title: 'Batterie', folder: 'Maison' });
    assert.equal(parseNaming('{"title": "x y", "dossier": "Projet-08"}').folder, 'Projet-08');
    assert.equal(parseNaming('{"title": "x y", "dossier": "Acme corp"}').folder, 'Travail');
    assert.deepEqual(parseNaming('Titre : Module brainstorm'), { title: 'Module brainstorm', folder: null });
  });
  test('a meeting finds the follow-ups and fiches it concerns', () => {
    const r = related({ title: 'Point Client-WO', attendees: ['Tom'] },
      [{ status: 'open', who: 'Tom', client: '' }, { status: 'open', who: 'X', client: 'Client-WO' }, { status: 'open', who: 'Y', client: 'Client-Z' }, { status: 'done', who: 'Tom' }],
      [{ name: 'Client-WO' }, { name: 'Client-Z' }]);
    assert.equal(r.followups.length, 2);
    assert.deepEqual(r.fiches.map((f) => f.name), ['Client-WO']);
  });
});
