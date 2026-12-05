/*
 * ✉ Mail (1.9.1) — the composer's button for the most common job: a mail or
 * a thread pasted in, read for what it asks of the user. The dialog only
 * builds the message; it is sent through the composer like any prompt, so the
 * confidential check runs on it as usual. The format of the answer (action
 * expected, who waits for what, a reply ready to send, the follow-ups
 * recorded) is set by the server's managerPrompt (manager.js).
 */
import { promptInput, inputForm } from './dom.js';
import { icon } from './icons.js';
import { t } from './i18n.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const LANGS = [['', t('Langue du fil', 'Thread\'s language')], ['français', 'FR'], ['anglais', 'EN'], ['néerlandais', 'NL']];
const INTENTS = [['reply', t('Analyser et répondre', 'Analyse and reply')], ['summary', t('Résumer seulement', 'Summary only')], ['forward', t('Transférer', 'Forward')]];

/** The message the dialog sends. Pure. */
export function mailPrompt({ mail, lang = '', intent = 'reply', to = '', wish = '' }) {
  const what = intent === 'summary' ? 'résumé seulement' : intent === 'forward' ? `à transférer${to ? ` à ${to}` : ''}` : 'analyse et réponse';
  const head = `✉ Mail à traiter — ${what}${lang ? ` · réponse en ${lang}` : ''}`;
  return `${head}${wish ? `\nCe que je veux répondre : ${wish}` : ''}\n"""\n${String(mail).trim()}\n"""`;
}

const overlay = el('div', 'permission-overlay mail-overlay hidden');
overlay.id = 'mail-overlay';
const card = el('form', 'permission-card mail-card');
const headEl = el('div', 'card-head');
headEl.appendChild(el('h3', 'perm-title', t('Traiter un mail', 'Handle a mail')));
const area = el('textarea', 'scheduled-form-textarea mail-text');
area.rows = 9;
area.placeholder = t('Colle ici le mail ou tout le fil…', 'Paste the mail or the whole thread here…');
area.setAttribute('spellcheck', 'false');

let lang = '';
let intent = 'reply';
const seg = (items, get, set) => {
  const s = el('div', 'seg');
  const draw = () => {
    s.innerHTML = '';
    for (const [v, l] of items) {
      const b = el('button', `seg-btn${get() === v ? ' active' : ''}`, l);
      b.type = 'button';
      b.onclick = (e) => { e.stopPropagation(); set(v); draw(); sync(); };
      s.appendChild(b);
    }
  };
  draw();
  return s;
};
const intentSeg = seg(INTENTS, () => intent, (v) => { intent = v; });
const langSeg = seg(LANGS, () => lang, (v) => { lang = v; });
const to = el('input', 'scheduled-form-input');
to.placeholder = t('À qui ? (ex. Tom)', 'To whom? (e.g. Tom)');
const wish = el('input', 'scheduled-form-input');
wish.placeholder = t('Ce que tu veux répondre, en deux mots (facultatif)', 'What you want to answer, briefly (optional)');
const labeled = (label, node) => { const l = el('label', 'scheduled-form-label', label); l.appendChild(node); return l; };
const toRow = labeled(t('Transférer à', 'Forward to'), to);
const wishRow = labeled(t('Ta réponse', 'Your answer'), wish);
const buttons = el('div', 'perm-buttons');
const cancel = el('button', 'btn btn-deny', t('Annuler', 'Cancel'));
cancel.type = 'button';
const go = el('button', 'btn btn-allow', t('Traiter', 'Go'));
go.type = 'submit';
buttons.append(cancel, go);
card.append(headEl, area, labeled(t('Que faire', 'What to do'), intentSeg), labeled(t('Réponse en', 'Reply in'), langSeg), toRow, wishRow, buttons);
overlay.appendChild(card);
(document.getElementById('confirm-overlay')?.parentNode || document.body).appendChild(overlay);

function sync() {
  toRow.classList.toggle('hidden', intent !== 'forward');
  wishRow.classList.toggle('hidden', intent === 'summary');
  go.disabled = !area.value.trim();
}
area.addEventListener('input', sync);

export function openMail() {
  area.value = '';
  to.value = '';
  wish.value = '';
  sync();
  overlay.classList.remove('hidden');
  setTimeout(() => area.focus(), 0);
}
function close() { overlay.classList.add('hidden'); }
cancel.onclick = (e) => { e.stopPropagation(); close(); };
overlay.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === overlay) close(); });
overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
card.onsubmit = (e) => {
  e.preventDefault();
  if (!area.value.trim()) return;
  promptInput.value = mailPrompt({ mail: area.value, lang, intent, to: to.value.trim(), wish: wish.value.trim() });
  promptInput.dispatchEvent(new Event('input', { bubbles: true }));
  close();
  inputForm.requestSubmit();
};

// The button, in the composer's tools (after attach · options · role · shield).
const mailBtn = el('button', 'attach-btn mail-btn');
mailBtn.type = 'button';
mailBtn.id = 'mail-btn';
mailBtn.title = t('Traiter un mail (coller un fil)', 'Handle a mail (paste a thread)');
mailBtn.setAttribute('aria-label', mailBtn.title);
mailBtn.innerHTML = icon('mail', 19);
mailBtn.onclick = (e) => { e.stopPropagation(); openMail(); };
document.querySelector('.composer-left')?.appendChild(mailBtn);
