/*
 * The manager's panel (1.9.1): Suivis, Fiches and the Monday briefing, behind
 * two entries at the top of the sidebar's "Travail" section.
 *
 *   Suivis    what was promised, by whom, for when (server/lib/followups.js):
 *             overdue first, a badge on the entry, tick to close, "Relancer"
 *             drafts the reminder in the conversation it came from
 *   Fiches    one Markdown file per client / project (client-files.js), opened
 *             in the viewer; "Préparer une réunion" drafts the brief
 *   Briefing  the Monday 8:00 scheduled task (manager.js BRIEFING_*), on or off
 *
 * Text arrives pseudonymised and is shown with the vault's reveal map, like
 * the transcript; an edit goes back through the server's mask.
 */
import { S } from './state.js';
import { registerPanel } from './panels.js';
import { icon } from './icons.js';
import { reveal } from './confidential.js';
import { showToast } from './toast.js';
import { confirmAction } from './confirm.js';
import { openArtifact } from './artifacts.js';
import { switchTo } from './sessions.js';
import { promptInput } from './dom.js';
import { t, LOCALE } from './i18n.js';

const BRIEFING_NAME = 'Briefing du lundi';
const KIND = {
  todo: { label: t('À faire', 'To do'), who: t('pour', 'for') },
  waiting: { label: t('J\'attends', 'Waiting for'), who: t('de', 'from') },
  money: { label: t('À encaisser', 'To collect'), who: t('de', 'from') },
};
const BUCKETS = [
  ['overdue', t('En retard', 'Overdue')], ['today', t('Aujourd\'hui', 'Today')], ['week', t('Cette semaine', 'This week')],
  ['later', t('Plus tard', 'Later')], ['undated', t('Sans date', 'No date')],
];

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const btn = (cls, text, title) => {
  const b = el('button', cls, text);
  b.type = 'button';
  if (title) { b.title = title; b.setAttribute('aria-label', title); }
  return b;
};
function send(msg) { if (S.ws && S.isConnected) S.ws.send(JSON.stringify(msg)); }

export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Same rule as the server's followups.bucket(). Pure. */
export function bucket(item, today = localDate()) {
  if (!item.due) return 'undated';
  if (item.due < today) return 'overdue';
  if (item.due === today) return 'today';
  return (Date.parse(item.due) - Date.parse(today)) / 86400000 <= 7 ? 'week' : 'later';
}
/** "jeudi 10 déc.", "il y a 3 j" — the due date in words. Pure. */
export function dueText(due, today = localDate()) {
  if (!due) return '';
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86400000);
  if (days === 0) return t('aujourd\'hui', 'today');
  if (days === 1) return t('demain', 'tomorrow');
  if (days < 0) return t(`il y a ${-days} j`, `${-days} d ago`);
  const d = new Date(`${due}T12:00:00`);
  return d.toLocaleDateString(LOCALE ? [LOCALE] : [], days < 7 ? { weekday: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
}
export function counts(items = S.followups, today = localDate()) {
  const c = { open: 0, overdue: 0, today: 0, week: 0 };
  for (const x of items) {
    if (x.status !== 'open') continue;
    c.open++;
    const b = bucket(x, today);
    if (b in c) c[b]++;
  }
  return c;
}
const money = (n) => `${Number(n).toLocaleString(LOCALE ? [LOCALE] : [], { maximumFractionDigits: 2 })} €`;

/** Put a prompt in the composer, ready to send (after the conversation switch, if any). */
export function draftPrompt(text, sessionId = null) {
  closeWork();
  if (sessionId && sessionId !== S.activeSessionId && (S.sessions || []).some((s) => s.id === sessionId)) switchTo(sessionId);
  promptInput.value = text;
  promptInput.dispatchEvent(new Event('input', { bubbles: true }));
  promptInput.focus();
  promptInput.setSelectionRange(text.length, text.length);
}

// ── Sidebar entries ─────────────────────────────────────────────────────────
const headerRight = document.querySelector('.header-right');
function navEntry(id, iconName, label) {
  const b = btn('icon-btn nav-item', null, label);
  b.id = id;
  b.innerHTML = `${icon(iconName)}<span class="nav-label">${label}</span><span class="nav-badge hidden"></span>`;
  return b;
}
const followupsBtn = navEntry('followups-btn', 'tasks', t('Suivis', 'Follow-ups'));
const fichesBtn = navEntry('fiches-btn', 'file', t('Fiches clients', 'Client files'));
const reviewBtn = navEntry('review-btn', 'check', t('À valider', 'To review'));
const workSection = el('div', 'sidebar-section sidebar-section-work', t('Travail', 'Work'));
// Once the shell has laid out the sidebar (shell.js adds the "Outils" heading):
// "Travail" goes right above it, so the manager's tools come first.
function place() {
  if (!headerRight) return;
  const tools = headerRight.querySelector('.sidebar-section-nav');
  headerRight.insertBefore(workSection, tools || document.getElementById('tasks-btn'));
  workSection.after(reviewBtn, followupsBtn, fichesBtn);
}
place();
setTimeout(place, 0);

function renderReviewBadge() {
  const ds = S.delegations || [];
  const n = ds.filter((d) => d.status === 'review').length;
  const busy = ds.filter((d) => d.status === 'running' || d.status === 'queued').length;
  const badge = reviewBtn.querySelector('.nav-badge');
  badge.textContent = n ? String(n) : busy ? '…' : '';
  badge.classList.toggle('hidden', !n && !busy);
  badge.classList.toggle('busy', !n && busy > 0);
  reviewBtn.title = t(`À valider : ${n} · en cours : ${busy}`, `To review: ${n} · running: ${busy}`);
}

function renderBadge() {
  renderReviewBadge();
  const c = counts();
  const n = c.overdue + c.today;
  const badge = followupsBtn.querySelector('.nav-badge');
  badge.textContent = n ? String(n) : '';
  badge.classList.toggle('hidden', !n);
  badge.classList.toggle('late', c.overdue > 0);
  followupsBtn.title = n
    ? t(`Suivis — ${c.overdue} en retard, ${c.today} aujourd'hui`, `Follow-ups — ${c.overdue} overdue, ${c.today} today`)
    : t('Suivis', 'Follow-ups');
}

// ── The panel ───────────────────────────────────────────────────────────────
const panel = el('div', 'sessions-panel work-panel hidden');
panel.id = 'work-panel';
const head = el('div', 'sessions-head sessions-head-row');
const tabs = el('div', 'seg work-tabs');
const body = el('div', 'work-body');
panel.append(head, body);
head.append(tabs);
(document.getElementById('team-panel')?.parentNode || document.body).appendChild(panel);

let tab = 'followups';
let filter = 'all';
let editing = null;      // null, or the item being edited ({} for a new one)
let showDone = false;

function renderTabs() {
  tabs.innerHTML = '';
  for (const [id, label] of [['review', t('À valider', 'To review')], ['followups', t('Suivis', 'Follow-ups')], ['fiches', t('Fiches', 'Files')], ['briefing', 'Briefing']]) {
    const b = btn(`seg-btn${tab === id ? ' active' : ''}`, label);
    b.onclick = (e) => { e.stopPropagation(); tab = id; editing = null; render(); };
    tabs.appendChild(b);
  }
}

export function render() {
  renderBadge();
  const open = !panel.classList.contains('hidden');
  followupsBtn.classList.toggle('active', open && (tab === 'followups' || tab === 'briefing'));
  fichesBtn.classList.toggle('active', open && tab === 'fiches');
  reviewBtn.classList.toggle('active', open && tab === 'review');
  if (panel.classList.contains('hidden')) return;
  renderTabs();
  body.innerHTML = '';
  if (tab === 'followups') renderFollowups();
  else if (tab === 'review') renderReview();
  else if (tab === 'fiches') renderFiches();
  else renderBriefing();
}

function renderFollowups() {
  const bar = el('div', 'work-bar');
  const chips = el('div', 'work-chips');
  for (const [id, label] of [['all', t('Tous', 'All')], ...Object.entries(KIND).map(([k, v]) => [k, v.label])]) {
    const c = btn(`ws-chip${filter === id ? ' active' : ''}`, label);
    c.onclick = (e) => { e.stopPropagation(); filter = id; render(); };
    chips.appendChild(c);
  }
  const add = btn('scheduled-new-btn', t('+ Ajouter', '+ Add'));
  add.onclick = (e) => { e.stopPropagation(); editing = {}; render(); };
  bar.append(chips, add);
  body.appendChild(bar);
  if (editing) body.appendChild(form(editing));

  const today = localDate();
  const open = (S.followups || []).filter((x) => x.status === 'open' && (filter === 'all' || x.kind === filter));
  if (!open.length && !editing) {
    body.appendChild(el('div', 'work-empty', t(
      'Rien à suivre. Colle un mail avec ✉ Mail, ou dis simplement « Tom doit m\'envoyer le devis vendredi » : Claude note les engagements ici.',
      'Nothing to follow up. Paste a mail with ✉ Mail, or just say "Tom owes me the quote by Friday": Claude records engagements here.')));
  }
  for (const [b, label] of BUCKETS) {
    const rows = open.filter((x) => bucket(x, today) === b).sort((x, y) => (x.due || '').localeCompare(y.due || ''));
    if (!rows.length) continue;
    body.appendChild(el('div', `work-group work-group-${b}`, `${label} · ${rows.length}`));
    for (const x of rows) body.appendChild(row(x, today));
  }
  const done = (S.followups || []).filter((x) => x.status === 'done' && (filter === 'all' || x.kind === filter))
    .sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 15);
  if (done.length) {
    const toggle = btn('work-group work-done-toggle', `${t('Clôturés', 'Done')} · ${done.length} ${showDone ? '▾' : '▸'}`);
    toggle.onclick = (e) => { e.stopPropagation(); showDone = !showDone; render(); };
    body.appendChild(toggle);
    if (showDone) for (const x of done) body.appendChild(row(x, today));
  }
}

function row(x, today) {
  const r = el('div', `work-item${x.status === 'done' ? ' done' : ''} b-${x.status === 'open' ? bucket(x, today) : 'done'}`);
  const tick = btn('work-tick', '', x.status === 'done' ? t('Rouvrir', 'Reopen') : t('Marquer comme fait', 'Mark as done'));
  tick.innerHTML = x.status === 'done' ? icon('check', 14) : '';
  tick.onclick = (e) => { e.stopPropagation(); send({ type: 'followup_save', item: { id: x.id, status: x.status === 'done' ? 'open' : 'done' } }); };
  const main = el('div', 'work-main');
  main.appendChild(el('div', 'work-title', reveal(x.title)));
  const meta = el('div', 'work-meta');
  const k = KIND[x.kind] || KIND.todo;
  meta.appendChild(el('span', `work-kind k-${x.kind}`, k.label));
  if (x.who) meta.appendChild(el('span', null, `${k.who} ${reveal(x.who)}`));
  if (x.client) meta.appendChild(el('span', 'work-client', reveal(x.client)));
  if (x.amount != null) meta.appendChild(el('span', 'work-amount', money(x.amount)));
  if (x.due) meta.appendChild(el('span', 'work-due', dueText(x.due, today)));
  main.appendChild(meta);
  if (x.note) main.appendChild(el('div', 'work-note', reveal(x.note)));
  const acts = el('div', 'work-actions');
  if (x.status === 'open' && x.kind !== 'todo') {
    const nudge = btn('work-act', t('Relancer', 'Nudge'), t('Rédiger une relance', 'Draft a reminder'));
    nudge.onclick = (e) => {
      e.stopPropagation();
      draftPrompt(t(
        `Rédige une relance courtoise mais ferme pour ce suivi : « ${reveal(x.title)} »${x.who ? ` (attendu de ${reveal(x.who)})` : ''}${x.due ? `, échéance ${x.due}` : ''}${x.amount != null ? `, montant ${money(x.amount)}` : ''}. Dans la langue du dernier échange avec cette personne.`,
        `Draft a polite but firm reminder for this follow-up: "${reveal(x.title)}"${x.who ? ` (owed by ${reveal(x.who)})` : ''}${x.due ? `, due ${x.due}` : ''}.`), x.sessionId);
    };
    acts.appendChild(nudge);
  }
  if (x.sessionId && (S.sessions || []).some((s) => s.id === x.sessionId)) {
    const go = btn('work-act icon', '', t('Ouvrir la conversation d\'origine', 'Open the conversation it came from'));
    go.innerHTML = icon('chat', 14);
    go.onclick = (e) => { e.stopPropagation(); closeWork(); switchTo(x.sessionId); };
    acts.appendChild(go);
  }
  const edit = btn('work-act icon', '✎', t('Modifier', 'Edit'));
  edit.onclick = (e) => { e.stopPropagation(); editing = x; render(); };
  const del = btn('work-act icon', '✕', t('Supprimer', 'Delete'));
  del.onclick = async (e) => {
    e.stopPropagation();
    const ok = await confirmAction({ title: t('Supprimer ce suivi ?', 'Delete this follow-up?'), body: reveal(x.title), confirm: t('Supprimer', 'Delete'), cancel: t('Garder', 'Keep') });
    if (ok) send({ type: 'followup_delete', id: x.id });
  };
  acts.append(edit, del);
  r.append(tick, main, acts);
  return r;
}

function form(x) {
  const f = el('form', 'scheduled-form work-form');
  const field = (label, input) => { const l = el('label', 'scheduled-form-label', label); l.appendChild(input); return l; };
  const kind = el('select', 'scheduled-form-input');
  for (const [k, v] of Object.entries(KIND)) { const o = el('option', null, v.label); o.value = k; kind.appendChild(o); }
  kind.value = x.kind || 'todo';
  const input = (v, ph, type = 'text') => { const i = el('input', 'scheduled-form-input'); i.type = type; i.value = v ?? ''; if (ph) i.placeholder = ph; return i; };
  const title = input(reveal(x.title), t('Envoyer le devis révisé', 'Send the revised quote'));
  const who = input(reveal(x.who), 'Tom');
  const client = input(reveal(x.client), 'Client-A');
  const due = input(x.due, '', 'date');
  const amount = input(x.amount, '', 'number');
  amount.step = '0.01';
  const err = el('p', 'scheduled-form-error hidden');
  const row2 = el('div', 'work-form-row');
  row2.append(field(t('Qui', 'Who'), who), field(t('Client / projet', 'Client / project'), client));
  const row3 = el('div', 'work-form-row');
  row3.append(field(t('Échéance', 'Due'), due), field(t('Montant (€)', 'Amount (€)'), amount));
  const actions = el('div', 'scheduled-form-actions');
  const cancel = btn('btn btn-deny', t('Annuler', 'Cancel'));
  cancel.onclick = (e) => { e.stopPropagation(); editing = null; render(); };
  const save = btn('btn btn-allow', t('Enregistrer', 'Save'));
  save.type = 'submit';
  actions.append(cancel, save);
  f.append(field(t('Type', 'Kind'), kind), field(t('Quoi', 'What'), title), row2, row3, err, actions);
  f.onclick = (e) => e.stopPropagation();
  f.onsubmit = (e) => {
    e.preventDefault();
    if (!title.value.trim()) { err.textContent = t('Un intitulé est requis.', 'A title is required.'); err.classList.remove('hidden'); return; }
    send({ type: 'followup_save', sessionId: x.id ? undefined : S.activeSessionId, item: {
      id: x.id, kind: kind.value, title: title.value.trim(), who: who.value.trim(), client: client.value.trim(),
      due: due.value || null, amount: amount.value === '' ? null : Number(amount.value),
    } });
    editing = null;
    render();
  };
  setTimeout(() => title.focus(), 0);
  return f;
}

// ── À valider: delegated tasks (server: delegations.js) ────────────────────
const STATUS = { queued: t('En attente', 'Queued'), running: t('En cours', 'Running'), review: t('À valider', 'To review'), approved: t('Validée', 'Approved'), failed: t('Échouée', 'Failed') };
let reworking = null;

function list(title, items) {
  if (!items?.length) return null;
  const box = el('div', 'deleg-list');
  box.appendChild(el('div', 'deleg-list-title', title));
  const ul = el('ul');
  for (const x of items) ul.appendChild(el('li', null, reveal(x)));
  box.appendChild(ul);
  return box;
}

function renderReview() {
  const ds = S.delegations || [];
  const bar = el('div', 'work-bar');
  bar.appendChild(el('span', 'work-intro', t('Ce que tu as délégué : le résultat à valider, et ce qui avance.', 'What you delegated: results to review and work in progress.')));
  const add = btn('scheduled-new-btn', t('+ Déléguer', '+ Delegate'));
  add.onclick = (e) => { e.stopPropagation(); closeWork(); import('./delegate.js').then((m) => m.openDelegate()); };
  bar.appendChild(add);
  body.appendChild(bar);
  if (!ds.length) {
    body.appendChild(el('div', 'work-empty', t('Rien de délégué pour l\'instant. ✚ › Déléguer une tâche : « Prépare l\'offre pour Client-B pour jeudi ».', 'Nothing delegated yet.')));
    return;
  }
  const groups = [['review', t('À valider', 'To review')], ['running', t('En cours', 'Running')], ['queued', t('En attente', 'Queued')], ['failed', t('Échouées', 'Failed')], ['approved', t('Validées', 'Approved')]];
  for (const [st, label] of groups) {
    const rows = ds.filter((d) => d.status === st).slice(0, st === 'approved' ? 8 : 50);
    if (!rows.length) continue;
    body.appendChild(el('div', `work-group work-group-${st === 'review' ? 'today' : st === 'failed' ? 'overdue' : 'later'}`, `${label} · ${rows.length}`));
    for (const d of rows) body.appendChild(delegationCard(d));
  }
}

function delegationCard(d) {
  const c = el('div', `deleg-card s-${d.status}`);
  const head = el('div', 'deleg-head');
  head.append(el('span', 'work-title', reveal(d.title)), el('span', `deleg-status s-${d.status}`, STATUS[d.status] || d.status));
  c.appendChild(head);
  const meta = [];
  if (d.deadline) meta.push(`${t('pour', 'due')} ${dueText(d.deadline)}`);
  if (d.confidential) meta.push('🔒');
  if (d.steps) meta.push(t(`${d.steps} étapes`, `${d.steps} steps`));
  if (meta.length) c.appendChild(el('div', 'work-meta', meta.join(' · ')));
  if (d.status === 'running' || d.status === 'queued') {
    const done = (d.plan || []).filter((p) => p.status === 'completed').length;
    const total = (d.plan || []).length;
    const prog = el('div', 'deleg-progress');
    const fill = el('i');
    fill.style.width = `${total ? Math.round((done / total) * 100) : 8}%`;
    prog.appendChild(fill);
    c.appendChild(prog);
    const now = (d.plan || []).find((p) => p.status === 'in_progress')?.content || d.lastStep;
    if (now) c.appendChild(el('div', 'work-note', `${total ? `${done}/${total} · ` : ''}${reveal(now)}`));
    if (total) {
      const plan = el('ol', 'deleg-plan');
      for (const p of d.plan) plan.appendChild(el('li', `p-${p.status}`, reveal(p.content)));
      c.appendChild(plan);
    }
  }
  if (d.review) {
    if (d.review.summary) c.appendChild(el('div', 'deleg-summary', reveal(d.review.summary)));
    if (d.review.deliverables?.length) {
      const files = el('div', 'deleg-files');
      for (const f of d.review.deliverables) {
        const path = f.replace(/^.*?([^\s`]+\.[a-z0-9]{2,5}).*$/i, '$1');
        const b = btn('ws-chip', `↗ ${path.split('/').pop()}`, path);
        b.onclick = (e) => { e.stopPropagation(); closeWork(); openArtifact(path, path.split('.').pop().toLowerCase()); };
        files.appendChild(b);
      }
      c.appendChild(files);
    }
    for (const x of [list(t('Hypothèses prises', 'Assumptions'), d.review.assumptions), list(t('Points à trancher', 'To decide'), d.review.decisions)]) if (x) c.appendChild(x);
  }
  if (d.error) c.appendChild(el('div', 'tool-call-why', d.error));
  const acts = el('div', 'deleg-actions');
  const act = (label, cls, fn, title) => { const b = btn(`work-act ${cls || ''}`, label, title); b.onclick = (e) => { e.stopPropagation(); fn(); }; acts.appendChild(b); };
  if (d.status === 'review') {
    act(t('✓ Valider', '✓ Approve'), 'primary', () => send({ type: 'delegation_approve', id: d.id }));
    act(t('Corriger…', 'Correct…'), '', () => { reworking = d.id; render(); });
  }
  if (d.status === 'failed') act(t('Relancer', 'Retry'), '', () => send({ type: 'delegation_rework', id: d.id, comment: t('Reprends et termine la tâche.', 'Resume and finish the task.') }));
  if (d.status === 'running' || d.status === 'queued') act(t('Arrêter', 'Stop'), '', () => send({ type: 'delegation_cancel', id: d.id }));
  if (d.sessionId && (S.sessions || []).some((s) => s.id === d.sessionId)) act(t('Voir le détail', 'Open'), '', () => { closeWork(); switchTo(d.sessionId); });
  if (['approved', 'failed'].includes(d.status)) act('✕', 'icon', async () => {
    if (await confirmAction({ title: t('Retirer cette tâche ?', 'Remove this task?'), body: reveal(d.title), confirm: t('Retirer', 'Remove'), cancel: t('Garder', 'Keep') })) send({ type: 'delegation_delete', id: d.id });
  }, t('Retirer', 'Remove'));
  c.appendChild(acts);
  if (reworking === d.id) {
    const f = el('form', 'deleg-rework');
    const ta = el('textarea', 'scheduled-form-textarea');
    ta.rows = 3;
    ta.placeholder = t('Ce qu\'il faut corriger ou compléter…', 'What to correct or add…');
    const ok = btn('btn btn-allow', t('Renvoyer', 'Send back'));
    ok.type = 'submit';
    const no = btn('btn btn-deny', t('Annuler', 'Cancel'));
    no.onclick = (e) => { e.stopPropagation(); reworking = null; render(); };
    const row = el('div', 'scheduled-form-actions');
    row.append(no, ok);
    f.append(ta, row);
    f.onclick = (e) => e.stopPropagation();
    f.onsubmit = (e) => { e.preventDefault(); if (!ta.value.trim()) return; send({ type: 'delegation_rework', id: d.id, comment: ta.value.trim() }); reworking = null; render(); };
    c.appendChild(f);
    setTimeout(() => ta.focus(), 0);
  }
  return c;
}

function renderFiches() {
  const files = S.clientFiles || [];
  const intro = el('div', 'work-intro', t(
    'Une fiche par client ou projet, en pseudonymes, dans Confidentiel/Fiches. Claude la lit quand tu parles du client et la tient à jour dans les conversations confidentielles.',
    'One file per client or project, pseudonymised, in Confidentiel/Fiches. Claude reads it when you mention the client and keeps it up to date in confidential conversations.'));
  body.appendChild(intro);
  if (!files.length) {
    body.appendChild(el('div', 'work-empty', t(
      'Aucune fiche pour l\'instant. Dans une conversation confidentielle, dis par exemple « crée la fiche de Client-B ».',
      'No file yet. In a confidential conversation, say for example "create the file for Client-B".')));
    return;
  }
  const open = (S.followups || []).filter((x) => x.status === 'open');
  for (const f of files) {
    const r = el('div', 'work-item work-fiche');
    const main = el('div', 'work-main');
    main.appendChild(el('div', 'work-title', reveal(f.name)));
    const n = open.filter((x) => x.client && x.client.toLowerCase() === f.name.toLowerCase()).length;
    main.appendChild(el('div', 'work-meta', `${t('mise à jour', 'updated')} ${new Date(f.updatedAt).toLocaleDateString(LOCALE ? [LOCALE] : [])}${n ? ` · ${n} ${t('suivi', 'follow-up')}${n > 1 ? 's' : ''}` : ''}`));
    main.onclick = (e) => { e.stopPropagation(); closeWork(); openArtifact(f.path, 'md'); };
    const acts = el('div', 'work-actions');
    const prep = btn('work-act', t('Préparer une réunion', 'Prepare a meeting'));
    prep.onclick = (e) => {
      e.stopPropagation();
      draftPrompt(t(
        `Prépare ma réunion avec ${f.name} : lis sa fiche et ses suivis, puis donne-moi le contexte en 5 lignes, les points ouverts, ce que j'attends d'eux, ce qu'ils attendent de moi, 3 questions à poser et l'objectif de la réunion.`,
        `Prepare my meeting with ${f.name}: read their file and follow-ups, then give me the context in 5 lines, the open points, what I expect from them, what they expect from me, 3 questions to ask and the meeting's goal.`));
    };
    acts.appendChild(prep);
    r.append(main, acts);
    body.appendChild(r);
  }
}

function renderBriefing() {
  const entry = (S.scheduled || []).find((x) => x.name === BRIEFING_NAME);
  body.appendChild(el('div', 'work-intro', t(
    'Chaque lundi à 8 h, Claude lit tes suivis et tes fiches et prépare la semaine : en retard, échéances jour par jour, ce que tu attends, ce qu\'on te doit, et trois points pour ton N+1. Tu reçois la synthèse en notification ; le briefing complet est dans Confidentiel/Briefings.',
    'Every Monday at 8:00, Claude reads your follow-ups and files and prepares the week. You get the gist as a notification; the full briefing is in Confidentiel/Briefings.')));
  const rowEl = el('div', 'work-briefing');
  const sw = btn(`work-switch${entry?.enabled ? ' on' : ''}`, entry ? t('Activé', 'On') : t('Désactivé', 'Off'));
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-checked', entry ? 'true' : 'false');
  sw.onclick = (e) => { e.stopPropagation(); send({ type: 'briefing_set', enabled: !entry }); };
  rowEl.append(el('span', 'work-title', t('Briefing du lundi, 8 h', 'Monday briefing, 8:00')), sw);
  body.appendChild(rowEl);
  if (entry) {
    const now = btn('scheduled-new-btn', t('Le préparer maintenant', 'Run it now'));
    now.onclick = (e) => { e.stopPropagation(); send({ type: 'run_scheduled_now', id: entry.id }); showToast(t('Briefing lancé : la notification arrive dans une minute ou deux.', 'Briefing started: the notification follows in a minute or two.')); };
    body.appendChild(now);
    if (entry.lastRunAt) {
      body.appendChild(el('div', 'work-meta', `${t('Dernier briefing : ', 'Last briefing: ')}${new Date(entry.lastRunAt).toLocaleString(LOCALE ? [LOCALE] : [])}`));
      if (entry.lastSummary) body.appendChild(el('div', 'work-note', reveal(entry.lastSummary)));
    }
  }
}

// ── Open / close ────────────────────────────────────────────────────────────
export function openWork(which = 'followups') {
  tab = which;
  editing = null;
  panel.classList.remove('hidden');
  if (tab === 'fiches') send({ type: 'client_files' });
  render();
}
export function closeWork() {
  if (panel.classList.contains('hidden')) return;
  panel.classList.add('hidden');
  editing = null;
  render();
}
followupsBtn.onclick = (e) => {
  e.stopPropagation();
  if (!panel.classList.contains('hidden') && tab !== 'fiches') closeWork(); else openWork('followups');
};
fichesBtn.onclick = (e) => {
  e.stopPropagation();
  if (!panel.classList.contains('hidden') && tab === 'fiches') closeWork(); else openWork('fiches');
};
reviewBtn.onclick = (e) => {
  e.stopPropagation();
  if (!panel.classList.contains('hidden') && tab === 'review') closeWork(); else openWork('review');
};
document.addEventListener('click', (e) => {
  if (panel.classList.contains('hidden') || !e.target.isConnected) return;
  if (panel.contains(e.target) || followupsBtn.contains(e.target) || fichesBtn.contains(e.target) || reviewBtn.contains(e.target)) return;
  closeWork();
});
registerPanel(panel, closeWork);

// ── Server messages (connection.js) ─────────────────────────────────────────
export function applyFollowups(items) {
  S.followups = Array.isArray(items) ? items : [];
  // Not under a form being filled in: only the badge then.
  if (editing) renderBadge(); else render();
  document.dispatchEvent(new CustomEvent('followups-changed'));
}
export function applyClientFiles(files) {
  S.clientFiles = Array.isArray(files) ? files : [];
  render();
}
export function followupAdded(item) {
  showToast(`${t('Suivi ajouté : ', 'Follow-up added: ')}${reveal(item.title)}`, { action: { label: t('Voir', 'Show'), fn: () => openWork('followups') } });
}
export function followupError(message) {
  showToast(message, { kind: 'warn' });
}
export function scheduledChanged() { if (tab === 'briefing') render(); }
export function applyDelegations(items) {
  S.delegations = Array.isArray(items) ? items : [];
  if (reworking || editing) renderBadge(); else render();
  document.dispatchEvent(new CustomEvent('followups-changed'));
}
/** A task was just delegated from the composer. */
export function delegated() {
  showToast(t('Tâche déléguée : je te préviens quand elle est prête à valider.', 'Task delegated: you will be told when it is ready to review.'), { action: { label: t('Suivre', 'Follow'), fn: () => openWork('review') } });
}
