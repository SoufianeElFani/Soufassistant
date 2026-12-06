/*
 * The WebSocket protocol: what a connecting browser is told, and what it may
 * ask for.
 *
 * The inbound half is a dispatch table rather than a chain of `else if`s, so the
 * set of messages the client may send is a list you can read.
 */
import { DEFAULT_PERMISSION_MODE } from './config.js';
import { log } from './log.js';
import { runtime } from './state.js';
import { connections, send, broadcast } from './broadcast.js';
import {
  isAuthenticated, isSubscriptionAuth, startLoginFlow, loginUrl, loginProcess,
} from './auth.js';
import { listSessions, parseSession, deleteSession, saveActive } from './sessions.js';
import { pendingDialogs, answerDialog } from './dialogs.js';
import { pendingPermissions, resolvePermission, resolvePromptsAllowedBy } from './permissions.js';
import { saveAttachments, describeAttachments } from './uploads.js';
import { runQuery, abortActive, abortRun } from './run-query.js';
import { viewKey, viewedRun, runFor, runsSummary, broadcastRuns } from './runs.js';
import { existsSync } from 'fs';
import * as autoContinue from './auto-continue.js';
import * as notifier from './notify.js';
import { taskState } from './tasks.js';
import * as scheduler from './scheduler.js';
import * as team from './team.js';
import * as followups from './followups.js';
import * as assistant from './assistant.js';
import * as delegations from './delegations.js';
import * as meetings from './meetings.js';
import * as memoirs from './memoirs.js';
import * as clientFiles from './client-files.js';
import { findBriefing, BRIEFING_NAME, BRIEFING_CRON, BRIEFING_PROMPT } from './manager.js';
import { planUsage, refreshPlanUsage } from './plan-usage.js';
import * as workspace from './workspace.js';
import * as skills from './skills.js';
import { agentsMessage } from './agents.js';
import * as vault from './vault.js';
import { sessionModeMap } from './modes.js';
import * as sessionTools from './session-tools.js';
import * as previews from './previews.js';
import * as roles from './roles.js';

/** Everything a newly connected (or reconnected) tab needs to render the app. */
function greet(ws) {
  send(ws, { type: 'connected' });
  send(ws, {
    type: 'config',
    defaultPermMode: DEFAULT_PERMISSION_MODE,
    autoContinue: autoContinue.autoContinue.enabled,
    autoContinueSupported: isSubscriptionAuth(),
  });
  sendNotifyState(ws);
  send(ws, { type: 'auth_status', authenticated: isAuthenticated() && !runtime.credentialsExpired });
  if (runtime.credentialsExpired) send(ws, { type: 'auth_expired', subscription: isSubscriptionAuth() });
  // A login is mid-flight (reconnected while waiting to paste the code) — restore
  // the URL and code box, so switching to the browser and back does not lose it.
  const url = loginUrl();
  if (url) send(ws, { type: 'auth_url', url });
  send(ws, { type: 'slash_commands', commands: runtime.cachedSlashCommands });
  send(ws, { type: 'models', models: runtime.cachedModels });
  send(ws, { type: 'ha_links', entities: runtime.haLinks.entities, automations: runtime.haLinks.automations });
  send(ws, sessionsMessage());
  send(ws, { type: 'runs', runs: runsSummary() });
  send(ws, historyMessage());
  const run = viewedRun();
  if (run?.backgroundTasks.size) {
    send(ws, { type: 'background_tasks', tasks: [...run.backgroundTasks.values()], sid: run.key });
  }

  // The task-list widget and the scheduled-tasks list are both independent of
  // the active chat, so every connecting tab gets the current state up front.
  send(ws, { type: 'tasks', tasks: taskState.tasks });
  send(ws, { type: 'scheduled_tasks', tasks: scheduler.list() });
  send(ws, { type: 'team_members', members: team.list() });
  send(ws, followups.message());
  send(ws, assistant.recipesMessage());
  send(ws, delegations.message());
  send(ws, meetings.message());
  send(ws, memoirs.message());
  send(ws, assistant.profileMessage());
  send(ws, { type: 'client_files', files: clientFiles.list() });

  // Workspace (root, projects, sync status) and each conversation's last mode.
  send(ws, { type: 'workspace_state', state: workspace.workspaceState() });
  // The listing too: the Artifacts menu's "Recent in the workspace" and the
  // panel read it, and it used to arrive only after a reply or on opening the panel.
  send(ws, { type: 'workspace', entries: workspace.listWorkspaceEntries() });
  send(ws, { type: 'session_modes', modes: sessionModeMap() });
  send(ws, roles.rolesMessage());
  send(ws, agentsMessage());
  send(ws, { type: 'vault_map', map: vault.revealMap() });
  send(ws, { type: 'vault_status', ...vault.vaultStatus() });

  // Plan limits (5-hour / weekly / extra usage): the last snapshot right away,
  // then a refresh (rate-limited inside plan-usage.js) that broadcasts if newer.
  if (planUsage.snapshot) send(ws, { type: 'plan_usage', usage: planUsage.snapshot });
  refreshPlanUsage();

  // Replay a scheduled resume so a reconnecting tab shows the countdown, or —
  // when nothing is scheduled — the standing offer to turn one on.
  const pending = autoContinue.autoContinue.pending;
  const offer = autoContinue.liveLimitOffer();
  if (pending) {
    send(ws, { type: 'auto_continue_pending', resetsAt: pending.resetsAt,
      rateLimitType: pending.rateLimitType, attempts: pending.attempts });
  } else if (offer) {
    send(ws, { type: 'limit_offer', resetsAt: offer.resetsAt,
      rateLimitType: offer.rateLimitType, supported: isSubscriptionAuth() });
  }

  // A question Claude asked while this tab was away belongs to the run, not to
  // the socket that happened to be open — so it is still waiting, and this is
  // what shows it rather than leaving the turn silently paused.
  for (const [id, d] of pendingDialogs) {
    send(ws, { type: 'user_dialog', id, dialogKind: 'askUserQuestion', payload: d.payload,
      ...(d.sid ? { sid: d.sid, conversation: d.conversation } : {}) });
  }

  // Likewise a permission prompt: it belongs to the run, not to whichever tab
  // was open when it was asked (see permissions.js's pendingPermissions).
  for (const [, entry] of pendingPermissions) send(ws, entry.req);
}

function sendNotifyState(ws) {
  notifier.listNotifyServices().then((services) =>
    send(ws, { type: 'notify_state', ...notifier.notifySettings, services }));
}

/** The conversation list, and which one is on screen (`view` is its run key — a draft's too). */
function sessionsMessage() {
  return { type: 'sessions', sessions: sessionTools.decoratedSessions(), activeId: runtime.activeSessionId, view: viewKey() };
}

function broadcastSessions() {
  broadcast(sessionsMessage());
}

/**
 * A conversation's artifacts: the ones recorded reply by reply, plus any its
 * transcript's timing attributes to it (older conversations, shell copies).
 * Files deleted since are left out.
 */
function conversationArtifacts(id, items) {
  const recorded = sessionTools.sessionArtifacts(id, (rel) => {
    const abs = workspace.resolveInWorkspace(rel);
    return !!abs && existsSync(abs);
  });
  let inferred = [];
  try { inferred = sessionTools.inferArtifacts(items, workspace.listWorkspaceEntries(),
      { exclude: sessionTools.claimedElsewhere(id) }); } catch { /* best effort */ }
  return sessionTools.mergeArtifacts(recorded, inferred);
}

/** The conversation on screen: its transcript, whether it is running, and its artifacts. */
function historyMessage() {
  const run = viewedRun();
  const id = runtime.activeSessionId;
  const items = parseSession(id);
  return {
    type: 'history',
    view: viewKey(),
    items,
    running: !!run,
    // The foreground turn is done but a background task it spawned (a
    // subagent, a backgrounded shell command) is still running — distinct from
    // `running` so the UI can show "finishing up in the background" rather
    // than either idle or the ordinary thinking indicator.
    background: !!run && run.backgroundTasks.size > 0,
    artifacts: id ? conversationArtifacts(id, items) : [],
  };
}

/** Everything the browser may send. One entry per message type. */
function broadcastWorkspace() {
  broadcast({ type: 'workspace_state', state: workspace.workspaceState() });
  broadcast({ type: 'workspace', entries: workspace.listWorkspaceEntries() });
}

function sendSkills(ws) {
  send(ws, { type: 'skills', ...skills.listSkills() });
}

const handlers = {
  // ── Workspace panel ──
  workspace_state(ws) {
    send(ws, { type: 'workspace_state', state: workspace.workspaceState() });
  },
  workspace_set_root(ws, msg) {
    const r = workspace.setRoot(msg.path);
    send(ws, { type: 'workspace_result', action: 'set_root', ...r });
    if (r.ok) broadcastWorkspace();
  },
  workspace_create_project(ws, msg) {
    const r = workspace.createProject(msg.name);
    if (r.ok && msg.activate) workspace.setActiveProject(r.name);
    send(ws, { type: 'workspace_result', action: 'create_project', ...r });
    if (r.ok) broadcastWorkspace();
  },
  workspace_set_active(ws, msg) {
    const r = workspace.setActiveProject(msg.name);
    send(ws, { type: 'workspace_result', action: 'set_active', ...r });
    if (r.ok) broadcast({ type: 'workspace_state', state: workspace.workspaceState() });
  },

  // ── Conversations (rename, pin, search, export, duplicate) ──
  session_rename(_ws, msg) {
    if (typeof msg.id !== 'string') return;
    sessionTools.renameSession(msg.id, msg.title);
    broadcastSessions();
  },
  session_folder(_ws, msg) {
    if (typeof msg.id !== 'string') return;
    sessionTools.setFolder(msg.id, msg.folder);
    broadcastSessions();
  },
  session_pin(_ws, msg) {
    if (typeof msg.id !== 'string') return;
    sessionTools.setPinned(msg.id, !!msg.pinned);
    broadcastSessions();
  },
  session_search(ws, msg) {
    send(ws, { type: 'session_search_results', q: msg.q, results: sessionTools.searchSessions(msg.q) });
  },
  session_export(ws, msg) {
    const r = sessionTools.exportSession(msg.id, workspace.workspaceRoot());
    send(ws, { type: 'session_export_result', ...r });
    if (r.ok) broadcast({ type: 'workspace', entries: workspace.listWorkspaceEntries() });
  },
  async session_duplicate(ws, msg) {
    try {
      const r = await sessionTools.duplicateSession(msg.id);
      if (r.ok) roles.copySessionRoles(msg.id, r.id);
      send(ws, { type: 'session_duplicate_result', ...r });
      if (r.ok) broadcastSessions();
    } catch (e) {
      send(ws, { type: 'session_duplicate_result', ok: false, error: e?.message || String(e) });
    }
  },

  // ── Roles (the hats a prompt is written in) ──
  roles_list(ws) { send(ws, roles.rolesMessage()); },
  role_save(ws, msg) {
    const r = roles.saveRole({ id: msg.id || null, name: msg.name, short: msg.short, context: msg.context });
    send(ws, { type: 'role_result', action: 'save', ...r });
    if (r.ok) broadcast(roles.rolesMessage());
  },
  role_delete(ws, msg) {
    const r = roles.deleteRole(msg.id);
    send(ws, { type: 'role_result', action: 'delete', ...r });
    if (r.ok) broadcast(roles.rolesMessage());
  },
  /** Picked in the composer of a conversation that already exists. */
  session_roles(_ws, msg) {
    if (typeof msg.id !== 'string' || msg.id.startsWith('draft:')) return;
    if (roles.setSessionRoles(msg.id, msg.roles)) broadcast(roles.rolesMessage());
  },

  // ── Changes / rewind ──
  turns_list(ws, msg) {
    const id = msg.id || runtime.activeSessionId;
    send(ws, { type: 'turns', id, turns: id ? sessionTools.listTurns(id) : [] });
  },
  async rewind(ws, msg) {
    const id = msg.id || runtime.activeSessionId;
    if (!id || typeof msg.uuid !== 'string') return;
    if (runFor(id)) {
      send(ws, { type: 'rewind_result', dryRun: !!msg.dryRun, canRewind: false, error: 'Stop the running turn first.' });
      return;
    }
    const r = await sessionTools.rewindTo(id, msg.uuid, { dryRun: !!msg.dryRun });
    send(ws, { type: 'rewind_result', id, uuid: msg.uuid, dryRun: !!msg.dryRun, ...r });
    if (!msg.dryRun && r.canRewind) broadcast({ type: 'workspace', entries: workspace.listWorkspaceEntries() });
  },

  // ── File editor ──
  workspace_write(ws, msg) {
    const r = workspace.writeWorkspaceFile(msg.path, msg.content, { expectedMtime: msg.mtime || null, force: !!msg.force, create: !!msg.create });
    send(ws, { type: 'workspace_write_result', reqId: msg.reqId, ...r });
    if (r.ok) broadcast({ type: 'workspace', entries: workspace.listWorkspaceEntries() });
  },
  workspace_delete(ws, msg) {
    const r = workspace.deleteWorkspaceFile(msg.path);
    send(ws, { type: 'workspace_delete_result', path: msg.path, ...r });
    if (r.ok) broadcast({ type: 'workspace', entries: workspace.listWorkspaceEntries() });
  },
  workspace_stat(ws, msg) {
    send(ws, { type: 'workspace_stat', reqId: msg.reqId, path: msg.path, stat: workspace.statWorkspaceFile(msg.path), editable: workspace.isEditable(msg.path) });
  },

  // ── Live previews ──
  previews_list(ws) {
    send(ws, { type: 'previews', previews: previews.listPreviews() });
  },
  preview_stop(ws, msg) {
    const r = previews.stopPreview(msg.port);
    send(ws, { type: 'preview_stop_result', port: msg.port, ...r });
    setTimeout(() => broadcast({ type: 'previews', previews: previews.listPreviews() }), 500);
  },

  // ── Skills panel ──
  skills_list(ws) { sendSkills(ws); },
  skill_toggle(ws, msg) {
    if (typeof msg.id !== 'string') return;
    skills.setSkillEnabled(msg.id, !!msg.enabled);
    broadcast({ type: 'skills', ...skills.listSkills() });
  },
  skill_get(ws, msg) {
    const s = typeof msg.id === 'string' ? skills.readSkill(msg.id) : null;
    send(ws, { type: 'skill_detail', skill: s });
  },
  skill_save(ws, msg) {
    const r = skills.saveLocalSkill({ id: msg.id || null, name: msg.name, description: msg.description, body: msg.body });
    send(ws, { type: 'skill_result', action: 'save', ...r });
    if (r.ok) broadcast({ type: 'skills', ...skills.listSkills() });
  },
  skill_delete(ws, msg) {
    const r = skills.deleteLocalSkill(msg.id);
    send(ws, { type: 'skill_result', action: 'delete', ...r });
    if (r.ok) broadcast({ type: 'skills', ...skills.listSkills() });
  },

  /** The Usage panel was opened — refresh plan limits (rate-limited; replies via broadcast). */
  plan_usage_refresh(ws) {
    refreshPlanUsage().then((snap) => { if (snap) send(ws, { type: 'plan_usage', usage: snap }); });
  },

  auth_check(ws) {
    send(ws, { type: 'auth_status', authenticated: isAuthenticated() });
  },

  auth_login() {
    startLoginFlow(broadcast, () => { runtime.credentialsExpired = false; });
  },

  auth_code(_ws, msg) {
    const proc = loginProcess();
    if (proc && proc.stdin) proc.stdin.write(msg.code + '\n');
  },

  async prompt(ws, msg) {
    // Confidential mode (vault.js): names become pseudonyms *before* anything
    // reaches the model — the text, and the attachments' contents and names.
    const conf = !!msg.confidential && !msg.steer;
    // A locked vault cannot mask: nothing is sent (never fall back to the clear text).
    if (msg.confidential && vault.isLocked()) { send(ws, { type: 'vault_locked', text: msg.text || '' }); return; }
    const before = vault.listEntities().length;
    const saved = Array.isArray(msg.attachments) && msg.attachments.length ? saveAttachments(msg.attachments) : [];
    if (conf) {
      msg.text = vault.mask(msg.text || '');
      const notes = await vault.maskAttachments(saved).catch((e) => [String(e.message || e)]);
      if (notes.length) send(ws, { type: 'confidential_notice', notes });
    } else if (msg.confidential) {
      msg.text = vault.mask(msg.text || '');
    }
    if (saved.length) msg.text = describeAttachments(msg.text, saved);
    delete msg.attachments;   // do not carry the base64 payload any further
    if (vault.listEntities().length !== before) broadcast({ type: 'vault_map', map: vault.revealMap() });
    // A delegated task (delegations.js): its own unattended run, not this conversation.
    if (msg.delegate) {
      try {
        const d = delegations.start({ text: msg.text, title: msg.delegateTitle, deadline: msg.deadline, confidential: !!msg.confidential });
        send(ws, { type: 'delegation_started', item: d });
      } catch (e) { send(ws, { type: 'followup_error', message: e.message }); }
      return;
    }
    runQuery(ws, msg);
  },

  /** Stop — the conversation on screen, or the one named (from the running list). */
  abort(_ws, msg) {
    if (typeof msg.key === 'string' && msg.key) abortRun(msg.key);
    else abortActive();
  },

  // Neither a new chat nor a switch stops anything any more: a conversation that
  // is running carries on out of sight (runs.js), and is there to come back to.
  new_session() {
    autoContinue.clearLimitOffer('new-session');
    runtime.activeSessionId = null;
    runtime.draftKey = null;
    saveActive();
    broadcast({ type: 'cleared' });
    broadcastSessions();
  },

  sessions_list(ws) {
    send(ws, sessionsMessage());
  },

  session_switch(_ws, msg) {
    autoContinue.clearLimitOffer('session-switch');
    const key = typeof msg.id === 'string' ? msg.id : null;
    // A new conversation still running under its draft key (no id yet) can be
    // switched back to by that key.
    if (key && key.startsWith('draft:')) {
      if (!runFor(key)) return;
      runtime.activeSessionId = null;
      runtime.draftKey = key;
    } else {
      runtime.activeSessionId = key;
      runtime.draftKey = null;
    }
    saveActive();
    broadcast(historyMessage());
    const run = viewedRun();
    if (run?.backgroundTasks.size) {
      broadcast({ type: 'background_tasks', tasks: [...run.backgroundTasks.values()], sid: run.key });
    }
    broadcastSessions();
  },

  session_delete(_ws, msg) {
    if (runFor(msg.id)) abortRun(msg.id);
    deleteSession(msg.id);
    sessionTools.forgetSession(msg.id);
    roles.forgetSession(msg.id);
    if (msg.id === runtime.activeSessionId) {
      runtime.activeSessionId = null;
      runtime.draftKey = null;
      saveActive();
      broadcast({ type: 'cleared' });
    }
    broadcastSessions();
  },

  permission_response(_ws, msg) {
    // 'allow' | 'always' | 'deny' — 'always' also persists the SDK's suggested
    // rule so this tool stops prompting. Answerable from any tab — the prompt
    // is not tied to the one that raised it (see permissions.js).
    resolvePermission(msg.id, msg.decision);
  },

  user_dialog_response(_ws, msg) {
    // An answer to an AskUserQuestion. `result` absent means Skip — Claude is
    // told nobody answered and carries on. (Closing the card to read the chat
    // first sends nothing at all: the question stays pending, and the strip above
    // the composer is the way back to it.)
    answerDialog(msg.id, msg.result);
  },

  set_perm_mode(_ws, msg) {
    // Takes effect immediately for ask/acceptEdits/bypass, which route through
    // canUseTool. A run started in 'auto' keeps the SDK classifier for its
    // duration.
    runtime.activePermMode = msg.mode;
    const run = viewedRun();
    if (run) run.permissionMode = msg.mode;
    resolvePromptsAllowedBy(msg.mode, run ? run.key : undefined);
  },

  set_auto_continue(_ws, msg) {
    autoContinue.setEnabled(msg.enabled);
  },

  cancel_auto_continue() {
    autoContinue.cancel('user');
  },

  // Whether this tab is on screen right now. The push is suppressed while any
  // tab is — a dropped or hidden socket is exactly the phone-in-pocket case.
  presence(ws, msg) {
    ws.visible = !!msg.visible;
  },

  set_notify(_ws, msg) {
    notifier.setSettings(msg);
    broadcast({ type: 'notify_state', ...notifier.notifySettings });
  },

  async test_notify(ws) {
    send(ws, { type: 'notify_test', ...(await notifier.sendTest()) });
  },

  // ── Scheduled tasks ──────────────────────────────────────────────────────
  // Deliberately independent of the active chat (see scheduler.js) — these
  // just manage the persisted list; `upsert`/`remove` broadcast their own
  // 'scheduled_tasks' update, so no explicit reply is needed here.
  set_scheduled(ws, msg) {
    try {
      scheduler.upsert(msg.task || {});
    } catch (e) {
      send(ws, { type: 'scheduled_error', message: e.message });
    }
  },

  delete_scheduled(_ws, msg) {
    scheduler.remove(msg.id);
  },

  run_scheduled_now(_ws, msg) {
    scheduler.runNow(msg.id);
  },

  // ── Team panel ───────────────────────────────────────────────────────────
  // The person edits this directly from the panel; Claude can also log a note
  // via the team-notes CLI (/internal/team) — both converge on team.js, which
  // broadcasts its own 'team_members' update, so no explicit reply is needed.
  set_team_member(ws, msg) {
    try {
      team.upsert(msg.member || {});
    } catch (e) {
      send(ws, { type: 'team_error', message: e.message });
    }
  },

  delete_team_member(_ws, msg) {
    team.remove(msg.id);
  },

  // ── Suivis and fiches (followups.js, client-files.js) ──
  followup_save(ws, msg) {
    try {
      const f = msg.item || {};
      if (f.id) followups.update(f.id, f);
      else followups.add(f, { sessionId: msg.sessionId || null, source: 'user' });
    } catch (e) { send(ws, { type: 'followup_error', message: e.message }); }
  },
  followup_delete(_ws, msg) {
    followups.remove(msg.id);
  },
  // ── The personal assistant (assistant.js) ──
  recipe_save(ws, msg) {
    try { assistant.saveRecipe(msg.recipe || {}); } catch (e) { send(ws, { type: 'followup_error', message: e.message }); }
  },
  recipe_delete(_ws, msg) { assistant.deleteRecipe(msg.id); },
  profile_save(ws, msg) {
    try { assistant.saveProfile(msg.profile || {}); } catch (e) { send(ws, { type: 'followup_error', message: e.message }); }
  },
  feedback(ws, msg) {
    try { assistant.addFeedback(msg); } catch (e) { send(ws, { type: 'followup_error', message: e.message }); }
  },

  // ── Délégation (delegations.js) ──
  delegation_approve(ws, msg) { try { delegations.approve(msg.id); } catch (e) { send(ws, { type: 'followup_error', message: e.message }); } },
  delegation_rework(ws, msg) { try { delegations.rework(msg.id, msg.comment); } catch (e) { send(ws, { type: 'followup_error', message: e.message }); } },
  delegation_cancel(_ws, msg) { delegations.cancel(msg.id); },
  delegation_delete(_ws, msg) { delegations.remove(msg.id); },
  offer_status(ws, msg) { try { memoirs.setOfferStatus(msg.id, msg.status); } catch (e) { send(ws, { type: 'followup_error', message: e.message }); } },
  offer_delete(_ws, msg) { memoirs.deleteOffer(msg.id); },
  dutch_delete(_ws, msg) { memoirs.deleteDutch(msg.id); },
  async profile_autofill(ws) {
    try { send(ws, { type: 'profile_draft', profile: await assistant.autofill() }); } catch (e) { send(ws, { type: 'followup_error', message: e.message }); }
  },
  async meeting_brief(ws, msg) {
    try { await meetings.briefNow(msg.id); } catch (e) { send(ws, { type: 'followup_error', message: e.message }); }
  },

  client_files(ws) {
    send(ws, { type: 'client_files', files: clientFiles.list() });
  },
  /** The Monday briefing on or off: a scheduled task with a fixed name. */
  briefing_set(ws, msg) {
    try {
      const existing = findBriefing(scheduler.list());
      if (!msg.enabled) { if (existing) scheduler.remove(existing.id); return; }
      scheduler.upsert({ id: existing?.id, name: BRIEFING_NAME, cron: existing?.cron || BRIEFING_CRON,
        prompt: existing?.prompt || BRIEFING_PROMPT, enabled: true, deliver: msg.deliver ?? existing?.deliver ?? '' });
    } catch (e) { send(ws, { type: 'followup_error', message: e.message }); }
  },
};

export function attach(wss) {
  wss.on('connection', (ws) => {
    connections.add(ws);

    greet(ws);

    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      const handler = handlers[msg.type];
      if (!handler) return;
      try {
        handler(ws, msg);
      } catch (e) {
        log('ERROR', `handling ${msg.type} failed: ${e?.message || e}`);
      }
    });

    ws.on('close', () => {
      connections.delete(ws);
      // The active query is deliberately NOT aborted: it keeps running and
      // persisting, so the chat is complete when the user navigates back.
      // Pending permission prompts and questions are NOT cleared here either —
      // neither is tied to a connection. A phone backgrounding its browser
      // drops the socket routinely, and auto-denying (or auto-answering) on
      // that used to read as the request silently vanishing while the user was
      // away. Both belong to the run, not the socket that happened to be open
      // when they were raised: any tab may still answer, including one that
      // connects later (see greet()'s replay, and dialogs.js / permissions.js).
      // The run itself owns the wait via the tool call's own abort signal, so
      // Stop, a new prompt, or a session switch already end it correctly.
    });
  });
}
