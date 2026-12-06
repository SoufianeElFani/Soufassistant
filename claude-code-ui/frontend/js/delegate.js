/*
 * ✚ › Déléguer une tâche (1.10): describe the job and, if there is one, the
 * deadline; the assistant works on it on its own (server: delegations.js) and
 * the result comes back in Travail › À valider. The brief goes through the
 * composer, so attachments and the confidential check work as for any message.
 */
import { promptInput, inputForm } from './dom.js';
import { setDelegate } from './toolbox.js';
import { t } from './i18n.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const overlay = el('div', 'permission-overlay delegate-overlay hidden');
overlay.id = 'delegate-overlay';
const card = el('form', 'permission-card mail-card delegate-card');
const head = el('div', 'card-head');
head.appendChild(el('h3', 'perm-title', t('Déléguer une tâche', 'Delegate a task')));
const intro = el('p', 'work-intro', t(
  'Décris le travail comme à un collaborateur : le but, les sources, le livrable attendu. L\'assistant travaille seul, sans rien envoyer ni supprimer, puis le résultat arrive dans « À valider » avec ses hypothèses et les points à trancher.',
  'Describe the job as you would to a colleague. The assistant works on its own, sends and deletes nothing, then the result lands in "To review".'));
const area = el('textarea', 'scheduled-form-textarea mail-text');
area.rows = 7;
area.placeholder = t('Ex. : Prépare l\'offre pour Client-B à partir du cahier des charges dans Confidentiel/Client-B : découpe en lots, chiffrage, et un deck de 6 slides pour la présentation.', 'E.g. Prepare the offer for Client-B from the specification…');
const due = el('input', 'scheduled-form-input');
due.type = 'date';
const label = (txt, node) => { const l = el('label', 'scheduled-form-label', txt); l.appendChild(node); return l; };
const buttons = el('div', 'perm-buttons');
const cancel = el('button', 'btn btn-deny', t('Annuler', 'Cancel'));
cancel.type = 'button';
const go = el('button', 'btn btn-allow', t('Déléguer', 'Delegate'));
go.type = 'submit';
buttons.append(cancel, go);
card.append(head, intro, area, label(t('Pour quand (facultatif)', 'Due (optional)'), due), buttons);
overlay.appendChild(card);
(document.getElementById('confirm-overlay')?.parentNode || document.body).appendChild(overlay);

const sync = () => { go.disabled = !area.value.trim(); };
area.addEventListener('input', sync);

export function openDelegate(text = '') {
  area.value = text || promptInput.value.trim();
  due.value = '';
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
  setDelegate(true, due.value);
  promptInput.value = area.value.trim();
  promptInput.dispatchEvent(new Event('input', { bubbles: true }));
  close();
  inputForm.requestSubmit();
};
