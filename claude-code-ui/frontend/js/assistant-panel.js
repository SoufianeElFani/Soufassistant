/*
 * Mon assistant (1.10) — what the assistant knows and keeps for you, in one
 * place rather than spread over memory, roles, CLAUDE.md and skills:
 *
 *   Profil      "Ce que je sais de toi" (server: assistant.js) — six sections,
 *               editable, a first draft written from the memory and roles, and
 *               what it learnt from 👍 / 👎
 *   Offres      the offers memory (memoirs.js): status, totals, win rate
 *   Néerlandais the notebook of corrections, and a quiz built from it
 *   Siri        Assist / Siri / Apple Watch (assist.js): install, and how to talk to it
 *
 * The Hub keeps the technical side (agents, memory files, connectors, apps).
 */
import { S } from './state.js';
import { registerPanel } from './panels.js';
import { icon } from './icons.js';
import { reveal } from './confidential.js';
import { showToast } from './toast.js';
import { confirmAction } from './confirm.js';
import { wsBase } from './dom.js';
import { t, LOCALE } from './i18n.js';
import { draftPrompt } from './work.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const btn = (cls, text, title) => { const b = el('button', cls, text); b.type = 'button'; if (title) b.title = title; return b; };
const send = (msg) => { if (S.ws && S.isConnected) S.ws.send(JSON.stringify(msg)); };

// ── Sidebar entry, under Travail ────────────────────────────────────────────
const navBtn = btn('icon-btn nav-item', null, t('Mon assistant', 'My assistant'));
navBtn.id = 'assistant-btn';
navBtn.innerHTML = `${icon('user')}<span class="nav-label">${t('Mon assistant', 'My assistant')}</span>`;
const place = () => { const f = document.getElementById('fiches-btn'); if (f) f.after(navBtn); };
place();
setTimeout(place, 0);

const panel = el('div', 'sessions-panel work-panel assistant-panel hidden');
panel.id = 'assistant-panel';
const head = el('div', 'sessions-head sessions-head-row');
const tabs = el('div', 'seg work-tabs');
head.appendChild(tabs);
const body = el('div', 'work-body');
panel.append(head, body);
(document.getElementById('team-panel')?.parentNode || document.body).appendChild(panel);

let tab = 'profile';
let draft = null;          // the profile being edited (fields → text)
let assistStatus = null;

function renderTabs() {
  tabs.innerHTML = '';
  for (const [id, label] of [['profile', t('Profil', 'Profile')], ['offers', t('Offres', 'Offers')], ['dutch', t('Néerlandais', 'Dutch')], ['assist', 'Siri']]) {
    const b = btn(`seg-btn${tab === id ? ' active' : ''}`, label);
    b.onclick = (e) => { e.stopPropagation(); tab = id; render(); };
    tabs.appendChild(b);
  }
}

export function render() {
  navBtn.classList.toggle('active', !panel.classList.contains('hidden'));
  if (panel.classList.contains('hidden')) return;
  renderTabs();
  body.innerHTML = '';
  ({ profile: renderProfile, offers: renderOffers, dutch: renderDutch, assist: renderAssist })[tab]();
}

// ── Profil ──────────────────────────────────────────────────────────────────
function renderProfile() {
  const p = S.profile || { profile: {}, sections: [], learned: [] };
  body.appendChild(el('div', 'work-intro', t(
    'Ce que l\'assistant sait de toi et utilise dans chaque réponse. Tiens-le à jour : c\'est ce qui rend les réponses justes du premier coup. Dans une conversation confidentielle, les noms y sont pseudonymisés avant l\'envoi.',
    'What the assistant knows about you and uses in every reply.')));
  const values = draft || { ...(p.profile || {}) };
  const f = el('form', 'scheduled-form profile-form');
  const fields = {};
  for (const [id, title, hint] of p.sections || []) {
    const l = el('label', 'scheduled-form-label', title);
    const ta = el('textarea', 'scheduled-form-textarea');
    ta.rows = 3;
    ta.placeholder = hint;
    ta.value = reveal(values[id] || '');
    ta.oninput = () => { draft = { ...(draft || values), [id]: ta.value }; };
    fields[id] = ta;
    l.appendChild(ta);
    f.appendChild(l);
  }
  const acts = el('div', 'scheduled-form-actions');
  const auto = btn('btn btn-deny', t('Proposer un brouillon', 'Draft it for me'), t('À partir de la mémoire, des casquettes et de tes instructions', 'From the memory, roles and instructions'));
  auto.onclick = (e) => { e.stopPropagation(); auto.textContent = t('Rédaction…', 'Writing…'); auto.disabled = true; send({ type: 'profile_autofill' }); };
  const save = btn('btn btn-allow', t('Enregistrer', 'Save'));
  save.type = 'submit';
  acts.append(auto, save);
  f.appendChild(acts);
  f.onclick = (e) => e.stopPropagation();
  f.onsubmit = (e) => {
    e.preventDefault();
    send({ type: 'profile_save', profile: Object.fromEntries(Object.entries(fields).map(([id, ta]) => [id, ta.value])) });
    draft = null;
    showToast(t('Profil enregistré.', 'Profile saved.'), { timeout: 3000 });
  };
  body.appendChild(f);
  const learned = p.learned || [];
  body.appendChild(el('div', 'work-group', t('Appris de tes retours (👍 / 👎)', 'Learnt from your feedback')));
  body.appendChild(el('div', 'work-note', learned.length
    ? learned.map((x) => `• ${t('réponses', 'replies')} ${x.wish} (${x.count}×)`).join('\n')
    : t('Rien encore : un même retour donné trois fois devient une préférence.', 'Nothing yet: the same feedback three times becomes a preference.')));
}
export function applyProfileDraft(p) { draft = { ...(S.profile?.profile || {}), ...p }; tab = 'profile'; render(); showToast(t('Brouillon prêt : relis-le puis enregistre.', 'Draft ready: review and save.')); }

// ── Offres ──────────────────────────────────────────────────────────────────
const STATUSES = ['en cours', 'gagnée', 'perdue', 'abandonnée'];
function renderOffers() {
  const list = S.memoirs?.offers || [];
  const decided = list.filter((o) => ['gagnée', 'perdue'].includes(o.status));
  const won = decided.filter((o) => o.status === 'gagnée').length;
  body.appendChild(el('div', 'work-intro', t(
    'Chaque offre finalisée est retenue ici (en pseudonymes) : lots, heures, taux, statut, retour du client. Pour un nouveau chiffrage, Claude s\'en sert et signale les écarts.',
    'Every finished offer is kept here; Claude uses them for new quotes.')));
  if (decided.length) body.appendChild(el('div', 'work-meta', t(`Taux de réussite : ${Math.round((won / decided.length) * 100)} % (${won}/${decided.length})`, `Win rate: ${Math.round((won / decided.length) * 100)} %`)));
  if (!list.length) {
    body.appendChild(el('div', 'work-empty', t('Aucune offre encore. Dis par exemple : « enregistre cette offre dans la mémoire des offres ».', 'No offer yet.')));
    return;
  }
  for (const o of list) {
    const r = el('div', 'work-item offer-item');
    const main = el('div', 'work-main');
    main.appendChild(el('div', 'work-title', reveal(o.name)));
    const meta = el('div', 'work-meta');
    if (o.client) meta.appendChild(el('span', 'work-client', reveal(o.client)));
    meta.appendChild(el('span', null, o.date));
    if (o.total) meta.appendChild(el('span', 'work-amount', `${Number(o.total).toLocaleString(LOCALE ? [LOCALE] : [], { maximumFractionDigits: 0 })} €`));
    const hours = (o.lots || []).reduce((n, l) => n + (l.hours || 0), 0);
    if (hours) meta.appendChild(el('span', null, `${hours} h`));
    main.appendChild(meta);
    if (o.lots?.length) main.appendChild(el('div', 'work-note', o.lots.map((l) => `${reveal(l.name)} : ${l.hours ?? '?'} h`).join(' · ')));
    if (o.feedback) main.appendChild(el('div', 'work-note', `« ${reveal(o.feedback)} »`));
    const acts = el('div', 'work-actions');
    const sel = el('select', 'perm-mode-select offer-status');
    for (const s of STATUSES) sel.appendChild(new Option(s, s));
    sel.value = o.status;
    sel.onclick = (e) => e.stopPropagation();
    sel.onchange = () => send({ type: 'offer_status', id: o.id, status: sel.value });
    const del = btn('work-act icon', '✕', t('Retirer', 'Remove'));
    del.onclick = async (e) => { e.stopPropagation(); if (await confirmAction({ title: t('Retirer cette offre de la mémoire ?', 'Remove this offer?'), body: reveal(o.name), confirm: t('Retirer', 'Remove'), cancel: t('Garder', 'Keep') })) send({ type: 'offer_delete', id: o.id }); };
    acts.append(sel, del);
    r.append(main, acts);
    body.appendChild(r);
  }
}

// ── Néerlandais ─────────────────────────────────────────────────────────────
function renderDutch() {
  const list = S.memoirs?.dutch || [];
  const bar = el('div', 'work-bar');
  bar.appendChild(el('span', 'work-intro', t(`Ton carnet : ${list.length} tournure${list.length > 1 ? 's' : ''}, ajoutées quand tu écris en néerlandais.`, `Your notebook: ${list.length} entries.`)));
  const quiz = btn('scheduled-new-btn', t('Quiz (5 min)', 'Quiz (5 min)'));
  quiz.disabled = list.length < 3;
  quiz.onclick = (e) => {
    e.stopPropagation();
    const sample = list.slice().sort(() => Math.random() - 0.5).slice(0, 12).map((x) => `- ${x.wrong ? `${x.wrong} → ` : ''}${x.right}${x.why ? ` (${x.why})` : ''}`).join('\n');
    close();
    draftPrompt(t(`Fais-moi un quiz de néerlandais de 8 questions, une à la fois, à partir de mon carnet. Corrige chaque réponse en une ligne, puis donne mon score.\n\nCarnet :\n${sample}`, `Quiz me on my Dutch notebook:\n${sample}`));
  };
  bar.appendChild(quiz);
  body.appendChild(bar);
  if (!list.length) { body.appendChild(el('div', 'work-empty', t('Vide pour l\'instant. Écris ou fais écrire un mail en néerlandais : les corrections arrivent ici.', 'Empty for now.'))); return; }
  for (const x of list.slice(0, 120)) {
    const r = el('div', 'work-item dutch-item');
    const main = el('div', 'work-main');
    const line = el('div', 'work-title');
    if (x.wrong) { line.appendChild(el('s', 'dutch-wrong', reveal(x.wrong))); line.appendChild(document.createTextNode(' → ')); }
    line.appendChild(el('b', null, reveal(x.right)));
    main.appendChild(line);
    if (x.why) main.appendChild(el('div', 'work-note', reveal(x.why)));
    const del = btn('work-act icon', '✕', t('Retirer', 'Remove'));
    del.onclick = (e) => { e.stopPropagation(); send({ type: 'dutch_delete', id: x.id }); };
    const acts = el('div', 'work-actions');
    acts.appendChild(del);
    r.append(main, acts);
    body.appendChild(r);
  }
}

// ── Siri & Assist ───────────────────────────────────────────────────────────
async function refreshAssist() {
  try { assistStatus = await fetch(`${wsBase}/api/assist/status`).then((r) => r.json()); } catch { assistStatus = null; }
  if (tab === 'assist') render();
}
function renderAssist() {
  if (!assistStatus) { body.appendChild(el('div', 'work-empty', '…')); refreshAssist(); return; }
  body.appendChild(el('div', 'work-intro', t(
    'Parle à Soufassistant depuis Assist de Home Assistant : Siri (« Dis Siri, Assist »), l\'Apple Watch, CarPlay ou le micro de l\'app Home Assistant. Rien ne passe par WhatsApp ni Meta.',
    'Talk to Soufassistant from Home Assistant Assist: Siri, the Apple Watch, CarPlay.')));
  const st = el('div', 'work-briefing');
  st.appendChild(el('span', 'work-title', assistStatus.installed ? t('Installé dans Home Assistant', 'Installed in Home Assistant') : t('Pas encore installé', 'Not installed yet')));
  const b = btn(`work-switch${assistStatus.installed ? ' on' : ''}`, assistStatus.installed ? t('Mettre à jour', 'Update') : t('Installer', 'Install'));
  b.onclick = async (e) => {
    e.stopPropagation();
    b.textContent = '…';
    const r = await fetch(`${wsBase}/api/assist/install`, { method: 'POST' }).then((x) => x.json()).catch((er) => ({ ok: false, error: er.message }));
    showToast(r.ok ? t('Assist est prêt : dis « Soufassistant, qu\'est-ce que j\'ai en retard ? »', 'Assist is ready.') : r.error, { kind: r.ok ? 'ok' : 'warn', timeout: 12000 });
    refreshAssist();
  };
  st.appendChild(b);
  body.appendChild(st);
  body.appendChild(el('div', 'work-group', t('Ce que tu peux dire', 'What you can say')));
  for (const s of [
    'Soufassistant, qu\'est-ce que j\'ai en retard ?',
    'Note : Tom doit m\'envoyer le devis jeudi',
    'Rappelle-moi de relancer Personne-41 vendredi',
    'Soufassistant, où en est l\'offre pour Client-B ?',
    'Compteur gaz 1690,52',
    'Qu\'est-ce que j\'ai aujourd\'hui',
  ]) body.appendChild(el('div', 'work-note assist-say', `« ${s} »`));
  body.appendChild(el('div', 'work-group', t('Avec Siri', 'With Siri')));
  body.appendChild(el('div', 'work-note', t(
    'Sur l\'iPhone : app Home Assistant › Réglages › Companion App › Raccourcis Siri, ou dis « Dis Siri, Assist » puis ta phrase. L\'assistant répond à voix haute en une à trois phrases ; les actions sur la maison restent pour Assist lui-même.',
    'On iPhone: say "Hey Siri, Assist" then your sentence.')));
}

// ── Open / close ────────────────────────────────────────────────────────────
export function openAssistantPanel(which = 'profile') { tab = which; panel.classList.remove('hidden'); render(); if (which === 'assist') refreshAssist(); }
function close() { if (panel.classList.contains('hidden')) return; panel.classList.add('hidden'); draft = null; render(); }
navBtn.onclick = (e) => { e.stopPropagation(); if (panel.classList.contains('hidden')) openAssistantPanel(tab); else close(); };
document.addEventListener('click', (e) => {
  if (panel.classList.contains('hidden') || !e.target.isConnected) return;
  if (panel.contains(e.target) || navBtn.contains(e.target)) return;
  close();
});
registerPanel(panel, close);
document.addEventListener('profile-changed', () => { if (!draft) render(); });
document.addEventListener('memoirs-changed', () => render());
