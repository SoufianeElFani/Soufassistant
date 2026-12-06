/*
 * Modèles (1.10) — reusable prompts, like Granola's recipes. Type "/" in the
 * message box (commands.js lists them with the slash commands) or open
 * ✚ › Modèles. Picking one puts its text in the box with the first "…"
 * selected, ready to be replaced. The list lives on the server
 * (assistant.js: seeded with MoM, relance, challenge d'offre, go/no-go…);
 * this dialog adds, edits and deletes them, and saves the message being typed
 * as a new one.
 */
import { S } from './state.js';
import { promptInput } from './dom.js';
import { t } from './i18n.js';
import { confirmAction } from './confirm.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const send = (msg) => { if (S.ws && S.isConnected) S.ws.send(JSON.stringify(msg)); };
const CATS = [['avant', t('Avant', 'Before')], ['pendant', t('Pendant', 'During')], ['après', t('Après', 'After')], ['maison', t('Maison', 'Home')], ['autre', t('Autres', 'Other')]];

S.recipes = S.recipes || [];
export function applyRecipes(list) { S.recipes = Array.isArray(list) ? list : []; if (!overlay.classList.contains('hidden')) render(); }

/** Put a template in the box, the first "…" selected. */
export function useRecipe(r) {
  promptInput.value = r.text;
  promptInput.dispatchEvent(new Event('input', { bubbles: true }));
  promptInput.focus();
  const i = r.text.indexOf('…');
  if (i >= 0) promptInput.setSelectionRange(i, i + 1);
  else promptInput.setSelectionRange(r.text.length, r.text.length);
}

const overlay = el('div', 'permission-overlay recipes-overlay hidden');
overlay.id = 'recipes-overlay';
const card = el('div', 'permission-card recipes-card');
overlay.appendChild(card);
(document.getElementById('confirm-overlay')?.parentNode || document.body).appendChild(overlay);
let editing = null;

function render() {
  card.innerHTML = '';
  const head = el('div', 'card-head recipes-head');
  head.append(el('h3', 'perm-title', t('Modèles', 'Templates')), el('span', 'recipes-hint', t('Astuce : tape « / » dans la zone de saisie.', 'Tip: type "/" in the message box.')));
  card.appendChild(head);
  if (editing) { card.appendChild(form(editing)); return; }
  const list = el('div', 'recipes-list');
  for (const [cat, label] of CATS) {
    const rows = S.recipes.filter((r) => (r.cat || 'autre') === cat);
    if (!rows.length) continue;
    list.appendChild(el('div', 'work-group', label));
    for (const r of rows) {
      const row = el('div', 'work-item recipe-item');
      const main = el('button', 'recipe-main');
      main.type = 'button';
      main.append(el('span', 'work-title', r.name), el('span', 'recipe-slug', `/${r.slug}`));
      main.onclick = (e) => { e.stopPropagation(); close(); useRecipe(r); };
      const acts = el('div', 'work-actions');
      const ed = el('button', 'work-act icon', '✎');
      ed.type = 'button';
      ed.title = t('Modifier', 'Edit');
      ed.onclick = (e) => { e.stopPropagation(); editing = r; render(); };
      const del = el('button', 'work-act icon', '✕');
      del.type = 'button';
      del.title = t('Supprimer', 'Delete');
      del.onclick = async (e) => {
        e.stopPropagation();
        if (await confirmAction({ title: t('Supprimer ce modèle ?', 'Delete this template?'), body: r.name, confirm: t('Supprimer', 'Delete'), cancel: t('Garder', 'Keep') })) send({ type: 'recipe_delete', id: r.id });
      };
      acts.append(ed, del);
      row.append(main, acts);
      list.appendChild(row);
    }
  }
  card.appendChild(list);
  const foot = el('div', 'perm-buttons');
  const fromBox = el('button', 'btn btn-deny', t('Enregistrer mon message comme modèle', 'Save my message as a template'));
  fromBox.type = 'button';
  fromBox.disabled = !promptInput.value.trim();
  fromBox.onclick = (e) => { e.stopPropagation(); editing = { text: promptInput.value.trim(), cat: 'autre' }; render(); };
  const add = el('button', 'btn btn-allow', t('+ Nouveau modèle', '+ New template'));
  add.type = 'button';
  add.onclick = (e) => { e.stopPropagation(); editing = { cat: 'autre' }; render(); };
  const x = el('button', 'btn btn-deny', t('Fermer', 'Close'));
  x.type = 'button';
  x.onclick = (e) => { e.stopPropagation(); close(); };
  foot.append(x, fromBox, add);
  card.appendChild(foot);
}

function form(r) {
  const f = el('form', 'scheduled-form recipe-form');
  const label = (txt, node) => { const l = el('label', 'scheduled-form-label', txt); l.appendChild(node); return l; };
  const name = el('input', 'scheduled-form-input');
  name.value = r.name || '';
  name.placeholder = t('Compte rendu client', 'Client meeting notes');
  const cat = el('select', 'scheduled-form-input');
  for (const [v, l] of CATS) cat.appendChild(new Option(l, v));
  cat.value = r.cat || 'autre';
  const text = el('textarea', 'scheduled-form-textarea');
  text.rows = 8;
  text.value = r.text || '';
  text.placeholder = t('Le texte du modèle. Mets « … » là où tu compléteras.', 'The template text. Put "…" where you will fill in.');
  const acts = el('div', 'scheduled-form-actions');
  const cancel = el('button', 'btn btn-deny', t('Annuler', 'Cancel'));
  cancel.type = 'button';
  cancel.onclick = (e) => { e.stopPropagation(); editing = null; render(); };
  const save = el('button', 'btn btn-allow', t('Enregistrer', 'Save'));
  save.type = 'submit';
  acts.append(cancel, save);
  f.append(label(t('Nom', 'Name'), name), label(t('Moment', 'When'), cat), label(t('Texte', 'Text'), text), acts);
  f.onsubmit = (e) => {
    e.preventDefault();
    if (!name.value.trim() || !text.value.trim()) return;
    send({ type: 'recipe_save', recipe: { id: r.id, name: name.value.trim(), text: text.value, cat: cat.value } });
    editing = null;
    render();
  };
  setTimeout(() => name.focus(), 0);
  return f;
}

export function openRecipes() { editing = null; render(); overlay.classList.remove('hidden'); }
function close() { overlay.classList.add('hidden'); editing = null; }
overlay.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === overlay) close(); });
overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
