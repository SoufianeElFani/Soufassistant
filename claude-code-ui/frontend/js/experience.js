/*
 * Simple and expert modes (1.10).
 *
 * Simple (the default) is the assistant: what it does in a sentence, what it
 * made, what it needs from you. It hides what only matters when working on the
 * app itself: token counters, tool names in capitals, raw tool input, the
 * permission and model pickers, the Chat / Code / Cowork pill (the assistant
 * works in Code — full access — unless a Cowork project is picked from ✚),
 * and the composer's separate icons (all reachable from ✚).
 * Expert (Settings) puts every one of those back.
 *
 * Also here: the Settings panel's "Assistant" block — expert switch, the trust
 * rules (trust.js on the server) — and the French labels of the panel.
 */
import { t, FR } from './i18n.js';
import { settingsPanel, permModeSelect } from './dom.js';
import { S } from './state.js';

export const isExpert = () => localStorage.getItem('expertMode') === 'on';

export function applyExperience() {
  const expert = isExpert();
  document.body.classList.toggle('simple-mode', !expert);
  document.body.classList.toggle('expert-mode', expert);
  // Simple mode works in Code (full access) unless this conversation is a Cowork one.
  if (!expert && S.mode === 'chat') document.querySelector('.mode-btn[data-mode="code"]')?.click();
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// ── Settings: the Assistant block ───────────────────────────────────────────
const block = el('div', 'settings-assistant');
block.appendChild(el('div', 'settings-section-title', t('Assistant', 'Assistant')));
const row = el('div', 'settings-row settings-row-toggle');
const lab = el('label', null, t('Mode expert (détails techniques)', 'Expert mode (technical details)'));
lab.htmlFor = 'expert-mode';
const box = el('input', 'settings-toggle');
box.type = 'checkbox';
box.id = 'expert-mode';
box.checked = isExpert();
box.onchange = () => { localStorage.setItem('expertMode', box.checked ? 'on' : 'off'); applyExperience(); };
row.append(lab, box);
block.appendChild(row);
block.appendChild(el('p', 'settings-hint', t(
  'Éteint : tu vois ce que fait l\'assistant en une phrase, ce qu\'il a produit et ce qu\'il attend de toi. Allumé : modèles, jetons, autorisations, commandes brutes.',
  'Off: what the assistant does in a sentence, what it made, what it needs from you. On: models, tokens, permissions, raw commands.')));

const trust = el('div', 'settings-trust');
trust.appendChild(el('div', 'settings-section-title', t('Ce que l\'assistant fait sans demander', 'What the assistant does without asking')));
for (const [label, desc, decision, ask] of [
  [t('Lire', 'Read'), t('fichiers, maison, web, conversations passées', 'files, the house, the web, past conversations'), t('toujours', 'always'), false],
  [t('Créer et modifier dans l\'espace de travail', 'Create and change in the workspace'), t('annulable depuis Modifications', 'undoable from Changes'), t('toujours', 'always'), false],
  [t('Envoyer, publier, supprimer, agir sur la maison', 'Send, publish, delete, act on the house'), t('ha-tools call/reload, rm, git push, WhatsApp…', 'ha-tools call/reload, rm, git push, WhatsApp…'), t('me demander', 'ask me'), true],
]) {
  const r = el('div', 'trust-rule');
  const txt = el('div', 'trust-text');
  txt.append(el('div', 'trust-label', label), el('div', 'trust-desc', desc));
  r.append(txt, el('span', `trust-decision${ask ? ' ask' : ''}`, decision));
  trust.appendChild(r);
}
const trustNote = el('p', 'settings-hint');
const syncTrustNote = () => {
  trustNote.textContent = permModeSelect.value === 'trust'
    ? t('Mode « Confiance » actif.', 'Trust mode is on.')
    : t(`Mode actuel : « ${permModeSelect.selectedOptions[0]?.textContent || permModeSelect.value} » (mode expert). Ces règles s'appliquent en mode Confiance.`, `Current mode: "${permModeSelect.value}" (expert). These rules apply in Trust mode.`);
};
permModeSelect.addEventListener('change', syncTrustNote);
syncTrustNote();
trust.appendChild(trustNote);
block.appendChild(trust);
settingsPanel.prepend(block);

// ── Settings in French ──────────────────────────────────────────────────────
if (FR) {
  const LABELS = {
    'model-select': 'Modèle', 'effort-select': 'Effort de réflexion', 'auto-continue-toggle': 'Reprendre seul après la limite',
    'auto-open-artifacts': 'Ouvrir les livrables automatiquement', 'stream-replies': 'Afficher les réponses pendant l\'écriture',
    'voice-lang': 'Langue de la voix', 'voice-stt': 'Reconnaissance vocale', 'voice-tts': 'Voix de Claude',
    'call-fast': 'Modèle rapide pendant les appels', 'notify-service': 'Notifications', 'notify-reply': 'Quand une réponse est prête',
    'notify-attention': 'Quand Claude a besoin de moi',
  };
  for (const [id, text] of Object.entries(LABELS)) {
    const l = settingsPanel.querySelector(`label[for="${id}"]`);
    if (l) l.textContent = text;
  }
  const test = document.getElementById('notify-test');
  if (test) test.textContent = 'Envoyer un test';
  const opt = permModeSelect.querySelector('option[value="ask"]');
  if (opt) opt.textContent = 'Demander';
}

applyExperience();
