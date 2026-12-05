/*
 * 1.9.0: the brainstorm call (server/lib/brainstorm.js) — the sparring-partner
 * prompt that carries the idea bank, and the wrap-up reply saved as a note
 * plus lines appended to the bank.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'fs';
import os from 'os';
import path from 'path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'brainstorm-test-'));
process.env.BRAINSTORM_DIR = dir;
const bs = await import('../../server/lib/brainstorm.js');

const REPLY = `# Brainstorm — Idée d'appli : rendez-vous vocaux

_2026-12-05_

## L'essentiel
Parler plutôt qu'écrire.

${bs.BANK_MARKER}
- **Agenda vocal** — dicter ses rendez-vous — à tester
- **Résumé du soir** — une synthèse quotidienne — à creuser
texte parasite`;

describe('brainstorm notes and the idea bank', () => {
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('slug and topic follow the file naming convention', () => {
    assert.equal(bs.topicOf(REPLY), "Idée d'appli : rendez-vous vocaux");
    assert.equal(bs.slug("Idée d'appli : rendez-vous vocaux"), 'Idee_dappli_rendez_vous_vocaux');
    assert.equal(bs.slug('***'), 'Session');
    assert.equal(bs.topicOf('no heading'), 'Session');
  });

  test('a wrap-up is saved as a dated note; its ideas go to the bank', () => {
    const now = new Date(2026, 11, 5, 10);
    const r = bs.saveBrainstorm(REPLY, { now });
    assert.equal(path.basename(r.file), '2026-12-05_Brainstorm_Idee_dappli_rendez_vous_vocaux.md');
    assert.equal(r.ideas, 2);
    const note = readFileSync(r.file, 'utf8');
    assert.match(note, /## L'essentiel/);
    assert.doesNotMatch(note, /banque|Agenda vocal/, 'the bank lines stay out of the note');
    const bank = readFileSync(path.join(dir, bs.BANK_FILE), 'utf8');
    assert.match(bank, /^# Banque d'idées/);
    assert.match(bank, /## 2026-12-05 — Idée d'appli : rendez-vous vocaux \(\[note\]\(2026-12-05_Brainstorm_Idee_dappli_rendez_vous_vocaux\.md\)\)/);
    assert.match(bank, /- \*\*Agenda vocal\*\*[\s\S]*- \*\*Résumé du soir\*\*/);
    assert.doesNotMatch(bank, /parasite/);

    const again = bs.saveBrainstorm(REPLY, { now });
    assert.match(path.basename(again.file), /_2\.md$/, 'never overwrites an earlier note');
    assert.equal(readFileSync(path.join(dir, bs.BANK_FILE), 'utf8').match(/^# Banque/gm).length, 1, 'header written once');
  });

  test('the bank is shown to the next brainstorm, most recent last', () => {
    const p = bs.brainstormPrompt(bs.bankExcerpt(dir));
    assert.match(p, /^## Brainstorm/);
    assert.match(p, /sparring partner/);
    assert.match(p, /idea bank[\s\S]*Agenda vocal/);
    assert.doesNotMatch(bs.brainstormPrompt(''), /idea bank \(/);
  });

  test('nothing to save: empty reply, or only bank lines', () => {
    assert.equal(bs.saveBrainstorm(''), null);
    assert.equal(bs.saveBrainstorm(`${bs.BANK_MARKER}\n- x`), null);
  });

  test('under the shield, notes go to Confidentiel/Brainstorms', () => {
    assert.match(bs.brainstormDir({ confidential: true }), /Confidentiel[\\/]Brainstorms$/);
    assert.match(bs.wrapupPrompt({ date: '2026-12-05', confidential: true }), /pseudonym/);
    assert.ok(!existsSync(path.join(dir, 'Confidentiel')));
  });
});
