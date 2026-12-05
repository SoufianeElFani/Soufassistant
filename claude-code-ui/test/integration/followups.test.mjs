/*
 * Suivis over the wire (1.9.1): the greeting carries them, the panel adds,
 * closes and deletes them, the Monday briefing is a scheduled task switched on
 * and off from the panel, and a prompt runs with the manager's tools and
 * system-prompt section.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../helpers/server-harness.mjs';

const existing = { id: 'abc12345', kind: 'waiting', title: 'Devis révisé', who: 'Tom', due: '2026-12-01', status: 'open', createdAt: 1, updatedAt: 1 };

describe('Suivis', () => {
  test('greeting, add, close, delete, and the briefing switch', async () => {
    const h = await startServer({ data: { 'followups.json': { items: [existing] } } });
    try {
      const c = await h.connect();
      const greet = await c.waitFor('followups');
      assert.deepEqual(greet.items.map((x) => x.id), ['abc12345']);
      await c.waitFor('client_files');

      c.send({ type: 'followup_save', sessionId: 's1', item: { kind: 'money', title: 'Facture Client-B', amount: 50000 } });
      const added = await c.waitFor((m) => m.type === 'followups' && m.items.length === 2);
      const item = added.items.find((x) => x.title === 'Facture Client-B');
      assert.equal(item.source, 'user');
      assert.equal(item.sessionId, 's1');

      c.send({ type: 'followup_save', item: { id: 'abc12345', status: 'done' } });
      await c.waitFor((m) => m.type === 'followups' && m.items.find((x) => x.id === 'abc12345')?.status === 'done');

      c.send({ type: 'followup_save', item: { kind: 'todo', title: '' } });
      const err = await c.waitFor('followup_error');
      assert.match(err.message, /intitulé/);

      c.send({ type: 'followup_delete', id: item.id });
      await c.waitFor((m) => m.type === 'followups' && !m.items.some((x) => x.id === item.id));

      c.send({ type: 'briefing_set', enabled: true });
      const on = await c.waitFor((m) => m.type === 'scheduled_tasks' && m.tasks.some((t) => t.name === 'Briefing du lundi'));
      const b = on.tasks.find((t) => t.name === 'Briefing du lundi');
      assert.equal(b.cron, '0 8 * * 1');
      assert.match(b.prompt, /followup_list/);
      c.send({ type: 'briefing_set', enabled: false });
      await c.waitFor((m) => m.type === 'scheduled_tasks' && !m.tasks.some((t) => t.name === 'Briefing du lundi'));
    } finally { await h.stop(); }
  });

  test('a prompt runs with the manager section in its system prompt', async () => {
    const h = await startServer({ scenario: { runs: [{ steps: [{ text: 'ok' }] }] } });
    try {
      const c = await h.connect();
      await c.waitFor('history');
      c.send({ type: 'prompt', text: 'bonjour', permissionMode: 'default' });
      await c.waitFor('result');
      const q = h.records().find((r) => r.kind === 'query');
      assert.match(q.options.systemPromptText || '', /Travail de manager/);
      assert.match(q.options.systemPromptText || '', /✉ Mail à traiter/);
    } finally { await h.stop(); }
  });
});
