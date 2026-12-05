/*
 * Brainstorm — the call screen's second kind of call (voice.js). Same rhythm
 * as a call (Claude answers at every pause), but Claude is a sparring partner
 * rather than an assistant: it reflects the idea back, adds one thing (an
 * angle, a risk, a first step, a link with an earlier idea) and asks one
 * question that pushes further. It sees the idea bank — the ideas of earlier
 * brainstorms — so it can make those links.
 *
 * Hanging up sends one last turn, `brainstorm: 'wrapup'`: Claude writes the
 * summary as a Markdown document in its reply, and the server (not Claude, so
 * it works in every mode and asks for no permission) saves it as
 * `<dir>/AAAA-MM-JJ_Brainstorm_<Sujet>.md` and appends the ideas listed after
 * the `<!-- banque -->` marker to `<dir>/Banque_idees.md`. The workspace sync
 * carries both to the Drive. Under the confidential shield the text holds
 * pseudonyms only, and goes to `Confidentiel/Brainstorms` instead.
 */
import { existsSync, mkdirSync, readFileSync, appendFileSync } from 'fs';
import path from 'path';
import { writeFileAtomic } from './atomic.js';
import { workspaceRoot } from './workspace.js';

export const BANK_FILE = 'Banque_idees.md';
export const BANK_MARKER = '<!-- banque -->';
const BANK_EXCERPT = 8000;   // the most recent ideas, enough to make links

export function brainstormDir({ confidential = false } = {}) {
  const root = workspaceRoot();
  if (confidential) return path.join(root, 'Confidentiel', 'Brainstorms');
  return process.env.BRAINSTORM_DIR || path.join(root, '06_Brainstorms');
}

/** The end of the idea bank (most recent ideas last), or ''. */
export function bankExcerpt(dir) {
  try {
    const text = readFileSync(path.join(dir, BANK_FILE), 'utf8').trim();
    return text.length > BANK_EXCERPT ? `…\n${text.slice(-BANK_EXCERPT)}` : text;
  } catch { return ''; }
}

export function brainstormPrompt(bank) {
  return [
    '## Brainstorm',
    'This call is a brainstorm: the user thinks out loud to develop their ideas, and you are their',
    'sparring partner, not an assistant carrying out tasks. At each turn, in two to four spoken',
    'sentences: reflect the idea back in your own words in one sentence (so they hear whether it',
    'came across), add ONE thing that moves it forward — an angle they have not considered, a risk',
    'or objection, the smallest concrete test or first step, who it is for and what it replaces, or',
    'a link with an earlier idea — then end with ONE open question that pushes further. Vary the',
    'technique (why, inversion, constraints, a quick estimate, an analogy); be frank, not',
    'flattering; challenge vague or contradictory points. If they say they want to move on, go to',
    'the next idea; if they are stuck, offer two directions to choose from. Do not use tools or',
    'start any work during the brainstorm unless explicitly asked: a summary is written when the',
    'call ends.',
    bank
      ? `\n\nThe idea bank (ideas from earlier brainstorms, most recent last) — point out links, overlaps or contradictions with them when relevant:\n\n${bank}`
      : '',
  ].join(' ').trim();
}

export function wrapupPrompt({ date, confidential = false }) {
  return [
    '## Brainstorm summary',
    'The brainstorm call has just ended. Do not use any tool. Reply with ONLY a Markdown document',
    'summarising the whole brainstorm of this conversation, in the language the user spoke — it is',
    'saved as is to a file by the app. Structure:',
    `"# Brainstorm — <short topic>" then "_${date}_", then sections: the gist in one or two`,
    'sentences; the ideas (a "###" per idea: what it is, why it matters, what was said for and',
    'against); decisions made; actions as "- [ ] …" checkboxes (with who/when if said); open',
    'questions; the next step to take. Capture the user\'s ideas faithfully, including the ones',
    'only sketched, and keep your own suggestions marked as such. Then, on its own line,',
    `${BANK_MARKER} followed by one line per idea for the idea bank:`,
    '"- **<idea>** — <one line> — <status: à creuser | à tester | décidé | abandonné>".',
    confidential ? 'Keep every pseudonym exactly as written; never guess real names.' : '',
  ].filter(Boolean).join(' ');
}

/** The title after "# Brainstorm —", else the first heading, else 'Session'. */
export function topicOf(md) {
  const h = /^#\s+(.+)$/m.exec(md || '');
  if (!h) return 'Session';
  return h[1].replace(/^brainstorm\s*[—–:-]\s*/i, '').trim() || 'Session';
}

/** "Idée d'appli : 3 pistes" → "Idee_dappli_3_pistes" (max 60 chars). */
export function slug(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/['’]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
    .slice(0, 60).replace(/_+$/, '') || 'Session';
}

export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Save a wrap-up reply. Returns { file, bank, ideas } (absolute paths, idea
 * count), or null when the reply holds no document.
 */
export function saveBrainstorm(reply, { confidential = false, now = new Date() } = {}) {
  const text = String(reply || '').trim();
  if (!text) return null;
  const at = text.indexOf(BANK_MARKER);
  const doc = (at >= 0 ? text.slice(0, at) : text).trim();
  const ideas = at >= 0
    ? text.slice(at + BANK_MARKER.length).split('\n').map((l) => l.trim()).filter((l) => /^[-*]\s+\S/.test(l))
    : [];
  if (!doc) return null;
  const dir = brainstormDir({ confidential });
  mkdirSync(dir, { recursive: true });
  const date = localDate(now);
  const topic = topicOf(doc);
  const base = `${date}_Brainstorm_${slug(topic)}`;
  let name = `${base}.md`;
  for (let n = 2; existsSync(path.join(dir, name)); n++) name = `${base}_${n}.md`;
  const file = path.join(dir, name);
  writeFileAtomic(file, `${doc}\n`);
  const bank = path.join(dir, BANK_FILE);
  if (ideas.length) {
    if (!existsSync(bank)) {
      writeFileAtomic(bank, '# Banque d\'idées\n\nToutes les idées des brainstorms, les plus récentes en bas. Claude relit la fin de ce fichier au début de chaque brainstorm ; tu peux le modifier (statuts, idées abandonnées).\n');
    }
    appendFileSync(bank, `\n## ${date} — ${topic} ([note](${encodeURI(name)}))\n\n${ideas.join('\n')}\n`);
  }
  return { file, bank: ideas.length ? bank : null, ideas: ideas.length };
}
