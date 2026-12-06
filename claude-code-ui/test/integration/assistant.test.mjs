/*
 * The personal assistant over the wire (1.10): a delegated task runs on its own
 * and lands in "À valider"; templates, profile and feedback round-trip; the
 * trust mode lets a read go ahead and asks before an action.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../helpers/server-harness.mjs';

const review = '## À valider\n**Résumé** — Offre prête.\n**Livrables**\n- Confidentiel/Client-B/offre.docx\n**Hypothèses prises**\n- Taux 98 €/h\n**Points à trancher**\n- Lot 3';

describe('assistant', () => {
  test('a delegated task runs out of sight and comes back to review; approve and correct', async () => {
    const h = await startServer({ scenario: { runs: [{ steps: [{ text: `Travail fait.\n\n${review}` }] }, { steps: [{ text: `Corrigé.\n\n${review}` }] }] } });
    try {
      const c = await h.connect();
      await c.waitFor('delegations');
      c.send({ type: 'prompt', delegate: true, text: 'Prépare l\'offre Client-B', deadline: '2026-12-10' });
      const started = await c.waitFor('delegation_started');
      assert.equal(started.item.deadline, '2026-12-10');
      const done = await c.waitFor((m) => m.type === 'delegations' && m.items[0]?.status === 'review', { timeout: 10000 });
      const d = done.items[0];
      assert.equal(d.review.summary, 'Offre prête.');
      assert.deepEqual(d.review.decisions, ['Lot 3']);
      assert.ok(d.sessionId);
      const q = h.records().find((r) => r.kind === 'query');
      assert.match(q.options.systemPromptText, /Tâche déléguée/);

      c.send({ type: 'delegation_rework', id: d.id, comment: 'Ajoute un lot formation' });
      await c.waitFor((m) => m.type === 'delegations' && m.items[0]?.status === 'review' && m.items[0].rounds === 2, { timeout: 10000 });
      const second = h.records().filter((r) => r.kind === 'query')[1];
      assert.match(second.prompt, /Ajoute un lot formation/);
      assert.equal(second.options.resume, d.sessionId);

      c.send({ type: 'delegation_approve', id: d.id });
      await c.waitFor((m) => m.type === 'delegations' && m.items[0]?.status === 'approved');
    } finally { await h.stop(); }
  });

  test('templates, profile and feedback round-trip', async () => {
    const h = await startServer();
    try {
      const c = await h.connect();
      const r0 = await c.waitFor('recipes');
      assert.ok(r0.recipes.some((r) => r.slug === 'mom'));
      c.send({ type: 'recipe_save', recipe: { name: 'Relance client', text: 'Relance …', cat: 'après' } });
      await c.waitFor((m) => m.type === 'recipes' && m.recipes.some((r) => r.slug === 'relance-client'));
      c.send({ type: 'profile_save', profile: { role: 'Manager Digital Solutions' } });
      const p = await c.waitFor((m) => m.type === 'profile' && m.profile.role === 'Manager Digital Solutions');
      assert.ok(p.sections.length >= 6);
      for (let i = 0; i < 3; i++) c.send({ type: 'feedback', value: 'down', reason: 'long' });
      await c.waitFor((m) => m.type === 'profile' && m.learned.some((x) => x.reason === 'long'));
    } finally { await h.stop(); }
  });

  test('trust mode: a read goes ahead, an action on the house is asked', async () => {
    const h = await startServer({ scenario: { runs: [{ steps: [
      { tool: { name: 'Bash', input: { command: 'ha-tools state sensor.x' }, id: 'b1', output: 'on' } },
      { tool: { name: 'Bash', input: { command: 'ha-tools call light turn_on \'{}\'' }, id: 'b2', output: 'ok' } },
      { text: 'fini' },
    ] }] } });
    try {
      const c = await h.connect();
      await c.waitFor('history');
      c.send({ type: 'prompt', text: 'allume', permissionMode: 'trust' });
      const req = await c.waitFor('permission_request');
      assert.match(JSON.stringify(req.input), /ha-tools call/);
      const read = h.records().find((r) => r.kind === 'tool_decision' && r.id === 'b1');
      assert.equal(read.outcome.behavior, 'allow', 'the read was allowed without a prompt');
      c.send({ type: 'permission_response', id: req.id, decision: 'deny' });
      await c.waitFor('result');
    } finally { await h.stop(); }
  });
});
