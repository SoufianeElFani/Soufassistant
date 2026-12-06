/*
 * Two memories that grow with use (1.10):
 *
 *   offers  every finished offer, pseudonymised: client, lots (hours, rate,
 *           amount), total, status (en cours / gagnée / perdue), what the
 *           client said. For a new quote Claude looks up the history
 *           (offer_search) and points out gaps ("audit: 190 h here, 120 h on
 *           average over your last 5 offers").
 *   dutch   the Dutch the user writes: each correction or phrase worth keeping
 *           (wrong → right, why), for the notebook and the weekly quiz.
 *
 * /data, masked with the vault like the follow-ups.
 */
import path from 'path';
import { randomUUID } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { writeFileAtomic } from './atomic.js';
import { DATA_DIR } from './config.js';
import { broadcast } from './broadcast.js';
import * as vault from './vault.js';

const FILE = () => path.join(DATA_DIR, 'memoirs.json');
let state = null;
function load() {
  if (state) return state;
  try { state = existsSync(FILE()) ? JSON.parse(readFileSync(FILE(), 'utf8')) : {}; } catch { state = {}; }
  state.offers ||= [];
  state.dutch ||= [];
  return state;
}
function save() { writeFileAtomic(FILE(), JSON.stringify(state, null, 1)); }
export function reset() { state = null; }
const protect = (t) => { try { return vault.mask(String(t ?? ''), { learn: false }); } catch { return String(t ?? ''); } };
export function message() { const s = load(); return { type: 'memoirs', offers: s.offers, dutch: s.dutch }; }
const changed = () => { save(); broadcast(message()); };

// ── Offers ──────────────────────────────────────────────────────────────────
export const OFFER_STATUS = ['en cours', 'gagnée', 'perdue', 'abandonnée'];
export function offers() { return load().offers; }

export function saveOffer(input = {}) {
  const s = load();
  const name = protect(String(input.name || '').trim()).slice(0, 120);
  if (!name) throw new Error('Nom de l\'offre requis.');
  const lots = (Array.isArray(input.lots) ? input.lots : []).slice(0, 40).map((l) => {
    const hours = l.hours == null ? null : Number(l.hours);
    const rate = l.rate == null ? null : Number(l.rate);
    const amount = l.amount != null ? Number(l.amount) : hours != null && rate != null ? hours * rate : null;
    return { name: protect(String(l.name || '').trim()).slice(0, 120), hours, rate, amount };
  }).filter((l) => l.name);
  const status = OFFER_STATUS.includes(input.status) ? input.status : 'en cours';
  const total = input.total != null ? Number(input.total) : lots.reduce((n, l) => n + (l.amount || 0), 0) || null;
  const existing = s.offers.find((o) => (input.id && o.id === input.id) || o.name.toLowerCase() === name.toLowerCase());
  const data = {
    name, client: protect(input.client || '').slice(0, 80), date: input.date || new Date().toISOString().slice(0, 10),
    domain: protect(input.domain || '').slice(0, 120), lots, total, status,
    feedback: protect(input.feedback || '').slice(0, 1500), file: String(input.file || '').slice(0, 300), updatedAt: Date.now(),
  };
  if (existing) Object.assign(existing, Object.fromEntries(Object.entries(data).filter(([k, v]) => !(k !== 'status' && (v === '' || v == null || (Array.isArray(v) && !v.length))))));
  else s.offers.unshift({ id: randomUUID().slice(0, 8), createdAt: Date.now(), ...data });
  changed();
  return existing || s.offers[0];
}

export function setOfferStatus(id, status) {
  const o = load().offers.find((x) => x.id === id);
  if (!o) throw new Error('Offre introuvable.');
  if (!OFFER_STATUS.includes(status)) throw new Error('Statut inconnu.');
  o.status = status;
  o.updatedAt = Date.now();
  changed();
}
export function deleteOffer(id) { const s = load(); s.offers = s.offers.filter((o) => o.id !== id); changed(); }

const words = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 3);
/**
 * Offers like a query, best first, and per lot name the hours seen before.
 * Pure on the list.
 */
export function searchOffers(q, list = offers()) {
  const qw = new Set(words(q));
  const scored = list.map((o) => {
    const ow = words(`${o.name} ${o.client} ${o.domain} ${o.lots.map((l) => l.name).join(' ')}`);
    return { o, score: ow.filter((w) => qw.has(w)).length };
  }).filter((x) => x.score > 0 || !qw.size).sort((a, b) => b.score - a.score || b.o.updatedAt - a.o.updatedAt);
  const lotStats = {};
  for (const { o } of scored) for (const l of o.lots) {
    if (l.hours == null) continue;
    const k = words(l.name).slice(0, 3).join(' ') || l.name.toLowerCase();
    (lotStats[k] ||= []).push(l.hours);
  }
  const stats = Object.entries(lotStats).map(([lot, hs]) => ({ lot, n: hs.length, avg: Math.round(hs.reduce((a, b) => a + b, 0) / hs.length), min: Math.min(...hs), max: Math.max(...hs) }));
  const won = list.filter((o) => o.status === 'gagnée').length;
  const decided = list.filter((o) => ['gagnée', 'perdue'].includes(o.status)).length;
  return { offers: scored.slice(0, 8).map((x) => x.o), stats, winRate: decided ? Math.round((won / decided) * 100) : null };
}

// ── Dutch notebook ──────────────────────────────────────────────────────────
export function dutch() { return load().dutch; }
export function addDutch(entries = []) {
  const s = load();
  let n = 0;
  for (const e of entries.slice(0, 10)) {
    const right = protect(String(e.right || '').trim()).slice(0, 300);
    if (!right) continue;
    const wrong = protect(String(e.wrong || '').trim()).slice(0, 300);
    if (s.dutch.some((x) => x.right.toLowerCase() === right.toLowerCase())) continue;
    s.dutch.unshift({ id: randomUUID().slice(0, 8), at: Date.now(), wrong, right, why: protect(String(e.why || '').trim()).slice(0, 300), seen: 0 });
    n++;
  }
  s.dutch = s.dutch.slice(0, 500);
  if (n) changed();
  return n;
}
export function deleteDutch(id) { const s = load(); s.dutch = s.dutch.filter((x) => x.id !== id); changed(); }
