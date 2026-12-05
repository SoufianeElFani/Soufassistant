/*
 * Suivis (follow-ups) — what was promised, by whom, for when. A manager's
 * mails and meetings are full of them ("je te reviens jeudi", "Tom envoie le
 * devis", "Personne-41 doit 50 000 €"), and they used to stay in the
 * conversation where they were said, with nothing to bring them back.
 *
 * Three kinds:
 *   todo     I owe it to someone            (« je dois… »)
 *   waiting  someone owes it to me          (« j'attends… de X »)
 *   money    an amount to be paid to me     (« X me doit… »)
 *
 * Both sides write here: Claude through the followup_* tools (internal-tools.js),
 * as soon as a mail or a meeting contains an engagement, and the user from the
 * Suivis panel. Each item keeps the conversation it came from, so "Relancer"
 * can reopen the context.
 *
 * Kept in /data (never the Drive). Text goes through the vault's mask first
 * (known names → pseudonyms, nothing new learnt), so a follow-up recorded from
 * an unshielded conversation holds no more than its transcript already did;
 * the browser shows the real names with the reveal map, like the transcript.
 *
 * Once a day at REMINDER_TIME, anything overdue or due today is pushed as one
 * notification (notify.js — and only when no tab is looking at the app).
 */
import { randomUUID } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { writeFileAtomic } from './atomic.js';
import { FOLLOWUPS_FILE } from './config.js';
import { broadcast } from './broadcast.js';
import { log } from './log.js';
import { notify } from './notify.js';
import * as vault from './vault.js';

export const KINDS = ['todo', 'waiting', 'money'];
export const MAX_ITEMS = 500;
export const REMINDER_TIME = { h: 8, m: 30 };
const DAY = 86400000;

export const state = { items: [], lastReminder: '' };

export function load() {
  try {
    if (existsSync(FOLLOWUPS_FILE)) {
      const d = JSON.parse(readFileSync(FOLLOWUPS_FILE, 'utf8'));
      if (Array.isArray(d.items)) state.items = d.items.filter((x) => x && typeof x.id === 'string' && x.title);
      state.lastReminder = typeof d.lastReminder === 'string' ? d.lastReminder : '';
    }
  } catch (e) { console.warn('Could not load follow-ups:', e.message); }
}

function save() {
  try { writeFileAtomic(FOLLOWUPS_FILE, JSON.stringify(state)); }
  catch (e) { console.warn('Could not save follow-ups:', e.message); }
}

export function message() { return { type: 'followups', items: state.items }; }
function changed() { save(); broadcast(message()); }

/** Known names → pseudonyms; a locked vault leaves the text as it is. */
function protect(text) {
  if (!text) return text;
  try { return vault.mask(String(text), { learn: false }); } catch { return String(text); }
}

export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 'YYYY-MM-DD' kept as is; anything else that parses becomes a local date; empty → null. */
export function normDue(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new Error(`Date d'échéance illisible : « ${s} » (format AAAA-MM-JJ).`);
  return localDate(new Date(t));
}

function clean(input, base = {}) {
  const out = { ...base };
  if ('title' in input) {
    const title = protect(String(input.title || '').trim().slice(0, 200));
    if (!title) throw new Error('Un intitulé est requis.');
    out.title = title;
  }
  if ('kind' in input) {
    if (!KINDS.includes(input.kind)) throw new Error(`Type inconnu : ${input.kind} (todo, waiting ou money).`);
    out.kind = input.kind;
  }
  for (const k of ['who', 'client']) if (k in input) out[k] = protect(String(input[k] || '').trim().slice(0, 80)) || '';
  if ('note' in input) out.note = protect(String(input.note || '').trim().slice(0, 1000)) || '';
  if ('due' in input) out.due = normDue(input.due);
  if ('amount' in input) {
    const n = input.amount === '' || input.amount == null ? null : Number(input.amount);
    if (n != null && !Number.isFinite(n)) throw new Error('Montant invalide.');
    out.amount = n;
  }
  if ('status' in input) {
    if (!['open', 'done'].includes(input.status)) throw new Error('Statut : open ou done.');
    out.status = input.status;
    out.doneAt = input.status === 'done' ? (base.doneAt || Date.now()) : null;
  }
  return out;
}

export function list() { return state.items; }

export function add(input, { sessionId = null, source = 'user' } = {}) {
  if (state.items.filter((x) => x.status === 'open').length >= MAX_ITEMS) throw new Error(`Déjà ${MAX_ITEMS} suivis ouverts — clôture-en d'abord.`);
  const item = clean({ kind: 'todo', who: '', client: '', note: '', due: null, amount: null, ...input, status: 'open' });
  if (!item.title) throw new Error('Un intitulé est requis.');
  // The same open engagement recorded twice (a mail pasted again) is one item.
  const dup = state.items.find((x) => x.status === 'open' && x.kind === item.kind && x.title.toLowerCase() === item.title.toLowerCase());
  if (dup) return { item: dup, duplicate: true };
  Object.assign(item, { id: randomUUID().slice(0, 8), sessionId, source, createdAt: Date.now(), updatedAt: Date.now() });
  state.items.unshift(item);
  // Closed items older than 90 days make room.
  const cutoff = Date.now() - 90 * DAY;
  state.items = state.items.filter((x) => x.status === 'open' || (x.doneAt || x.updatedAt) > cutoff);
  changed();
  log('INFO', `follow-up added (${source}): ${item.kind}`);
  return { item, duplicate: false };
}

export function update(id, patch) {
  const item = state.items.find((x) => x.id === id);
  if (!item) throw new Error('Suivi introuvable.');
  Object.assign(item, clean(patch, item), { updatedAt: Date.now() });
  changed();
  return item;
}

export function remove(id) {
  const n = state.items.length;
  state.items = state.items.filter((x) => x.id !== id);
  if (state.items.length !== n) changed();
  return state.items.length !== n;
}

/**
 * Where an open item stands on `today`: overdue, today, week (within 7 days),
 * later, or undated. Pure.
 */
export function bucket(item, today = localDate()) {
  if (!item.due) return 'undated';
  if (item.due < today) return 'overdue';
  if (item.due === today) return 'today';
  const days = Math.round((Date.parse(item.due) - Date.parse(today)) / DAY);
  return days <= 7 ? 'week' : 'later';
}

export function summary(today = localDate()) {
  const open = state.items.filter((x) => x.status === 'open');
  const by = { overdue: 0, today: 0, week: 0, later: 0, undated: 0 };
  for (const x of open) by[bucket(x, today)]++;
  return { open: open.length, ...by };
}

/** A follow-up as one line for the model (the tools' output). */
export function line(x, today = localDate()) {
  const kind = { todo: 'à faire', waiting: 'attendu', money: 'à encaisser' }[x.kind];
  const who = x.who ? ` ${x.kind === 'todo' ? 'pour' : 'de'} ${x.who}` : '';
  const parts = [`[${x.id}] ${kind}${who} — ${x.title}`];
  if (x.client) parts.push(`client ${x.client}`);
  if (x.amount != null) parts.push(`${x.amount.toLocaleString('fr-BE')} €`);
  if (x.due) parts.push(`échéance ${x.due}${x.status === 'open' && bucket(x, today) === 'overdue' ? ' (EN RETARD)' : ''}`);
  if (x.status === 'done') parts.push('clôturé');
  if (x.note) parts.push(`note : ${x.note}`);
  return parts.join(' · ');
}

// ── The daily reminder ──────────────────────────────────────────────────────
let timer = null;

export async function remind(now = new Date()) {
  const today = localDate(now);
  if (state.lastReminder === today) return false;
  if (now.getHours() * 60 + now.getMinutes() < REMINDER_TIME.h * 60 + REMINDER_TIME.m) return false;
  state.lastReminder = today;
  save();
  const s = summary(today);
  if (!s.overdue && !s.today) return false;
  const first = state.items.filter((x) => x.status === 'open' && ['overdue', 'today'].includes(bucket(x, today)))
    .sort((a, b) => a.due.localeCompare(b.due))[0];
  const parts = [];
  if (s.overdue) parts.push(`${s.overdue} en retard`);
  if (s.today) parts.push(`${s.today} pour aujourd'hui`);
  // The notification leaves the house (HA's push): reveal nothing, the pseudonymised title at most.
  return notify('followup', { title: `Suivis : ${parts.join(', ')}`, message: first ? first.title : 'Ouvre le panneau Suivis.' });
}

export function start() {
  if (timer) return;
  timer = setInterval(() => { remind().catch((e) => log('WARN', `follow-up reminder: ${e.message}`)); }, 60000);
  timer.unref?.();
}
export function stop() { clearInterval(timer); timer = null; }
