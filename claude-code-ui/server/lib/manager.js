/*
 * The manager's toolkit, as Claude sees it: the rules for a pasted mail
 * (the composer's ✉ Mail button), the follow-up and fiche tools, and the
 * system-prompt section that tells Claude when to use them.
 *
 *   followup_add / followup_list / followup_update     followups.js
 *   client_file_read / client_file_note / client_file_write   client-files.js
 *
 * All run without asking: they only touch the app's own follow-up list and the
 * Fiches folder, and the user sees each one (a toast, the panel's badge).
 * Fiche writes are refused outside a confidential conversation, because the
 * folder is synced to the Drive and must hold pseudonyms only.
 */
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import * as followups from './followups.js';
import * as fiches from './client-files.js';
import { broadcast } from './broadcast.js';
import * as vault from './vault.js';
import * as memoirs from './memoirs.js';

const text = (t) => ({ content: [{ type: 'text', text: t }] });
const fail = (t) => ({ isError: true, content: [{ type: 'text', text: t }] });
const guard = (fn) => async (a) => { try { return await fn(a); } catch (e) { return fail(e.message); } };

export const MANAGER_TOOLS = ['followup_add', 'followup_list', 'followup_update', 'client_file_read', 'client_file_note', 'client_file_write', 'offer_save', 'offer_search', 'dutch_note'];

/**
 * ctx: { key: () => conversation key, confidential: bool, reveal: bool }
 * `reveal`: show real names in tool output (an unshielded chat the user is
 * watching); scheduled and confidential runs keep the pseudonyms.
 */
export function managerTools(ctx = {}) {
  const show = (s) => (ctx.reveal ? safeReveal(s) : s);
  const sessionId = () => { const k = ctx.key?.(); return k && !String(k).startsWith('draft:') && !String(k).includes(':') ? k : null; };
  return [
    tool('followup_add', 'Record a follow-up (engagement) so it is not forgotten: kind "todo" = the user owes something to someone, "waiting" = someone owes something to the user, "money" = an amount someone must pay the user. Use it whenever a mail, meeting or message contains a clear engagement with an owner — without asking first — then mention it in one line. `due` is YYYY-MM-DD when a date or a deadline is known (resolve "jeudi", "fin du mois" against today).',
      { kind: z.enum(['todo', 'waiting', 'money']), title: z.string().min(3).max(200), who: z.string().max(80).optional(), client: z.string().max(80).optional(), due: z.string().max(40).optional(), amount: z.number().optional(), note: z.string().max(1000).optional() },
      guard(async (a) => {
        const { item, duplicate } = followups.add(a, { sessionId: sessionId(), source: 'claude' });
        if (!duplicate) broadcast({ type: 'followup_added', item });
        return text(`${duplicate ? 'Déjà suivi' : 'Suivi ajouté'} : ${show(followups.line(item))}`);
      })),
    tool('followup_list', 'The user\'s follow-ups (open by default), overdue first. Use it to answer "où en est…", "qu\'est-ce que j\'attends de X", before a meeting with someone, or for a briefing.',
      { status: z.enum(['open', 'done', 'all']).optional(), who: z.string().max(80).optional(), client: z.string().max(80).optional() },
      guard(async ({ status = 'open', who, client }) => {
        const today = followups.localDate();
        const has = (v, q) => !q || String(v || '').toLowerCase().includes(String(q).toLowerCase());
        const rows = followups.list()
          .filter((x) => (status === 'all' || x.status === status) && has(show(x.who), who) && has(show(x.client), client))
          .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
        if (!rows.length) return text('Aucun suivi correspondant.');
        const s = followups.summary(today);
        return text(`Aujourd'hui : ${today}. Ouverts : ${s.open} (${s.overdue} en retard, ${s.today} aujourd'hui, ${s.week} dans les 7 jours).\n${rows.map((x) => `- ${show(followups.line(x, today))}`).join('\n')}`);
      })),
    tool('followup_update', 'Change a follow-up by its id (from followup_list / followup_add): close it (status "done") when the user says it is done, paid or received; move its date; reword it.',
      { id: z.string().min(4).max(20), status: z.enum(['open', 'done']).optional(), due: z.string().max(40).optional(), title: z.string().min(3).max(200).optional(), who: z.string().max(80).optional(), note: z.string().max(1000).optional(), amount: z.number().optional() },
      guard(async ({ id, ...patch }) => text(`Suivi mis à jour : ${show(followups.line(followups.update(id, patch)))}`))),
    tool('client_file_read', 'Read the fiche (Markdown file) of a client or project: contacts, history, open offers, amounts, tensions, next steps. Read it before answering about that client or preparing a meeting with them. Without a name: the list of fiches.',
      { name: z.string().max(80).optional() },
      guard(async ({ name }) => {
        const all = fiches.list();
        if (!name) return text(all.length ? all.map((f) => `- ${f.name} (mise à jour ${new Date(f.updatedAt).toISOString().slice(0, 10)})`).join('\n') : 'Aucune fiche pour l\'instant.');
        const md = fiches.read(name);
        if (md == null) return text(`Pas de fiche « ${name} ». Fiches existantes : ${all.map((f) => f.name).join(', ') || 'aucune'}.`);
        return text(show(md));
      })),
    tool('client_file_note', 'Add one dated fact to a client/project fiche\'s Journal (created from the template if missing): a decision, an amount, a contact, a tension, a next step. Pseudonyms only — confidential conversations only.',
      { name: z.string().min(2).max(80), text: z.string().min(3).max(600) },
      guard(async ({ name, text: line }) => {
        if (!ctx.confidential) return fail('Les fiches ne se modifient que dans une conversation confidentielle (bouclier activé) : elles sont synchronisées sur le Drive et ne contiennent que des pseudonymes. Dis-le à l\'utilisateur.');
        return text(`Fiche mise à jour : ${fiches.note(name, line, { today: followups.localDate() })}`);
      })),
    tool('client_file_write', 'Rewrite a client/project fiche whole (Markdown, keep its sections: En bref, Contacts, Offres et projets en cours, Points d\'attention, Prochaines étapes, Journal). Read it first and keep what is still true. Pseudonyms only — confidential conversations only.',
      { name: z.string().min(2).max(80), content: z.string().min(20).max(100000) },
      guard(async ({ name, content }) => {
        if (!ctx.confidential) return fail('Les fiches ne se modifient que dans une conversation confidentielle (bouclier activé). Dis-le à l\'utilisateur.');
        return text(`Fiche enregistrée : ${fiches.replace(name, content)}`);
      })),
    tool('offer_save', 'Record or update an offer in the offers memory (pseudonyms): name, client, domain, lots with hours / rate / amount, total, status (en cours, gagnée, perdue, abandonnée), what the client said, the file. Use it when an offer is finalised, sent, won or lost.',
      { name: z.string().min(3).max(120), client: z.string().max(80).optional(), domain: z.string().max(120).optional(), date: z.string().max(10).optional(),
        lots: z.array(z.object({ name: z.string().max(120), hours: z.number().optional(), rate: z.number().optional(), amount: z.number().optional() })).max(40).optional(),
        total: z.number().optional(), status: z.enum(['en cours', 'gagnée', 'perdue', 'abandonnée']).optional(), feedback: z.string().max(1500).optional(), file: z.string().max(300).optional() },
      guard(async (a) => { const o = memoirs.saveOffer(a); return text(`Offre enregistrée : ${o.name} (${o.status}${o.total ? `, ${o.total.toLocaleString('fr-BE')} €` : ''}).`); })),
    tool('offer_search', 'Look up past offers like a new one (keywords: domain, client, lot names): the closest offers, the hours seen per lot before (avg / min / max) and the win rate. Use it before proposing a breakdown or an estimate, and point out gaps with the history.',
      { query: z.string().max(300) },
      guard(async ({ query: q }) => {
        const r = memoirs.searchOffers(q);
        if (!r.offers.length) return text('Aucune offre comparable dans la mémoire (elle se remplit au fil des offres enregistrées).');
        const lines = r.offers.map((o) => `- ${o.name} · ${o.client || '?'} · ${o.date} · ${o.status}${o.total ? ` · ${o.total.toLocaleString('fr-BE')} €` : ''}\n  ${o.lots.map((l) => `${l.name}: ${l.hours ?? '?'} h${l.rate ? ` × ${l.rate} €` : ''}`).join(' | ')}${o.feedback ? `\n  retour client : ${o.feedback}` : ''}`);
        const stats = r.stats.map((x) => `- ${x.lot} : ${x.avg} h en moyenne (${x.min}–${x.max}, ${x.n} offre${x.n > 1 ? 's' : ''})`);
        return text(`${show(lines.join('\n'))}\n\nHeures par lot :\n${show(stats.join('\n')) || '- —'}${r.winRate != null ? `\nTaux de réussite : ${r.winRate} %` : ''}`);
      })),
    tool('dutch_note', 'Save Dutch corrections or phrases worth learning to the user\'s notebook (wrong → right, why in French). Use it whenever the user writes Dutch, or you write Dutch for them.',
      { entries: z.array(z.object({ wrong: z.string().max(300).optional(), right: z.string().min(1).max(300), why: z.string().max(300).optional() })).min(1).max(10) },
      guard(async ({ entries }) => text(`${memoirs.addDutch(entries)} entrée(s) ajoutée(s) au carnet de néerlandais.`))),
  ];
}

function safeReveal(s) { try { return vault.reveal(s); } catch { return s; } }

/** The system-prompt section: mails, follow-ups, fiches, and how steps are labelled. */
export function managerPrompt({ confidential = false, today = followups.localDate() } = {}) {
  const names = fiches.list().map((f) => f.name);
  return [
    `## Travail de manager (Soufassistant)
Aujourd'hui : ${today}.

### Mails (bouton ✉ Mail)
Un message qui commence par « ✉ Mail à traiter » contient un mail ou un fil collé par l'utilisateur. Réponds court, dans la langue de l'utilisateur (français par défaut), avec exactement ces parties :
**Action attendue de ta part** — oui ou non ; laquelle ; pour quand.
**Qui attend quoi** — une ligne par personne.
**À surveiller** — risques, ton, engagements cachés dans le fil (omets la partie s'il n'y a rien).
**Réponse proposée** — prête à envoyer, dans un bloc \`\`\`text, dans la langue demandée (sinon celle du fil), avec la voix de l'utilisateur : direct, courtois, sans formules creuses.
**Transfert** — seulement si demandé, ou si le sujet revient clairement à quelqu'un de son équipe : un court message de transfert, dans un bloc \`\`\`text.
« résumé seulement » : donne seulement l'action attendue, qui attend quoi et un résumé en trois lignes. « à transférer à X » : la partie Transfert est obligatoire, adressée à X. Une ligne « Ce que je veux répondre » guide la réponse proposée.
Si le fil concerne un client qui a une fiche, lis-la d'abord.
Puis enregistre les engagements (followup_add) et termine par une ligne « Suivis ajoutés : … ».

### Suivis
Dans toute conversation, quand un engagement clair apparaît (l'utilisateur promet quelque chose, attend quelque chose de quelqu'un, ou on lui doit de l'argent), enregistre-le avec followup_add sans demander, puis dis-le en une ligne. Quand il dit qu'une chose est faite, reçue ou payée, clôture-la (followup_update). Pour « où en est… », « qu'est-ce que j'attends de… », ou avant une réunion, consulte followup_list.

### Fiches client / projet
${names.length ? `Fiches existantes : ${names.join(', ')}.` : 'Aucune fiche pour l\'instant.'} Quand un message parle de l'un de ces clients ou projets, lis sa fiche (client_file_read) avant de répondre. ${confidential
    ? 'Après avoir appris quelque chose de durable sur un client ou un projet (contact, décision, montant, tension, prochaine étape), mets sa fiche à jour : client_file_note pour un fait daté, client_file_write pour la restructurer. Crée la fiche d\'un client ou projet qui revient. Pseudonymes uniquement.'
    : 'Ici le bouclier confidentiel est éteint : les fiches sont en lecture seule. Si l\'utilisateur veut en mettre une à jour, dis-lui d\'activer le bouclier.'}

### Contrôle qualité avant envoi
Quand l'utilisateur demande un « contrôle qualité avant envoi » d'un livrable (deck, offre, Excel, mail), vérifie, en ouvrant les fichiers : police Arial partout ; aucun bas de page signé (« Fait par … ») ; chiffres cohérents entre deck, offre et Excel (totaux, heures × taux) ; aucun nom réel dans une version pseudonymisée ; orthographe et grammaire (FR, NL, EN) ; aucun champ « à compléter » ou surligné oublié ; dates et références d'offre à jour. Réponds par une liste ✅ / ⚠️ / ❌, puis propose de corriger les ⚠️ et ❌ en une fois.

### Sources
Quand ta réponse s'appuie sur une fiche, un suivi, un fichier de l'espace de travail ou une conversation passée, cite la source à la fin de la phrase sous la forme [source : chemin/relatif/du/fichier] (chemin relatif à l'espace de travail, cliquable dans l'app) ou [suivi : id] ou [conversation : titre]. N'invente jamais une source.

### Mémoire des offres
Quand une offre est finalisée, envoyée, gagnée ou perdue, enregistre-la (offer_save : lots, heures, taux, total, statut, retour client). Avant de proposer une découpe ou un chiffrage, consulte offer_search et signale les écarts avec l'historique (« l'audit est à 190 h ici, 120 h en moyenne sur tes 5 dernières offres »).

### Néerlandais
Quand l'utilisateur écrit en néerlandais, ou te demande un texte en néerlandais, ajoute à la fin une courte partie « 🇳🇱 À retenir » (2 ou 3 corrections ou tournures, expliquées en français) et enregistre-les avec dutch_note.

### Étapes lisibles
Chaque commande Bash reçoit une \`description\` courte, en français, qui dit en clair ce que fait l'étape (par ex. « Mesurer le temps de chargement des conversations »), jamais la commande elle-même. Quand une étape échoue, dis en une phrase ce qui a échoué et ce que tu fais ensuite.`,
  ].join('\n');
}

// ── Briefing du lundi: a ready-made scheduled task (scheduler.js) ───────────
export const BRIEFING_NAME = 'Briefing du lundi';
export const BRIEFING_CRON = '0 8 * * 1';
export const BRIEFING_PROMPT = `Briefing du lundi matin pour l'utilisateur, manager.
1. Lis ses suivis ouverts (followup_list) et la liste des fiches (client_file_read sans nom) ; ouvre les fiches des clients qui ont un suivi en retard ou dû cette semaine.
2. Écris le briefing en Markdown, 25 lignes au plus, pseudonymes uniquement (n'écris aucun nom réel) :
# Semaine du <date du jour>
**En retard** — chaque suivi en retard, avec une action concrète pour le débloquer.
**Cette semaine** — ce qui arrive à échéance, jour par jour.
**J'attends** — ce que d'autres lui doivent, avec qui relancer en premier.
**À encaisser** — les montants dus, du plus ancien au plus récent.
**Pour le point avec ton N+1** — trois points au plus : avancé, bloqué, décision attendue.
3. Enregistre-le dans Confidentiel/Briefings/AAAA-MM-JJ_Briefing.md (dans l'espace de travail).
4. Termine ta réponse par une seule phrase de synthèse (elle part en notification).`;

/** The briefing entry if it exists (matched by name). */
export function findBriefing(list) { return list.find((t) => t.name === BRIEFING_NAME) || null; }
