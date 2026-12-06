/*
 * What a reply leads to (1.10).
 *
 *   actions    under each finished reply: Copier, the reply ready to send
 *              (its first ```text block), Créer les suivis, En deck Equans,
 *              En offre Word, Vérifier avant envoi (when it mentions an Office
 *              file), Plus court, Approfondir — each one a click instead of
 *              "fais-moi maintenant le slide de ça"
 *   feedback   👍 / 👎 with a reason (assistant.js learns from repeats)
 *   reformuler select text in a reply or in the message box → a bar of styles
 *              (plus diplomate, plus ferme, plus court, C-level, NL, EN); in the
 *              box the selection is replaced in place, in a reply the result
 *              shows under it to copy
 */
import { S } from './state.js';
import { promptInput, inputForm, messagesEl, wsBase } from './dom.js';
import { t } from './i18n.js';
import { showToast } from './toast.js';
import { confidentialFields } from './confidential.js';
import { copyText } from './links.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const send = (msg) => { if (S.ws && S.isConnected) S.ws.send(JSON.stringify(msg)); };

/** Send a prompt through the composer (so the confidential check runs as usual). */
export function sendPrompt(text) {
  promptInput.value = text;
  promptInput.dispatchEvent(new Event('input', { bubbles: true }));
  inputForm.requestSubmit();
}

async function copy(text) {
  if (await copyText(text)) showToast(t('Copié.', 'Copied.'), { timeout: 2500 });
  else showToast(t('Copie impossible ici : sélectionne le texte.', 'Cannot copy here: select the text.'), { kind: 'warn' });
}

/** The first ```text block of a reply: the mail or message ready to send. Pure. */
export function readyText(md) {
  const m = /```(?:text|txt|mail)?\n([\s\S]*?)```/.exec(String(md || ''));
  return m ? m[1].trim() : '';
}

/** Which actions a reply gets. Pure. */
export function actionsFor(md) {
  const s = String(md || '');
  const a = ['copy'];
  if (readyText(s)) a.push('ready');
  if (/\.(pptx|docx|xlsx)\b/i.test(s)) a.push('qa');
  a.push('followups', 'deck', 'offer', 'shorter', 'deeper');
  return a;
}

const PROMPTS = {
  followups: () => t('Enregistre comme suivis les engagements de ta réponse ci-dessus (qui, quoi, pour quand).', 'Record the engagements in your reply above as follow-ups.'),
  deck: () => t('Transforme ta réponse ci-dessus en présentation au format Equans (skill deck-equans), prête à présenter.', 'Turn your reply above into an Equans-format deck.'),
  offer: () => t('Transforme ta réponse ci-dessus en offre Word Equans (skill offre-equans-docx), champs à compléter surlignés.', 'Turn your reply above into an Equans Word offer.'),
  qa: () => t('Contrôle qualité avant envoi du ou des livrables de ta réponse ci-dessus.', 'Quality check, before sending, of the deliverable(s) in your reply above.'),
  shorter: () => t('Refais ta réponse ci-dessus en deux fois plus court, l\'essentiel seulement.', 'Redo your reply above half as long.'),
  deeper: () => t('Approfondis ta réponse ci-dessus : détails, exemples concrets, chiffres, sources.', 'Go deeper on your reply above: details, examples, figures, sources.'),
};
const LABELS = {
  copy: t('Copier', 'Copy'), ready: t('Copier la réponse prête', 'Copy the ready reply'), followups: t('Créer les suivis', 'Create follow-ups'),
  deck: t('En deck Equans', 'As an Equans deck'), offer: t('En offre Word', 'As a Word offer'), qa: t('Vérifier avant envoi', 'Check before sending'),
  shorter: t('Plus court', 'Shorter'), deeper: t('Approfondir', 'Go deeper'),
};
const REASONS = [['long', t('Trop long', 'Too long')], ['tone', t('Mauvais ton', 'Wrong tone')], ['wrong', t('Inexact', 'Wrong')], ['vague', t('Trop vague', 'Too vague')]];

/** The bar under one reply bubble. */
export function actionBar(bubble) {
  const content = bubble.querySelector('.bubble-content');
  const md = () => content?._rawMd || content?.textContent || '';
  const bar = el('div', 'reply-actions');
  for (const id of actionsFor(md())) {
    const b = el('button', `reply-act act-${id}`, LABELS[id]);
    b.type = 'button';
    b.onclick = (e) => {
      e.stopPropagation();
      if (id === 'copy') copy(md());
      else if (id === 'ready') copy(readyText(md()));
      else sendPrompt(PROMPTS[id]());
    };
    bar.appendChild(b);
  }
  const fb = el('span', 'reply-feedback');
  const up = el('button', 'reply-vote', '👍');
  const down = el('button', 'reply-vote', '👎');
  for (const b of [up, down]) b.type = 'button';
  up.title = t('Bonne réponse', 'Good reply');
  down.title = t('À améliorer', 'Could be better');
  const vote = (value, reason) => {
    send({ type: 'feedback', value, reason, sessionId: S.activeSessionId, excerpt: md().slice(0, 160) });
    fb.innerHTML = '';
    fb.appendChild(el('span', 'reply-thanks', value === 'up' ? t('Merci !', 'Thanks!') : t('Noté, j\'en tiendrai compte.', 'Noted.')));
  };
  up.onclick = (e) => { e.stopPropagation(); vote('up', 'good'); };
  down.onclick = (e) => {
    e.stopPropagation();
    fb.innerHTML = '';
    for (const [r, l] of REASONS) {
      const c = el('button', 'reply-reason', l);
      c.type = 'button';
      c.onclick = (ev) => { ev.stopPropagation(); vote('down', r); };
      fb.appendChild(c);
    }
  };
  fb.append(up, down);
  bar.appendChild(fb);
  return bar;
}

/** A turn ended: the last reply since the last prompt gets its bar (once). */
export function attachReplyActions() {
  const kids = [...messagesEl.children];
  let lastUser = -1;
  kids.forEach((k, i) => { if (k.classList.contains('bubble-user')) lastUser = i; });
  const reply = kids.slice(lastUser + 1).reverse().find((k) => k.classList.contains('bubble-assistant'));
  if (!reply || reply.querySelector(':scope > .reply-actions')) return;
  if (!(reply.querySelector('.bubble-content')?.textContent || '').trim()) return;
  reply.appendChild(actionBar(reply));
}

/** After a whole transcript is rebuilt: every turn's last reply gets its bar. */
export function attachAllReplyActions() {
  const kids = [...messagesEl.children];
  let last = null;
  const flush = () => { if (last && !last.querySelector(':scope > .reply-actions') && (last.querySelector('.bubble-content')?.textContent || '').trim()) last.appendChild(actionBar(last)); last = null; };
  for (const k of kids) {
    if (k.classList.contains('bubble-user')) flush();
    else if (k.classList.contains('bubble-assistant')) last = k;
  }
  if (!S.isRunning) flush();
}

// ── Reformuler: a bar on a selection ────────────────────────────────────────
const STYLES = [['diplomate', t('Plus diplomate', 'More diplomatic')], ['ferme', t('Plus ferme', 'Firmer')], ['court', t('Plus court', 'Shorter')],
  ['clevel', 'C-level'], ['nl', 'NL'], ['en', 'EN'], ['fr', 'FR']];
const pop = el('div', 'rewrite-bar hidden');
pop.setAttribute('role', 'toolbar');
document.body.appendChild(pop);
let target = null;   // { kind: 'box', start, end } | { kind: 'reply', text, anchor }

async function rewrite(style) {
  const tgt = target;
  if (!tgt) return;
  const text = tgt.kind === 'box' ? promptInput.value.slice(tgt.start, tgt.end) : tgt.text;
  pop.innerHTML = '';
  pop.appendChild(el('span', 'rewrite-wait', t('Reformulation…', 'Rewriting…')));
  try {
    const r = await fetch(`${wsBase}/api/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, style, ...confidentialFields() }) }).then((x) => x.json());
    if (!r.ok) throw new Error(r.error || 'erreur');
    if (tgt.kind === 'box') {
      promptInput.setRangeText(r.text, tgt.start, tgt.end, 'select');
      promptInput.dispatchEvent(new Event('input', { bubbles: true }));
      hide();
    } else {
      pop.innerHTML = '';
      const out = el('div', 'rewrite-out', r.text);
      const c = el('button', 'reply-act', t('Copier', 'Copy'));
      c.type = 'button';
      c.onclick = (e) => { e.stopPropagation(); copy(r.text); hide(); };
      pop.append(out, c);
    }
  } catch (e) {
    hide();
    showToast(`${t('Reformulation impossible : ', 'Could not rewrite: ')}${e.message}`, { kind: 'warn' });
  }
}

function show(x, y) {
  pop.innerHTML = '';
  pop.appendChild(el('span', 'rewrite-label', t('Reformuler', 'Rewrite')));
  for (const [id, label] of STYLES) {
    const b = el('button', 'rewrite-style', label);
    b.type = 'button';
    b.onmousedown = (e) => e.preventDefault();   // keep the selection
    b.onclick = (e) => { e.stopPropagation(); rewrite(id); };
    pop.appendChild(b);
  }
  pop.classList.remove('hidden');
  const w = pop.offsetWidth;
  pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2))}px`;
  pop.style.top = `${Math.max(8, y - pop.offsetHeight - 10)}px`;
}
function hide() { pop.classList.add('hidden'); target = null; }

function check() {
  // The message box
  if (document.activeElement === promptInput) {
    const { selectionStart: a, selectionEnd: b } = promptInput;
    if (b - a >= 12) {
      target = { kind: 'box', start: a, end: b };
      const r = promptInput.getBoundingClientRect();
      show(r.left + r.width / 2, r.top);
      return;
    }
  }
  // A reply
  const sel = window.getSelection();
  const text = sel && !sel.isCollapsed ? sel.toString().trim() : '';
  const node = sel?.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
  if (text.length >= 12 && node?.closest?.('.bubble-assistant .bubble-content, .bubble-user .bubble-content')) {
    target = { kind: 'reply', text };
    const r = sel.getRangeAt(0).getBoundingClientRect();
    show(r.left + r.width / 2, r.top);
    return;
  }
  if (!pop.contains(document.activeElement)) hide();
}
document.addEventListener('mouseup', (e) => { if (!pop.contains(e.target)) setTimeout(check, 0); });
document.addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift') setTimeout(check, 0); });
document.addEventListener('touchend', (e) => { if (!pop.contains(e.target)) setTimeout(check, 350); });
document.addEventListener('mousedown', (e) => { if (!pop.contains(e.target)) hide(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
