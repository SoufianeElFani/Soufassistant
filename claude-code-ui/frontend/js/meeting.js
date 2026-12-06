/*
 * ✚ › Enregistrer une réunion (1.10), and the FR ⇄ NL interpreter.
 *
 * Réunion   the phone (or the PC) listens; every CHUNK_S seconds the audio
 *           goes to Whisper on the box (/api/stt — nothing leaves the house),
 *           and the transcript grows on screen. "Terminer" sends it, with the
 *           MoM template, through the composer: compte rendu, actions as
 *           follow-ups, the recap mail. Chunks are transcribed one after the
 *           other, so a slow Green only delays the text, it never drops it.
 * Interprète someone speaks (NL, or FR); at each pause the sentence is
 *           transcribed, translated (/api/rewrite) and read out in the other
 *           language (/api/tts). One direction at a time, switchable.
 */
import { wsBase, promptInput, inputForm } from './dom.js';
import { toPcm16k } from './voice.js';
import { t } from './i18n.js';
import { showToast } from './toast.js';
import { confidentialFields } from './confidential.js';

export const CHUNK_S = 30;
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const overlay = el('div', 'permission-overlay meeting-overlay hidden');
overlay.id = 'meeting-overlay';
const card = el('div', 'permission-card mail-card meeting-card');
overlay.appendChild(card);
(document.getElementById('confirm-overlay')?.parentNode || document.body).appendChild(overlay);

let mode = 'meeting';          // 'meeting' | 'interpret'
let dir = 'nl-fr';             // interpreter: what is heard → what is said
let rec = null;                // { stream, ctx, proc, chunks, rate, started, timer }
let transcript = [];           // [{ at, text }]
let queue = Promise.resolve();
let pending = 0;

async function stt(pcm, lang) {
  const r = await fetch(`${wsBase}/api/stt?lang=${lang}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: pcm.buffer });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return String(j.text || '').trim();
}

async function openMic() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const sink = ctx.createGain();
  sink.gain.value = 0;
  src.connect(proc); proc.connect(sink); sink.connect(ctx.destination);
  return { stream, ctx, proc, rate: ctx.sampleRate, chunks: [], started: Date.now() };
}

function closeMic() {
  if (!rec) return;
  clearInterval(rec.timer);
  try { rec.proc.disconnect(); } catch { /* gone */ }
  rec.stream.getTracks().forEach((tr) => tr.stop());
  rec.ctx.close().catch(() => {});
  rec = null;
}

/** Hand the audio gathered so far to Whisper, in order. */
function flush(lang, onText) {
  if (!rec || !rec.chunks.length) return;
  const chunks = rec.chunks;
  rec.chunks = [];
  const pcm = toPcm16k(chunks, rec.rate);
  if (pcm.length < 16000 * 0.5) return;
  pending++;
  render();
  queue = queue.then(() => stt(pcm, lang)).then((txt) => { if (txt) onText(txt); })
    .catch((e) => showToast(`${t('Transcription : ', 'Transcription: ')}${e.message}`, { kind: 'warn' }))
    .finally(() => { pending--; render(); });
}

// ── Réunion ─────────────────────────────────────────────────────────────────
async function startMeeting() {
  try { rec = await openMic(); } catch (e) { showToast(t(`Micro indisponible : ${e.message}`, `Microphone unavailable: ${e.message}`), { kind: 'warn' }); return; }
  transcript = [];
  rec.proc.onaudioprocess = (ev) => { if (rec) rec.chunks.push(new Float32Array(ev.inputBuffer.getChannelData(0))); };
  rec.timer = setInterval(() => { flush('fr', addLine); render(); }, CHUNK_S * 1000);
  render();
}
function addLine(text) {
  const mins = rec ? Math.floor((Date.now() - rec.started) / 60000) : null;
  transcript.push({ at: mins, text });
  render();
}
async function stopMeeting() {
  flush('fr', addLine);
  closeMic();
  render();
  await queue;
  const text = transcript.map((x) => x.text).join('\n');
  if (!text.trim()) { showToast(t('Rien n\'a été transcrit.', 'Nothing was transcribed.'), { kind: 'warn' }); return; }
  close();
  promptInput.value = t(
    `🎙 Réunion enregistrée — fais le compte rendu (MoM) : contexte en 3 lignes, décisions, actions (qui / quoi / quand), points ouverts. Enregistre les actions comme suivis, mets à jour la fiche du client s'il y en a une, et propose le mail récapitulatif aux participants.\n\nTranscription :\n"""\n${text}\n"""`,
    `🎙 Recorded meeting — write the minutes, record the actions as follow-ups, draft the recap mail.\n\nTranscript:\n"""\n${text}\n"""`);
  promptInput.dispatchEvent(new Event('input', { bubbles: true }));
  inputForm.requestSubmit();
}

// ── Interprète ──────────────────────────────────────────────────────────────
const LANGS = { 'nl-fr': ['nl', 'fr'], 'fr-nl': ['fr', 'nl'] };
let vad = null;
async function startInterpret() {
  try { rec = await openMic(); } catch (e) { showToast(t(`Micro indisponible : ${e.message}`, `Microphone unavailable: ${e.message}`), { kind: 'warn' }); return; }
  transcript = [];
  vad = { speech: 0, silence: 0 };
  const frameMs = (4096 / rec.rate) * 1000;
  rec.proc.onaudioprocess = (ev) => {
    if (!rec) return;
    const d = ev.inputBuffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
    const loud = Math.sqrt(sum / d.length) > 0.02;
    if (loud) { vad.speech += frameMs; vad.silence = 0; } else vad.silence += frameMs;
    if (vad.speech > 0) rec.chunks.push(new Float32Array(d));
    // a pause after speech, or 15 s of talking: translate what was said
    if ((vad.speech > 600 && vad.silence > 900) || vad.speech > 15000) {
      const [from, to] = LANGS[dir];
      vad.speech = 0; vad.silence = 0;
      flush(from, (txt) => translate(txt, to));
    } else if (!vad.speech) rec.chunks = [];
  };
  render();
}
async function translate(text, to) {
  const style = to === 'nl' ? 'nl' : 'fr';
  try {
    const r = await fetch(`${wsBase}/api/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, style, ...confidentialFields() }) }).then((x) => x.json());
    if (!r.ok) throw new Error(r.error);
    transcript.push({ heard: text, said: r.text });
    render();
    const audio = await fetch(`${wsBase}/api/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: r.text, lang: to }) });
    if (audio.ok) { const a = new Audio(URL.createObjectURL(await audio.blob())); a.play().catch(() => {}); }
  } catch (e) { showToast(`${t('Traduction : ', 'Translation: ')}${e.message}`, { kind: 'warn' }); }
}

// ── The card ────────────────────────────────────────────────────────────────
function render() {
  card.innerHTML = '';
  const head = el('div', 'card-head');
  head.appendChild(el('h3', 'perm-title', mode === 'meeting' ? t('Enregistrer une réunion', 'Record a meeting') : t('Interprète', 'Interpreter')));
  card.appendChild(head);
  const seg = el('div', 'seg');
  for (const [id, label] of [['meeting', t('Réunion', 'Meeting')], ['interpret', t('Interprète FR ⇄ NL', 'Interpreter FR ⇄ NL')]]) {
    const b = el('button', `seg-btn${mode === id ? ' active' : ''}`, label);
    b.type = 'button';
    b.disabled = !!rec;
    b.onclick = (e) => { e.stopPropagation(); mode = id; transcript = []; render(); };
    seg.appendChild(b);
  }
  card.appendChild(seg);
  if (mode === 'interpret') {
    const d = el('div', 'seg');
    for (const [id, label] of [['nl-fr', t('J\'entends NL → je dis FR', 'Hear NL → say FR')], ['fr-nl', t('J\'entends FR → je dis NL', 'Hear FR → say NL')]]) {
      const b = el('button', `seg-btn${dir === id ? ' active' : ''}`, label);
      b.type = 'button';
      b.onclick = (e) => { e.stopPropagation(); dir = id; render(); };
      d.appendChild(b);
    }
    card.appendChild(d);
  }
  card.appendChild(el('p', 'work-intro', mode === 'meeting'
    ? t(`La transcription se fait sur ta box (Whisper), par morceaux de ${CHUNK_S} s. À la fin : compte rendu, suivis, fiche client et mail récapitulatif.`, 'Transcribed on your box, then minutes, follow-ups and recap mail.')
    : t('Pose le téléphone entre vous. À chaque pause, la phrase est traduite et lue à voix haute.', 'Put the phone between you; each sentence is translated aloud.')));
  const live = el('div', 'meeting-live');
  if (rec) {
    const secs = Math.floor((Date.now() - rec.started) / 1000);
    live.appendChild(el('div', 'meeting-rec', `● ${t('Enregistrement', 'Recording')} ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}${pending ? ` · ${t('transcription…', 'transcribing…')}` : ''}`));
  }
  const box = el('div', 'meeting-transcript');
  for (const x of transcript.slice(-40)) {
    if (x.said) { box.appendChild(el('div', 'meeting-heard', x.heard)); box.appendChild(el('div', 'meeting-said', x.said)); }
    else box.appendChild(el('div', 'meeting-line', `${x.at != null ? `[${x.at} min] ` : ''}${x.text}`));
  }
  if (!transcript.length) box.appendChild(el('div', 'work-empty', rec ? t('J\'écoute…', 'Listening…') : t('Prêt.', 'Ready.')));
  live.appendChild(box);
  card.appendChild(live);
  setTimeout(() => { box.scrollTop = box.scrollHeight; }, 0);
  const acts = el('div', 'perm-buttons');
  const cancel = el('button', 'btn btn-deny', rec ? t('Abandonner', 'Discard') : t('Fermer', 'Close'));
  cancel.type = 'button';
  cancel.onclick = (e) => { e.stopPropagation(); closeMic(); transcript = []; close(); };
  const go = el('button', 'btn btn-allow', rec ? (mode === 'meeting' ? t('Terminer et faire le compte rendu', 'Finish and write the minutes') : t('Arrêter', 'Stop')) : t('Démarrer', 'Start'));
  go.type = 'button';
  go.onclick = (e) => {
    e.stopPropagation();
    if (!rec) (mode === 'meeting' ? startMeeting : startInterpret)();
    else if (mode === 'meeting') stopMeeting();
    else { closeMic(); render(); }
  };
  acts.append(cancel, go);
  card.appendChild(acts);
}

let ticker = null;
export function openMeeting(which = 'meeting') {
  mode = which;
  render();
  overlay.classList.remove('hidden');
  clearInterval(ticker);
  ticker = setInterval(() => { if (rec && !overlay.classList.contains('hidden')) render(); }, 1000);
}
function close() { overlay.classList.add('hidden'); clearInterval(ticker); }
overlay.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === overlay && !rec) close(); });
