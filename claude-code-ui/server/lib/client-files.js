/*
 * Fiches client / projet — one Markdown file per client or project, under
 * <workspace>/Confidentiel/Fiches/, so the Drive carries them and the user can
 * open and edit them like any document. Claude reads one before answering
 * about that client, and keeps it up to date (a dated line in the Journal, or
 * the whole file rewritten when it needs restructuring).
 *
 * Pseudonyms only: the folder is synced to a personal Drive. Writes are
 * therefore allowed from a confidential conversation only (where the text is
 * already pseudonymised), and every write still goes through the vault's mask
 * for the names it knows. A file name must itself be a pseudonym or a name the
 * vault does not protect.
 */
import path from 'path';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'fs';
import { writeFileAtomic } from './atomic.js';
import { workspaceRoot } from './workspace.js';
import { broadcast } from './broadcast.js';
import * as vault from './vault.js';

export const SUBDIR = path.join(vault.CONF_DIR, 'Fiches');
export const MAX_BYTES = 200 * 1024;

export const dir = (root = workspaceRoot()) => path.join(root, SUBDIR);

function protect(text) {
  try { return vault.mask(String(text), { learn: false }); } catch { return String(text); }
}

/** A fiche's file name: the client / project name, made safe. Throws on a real name the vault protects. */
export function fileName(name) {
  const n = String(name || '').replace(/\.md$/i, '').replace(/[\\/:*?"<>|]+|\.{2,}/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').trim().slice(0, 80);
  if (!n) throw new Error('Nom de fiche manquant.');
  if (protect(n) !== n) throw new Error(`« ${n} » est un nom protégé par le coffre : utilise son pseudonyme.`);
  return `${n}.md`;
}

export function list(root = workspaceRoot()) {
  const d = dir(root);
  if (!existsSync(d)) return [];
  const out = [];
  for (const f of readdirSync(d)) {
    if (!f.endsWith('.md') || f.startsWith('.')) continue;
    try {
      const st = statSync(path.join(d, f));
      out.push({ name: f.slice(0, -3), path: path.join(SUBDIR, f), updatedAt: st.mtimeMs, size: st.size });
    } catch { /* gone meanwhile */ }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function read(name, root = workspaceRoot()) {
  const abs = path.join(dir(root), fileName(name));
  return existsSync(abs) ? readFileSync(abs, 'utf8') : null;
}

export function template(name, today) {
  return `# ${name}\n\n> Fiche tenue par Soufassistant, en pseudonymes. Tu peux la modifier à la main.\n\n` +
    '## En bref\n\n## Contacts\n\n## Offres et projets en cours\n\n## Points d\'attention\n\n## Prochaines étapes\n\n' +
    `## Journal\n- ${today} — Fiche créée.\n`;
}

function write(name, content, root) {
  const d = dir(root);
  mkdirSync(d, { recursive: true });
  const text = protect(content);
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('Fiche trop longue (200 Ko max) : résume le journal.');
  writeFileAtomic(path.join(d, fileName(name)), text.endsWith('\n') ? text : `${text}\n`);
  broadcast({ type: 'client_files', files: list(root) });
}

/** Replace the whole fiche (creating it if needed). */
export function replace(name, content, root = workspaceRoot()) {
  if (!String(content || '').trim()) throw new Error('Contenu vide.');
  write(name, content, root);
  return path.join(SUBDIR, fileName(name));
}

/** Add one dated line under "## Journal" (the fiche is created from the template if missing). */
export function note(name, text, { today, root = workspaceRoot() } = {}) {
  const line = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!line) throw new Error('Note vide.');
  const current = read(name, root) ?? template(String(name).replace(/\.md$/i, '').trim(), today);
  const entry = `- ${today} — ${line}`;
  const next = /^## Journal\s*$/m.test(current)
    ? current.replace(/^## Journal\s*$/m, (h) => `${h}\n${entry}`)
    : `${current.trimEnd()}\n\n## Journal\n${entry}\n`;
  write(name, next, root);
  return path.join(SUBDIR, fileName(name));
}
