/*
 * Réunions du jour et briefs (1.10).
 *
 * When Google Calendar is connected (Hub › Connecteurs), the day's meetings
 * show on the home screen, and BRIEF_BEFORE_MIN minutes before each one a short
 * brief is written: who, what was said last time, open follow-ups with them,
 * the client's fiche, three questions to ask. It is pushed as a notification
 * and kept on the meeting (the home screen's "Brief" button). Without the
 * connector this module does nothing.
 *
 * Briefs only use what is already on this box (follow-ups, fiches) plus the
 * event itself, and are written in pseudonyms when the vault knows the names.
 */
import path from 'path';
import { existsSync, readFileSync } from 'fs';
import { writeFileAtomic } from './atomic.js';
import { DATA_DIR } from './config.js';
import { broadcast } from './broadcast.js';
import { log } from './log.js';
import { notify } from './notify.js';
import * as google from './google.js';
import * as followups from './followups.js';
import * as fiches from './client-files.js';
import { quick, profilePrompt } from './assistant.js';
import * as vault from './vault.js';

export const BRIEF_BEFORE_MIN = 30;
const FILE = () => path.join(DATA_DIR, 'meetings.json');
let state = null;
let timer = null;
let today = [];

function load() {
  if (state) return state;
  try { state = existsSync(FILE()) ? JSON.parse(readFileSync(FILE(), 'utf8')) : {}; } catch { state = {}; }
  state.briefs ||= {};
  return state;
}
function save() { writeFileAtomic(FILE(), JSON.stringify(state)); }
const mask = (t) => { try { return vault.mask(String(t), { learn: false }); } catch { return String(t); } };

export function message() {
  const b = load().briefs;
  return { type: 'meetings', connected: google.googleConnected(), items: today.map((e) => ({ ...e, brief: b[e.id]?.text || null })) };
}

/** Which follow-ups and fiches concern an event (its title, attendees). Pure on the inputs. */
export function related(event, items, files) {
  const words = `${event.title} ${(event.attendees || []).join(' ')} ${event.description || ''}`.toLowerCase();
  const hit = (v) => v && v.length > 2 && words.includes(String(v).toLowerCase());
  return {
    followups: items.filter((x) => x.status === 'open' && (hit(x.who) || hit(x.client))),
    fiches: files.filter((f) => hit(f.name)),
  };
}

export async function brief(event) {
  const r = related({ ...event, title: mask(event.title), attendees: event.attendees.map(mask), description: mask(event.description) }, followups.list(), fiches.list());
  const fichesText = r.fiches.map((f) => `### Fiche ${f.name}\n${(fiches.read(f.name) || '').slice(0, 4000)}`).join('\n\n');
  const prompt = `Réunion : ${mask(event.title)} — ${event.start}${event.location ? ` — ${mask(event.location)}` : ''}
Participants : ${event.attendees.map(mask).join(', ') || 'non précisés'}
Description : ${mask(event.description) || '—'}

Suivis ouverts liés :
${r.followups.map((x) => `- ${followups.line(x)}`).join('\n') || '- aucun'}

${fichesText || 'Aucune fiche liée.'}

Écris le brief de cette réunion en 8 lignes au plus, en Markdown : **Qui** · **Contexte** (ce qui s'est passé, d'après les fiches et suivis) · **Points ouverts** (ce que j'attends d'eux, ce qu'ils attendent de moi) · **3 questions à poser** · **Objectif de la réunion**. N'invente rien : dis « inconnu » si l'information manque.`;
  return quick(prompt, { system: `Tu prépares les réunions d'un manager.\n\n${profilePrompt({ confidential: true })}`, timeout: 90000 });
}

export async function tick(now = new Date()) {
  if (!google.googleConnected()) { if (today.length) { today = []; broadcast(message()); } return; }
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setDate(end.getDate() + 1);
  try { today = (await google.eventsBetween(start, end)).filter((e) => !e.allDay); } catch (e) { log('WARN', `meetings: ${e.message}`); return; }
  const s = load();
  for (const e of today) {
    const mins = (Date.parse(e.start) - now.getTime()) / 60000;
    if (mins > 0 && mins <= BRIEF_BEFORE_MIN && !s.briefs[e.id]) {
      try {
        const text = await brief(e);
        s.briefs[e.id] = { at: Date.now(), text };
        save();
        notify('meeting', { title: `Dans ${Math.round(mins)} min : ${mask(e.title)}`, message: 'Le brief est prêt dans Soufassistant.' });
      } catch (err) { log('WARN', `meeting brief: ${err.message}`); }
    }
  }
  // Briefs older than 3 days go.
  for (const [id, b] of Object.entries(s.briefs)) if (Date.now() - b.at > 3 * 864e5) delete s.briefs[id];
  broadcast(message());
}

/** On demand (the home screen's Brief button): write it now. */
export async function briefNow(id) {
  const e = today.find((x) => x.id === id);
  if (!e) throw new Error('Réunion introuvable.');
  const text = await brief(e);
  load().briefs[e.id] = { at: Date.now(), text };
  save();
  broadcast(message());
  return text;
}

export function start() {
  if (timer) return;
  setTimeout(() => tick().catch(() => {}), 20000).unref?.();
  timer = setInterval(() => tick().catch((e) => log('WARN', `meetings: ${e.message}`)), 5 * 60000);
  timer.unref?.();
}
