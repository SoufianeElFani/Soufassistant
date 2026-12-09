## 1.11.0
**Model independence: the assistant no longer depends on Claude.** If your company's IT imposes another provider, or the Claude subscription stops, you switch in one place and keep everything else: skills, tools, memory, Suivis, conversations.

**Hub › Modèle**
- Choose what the assistant runs on: Claude (the default, unchanged), OpenRouter (Gemini, GPT, Llama, Qwen, free models…), DeepSeek, Ollama on another PC, any Anthropic-compatible address, or, through the built-in LiteLLM gateway, OpenAI, Google Gemini, Azure OpenAI and about a hundred other providers.
- Two models: a main one (conversations, Assist, delegated and scheduled tasks) and a fast one (titles, memory review). Every model choice the app makes, including the one a browser remembered, is translated to these two.
- No Claude sign-in is needed while another provider is active. The model picker shows that provider's models; switching back to Claude restores the usual list.
- Keys stay on the box (0600 under /data) and never reach the browser. While on another provider, nothing is sent to Anthropic (no telemetry or update checks).
- LiteLLM installs itself on first use (a few minutes, once), into /data, and is left out of backups.

**Test de portabilité**
- Five typical requests sent to the active model, each checked: answer, read a file, use ha-tools, use one of Soufassistant's tools, know its skills. Read-only. The last report stays visible, so you know in advance what would still work.

**A standard MCP server for other assistants**
- Off by default. When turned on, Suivis, client fiches (read-only), the offers memory, the Dutch notebook and search in past conversations are served over standard MCP (port 7682, with a token), along with your working rules. GitHub Copilot in VS Code, Codex, Gemini CLI or ChatGPT can then use the same data.
- No browser, mail, WhatsApp, publishing or Home Assistant actions through it.
- A button copies the ready-made `.vscode/mcp.json`.

**Under the hood**
- Every call to the agent engine goes through one module (`server/lib/engine.js`). If the engine itself ever has to change, that is the one file to replace.
- Skills are also visible in `~/.agents/skills`, the shared location other agents read.

## 1.10.1
**The side menu scrolls on a phone.**
- Since the *Travail* entries were added, the menu was taller than a phone screen, and its bottom (Réglages, plan usage) was cut off. It now scrolls, on a phone and on a short laptop screen. The recent conversations shrink first and keep their own scroll.

## 1.10.0
**From a chat tool to an assistant: you delegate, it works on its own, and it comes back to you only to validate or decide.**

**Délégation and « À valider »**
- *✚ › Déléguer une tâche* takes a brief and an optional deadline. The assistant works on its own, in the background, on its own conversation.
- It keeps a plan you can follow (progress bar, step in progress) and asks nothing: it takes the most reasonable assumption and notes it.
- It never sends, publishes, deletes or acts on the house. Anything like that ends up in « Points à trancher ».
- The result arrives in *Travail › À valider* with a summary, the deliverables (open in the viewer), the assumptions it made and the points to decide. You *Valider*, *Corriger* (your comment resumes the same work) or open the conversation.
- A notification tells you when it is ready. Two tasks run at once and the others wait their turn.

**Confiance, the new default permission mode**
- Three plain rules replace a prompt per tool. Reading (files, the house, the web) always goes ahead. Creating and changing files in the workspace always goes ahead, and can be undone from Changes. Sending, publishing, deleting or acting on the house (ha-tools call / reload, rm, git push, WhatsApp…) always asks first.
- The rules are shown in Settings. A stored « Ask » becomes « Confiance » once.

**A simpler interface**
- *Mode simple* is on by default. It hides token counters, tool names in capitals, raw commands, the model and permission pickers, and the Chat / Code / Cowork pill. Turn on *Mode expert* in Settings to see them all again.
- The message box keeps only ✚, the confidential pill and dictation. ✚ holds named actions: attach, mail, delegate, record a meeting, FR ⇄ NL interpreter, prepare a meeting, templates, roles.
- The shield is now a labelled pill: « Confidentiel » or « Ouvert ».

**Aujourd'hui, the home screen as a day board**
- *Next steps*: up to three concrete actions, such as « Valider … » or « Relancer Personne-41 (50 000 €, 5 j de retard) ».
- What is waiting for you in À valider, the delegated tasks in progress, the follow-ups that are overdue or due today.
- With Google Calendar connected, the day's meetings, each with a brief.
- Then the quick actions: mail, delegate, record or prepare a meeting, presentation, house.

**Replies that lead somewhere**
- Under every reply: *Copier*, *Copier la réponse prête* (the mail ready to send), *Créer les suivis*, *En deck Equans*, *En offre Word*, *Vérifier avant envoi* (a quality check: Arial, no signed footer, figures consistent across the deck, offer and Excel, no real names in a pseudonymised version, spelling, nothing left to fill in), *Plus court* and *Approfondir*.
- 👍 / 👎 with a reason (too long, wrong tone, inexact, too vague). The same reason given three times becomes a standing preference.
- **Reformuler**: select text in a reply or in the message box to get *Plus diplomate · Plus ferme · Plus court · C-level · NL · EN · FR*. In the box, the text is replaced in place. In a confidential conversation, names are masked before and revealed after.
- **Sources**: when a reply relies on a fiche, a follow-up or a workspace file, it cites it, and the citation opens the file.

**Modèles**
- Type « / » to get your templates, or open *✚ › Modèles*.
- The list starts with Compte rendu (MoM), Relance, Challenger une offre, Go / No-Go marché, Message à mon N+2, Point avec mon N+1, Arguments ligne par ligne and Relevé du compteur gaz.
- You can add, edit or delete templates, or save the message you are typing as a new one.

**Mon assistant**, a new entry under Travail
- *Profil*, « Ce que je sais de toi »: role, team, managers and the tone for each, active clients, writing style, rules. It is used in every reply, masked in confidential conversations. *Proposer un brouillon* writes a first version from the memory, the roles and your instructions.
- *Offres*: the memory of your offers (lots, hours, rates, status, client feedback, win rate). For a new quote, Claude compares it with this history and points out gaps.
- *Néerlandais*: when you write Dutch, Claude adds « 🇳🇱 À retenir » and saves the corrections in a notebook. *Quiz* builds a quiz from it.
- *Siri*: one button installs Soufassistant in Home Assistant's Assist, so it works from Siri, the Apple Watch, CarPlay and the HA app, without WhatsApp or Meta. Say « Soufassistant, qu'est-ce que j'ai en retard ? », « Note : Tom doit m'envoyer le devis jeudi » or « Compteur gaz 1690,52 ». It answers out loud in one to three sentences.

**Meetings**
- *✚ › Enregistrer une réunion*: the phone listens, Whisper transcribes on your box in 30-second chunks, and nothing leaves the house. At the end you get the minutes, the actions as follow-ups, an updated client fiche and the recap mail.
- *Interprète FR ⇄ NL*: at each pause, the sentence is transcribed, translated and read out in the other language.
- With Google Calendar connected, a brief is pushed 30 minutes before each meeting: who, context, open points, three questions, the goal.

**Dossiers**
- Each conversation is filed under its client, project or a category (Maison, Soufassistant, Travail, Perso) when it gets its short title.
- The conversation list filters by dossier, and *⋯ › Dossier…* changes it.

**Compteur gaz**
- Send a photo of the dial, or say the reading to Siri. Claude reads it and resets `input_number.gaz_index_compteur`. A reading too far from the current index is refused.

## 1.9.1
**A manager's assistant: mails triaged in one paste, follow-ups that come back on their own, client files, a Monday briefing. The app also opens fast and shows each step in plain words.**

**✉ Mail.** A new button in the message box (and the first card on the home screen). You paste a mail or a whole thread, choose *Analyser et répondre*, *Résumer seulement* or *Transférer* (to whom), and the reply language (the thread's, FR, EN or NL). You can add what you want to answer in a few words. Claude always answers in the same order: the action expected from you and by when, who waits for what, what to watch out for, a reply ready to send, and a forward message when asked. The message goes through the confidential check like any other.

**Suivis (follow-ups).** A new *Travail* section at the top of the sidebar. When a mail, a meeting or a message contains an engagement, Claude records it without asking and says so in one line. Three kinds: *À faire* (you owe it), *J'attends* (someone owes it to you), *À encaisser* (money owed to you).
- The panel sorts them into Overdue, Today, This week, Later and No date. Tick one to close it, or edit or add one by hand.
- *Relancer* writes the reminder in the conversation the follow-up came from.
- The sidebar badge counts what is overdue or due today, and the home screen lists it.
- Every morning at 8:30, a notification goes out if anything is overdue or due today.
- When you say something is done, paid or received, Claude closes it. Ask « où en est… » and it checks the list.
- Names the vault knows are stored as pseudonyms, and the app shows the real names, as in the conversation.

**Fiches clients.** One Markdown file per client or project, in `Confidentiel/Fiches`, in pseudonyms. When you mention a client, Claude reads its file first. In a confidential conversation, it adds a dated line to the Journal or restructures the file. Outside the shield, files are read-only, because the folder is synced to the Drive. In the panel, a file opens in the viewer, and *Préparer une réunion* writes the meeting brief from the file and its follow-ups.

**Briefing du lundi.** One switch in the panel turns it on. Every Monday at 8:00, Claude reads your follow-ups and client files and writes the week: what is overdue, what falls due day by day, what you are waiting for, the amounts to collect, and three points for your N+1. The gist arrives as a notification, and the full text goes to `Confidentiel/Briefings`.

**Readable steps.** Each step now says in plain words what it does (« Mesurer le temps de chargement des conversations », « Lire sessions.js ») instead of « Terminal » followed by the command. The command is still in the tooltip and in the opened step. A failed step shows why on the line below it (« Cannot find package… »), and the folded header says which step failed and why. The working indicator names the step in progress.

**A more polished app.**
- **Short titles.** After the first reply, each conversation gets a short title (« Module de brainstorm vocal ») in place of its first sentence cut off. The 40 most recent conversations are renamed in the background. A title you set by hand still wins.
- **In French.** The conversation, the message box, the steps, « il y a 6 h », the conversation menu and the new panels follow the browser's language.
- **24-hour times** in French.
- The keyboard hint is gone from the message box on a phone.
- **A tidier sidebar.** *Tâches* and *Équipe* are hidden while they are empty (the palette still opens them). The home screen now offers Mail, Meeting, Follow-ups, Presentation, Research and House.

**Fast opening.**
- Opening the app showed the last conversation only after several seconds. The server read every stored conversation in full just to list their titles: about 300 MB, 5 s here. Now it reads only the start of each file and remembers the titles, so the list takes 0.16 s the first time after a restart and about 10 ms after that.
- The server also builds that list again after every reply. It used to freeze for those same 5 s each time, and now it does not.
- The conversation on screen is no longer read again in full on each connect. The app keeps the parsed conversation and reads only what was added since. A 68 MB conversation took 1.3 s to load and now opens almost at once after the first time.

## 1.9.0
**Brainstorm out loud: a call where Claude challenges your ideas, then writes the summary.**
- **Call | Brainstorm** at the top of the call screen (remembered). Same rhythm as a call: you talk, Claude answers when you pause. But Claude is a sparring partner, not an assistant. In two to four sentences it says your idea back so you know it came across, adds one thing (an angle, a risk, the smallest test, a link with an earlier idea) and ends with one question that pushes further. It is frank rather than flattering, and it starts no work during the call.
- **Hanging up writes the summary.** Claude writes the gist, each idea, decisions, actions as checkboxes, open questions and the next step. The app saves it in `Claude_Travail/06_Brainstorms/AAAA-MM-JJ_Brainstorm_<Sujet>.md`, and the Drive sync carries it from there. A toast opens it. If Claude was still answering, the summary waits for the reply to finish.
- **An idea bank that grows.** Each idea is added as one line, with a status (à creuser, à tester, décidé, abandonné), to `06_Brainstorms/Banque_idees.md`. At the next brainstorm Claude reads the end of the bank and points out links, overlaps or contradictions with earlier ideas. You can edit the bank by hand.
- With "Fast model during calls", a brainstorm uses Sonnet rather than Haiku, because the thinking matters more than speed. Under the confidential shield the notes go to `Confidentiel/Brainstorms`, with pseudonyms only.

## 1.8.1
**Confidential mode: English and Dutch words are no longer flagged as unknown terms.**
- The pre-send check now reads every message with the French, English and Dutch dictionaries together, whatever its language. Before, Dutch was used only for a message detected as Dutch, so « vergadering », « offerte » or « overleg » in a French message showed up as unknown terms.
- Trade-off: a lowercase name that is also a Dutch word (« fortis », « delhaize ») is no longer caught by this check. Capitalised names, e-mails and the vault are still checked as before.
- Fixed a rare case where a file dropped in the confidential drop folder was skipped for one pass, when its timestamp was a fraction of a millisecond ahead of the clock.

## 1.8.0
**WhatsApp without Meta: link the assistant's number with a QR code, as Hermes Agent does.**
- **Hub › WhatsApp › Mode de connexion** now offers two ways. *Numéro lié par QR code* needs no Meta Business account, app, token, webhook or relay: the assistant's number is linked once from WhatsApp › Linked devices, like WhatsApp Web. *API Cloud de Meta* is the 1.7.0 setup, unchanged.
- Everything else works the same way: one conversation per person, owner and family profiles, voice notes, photos, locations, scheduled tasks, `send_whatsapp`. Sensitive actions and questions arrive as a numbered list (« 1. Oui / 2. Non ») instead of buttons, because a personal account cannot send buttons. Answer with the number or the word.
- No 24-hour window and no five-number limit (up to 20 people).
- **Use a number of its own** (a prepaid SIM in an old phone is enough). This is an unofficial client, and WhatsApp may ban a number that uses it.
- The connection (Baileys) needs Node 20+, so it runs in its own process with a private Node 22 (`/opt/node22`) beside the server, which stays on Node 18. If that process crashes, it is restarted on its own and the app keeps running. The login is kept in `/data/whatsapp-web-auth`. Unlinking from the Hub or from the phone removes it.

## 1.7.0
**Soufassistant on WhatsApp, for you and your family, plus three things that bring it closer to Hermes Agent.**
- **WhatsApp.** Write or send a voice note, a photo or a location to the assistant from WhatsApp, as you would to a person: "j'arrive dans 20 minutes", "le garage est fermé ?", "allume le salon". Each person has their own conversation, resumed from one message to the next (a fresh one after a day of silence, or with `/nouveau`; `/stop` stops it). Voice notes are transcribed by the Whisper app on Home Assistant. Long replies are split, and Markdown becomes WhatsApp's own formatting.
- **Free, without a SIM card.** It uses the free test number Meta gives every WhatsApp app, which can talk to up to 5 numbers you verify. **Hub › WhatsApp** walks through the setup: the Meta app, a permanent token, the app secret, the webhook. Meta reaches the house through Home Assistant (Tailscale Funnel): a tiny integration, `soufassistant_relay`, installed from the Hub, passes each call on to the app. The relay holds no secret, and every call is checked against Meta's signature.
- **Who may do what.** Only the numbers listed in the Hub are answered. **Owner** gets the full assistant: instructions, memory, skills, the app's tools. **Family** gets the house only (states, history, ordinary actions, the web), without your instructions or memory; the assistant keeps a separate memory of that person. Locks, the alarm, sirens, the garage door and restarting Home Assistant are always put to the person as **Oui / Non** buttons first. A question from Claude arrives as buttons or a numbered list. For family, files, connectors and any command other than a single `ha-tools` are refused. Confidential folders are fenced off for everyone, because WhatsApp goes through Meta.
- **Scheduled tasks can reply on WhatsApp.** A task can also send its whole reply to a contact, for example the morning briefing. WhatsApp's rule applies: that person must have written to the bot in the last 24 hours. Claude can also message a household member itself (`send_whatsapp`, "préviens Maysa que j'arrive") or send a workspace document (`send_whatsapp_file`). Both always ask first.
- **Recall across conversations.** Claude can now search your past conversations (`search_conversations`, `read_conversation`) to find what was decided or done before. Conversations held under the confidential shield are left out.
- **Memory that fills itself.** Every 6 exchanges, a short automatic pass re-reads the conversation and saves what deserves remembering (a lasting preference, a decision, a fact about the house). It runs on a copy of the conversation, which gets no extra message, it can only write in the memory folder, and it never runs for a confidential conversation. A toast says what was remembered. You can switch it off in Hub › Memory.
- **Skills that improve.** When a skill Claude followed turns out wrong or out of date, it now says so and offers to correct it. This adds to the existing offer to save a long task as a skill.
- The image now includes `opus-tools`, to decode WhatsApp voice notes.

## 1.6.2
**A Greco-Roman background, the same as the Home Assistant themes.**
- The background of the app is no longer a flat colour. A fine architect's grid, a burst of rays with a ring of Greek meanders, an engraved Athena medallion and a meander frieze sit behind everything, in the colours of each theme: aqua and antique gold on Ink, petrol on Paper, white on Signal.
- **Readability first.** The decor is fixed, catches no clicks and stays faint, because the conversation text sits directly on the background. It is lighter on phones and hidden when printing.
- The motifs are white masks (`frontend/decor/*.svg`) exported from the generator of the Home Assistant themes, so both always share one identity.

## 1.6.1
**Drop confidential files from anywhere.**
- **Hub › Confidentiel › Dépôt confidentiel › Déposer des fichiers…** (or drag files onto the dashed area) sends real documents straight into `Depot_confidentiel`. This works wherever Home Assistant is reachable, for example from the office through the Tailscale address, not only through the Samba share at home. They are then handled like a file copied there: pseudonymised on Home Assistant, original to the vault, check, then moved to `Confidentiel`.
- **Nothing more leaves the house.** The file goes from the browser to Home Assistant only. It never goes into a conversation, the workspace or the Drive before it is pseudonymised. The route only writes into the drop folder and never reads anything back. Names are reduced to the bare file name, existing files are never overwritten, and the limit is 100 MB per file.

## 1.6.0
**Confidential mode, lighter, with the same protection.**
- **Drop folder.** Put real documents in `Depot_confidentiel`, next to `Claude_Travail` and outside the Drive (on the network: `\\<HA>\config\Depot_confidentiel`). With the vault unlocked, each file is pseudonymised on Home Assistant within ~15 s: the original goes to the vault and the copy is renamed too. The copy is then checked like a message before it leaves. If no unknown name is found, it moves to `Claude_Travail/Confidentiel`. Otherwise it waits in the drop folder, out of Claude's reach, until you decide in Hub › Confidentiel › Dépôt confidentiel: protect the ticked words and stop flagging the others, or file it as it is. While the vault is locked, nothing is processed. You no longer need to go through Hub › Anonymiser for each new folder.
- **A `Confidentiel` folder that always exists.** Strict mode always allows it, so a confidential conversation can start before anything has been anonymised. Claude creates one sub-folder per client or project there, named with the pseudonyms.
- **No more mandatory `cd`.** A command that does not start in an anonymised folder now runs in `Confidentiel` instead of being refused. The checks on paths, network commands, `~` and `..` are unchanged. `cd -`, a bare `cd`, `pushd` and `popd` are refused, because they would return to where the shell was before. A symbolic link inside an allowed folder can no longer lead outside it: the link's real path is checked too.
- **The shield is remembered per conversation.** When you reopen a conversation, the shield is back to where it was. A house conversation and a work conversation each keep their own setting. A new conversation takes the default of its mode.
- **Not changed:** strict mode is still a pattern-based guard, not a sandbox, because this container cannot create one (no namespaces). A script can still compute a path the guard does not see.

## 1.5.9
**The shield reads the whole message before it leaves.** Everything below runs on your Home Assistant: nothing is sent anywhere to be analysed.
- **Names without a capital.** A word that no dictionary of the message's language knows is flagged, with or without a capital, so a client written in lowercase is caught. The French, English and Dutch word lists are in the app. A French message is read with French and English only, so a Latin word that Dutch happens to know is still flagged. Technical terms and typos are asked about once, then *Ne plus signaler* remembers them.
- **E-mails and minutes.** The people in the headers (De, À, Cc), the greeting ("Bonjour Marc,") and the signature are flagged, even when their name is also a common word.
- **Sensitive passages.** A sentence touching on GDPR or business confidentiality is flagged with its category:
  - health, sick leave;
  - HR: salary, appraisal, dismissal;
  - special categories: religion, trade union, origin, orientation, criminal record;
  - identifiers: national register number, date of birth, ID card;
  - private address;
  - margins, discounts, strategy, NDA;
  - amounts;
  - security: passwords, incidents.

  For each passage you choose: replace it by a neutral mention (« [information de santé masquée] »), rewrite it, or send it as it is. The message shown in the conversation is the one that was sent.
- **Fail closed.** If the check cannot run, nothing is sent.
- Rules recognise words, not meaning: a sensitive sentence without any telltale word can still get through. A local AI model (on a PC of your network) can come later.

## 1.5.8
- **The pre-send check no longer skips the first word.** A name opening a sentence, or alone on its line (a list of clients, one per line), is flagged like any other. These used to reach Claude unmasked. Only the usual sentence starters and a few common business nouns are left out (Je, Bonjour, Merci, Prépare, Peux-tu…, Offre, Contrat, Projet, Devis…, in French, English and Dutch). Anything else is asked about once, and *Ne plus signaler* remembers your answer. Expect more questions at first and fewer afterwards.
- **Groups of words.** A protected name with more capitalised words around it ("X Service", "Groupe X Belgium") is proposed whole, as a new name with its own pseudonym. The longer name is masked first.
- A capitalised common noun opening a sentence ("Commande de …", "Contrat …") is asked about on its own instead of sticking to the name after it.

## 1.5.7
- **Erase the vault.** Hub › Confidentiel › *Effacer le coffre*: the name table, the originals, the real versions and the passphrase are deleted for good (type EFFACER to confirm). It works with the vault locked too, the only way out of a forgotten passphrase. The documents of the workspace stay as they are, and the next pseudonyms start again at Client-A.

## 1.5.6
- **Old formats too.** `.doc`, `.xls`, `.ppt`, as well as `.rtf`, `.odt`, `.ods` and `.odp`, are converted on your Home Assistant (LibreOffice) to `.docx`, `.xlsx` or `.pptx`, then pseudonymised like the others, pictures included. The pseudonymised copy is in the new format. If a conversion fails, the file is not sent, and when a folder is anonymised it stays in the vault only, never in clear in the workspace.
- **The pictures of an anonymised folder's documents.** Hub › Confidentiel › *Documents avec images* lists the Word, Excel and PowerPoint files whose pictures have not been checked yet. For each one: *Vérifier…* (picture by picture in the redaction editor), *Tout masquer*, or *Rien de sensible*. The anonymisation report says how many documents are waiting.

## 1.5.5
**Confidential mode: Word, Excel and PowerPoint, thoroughly.**
- **The pictures inside a document.** When you attach a Word, Excel or PowerPoint file that contains pictures, you choose: check them one by one in the redaction editor (with a new *Image entière* button for a logo or a photo), black them all out, or send them as they are. Pictures in a format the browser cannot repaint (EMF, WMF, SVG, GIF) are replaced by a blank one.
- **What used to slip through is pseudonymised now:**
  - Excel sheet names (formulas follow), table column names, which now stay equal to their masked header so Excel no longer "repairs" the file, and pivot-table caches;
  - the addresses of external links and e-mail links;
  - the authors of comments and tracked changes, and the creator and last editor of the file;
  - text deleted in tracked changes, and field codes;
  - Office files embedded in a document. Other embedded objects are emptied, and you are told.
- PNG pictures lose their hidden text, EXIF and dates, like JPEG ones.
- The vault guard no longer refuses a command because of a lone slash in a sentence.

## 1.5.4
- **Claude's questions show the real names.** In confidential mode, the question pop-ups and the permission cards now show the real names instead of the pseudonyms (dotted underline; hover to see what Claude wrote). The answer you pick goes back to Claude as Claude wrote it, with the pseudonym.
- **What you type in a question's "Other" box is pseudonymised**, like a message. Until now it reached Claude as typed. If the vault is locked, the typed answer is not passed on.

## 1.5.3
- **In the Home Assistant app, the Hub no longer disappears under the keyboard.** The app's frame keeps its full height when the keyboard opens, and the panels stayed glued to its bottom, under the keyboard. They now sit on top of the keyboard, and the field you are typing in stays in view without moving Home Assistant's page.

## 1.5.2
- **The vault passphrase can be typed on an iPhone.** In the Home Assistant app, the passphrase fields opened iOS's password AutoFill bar but never the keyboard. They are now plain fields masked on screen (•••), which iOS leaves alone.
- **Opening the Hub from the phone menu closes the menu**, instead of leaving it open behind the Hub.

## 1.5.1
- **On a phone, a field in a panel stays above the keyboard.** The vault passphrase in Hub › Confidentiel (and every other field low in a panel or a dialog) used to stay hidden under the on-screen keyboard: it now scrolls back into view when you tap it and when the keyboard opens.

## 1.5.0
**Confidential mode: pictures and plans too.**
- **A redaction editor.** With the shield on, a picture or a PDF you attach (a screenshot, a P&ID, a plan) opens an editor before anything is sent. Your Home Assistant finds what to mask: the vault's names, e-mails, phones, URLs, addresses, companies, people, drawing numbers and the fields of a title block (CLIENT:, PROJECT:, DWG No…). It reads the text of a vector PDF directly and runs a local OCR (Tesseract, French / English / Dutch) on screenshots and scans. Solid zones are masked and dotted ones are suggestions: tap a zone to switch it, drag to draw one, and *Cartouche* covers the bottom-right corner. Only the painted picture leaves, re-encoded as PNG: no text layer, no hidden layers, no metadata.
- **Plans stay readable.** A PDF is rendered at up to 200 dpi; a large page goes as an overview plus overlapping tiles. For each PDF you choose between pseudonymised text (an offer, a report) and a masked picture (a plan).
- **Pictures in an anonymised folder** are listed in Hub › Confidentiel › *Images à masquer*: mask them in place, and the original goes to the vault.
- An attachment you did not mask is not readable by Claude in strict mode. A masked or pseudonymised one is, which also fixes 1.4.0: in strict mode, Claude could not read the attachments at all.

## 1.4.0
**Confidential mode, locked down.**
- **An encrypted vault.** Hub → Confidentiel → *Chiffrer le coffre*: the name table, the original files and the real versions are encrypted (AES-256-GCM) with a key that only your passphrase unlocks. The passphrase is never stored: after the app restarts the vault is locked, and the shield asks for it at the first confidential message. While it is locked nothing is sent, never the text in clear. *Verrouiller maintenant* and *Changer la phrase* are in the same place. A forgotten passphrase cannot be recovered.
- **Strict mode.** With the shield on, Claude may only read the anonymised folders (and /tmp): what its tools bring back is not pseudonymised, so the web, the browser, connectors, Home Assistant (`ha-tools`, `curl`) and files elsewhere are refused, and every command has to start in an anonymised folder. For work that is not confidential (the house, for example), turn the shield off.
- **A check before sending.** Words that look like names (capitalised words, acronyms) and that the vault does not know are listed before the message leaves: protect each one (and pick its kind), let it through this once, or never flag it again (Hub → Confidentiel → *Ne pas signaler*).
- **The shield is on by default in every mode**, Chat included.
- The agent can no longer reach the vault through the app's own API, and a French « du » in a command no longer reads as the `du` command.

## 1.3.2
- **Artifacts stay in their own conversation.** With several conversations running at once, the files a reply produced could show up in whichever conversation was on screen when it finished. Each file is now filed under the conversation that wrote it: its own file tools first, otherwise the one whose commands or outputs name it. A file no conversation can be sure of is shown in none, instead of in the wrong one. The cards and the Artifacts menu only ever show the conversation's own files.

## 1.3.1
- **Confidential mode, more thorough.** Image alt texts and object names in Word / PowerPoint, SmartArt, charts, masters and comments are now pseudonymised too, and the metadata hidden in JPEG pictures (EXIF, XMP, IPTC) is removed. A name that only appears inside a PDF or an Office file is learnt before the file names are computed.
- **Anonymising a folder twice is harmless**: files already anonymised are skipped (a second run could overwrite the originals kept in the vault).
- Pseudonyms are never mistaken for real names (a pseudonymous phone number looks like a phone number), and a common word can no longer end up in the vault.

## 1.3.0
**Confidential mode — confidential data never leaves your Home Assistant.**
- **The shield button** under the message box: when it is on, the names of companies, people, places, projects, references and contact details are **replaced by pseudonyms before your message is sent** (Client-A, Personne-03, REF-0004, contact05@exemple.invalid…) — attachments included (text, Word, PowerPoint, Excel, PDF as text; pictures cannot be masked and you are told so). On by default in Code and Cowork, off in Chat; one click switches it for the current mode.
- **You still read the real names**: on your screen, pseudonyms in Claude's answers (and in its steps) are shown with the real names, dotted-underlined — hover to see what was sent.
- **Particulariser**: in the viewer, the person button produces the **real version** of a deliverable (Word, Excel, PowerPoint, Markdown — with its PDF) in the vault, to download. Real documents never go to the Drive.
- **The vault** (on this Home Assistant only, never synced, and out of Claude's reach — any tool call naming it, or a recursive search through its parent folders, is refused) keeps the name ↔ pseudonym table, the originals and the real versions.
- **Hub → Confidentiel**: add names (with their variants and abbreviations), **analyse a folder** locally to find what to protect (e-mails, phones, IBAN, VAT and offer numbers, companies with a legal form, people with a title), **anonymise a folder** (simulation first: originals into the vault, pseudonymised copies in their place, file names included, Word re-exported to PDF), download the real documents, edit the never-masked list (Equans, you).
- Detection is local — nothing is sent anywhere to find the names.

## 1.2.0
**Soufassistant gets its own identity — and the phone comes first.**
- **A real visual identity.** A new mark (a star in a burst of rays), condensed display titles, monospace for what the machine does, numbered entries, hairline rules and one signal colour, flat — no gradients. Three themes: **Ink** (dark), **Paper** (light) and **Signal** (the brand teal, full colour), plus *System* — Settings → Appearance, or ⌘K.
- **One icon set.** Every icon was redrawn as a single thin, rounded family; no more emoji in the interface.
- **Claude's activity, readable.** Tool calls are a quiet monospace timeline: an icon per tool, a plain name (*Terminal*, *Read*, *Browser · open*, *Web search*…), what it acted on, a spinner while it runs and a dot when done; a run of steps folds into "4 steps".
- **A coherent composer.** Left: attach · options (agent, deep research, autonomy, project) · role. Right: the **mode**, dictate · call, send.
- **The mode, without a menu.** A pill in the composer (and the title on a phone) opens three cards — Chat, Code, Cowork — with what each one can do, and the Cowork project.
- **Your usage, always in sight.** The plan's 5-hour usage is a ring with its % in the phone's top bar and a bar in the sidebar; tap it for the details.
- **Built for the phone.** A slim top bar (menu · conversation title and mode · usage · new chat); the menu is a drawer (swipe from the left edge, swipe back to close) with your recent conversations and every tool; panels and pickers open as bottom sheets within thumb reach.

## 1.1.0
**A new look, and everything within reach.**
- **Sidebar on a computer.** The row of icons is now a left sidebar: New chat, Search, your **recent conversations** (one click to reopen, a coloured dot for the mode), then every tool with its name — Workspace, Artifacts, Scheduled, Team, Hub, Skills, Usage, Settings. The ▥ button folds it into a slim icon rail (remembered).
- **⌘K / Ctrl+K — search everything.** One box to reach any action, panel, Hub tab, mode, theme or conversation by typing a few letters, with arrow keys and Enter. On a phone, the ☰ button opens it as a bottom sheet, so the header keeps only what you use all the time.
- **A home screen.** A new conversation greets you and offers six starting points — deep research, a presentation, the house, your e-mail, an autonomous task, a website — that fill the box (and switch on research or autonomy where it fits).
- **Light and dark themes.** Settings → Appearance: Dark, Light, or follow the system.
- **A premium design throughout.** Deeper, calmer colours with a teal-to-indigo accent; a centred reading column with full-width answers and soft user bubbles; refined tables, code blocks and quotes; a floating composer that lights up when you type; panels that slide in beside the sidebar; smoother motion (reduced when your system asks for it).

## 1.0.0
Soufassistant now does what the big AI apps do — on your Home Assistant, with your files.

- **✚ menu under the message box** — how a message is worked on:
  - **🔭 Deep research** (like Perplexity / ChatGPT / Gemini Deep Research): Claude splits the question, searches and reads primary sources for several minutes (in parallel where it can), cross-checks figures and writes a **sourced report** in the workspace; the chat gets the short version. Works in Chat mode too.
  - **🚀 Autonomous task** (like Manus): Claude works to the end on its own — a plan in the Tasks panel, no permission prompts or questions (it decides and notes its assumptions), a phone notification when done. You can close the app. It still stops before anything irreversible or outward-facing.
  - **Agents** (like GPTs): pick a custom assistant — its instructions, model, effort, the skills it may use, always-on research. Two examples to start: *Relecteur d'offres* and *Coach présentation*. A conversation keeps its agent.
  - **Project knowledge** in Chat and Code too (see Projects below).
- **Hub** (new header button, ⊞) — what makes the assistant yours, in tabs:
  - **Agents** — create, edit, delete them.
  - **Memory** (like ChatGPT's memory): see, edit, add and forget what Claude remembers about you between conversations; a warning (and "Clean up") when the index points at memories that no longer exist.
  - **Projects** (like Claude / ChatGPT Projects): instructions and reference documents (Word, PowerPoint, Excel, PDF, text) for a project, used by every conversation in it — in Cowork, or picked in Chat/Code. Kept in the project folder (`PROJECT.md`, `Knowledge/`), so in your Drive too. In Chat the documents' text is given to Claude directly; elsewhere Claude reads what it needs.
  - **Connectors** — **Gmail and Google Calendar** with your own Google OAuth client: Claude searches and reads mail, **prepares drafts (never sends)**, reads your calendar and adds events (without e-mailing attendees).
  - **Apps** (like Lovable / Bolt "publish"): an app built in a Cowork project stays online at its own address behind your Home Assistant login — static files, or a small server kept running and restarted with the app. Ask Claude "publish it", or publish from the tab.
  - **Shared** — read-only links you created, to copy or revoke.
- **Browser agent** (like ChatGPT's agent mode): Claude can drive a real Chromium — open sites, read them, click, fill in forms, choose in lists — and you **watch it live** in the viewer. Clicking and typing go through your permission mode. A site it logged into stays logged in.
- **Learns from experience** (like Hermes Agent): after a long task, a card offers to **save how it was done as a skill**, so next time is faster and uses fewer tokens (Hub → Memory to turn the offer off).
- **Share by link**: 🔗 in the viewer shares a file, ⋯ → *Share link* in Sessions shares a conversation — a read-only page at a secret address wherever your Home Assistant is reachable. Pages can't run code on Home Assistant's side (HTML is shown sandboxed).
- **Morning briefing** (like Perplexity / Grok digests): *Scheduled tasks → + Briefing* prepares a weekday 7:30 briefing on the topics you follow — a file in `Veille/` and the 3 key points as a phone notification. Scheduled tasks can now use the browser, Gmail and Calendar too.

## 0.9.0
- **Edit every kind of document right in the viewer.** ✎ now opens an editor for everything Claude makes, not only text files:
  - **Word (.docx)** — the text, paragraph by paragraph, headers and footers included, with a search box. Only the words you change are touched: styles, bold words elsewhere in the paragraph, tables, pictures and the template stay exactly as they were. A new line is a line break.
  - **PowerPoint (.pptx)** — slide by slide, each with its picture, the text of every box, and the **speaker notes**.
  - **Excel (.xlsx)** — a grid per sheet: type a value or a formula (`=SUM(B2:B9)`), Enter/Tab/arrows move like in Excel. Formatting stays; formulas are recalculated when the file is opened in Excel.
  - **PDF** — reorder pages, remove pages.
  - **Pictures (PNG, JPG, WebP)** — rotate, flip, crop, resize, draw on them.
  - **CSV** — a grid (add rows and columns), or back to text in one click.
  - **Markdown, HTML and SVG** — a live preview next to the text as you type.
  Saving checks that Claude or the Drive sync did not change the file meanwhile (you can still overwrite), and the previous version is kept on Home Assistant (the last 40 saves).
- **✨ Ask Claude** in the viewer puts the file's name in the message box, for what an editor cannot do (a new slide, a new chapter, a different layout).
- **The viewer can be resized on a computer.** Drag its left edge; double-click it to go back to the default width. The width is remembered.
- **Share skills.** In the Skills panel: **Import** a skill (a .zip with one or several skills, or a SKILL.md), **Export all** your skills in one .zip, and **Share to the workspace** — one .zip per skill in `01_Templates/Skills/` (or `Skills/`), so in your Drive: give someone that folder, or upload a .zip on claude.ai. Any .zip that lands in that folder is listed in the panel with an Install button.

## 0.8.1
- **Fixed: the app restarted when Whisper was unreachable.** Connecting to the Whisper app could make the server stop itself on Home Assistant's Node version, so Home Assistant restarted it. The connection now goes over IPv4, which is how the Whisper app listens, and an unreachable Whisper gives a clear message instead.

## 0.8.0
- **Call Claude.** The phone button under the message box (it replaces the headset) opens a full-screen call: Claude listens, sends what you said when you pause, starts answering aloud from its first finished sentence — without waiting for the whole reply — then listens again. Tap the circle to interrupt it (or to send at once); the mic button mutes you; the red button (or Esc) hangs up. The screen stays awake during the call. Everything said is in the conversation as usual. During a call Claude answers briefly and in plain spoken sentences, with Haiku at low effort for quick replies (Settings → "Fast model during calls" to keep your usual model).
- **Works in the Home Assistant app too.** Where the browser has no speech recognition of its own (the phone app, Firefox), listening goes through **Whisper on Home Assistant** — local and private, a few seconds per sentence on a Home Assistant Green — and you can simply talk over Claude to interrupt it. Claude's voice is **Home Assistant's own text-to-speech** (a natural voice that works everywhere), with the browser's voice as a fallback. Settings → "Speech recognition" and "Claude's voice" choose (Auto picks the browser's fast recognition where it exists). Needs the official **Whisper** app installed and Home Assistant opened over HTTPS (the microphone is only allowed there).
- **Dictation everywhere.** The microphone button now works where the browser has no speech recognition too: speak, tap again, and the text (via Whisper) lands in the box. Both buttons are always shown; where the microphone cannot be used at all, tapping says why.
- The voice language defaults to French (Settings → "Voice language").

## 0.7.0
- **Replies appear as they are written.** Claude's answer now builds up on screen word by word instead of arriving in one block, with a small cursor at the end while it is writing. It does not slow anything down: the text is sent in small batches, the screen is redrawn at most once per frame (less often on a slow phone, by itself), and only the paragraph being written is redrawn — the rest is laid out once. Settings → "Show replies as they are written" turns it off.
- **Roles: write as one (or more) of your hats.** A new button under the message box (a cap) picks the role you are writing in — *Chef de projet Digital Solutions*, *Smart Building Development Team Leader*, *Data Governance Program Manager* to start with — or several at once. The picked roles show as chips above the text, and each one's short context (role, scope, people, tone, usual deliverables) is given to Claude with every message, so answers fit the hat you are wearing. A conversation remembers its roles (they come back when you reopen it, and show as badges in Sessions); a new conversation starts with the ones you picked last. Add, edit or delete roles from the menu's "Manage roles…" or Settings → Roles. They are stored on Home Assistant: keep anything confidential out of them.
- **Find the conversations that produced files.** In Sessions, a conversation with artifacts shows 📎 and how many; click it to list them (newest first) and open one straight in the viewer. A 📎 chip next to the mode filters shows only those conversations.
- **Dictate instead of typing.** A microphone button under the message box types what you say as you speak, for you to read over and send (click again to stop). It uses the browser's speech recognition — Chrome, Edge and Safari; it is hidden where the browser has none, and the phone keyboard's own dictation still works there.
- **Talk with Claude.** The headset button starts a spoken conversation: Claude listens, sends what you said when you pause, reads its answer aloud, then listens again. Answers are kept short and spoken — no tables or code read out — and it still does real work (it says what it did and where). Tap the circle to interrupt it, ✕ to stop. Settings → "Voice language" (French by default) is used for both. The microphone must be allowed for the page; inside the Home Assistant app it may be blocked by the frame — open the app in its own browser tab then.

## 0.6.0
- **Add something while Claude is working, without stopping it.** While a reply is in progress, type in the box: the send button turns from Stop back into Send, and what you send is taken into the work in progress — Claude reads it at its next step and carries on, instead of starting over. Your message is marked "Added while Claude was working". Empty the box to get the Stop button back.
- **Claude asks before starting when it really needs to.** When a request can be read several ways that would change the result, Claude now asks one to three short questions first, each with two or three choices plus an "Other" box for your own answer — and only then. Clear requests, and ones with an obvious default, go straight to work. Works in Chat mode too.
- **Image generation.** Ask for a picture, an illustration, a logo idea or a visual, in any mode (Chat included): Claude writes the description and the image appears right in the conversation — on a phone too — and in the viewer next to it; tap it to open it full size. Images are saved in the workspace (`Images/`, or the Cowork project's `Images/` folder), named by date and subject. It uses Pollinations, a free public service that needs no account or key — so keep confidential content out of image requests; the free service adds a small logo in a corner, and an image takes about 5–30 s.

## 0.5.3
- **Fixed: Claude's follow-up after a background task was cut short.** When something Claude had left running in the background (watching a build, a long command) finished, the app considered the conversation over at that very moment — just as Claude was starting to read the result — so its first action was refused with "The user doesn't want to take this action right now", and nothing more happened. The app now waits for that short follow-up to finish.

## 0.5.2
- **Your phone's dictionary works in the message box.** The box used to tell the keyboard to switch off suggestions, autocorrect and spell-checking, so on a phone you typed without word suggestions or your own dictionary. They are now on, in whatever language you type (on a computer, misspelt words are underlined in your browser's languages).

## 0.5.1
- **The header panels behave as one.** Opening a panel closes the one already open, so they never pile up; **Esc** closes it; and opening a document — from the Workspace panel, the Artifacts menu or a card in the chat — closes any open panel. Before, the panel stayed on top of the document, and since the viewer moves the header (or covers it on a narrower window or a phone), the button that would have closed it was no longer there. A click inside the document closes the panel too.
- **The Artifacts menu is no longer empty.** It now lists the files of older replies as well — conversations from before 0.5.0, and files written by a shell command (a copy, a converted deck), which were never recorded — and "Recent in the workspace" is filled as soon as the app opens, instead of only after a reply or once the Workspace panel had been opened.

## 0.5.0
- **Several conversations at once.** Switching to another conversation, or starting a new one, no longer stops the one that is working: it carries on out of sight, and you can start something else meanwhile — two Cowork projects side by side, a Code fix while a deck is being built. The Sessions button shows how many other conversations are running; in the list they are marked with a pulsing dot, can be stopped from there (■), and a new conversation shows up at once, before its first reply. When one finishes out of sight a small notice says so, with an **Open** button. A permission prompt or question from a conversation that is not on screen still pops up, and says which conversation it comes from.
- **Chat, Code and Cowork conversations are told apart.** Every conversation in Sessions carries its mode — a coloured badge (Chat violet, Code teal, Cowork amber) and edge, plus the project for Cowork — and the chips above the list (All / Chat / Code / Cowork, with counts) show just one kind. Search follows the chosen chip.
- **An Artifacts menu.** A new header button (layers icon, with a count) lists every file the current conversation produced, newest first, plus the latest files in the workspace — one click opens it in the viewer. In the viewer, a drop-down at the top hops between this conversation's artifacts.
- **Fixed: artifacts disappearing.** The "Artifacts" card after a reply only existed on screen, so anything that redrew the conversation — the phone waking up and reconnecting, switching away and back — made it vanish. The app now remembers each reply's files with its conversation: the cards come back in place, after the reply that wrote them, and the menu above lists them. (Files deleted since are left out.)
- **PowerPoint, Word, Excel and PDF previews in the side pane.** `.pptx`, `.docx`, `.xlsx` (and `.ppt`, `.doc`, `.xls`, OpenDocument, RTF) now open as page images right beside the chat — no download — with "Open as PDF" for the converted version. PDFs open in the browser's own viewer where there is one, with a **Pages** button for the image view; in the Home Assistant phone app, which has no PDF viewer, they show as pages directly. The first preview of a file takes a little while (about 20 s for a 7-slide deck on a Home Assistant Green); after that it is instant until the file changes. The app image now includes LibreOffice and poppler for this — so it is larger to download — and Claude can use them too, e.g. to check a deck it built.
- **Fixed:** reopening the app did not put the mode switch back to the open conversation's mode.
- **Fixed:** an error that ended a conversation's run could fail to show in that conversation.
- **Sturdier saved settings.** The app's small state files (auto-continue, sessions, pins and titles, workspace, skills, schedules, tasks, team, notifications) are now written atomically, so a crash or a reader at the wrong moment can never leave one empty or half-written.

## 0.4.0
- **See and undo what Claude changed.** A new **Changes** view (Sessions → "Changes…", or ⋯ → Changes on any conversation) lists each message you sent and the files Claude changed while answering it, with a before/after of every edit. **"Restore files to before this message"** shows what would change, then puts those files back as they were — handy after a Code-mode edit of your Home Assistant config that went wrong. It covers changes made through Claude's file tools from this version on (not changes made by shell commands, nor older conversations).
- **Live previews of what Cowork builds.** When Claude builds something that needs a server (a small web app with an API, a dashboard with live data), it starts it on a port between 8100 and 8199 and it shows up under **Live previews** in the Workspace panel: click to use it right in the viewer, **Stop** to shut it down. It stays isolated from the app like any other artifact.
- **Conversations: search, rename, pin, duplicate, export.** The Sessions panel has a search box that looks through what was said in every conversation, not just titles. Each conversation's ⋯ menu can pin it to the top, rename it, **duplicate** it (to try another direction without losing the original), or **export** it as a Markdown file in the workspace (`Conversations/`).
- **Edit workspace files yourself.** Text files (Markdown, HTML, CSS/JS, JSON, YAML, CSV, SVG…) have an ✎ button in the viewer: edit, then Save (Ctrl+S). If Claude or the Drive sync changed the file meanwhile, you are asked before anything is overwritten. **+ File** in the Workspace panel creates a new one, and 🗑 deletes a file.
- **Updates no longer show up before they can be installed.** Releases are now built on a staging branch and only published to Home Assistant once their images exist, so "update failed — manifest unknown" (as happened briefly with 0.3.0) cannot recur.
- **Fixed:** clicking a project chip in the Workspace panel closed the panel.

## 0.3.0
- **Chat, Code and Cowork modes, like Claude Desktop.** A switch at the top of the screen (a menu next to the attachment button on a phone) picks how Claude works for your next message. **Chat** is a plain conversation like claude.ai: Claude can search and read the web but has no access to your files, Home Assistant or the workspace. **Code** is the app as before, with full Home Assistant access. **Cowork** works inside one project folder of your workspace: Claude creates, edits and tests things there — documents, web pages, small apps — and everything it writes shows up next to the chat. Writing anywhere else is blocked in Cowork, whatever the permission mode. Each conversation remembers its mode, so reopening it puts the switch back where it was.
- **Artifacts.** Pages, images, SVG, Markdown, PDF, CSV and text files that Claude creates now open in a viewer beside the chat (full screen on a phone), and each reply that created files ends with an "Artifacts" card listing them. Web pages run in an isolated sandbox, so a page cannot touch the app itself. You can turn off the automatic opening in Settings.
- **A real Workspace.** The Workspace panel now shows which folder the workspace is and lets you change it (for example to a folder synced with Google Drive). It lists the folder's projects (create one with "+ Project", click to filter, double-click or use the Cowork selector to make it the current project), and, when a sync log is present, when the folder last synced, the last error and any conflicting copies. Clicking a file opens it in the viewer; ↗ still opens it in a new tab.
- **Skills panel.** A new Skills button (star icon, or Settings → "Manage skills…" on a phone) lists every skill Claude can use: the ones from your claude.ai account (synced automatically), the ones built into the app, and your own. You can switch any of them off, read what a skill says, create, edit and delete your own, and export any skill as a .zip to upload it to your claude.ai account (claude.ai offers no way for an app to add a skill to your account directly; once uploaded there, it syncs back here by itself).

## 0.2.0
- **Plan limits in the Usage panel, like Claude Desktop.** The Usage panel now shows your claude.ai subscription meters: the 5-hour session limit, the weekly limit (and per-model weekly limits when your plan has them) and the monthly extra-usage budget when it is enabled — each as a bar with the percentage used and a "resets in 2 h 14 min · 14:40" countdown. The Usage button itself shows the current session % (turning amber at 75 % and red at 90 %), so you can see where you stand without opening anything. The numbers refresh after every reply and every few minutes, and fetching them spends no tokens. The panel keeps its second section with this conversation's own token counts. (Plans have no monthly token limit — the only monthly figure is the extra-usage budget.)

## 0.1.0
- **Renamed to Soufassistant.** This is now Soufiane's personal fork (`slug`/`name` in `config.yaml`), rebranded in blue-green/white, forked and extended from `xionic/home-assistant-claude-code` (AGPL-3.0 — see the README's Credits section). No `image:` key — every install builds from source until/unless CI is set up to publish one
- **Full-width desktop layout.** The app used to cap at 860px wide and center itself, which left the dark background showing as bars on anything wider than a phone. It now fills the whole window; message bubbles cap their own width on a wide screen instead, so replies stay readable without the app looking like a narrow card
- **Team panel.** A new Team panel (people icon) for a project/team lead: one card per teammate (name, role, free-text notes, a "last 1:1" stamp). Edit it directly, or tell Claude about a 1:1/team conversation and it can log a dated note itself via a new `team-notes` command — the same Bash-driven pattern as `claude-tasks`. Starts empty; Claude is instructed to log only what you actually tell it, never health/HR/disciplinary detail
- **Usage panel.** A new permanent header button (gauge icon) shows this session's running token counts and estimated cost live, instead of only via `/usage` on request. Session-scoped, not an Anthropic account-wide figure — subscription auth doesn't expose that
- **Task list.** A new `claude-tasks` command (alongside `ha-tools`) lets Claude drive a checklist widget — separate from the chat transcript — for a request with several distinct steps. A header button (checklist icon) shows it only once something is on the list, with each row's status (pending/in progress/done) at a glance
- **Workspace panel.** A new `/data/workspace` folder (separate from `/config`) for anything Claude produces that you'll want to download or reopen later — a report, an export, a self-contained HTML page. Files there show up in a new Workspace panel (folder icon) with a direct open/download link, refreshed automatically after every reply. This is this app's local, honest stand-in for a hosted "Artifact": a page saved to disk and reopenable from the browser, with no claude.ai-hosted URL and nothing to share outside this Home Assistant instance
- **Scheduled tasks.** A new Scheduled-tasks panel (clock icon) lets you define prompts that fire on a cron-style schedule — e.g. "every morning, check for unavailable entities and tell me." Each firing is its own unattended turn (every tool pre-approved, since nobody's there to answer a prompt) that continues the same thread each time it runs, so a recurring check genuinely remembers what it found last time. A firing never interrupts whatever you're chatting about — it's invisible to the live chat, shows up afterwards in Sessions, and reaches you through a Home Assistant notification plus a short summary in the panel itself
- These task-list/workspace/scheduled-tasks/team features are all local approximations of things Claude's own hosted apps (including "Cowork") offer natively — built on the same Claude Agent SDK this app already used, since there is no public way to embed those hosted products' own UI or backend inside a third-party page. Signing in with a Claude subscription (rather than setting an API key) was already supported before this change — see **Installation** in the README

## 1.17.0
- **Notifications.** Settings has a new **Notify** section: pick one of Home Assistant's `notify.*` services (e.g. your phone's companion app) and choose whether to be told when a reply finishes and/or when Claude needs you (a permission prompt or a question). The server sends the push, so it reaches a phone whose browser has gone to sleep; tapping it opens the app, and it clears itself once answered. Nothing is sent while a tab is open and visible. Each alert also fires a `claude_code_ui_attention` event for your own automations. Desktop tabs get a title badge and, if allowed, a browser notification.
- **Script traces, and "what is running right now".** Claude can now read the trace of a *script* the same way it always could an automation's — every trace command takes `--domain script` or just a qualified name like `script.nick_blind_creep_open` — including steps nested inside `parallel`, `choose` and `if`, which it can place back in the script (`sequence[1] › parallel branch 0 › sequence[2]`). Two new commands: **`ha-tools running`** lists every automation and script executing right now, how long each has been going, its run mode and when it last triggered — so a `mode: single` script that is quietly swallowing every new trigger is obvious at a glance — and **`ha-tools trace-stuck script.x`** shows which step an unfinished run is on and what it is waiting for (a delay and how much of it is left, a `wait_template` and whether it would pass right now, or another script it called, which it follows into)
- **One command-line tool, one name: `ha-tools`.** Claude's Home Assistant commands were spread over six names (`ha-ws-client`, `ha-history`, `ha-stats`, `ha-timeline`, `ha-lovelace`, `ha-logs`) that behaved differently; they are now one tool, so every command takes `--help` with examples and the same flags in any position, and `--json` means the same thing everywhere: one line, `{"success":…,"data":…}`, where `success` always agrees with the exit code (an invalid `config-check`, or a `reload --expect` that missed, now says `success:false` as well as exiting 1). `ha-ws-client` used to be a separate downloaded program; it is built in now and the app downloads nothing for it. **This is a clean break — the old names are gone:** `ha-history sensor.x` is `ha-tools history sensor.x`, and so on for `stats`, `timeline`, `lovelace` and `logs`. Four duplicate commands were removed (`trace-debug` is `trace`, `history-full` is `history --full`, `watch` is `monitor`, `states-json` is `states-filter '*'`). What changes in practice:
  - `history`, `stats` and `timeline` accept either a date range or a plain "last N hours" (`ha-tools history sensor.x 6`)
  - **JSON shapes changed:** `history` and `stats` used to print Home Assistant's raw object by default and with `--format json` — the default is now readable text and `--json` gives the envelope (the raw points are in `data`); `timeline --format json` and `automation list` use the same envelope (their zone moved to `timezone`, their rows into `data`)
  - a command refuses an option it would ignore (`--max-items`, `--from`/`--to`, `--show-age` exist only where they do something), and `--no-timestamps`, which nothing honoured, is gone
  - `--compact` never drops fields, and the help marks the commands that change Home Assistant (`call`, `fire-event`, `reload`, dashboard `save`/`create`/`delete`)
  - `trace-watch` now waits 100 seconds by default instead of 15 minutes — a command that runs in the foreground is cut off after about two minutes, so the longer wait never got to report. Pass `--timeout` and run it in the background for a longer one
  - fixed along the way: the "latest" trace was the *oldest* stored one, trace timelines and variables came out in random order, `trace-actions` found nothing for a script, and `stats-multi` would occasionally crash


## 1.16.0
- **Claude Haiku 5.5 is here** — it takes Haiku 4.5's place in the menu; if you'd already picked Haiku 4.5 it keeps working and still shows by name
- **Updated to the current Claude Code engine** (Agent SDK 0.3.302, from 0.3.284)
- **A background agent can now deliver its report after Claude's own reply has already finished.** When Claude spawned a background subagent and moved on, a real conversation could end up where the subagent's hand-off and every tool call after it were silently refused — reported as if the user had declined, with no indication anything had gone wrong. The underlying cause: the app was telling the engine the turn was a one-shot exchange, so once Claude's own reply ended, the engine closed its side of the connection to the background work — even though it was still running. The app now keeps that connection open until everything it started has actually finished, in every permission mode
- **A background task finishing no longer shows up as a stray message from "you".** The system's own note that a background task completed could appear in the chat as if you had typed it — confusing on its own, and worse if the one ending with "the task was not delivered" looked like your own words. It's now a plain "Background agent finished: …" line, and a delivered report is clearly labelled as coming from the background agent, not from you
- **A "background task running" note appears above the message box** while a subagent or a backgrounded command is still finishing up, and the app log no longer claims the conversation is stuck quiet while that's all that's happening
- **A permission prompt survives closing the tab it appeared on.** Backgrounding the app or losing the connection while a tool call is waiting on you used to mean it gave up and refused that call; it now waits, exactly like a question Claude asks you, and any tab you open afterwards can still answer it. The one exception: an unattended auto-continue resume with nobody around will now wait for someone to open the app, rather than refusing and ending the run on its own

## 1.15.0
- **Claude Sonnet 5.5 is here** — it takes Sonnet 5's place in the menu; if you'd already picked Sonnet 5 it keeps working and still shows by name
- The Home Assistant suggestions subagent now runs on Sonnet 5.5
- **Updated to the current Claude Code engine** (Agent SDK 0.3.284, from 0.3.282)

## 1.14.0
- **The diagnostic endpoints now require a Home Assistant admin token.** With **Debug mode** switched on, the app exposed a set of `/diag` endpoints that anything else on Home Assistant's internal app network could call with no credential at all — including one that runs a prompt with every tool auto-approved, and others that hand back your conversation transcripts. They now need a long-lived access token belonging to an **admin** user (`Authorization: Bearer <token>`), checked against Home Assistant itself, and refuse everything else. Nothing on your home network could ever reach them, and Debug mode is off by default, so a normal install was never exposed — but if you have it on, or you script `/diag`, you now need the header

## 1.13.0
- **Claude Opus 5.5 is here** — Anthropic's new default Opus, with a 1M-token context window. It takes Opus 5's place in the menu; if you'd already picked Opus 5 it keeps working and still shows by name
- **Updated to the current Claude Code engine** (Agent SDK 0.3.282, from 0.3.274)

## 1.12.0
- **Claude Fable 5.1 is now in the model picker** — Anthropic's most capable model, for the hardest and longest-running jobs. It sits above Opus, and costs accordingly, so it's there when you want it rather than as the default
- **The model list now follows Claude Code instead of going stale.** It used to be a list written into this app by hand, which meant every new Anthropic model needed an app update before you could pick it — and it would happily offer you models your account can't actually run. The app now asks Claude Code which models *your* account may use and builds the menu from that, with the same names and descriptions you'd see in the terminal. A model you'd already picked is kept, by name, even if it's no longer on the list
- **Updated to the current Claude Code engine** (Agent SDK 0.3.274, from 0.3.237 — about two months of fixes and model updates)
- **Your claude.ai connectors no longer load into Home Assistant.** The newer engine brings the Gmail, Drive and Calendar connectors from your claude.ai account into every session automatically. That's welcome in a terminal and wrong here: this app is for your house, their tools would have appeared with no permission prompt at all — not even in Ask mode — and reached your mailbox. They're now switched off for this app; nothing else about your claude.ai account changes

## 1.11.0
- **The message box no longer sits below the bottom of the screen on a phone browser.** Opened in Safari or Chrome rather than the Home Assistant app, the chat was laid out against the full height of the page Home Assistant gives it — which, while the browser's address bar is showing, is taller than the screen. The message box and send button fell off the bottom, nothing you could swipe would bring them back, and dragging Home Assistant's own toolbar to reach them pushed this app's header off the top instead. It now measures how much of the screen it can actually see and fits itself to that, following along as the address bar comes and goes. Permission prompts and questions do the same, so their buttons can't end up out of reach either — and the on-screen keyboard no longer covers what you're typing. Home Assistant's own toolbar stays put too: if its page gets scrolled and the menu button disappears off the top, the app puts it back rather than quietly spreading into the gap
- **Switching to another chat while Claude is working now asks first.** Picking a past conversation from Sessions silently stopped the turn in progress, which looked exactly like the reply having been lost. It now says what will happen and waits for you — and the same warning covers the new-chat button and `/new`, which could previously slip past it
- **`ha-tools config-check` catches the errors it used to miss.** It reported "valid" for a config Home Assistant would load *without* the entity you had just written: a bad option in a `template:` or platform entry doesn't stop the config loading, it just makes Home Assistant drop that entity and carry on — and the endpoint the check relied on never mentioned it. Claude followed the tool's own advice, reloaded, and moved on believing a blind was set up that did not exist. The check now reads what Home Assistant logs *while it is checking*, names the file, line and key, and fails
- **`ha-tools reload` verifies the reload instead of the phone call.** It used to report success whenever the request went through. It now surfaces the same errors, and `--expect <entity_id>` will fail if the entity you just wrote doesn't actually appear

## 1.10.0
- **Updated to the current Claude Code engine** (Agent SDK 0.3.237, from 0.3.165 — about two and a half months of fixes and model updates). Nothing changes in how the app is used
- **The slash-command menu only lists commands that do something here.** Commands that exist to control a terminal — `/exit`, `/statusline` and the like — were being offered in the browser, where there is no terminal to exit; they are now filtered out
- **Claude can ask you questions properly again.** When it needs a decision it now puts the options on screen — one question per screen, with an "Other" box for when none of them fit — instead of burying the question in a paragraph of text. It had been switched off because the question never actually reached the browser; it's now intercepted before it runs, so the answer reliably gets back to Claude. A question **waits indefinitely** — backgrounding the app or letting your phone sleep no longer answers it "closed without answering" behind your back; it's still there, on the strip above the message box, whenever you come back
- **A question or permission prompt can be set aside without answering it.** Close it with ✕ and the chat is yours to read; a bar above the message box keeps the request and takes you back to it when you've worked out the answer. Nothing is decided for you, and the turn stays paused
- **Usage limits now say what happens next, where you'll actually see it — and actually get detected.** A limit can throw its own error *after* falsely reporting the turn as successful, which was slipping past detection entirely: no notice, nothing scheduled, and the conversation wrongly marked stale (so the next message started a new chat instead of continuing it — nothing was lost, but it looked like it). The chat now gets a note at the exact point it stopped — when the limit resets, and whether anything is going to pick it up — and if auto-continue is off, the bar above the message box offers to switch it on for *this* limit rather than only the next one
- **Runs of tool calls fold away as they happen**, not once the turn ends — a long turn no longer unfurls into a wall of tool calls before tidying itself up. The folded row names the call that's running right now, and afterwards which tools ran and whether any failed
- **↑ / ↓ arrows to step through your own messages** in a long chat, at the top and bottom right. They appear when you scroll and fade again when you stop
- **Fixed the controls scrolling out of reach on a mobile browser** — scrolling the chat past its end no longer drags the Home Assistant page (and this app's own header) away with it
- **Claude can read your Home Assistant logs again.** Home Assistant 2025.11 stopped writing `home-assistant.log` and removed the API this app used to read it, so the "Recent Errors" section of Claude's startup context had quietly been showing `404: Not Found` instead of your actual errors. It now reads the real log
- **New `ha-logs` tool** — Claude can pull the Core, Supervisor, host, or any app's log on demand (`ha-logs --errors`, `ha-logs self`, `ha-logs app_core_mosquitto`), so "why did my automation fail last night?" can actually be answered. Previously it had no way to reach the logs at all
- A failed log fetch now says so plainly in Claude's context rather than passing the error text off as log content
- **Claude can now debug automations properly.** New `ha-timeline` merges several entities' state changes onto one clock (`ha-timeline light.hall binary_sensor.stairs --days 3 --between 22:00-07:00`) — the "what happened, in what order?" question behind most automation timing bugs, which previously meant Claude writing a throwaway script every time
- **Safe automation edits end to end** — `ha-tools config-check` checks your config's syntax and structure before a reload (and fails loudly if it won't load at all), `ha-tools reload` applies it without restarting HA, and `ha-tools automation show` / `yaml` show what HA actually has loaded versus what's in your `automations.yaml`
- **`ha-tools trace-watch` waits for an automation to genuinely fire** and reports what happened — including runs that its conditions blocked, which is usually the answer when "it just doesn't work". Previously the only way to test a changed trigger was to physically trigger it and hope Claude was still watching
- **Times are consistent everywhere now.** Every helper prints your Home Assistant timezone with an explicit offset (`2026-08-12 23:27:42+01:00`) instead of a mix of raw epoch numbers and UTC — Claude was converting between three different formats by hand, one arithmetic slip away from quietly telling you the wrong time
- **All of Claude's Home Assistant helpers are now one `ha-tools` command** — `ha-tools history / stats / lovelace / logs`, plus `ha-tools ws` for entity states and service calls. `ha-tools --help` lists everything in one place, so Claude can check what it has instead of guessing. Nothing you or Claude already use changes: `ha-history`, `ha-stats`, `ha-lovelace` and `ha-logs` still work exactly as before, as names for the same command

## 1.9.3
- Model picker updated to the current Claude models: **Opus 5** and **Sonnet 5** replace Opus 4.8 and Sonnet 4.6 (Haiku 4.5 is unchanged). If you'd already picked an older model it keeps working and still shows by name — switch in **Settings → Model** to move up
- The Home Assistant suggestions subagent now runs on Sonnet 5

## 1.9.2
- Wording brought in line with Home Assistant's current terminology — add-ons are **apps**, and the install steps in the README now match the real path (**Settings → Apps → Install app → ⋮ → Repositories**). Thanks to Sir_Goodenough on the community forum for flagging it
- Folder mappings updated to Home Assistant's current names (`homeassistant_config` and `all_app_configs`), replacing the deprecated `config` / `all_addon_configs`. Nothing moves inside the app — Home Assistant's config stays at `/config` and other apps' configs at `/addon_configs`. **Now requires Supervisor 2026.07 or newer**
- Fixed the chat jumping to the bottom while you were reading it — a background reconnect replayed the whole conversation, which lost your scroll position and dragged the view down
- Removed the scroll-to-bottom animation when the chat loads; it now opens at the bottom instantly instead of visibly racing down from the top

## 1.9.1
- Composer redesigned so the attach and send buttons sit on their own row below the text — the typing area now spans the full width, like the Claude app
- Fixed attaching **multiple** photos silently failing on mobile (files the picker reported as zero-size were being dropped)
- Attached images are now downscaled before sending, so photos upload far faster and many fit at once (also normalizes formats like HEIC)

## 1.9.0
- **Attach images, photos, and files** to a message — via the paperclip button, pasting a screenshot, or drag-and-drop. Claude reads them (it sees images/PDFs and reads text/code). On mobile the picker offers the camera and photo library

## 1.8.3
- Fixed: after re-authenticating in a long chat, typing "continue" started a new empty session instead of resuming — an auth failure no longer discards the current session

## 1.8.2
- Fixed the sign-in code box vanishing when you switch to the browser and back during (re-)authentication — an in-progress login is now restored on reconnect, and login success is detected only when fresh credentials are written

## 1.8.1
- When your Claude sign-in expires, the chat now shows a "Session expired" screen with a Sign-in button to re-authenticate, instead of just failing with an error

## 1.8.0
- ESPHome build dependencies (patch, compilers, etc.) now install automatically when ESPHome is enabled and reinstall after app upgrades, so compiles keep working without manual apt installs

## 1.7.2
- Fixed the mobile header jittering up and down when scrolling near the bottom of a long chat

## 1.7.1
- App option descriptions trimmed to one or two sentences

## 1.7.0
- **Fixed a host-crash risk from ESPHome builds:** ESPHome/PlatformIO write multi-GB, tens-of-thousands-of-files build caches under `/data`, which the nightly backup was tarring — the tiny-file IO storm starved the host watchdog and hard-reset the Pi. Those caches are now **excluded from backups** (`backup_exclude`), and compiles run at **idle CPU/IO priority** (`nice`/`ionice`) so a build can't starve the host. Caches still persist under `/data` for fast rebuilds
- **Copy button on code blocks and tool output** — hover (or tap on mobile) any code block or tool result to copy it
- **Auto-hiding header on mobile** — on small screens the top bar slides away as you scroll down a long chat and reappears the moment you scroll up, so you don't have to scroll to the very top to reach settings. On larger screens it stays pinned

## 1.6.0
- **ESPHome support** (new `enable_esphome` option, off by default): bundles the ESPHome CLI so Claude can validate, compile, OTA-flash, and stream device logs for boards you manage with the ESPHome app — working directly on that app's config folder. Ships as an opt-in capability module (its own skill + the `esphome` tool); the toolchain installs in the background on first enable, and compilers download on the first build
- The app now runs on a **Debian base** (was Alpine) — required so the ESPHome/PlatformIO compilers can run. No user-visible change beyond that

## 1.5.2
- Fixed: **Plan** can now be set as the default permission mode in the app options. It was offered in the app's dropdown but rejected by the options schema, so you could pick it per-chat but never default to it

## 1.5.1
- Entity links now open **inside** Home Assistant instead of bouncing you out to a web page — clicking an entity opens its usual more-info dialog (a switch gets its toggle, a thermostat its controls, a sensor its history), and automations/dashboards navigate the app without a page reload

## 1.5.0
- **"Always" on permission prompts** — Allow now only covers that one call; the new **Always** button makes the decision stick to the tool so it stops asking (uses the SDK's own suggested permission rules, shown on the prompt so you can see exactly what you're allowing)
- **Home Assistant deep links in replies** — entity ids Claude mentions become links: automations open their editor, other entities open their history. Links open the real HA page outside the app's frame, and only real entities are linked (YAML blocks are left alone)

## 1.4.0
- **Auto-continue on usage limit** (new Settings toggle): when you're signed in with a Claude subscription and hit the 5-hour usage limit mid-response, the app can automatically resume the conversation once the limit resets — no need to come back and nudge it. A banner shows the countdown (with a Cancel), the scheduled resume survives an app/HA restart, and it's off by default. Only offered on subscription sign-in (an API key has no reset time to schedule against); the 7-day limit is not auto-resumed.

## 1.3.1
- Chat no longer auto-scrolls to the bottom when you've scrolled up to read or copy something — incoming responses only pull the view down if you're already at the bottom (sending a prompt re-pins you there)

## 1.3.0
- **Plan mode** added to the permission dropdown — Claude researches read-only and proposes a plan before making changes; you approve the plan to proceed
- **Reasoning effort** selector in Settings (Low → Max) so you can trade speed for depth per chat
- **Message timestamps** — a compact time now appears on each message (live and after a reload)
- **Working indicator shows elapsed seconds** on long turns, so a quiet stretch (deep thinking, a slow tool, or compaction) reads as "still going" rather than stuck
- **Context warning** — the token indicator turns amber, then red with a "run /compact" nudge as the window fills
- **New-dashboard support** — `ha-lovelace create`/`delete` let Claude make and remove Lovelace dashboards (previously it could only edit existing ones)
- **/compact no longer clutters the chat** — the slash-command echo (`<command-name>…`) is filtered from the transcript
- **App logging** — query start/end (with duration), compaction, errors, and a stall watchdog now log to the app log; a new **Verbose logging** option adds per-event detail for diagnosing hangs

## 1.2.0
- New **Allow access to other app configs** option (off by default): when enabled, Claude can read and edit other apps' config folders under `/addon_configs`; while disabled, any tool call touching that path is blocked at the tool layer (enforced in every permission mode, including Auto)

## 1.1.0
- AskUserQuestion no longer fails with a red X: the tool is disabled at the SDK level so Claude asks questions in conversational text instead
- Context indicator now shows real, cache-inclusive usage and **% toward auto-compaction** (from `query.getContextUsage()`) rather than an undercounted input+output figure
- Compaction is now visible — a "Context compacted" divider appears when `/compact` or auto-compaction runs, and the context indicator updates immediately
- CLAUDE.md is now user-editable and persistent: generated HA context moves to `~/.claude/ha-context.md` (refreshed each start) and is `@`-imported by a `~/.claude/CLAUDE.md` that the app seeds once and never overwrites

## 1.0.4
- Context token indicator above the input box shows how many tokens the next send will consume and what % of the model's context window that represents

## 1.0.3
- /usage now shows token counts (input, output, cache read/write, total) and explains what turns means

## 1.0.2
- Typed-but-not-submitted text is preserved when navigating away and back

## 1.0.1
- Markdown rendering in chat responses — tables, code blocks, headers, bold/italic, lists, and inline code now display correctly

## 1.0.0
- Multi-session support, find-in-chat, model/permission persistence, and UX improvements
