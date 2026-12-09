# Claude Code UI — Home Assistant App

A browser-based Claude Code interface running as an HA app. Provides a chat UI backed by the Claude Agent SDK with direct access to Home Assistant config and state.

## Architecture

```
browser  ←→  WebSocket  ←→  server/lib/  ←→  @anthropic-ai/claude-agent-sdk
                                  ↓
                          ha-tools (this app's one CLI: states, services, registries,
                            history, automation & script traces, running work,
                            dashboards, logs)
                          plugins/homeassistant-config/
```

- **`server/index.js`** — the composition root; wires `server/lib/` together and listens
- **`server/lib/`** — one module per concern (see **Server layout** below)
- **`frontend/app.js`** — the browser composition root; `frontend/js/` holds the modules (see **Frontend layout**)
- **`run.sh`** — App entrypoint; initialises `/data` environment, runs context generation, starts Node
- **`plugins/homeassistant-config/`** — Local plugin with SKILL.md and pre-save YAML validation hook
- **`plugins/productivity-tools/`** — Local plugin (SKILL.md only) covering `claude-tasks`, the `/data/workspace` convention, and scheduled tasks — see **Task List, Workspace, and Scheduled Tasks** below
- **`scripts/`** — `ha-context.sh` (writes the generated HA context to `~/.claude/ha-context.md`), `browser-capture.sh` (auth flow URL capture), `claude-tasks.cjs`/`.sh` (the task-list CLI), and the `ha-tools` helper suite:
  - `ha-tools.sh` — dispatcher; the single entry point (see below)
  - `ha-tools.cjs` — the dispatcher: one command table loaded from `commands/`, one generated `--help`
  - `commands/*.cjs` — every command: `basic` (states, services, templates), `registry`, `history` (history / stats / timeline / logbook …), `monitor`, `automation` (automation, config-check, reload), `lovelace`, and `traces` (automation **and script** traces, `running`, `trace-stuck`, `trace-watch`); see **ha-tools** below
  - `lib/ha-ws.cjs` — shared connect/auth/request client (and subscriptions)
  - `lib/ha-args.cjs`, `lib/ha-output.cjs`, `lib/ha-command.cjs` — argument parsing, the three output shapes, and the `--help`/usage/clock wrapper every `commands/*.cjs` command gets
  - `lib/ha-trace.cjs` — pure trace helpers (config-at-path, open steps, breadcrumbs), unit-tested
  - `lib/ha-time.cjs` — one clock for all output (see "Time" below)
  - `lib/ha-rest.cjs` — the few Supervisor REST endpoints with no WebSocket equivalent
  - `lib/ha-log-scan.cjs` — pure helpers for reading the errors HA logs about itself during an operation
  - `ha-logs.sh` — Supervisor journald log reader, reached as `ha-tools logs` (the one command that is not Node)

### Server layout

`server/index.js` is a composition root and nothing else: it wires the modules,
loads the persisted state, and listens. Everything with behaviour lives in
`server/lib/`, one module per concern.

| Module | Owns |
|---|---|
| `config.js` | every environment variable and derived path |
| `state.js` | the mutable values that span the process (`runtime`) |
| `broadcast.js` | connected sockets, `send()` / `broadcast()` |
| `auth.js` | credentials, auth-error detection, the device-login flow |
| `sessions.js` | Claude Code's on-disk transcript store, and reading it |
| `dialogs.js` | AskUserQuestion interception and pending questions |
| `permissions.js` | the `/addon_configs` guard and `canUseTool` |
| `auto-continue.js` | scheduling and firing a resume after a usage limit |
| `run-query.js` | one turn: SDK options in, wire events out |
| `ws-protocol.js` | the greeting, and a dispatch table of client messages |
| `diag.js` | the `/diag` routes (registered only when `debug` is on) |
| `ha-auth.js` | the HA admin-token guard those routes sit behind |
| `uploads.js`, `ha-links.js`, `mcp.js`, `exec.js`, `log.js` | attachments, entity link targets, MCP hygiene, shelling out, logging |
| `tasks.js` | the task-list widget's state, fed by the `claude-tasks` CLI via `/internal/tasks` |
| `workspace.js` | the configurable workspace root, projects, listing and sync status |
| `modes.js` | Chat / Code / Cowork: per-mode SDK options, the Cowork write fence, per-session modes |
| `skills.js`, `zip.js` | the Skills panel: discovery, on/off, local CRUD, .zip export |
| `brainstorm.js` | the call screen's Brainstorm kind: the sparring-partner prompt with the idea bank, and the wrap-up reply saved as a note + appended to `Banque_idees.md` (see "Brainstorm" below) |
| `stt.js`, `tts.js` | voice for calls and dictation: speech to text with the Whisper app over Wyoming (`/api/stt`), text to speech through HA's TTS engine (`/api/tts`) |
| `roles.js` | the roles (hats) a prompt is written in: the list (seeded with three), each conversation's picks, and the system-prompt section they add |
| `session-tools.js` | conversation titles/pins, search, export, duplicate, per-turn changes and rewind |
| `previews.js` | the /preview/<port>/ proxy for apps running in a Cowork project |
| `runs.js` | several conversations running at once: the run per conversation key (session id, or a draft key until `init`), the shared view, `emit()` to the tabs showing a run |
| `doc-preview.js` | PDF / Office files as page images for the viewer (LibreOffice → PDF → `pdftoppm`), cached under `/data/cache/previews` |
| `plan-usage.js` | claude.ai plan limits for the Usage panel |
| `scheduler.js` | persisted cron-like prompts, ticked and fired as their own unattended SDK calls |
| `cron.js` | the pure 5-field cron matcher `scheduler.js` is built on |
| `team.js` | the Team panel's state, fed by both the UI and the `team-notes` CLI via `/internal/team` |
| `internal.js` | the loopback guard in front of `/internal/*` routes |
| `whatsapp.js`, `whatsapp-relay.js`, `whatsapp-bridge.js`, `whatsapp-policy.js`, `whatsapp-web.js` | the assistant over WhatsApp: settings and Graph API, the Home Assistant relay, the conversations, the per-profile tool policy, the linked-device sidecar (see **WhatsApp** below) |
| `memory-review.js` | every few turns, a forked unattended pass saves what a conversation taught into the auto-memory |
| `followups.js`, `client-files.js`, `manager.js` | the manager's toolkit: Suivis (engagements, daily reminder), Fiches clients (Markdown per client in `Confidentiel/Fiches`), the `followup_*` / `client_file_*` tools, the ✉ Mail rules and the Monday briefing preset (see "Manager toolkit" below) |
| `auto-titles.js` | short conversation titles and their dossier (client, project, Maison / Soufassistant / Travail / Perso) from a throwaway Haiku call after the first reply, plus a background pass over the 40 most recent |
| `trust.js` | the « Confiance » permission mode: read / write-in-workspace allowed, act asked (`classify`) |
| `assistant.js` | templates (recipes), the profile « Ce que je sais de toi », 👍/👎 feedback and learned preferences, `rewrite` (Reformuler), `quick()` one-shot model calls |
| `delegations.js` | delegated tasks: unattended runs with a plan, « À valider » review (`parseReview`), rework by resuming the session |
| `memoirs.js` | the offers memory and the Dutch notebook |
| `meetings.js` | the day's Google Calendar meetings and briefs 30 min before |
| `assist.js` | Soufassistant in HA Assist (package with rest_command + conversation automation, `/assist`), and the gas meter tool |
| `engine.js` | **the one door to the Agent SDK** — `query`, `tool`, `createSdkMcpServer`, `forkSession`; applies the model provider to every call. No other module imports the SDK (a unit test checks this) |
| `provider.js`, `gateway.js` | Hub › Modèle: which provider the agent runs on (Claude / Anthropic-compatible / LiteLLM), role mapping (`main`, `fast`), the env handed to the CLI; the LiteLLM gateway installed on first use under `/data/litellm` |
| `mcp-http.js`, `portability.js` | the data layer as a standard MCP server (port 7682, bearer token, off by default); the five-check portability test |

Rules that keep it readable: **no top-level side effects** beyond pure
constants (the composition root does the starting); anything genuinely shared
and mutable goes on `runtime` in `state.js` rather than becoming another
file-scope `let`; and the module graph is **one-way** — `run-query` imports
`auto-continue`, and the resume runner is injected back at startup rather than
closing the cycle.

**Adding a `COPY` to the Dockerfile:** `server/lib/` is copied as a directory.
A new top-level file under `server/` needs its own `COPY` line, and
`ARG SCRIPTS_VER` must be bumped or Docker will serve the cached layer.

### Frontend layout

`frontend/app.js` is likewise a composition root; the modules are in
`frontend/js/`, loaded with `<script type="module">`. **There is no build step
and there should not be one** — the files are served straight from the
container and loaded through the ingress, and relative module specifiers
resolve correctly there.

`marked.min.js` stays a classic `<script>` before the module (it sets a
global; classic scripts run before deferred modules).

The one thing to know before editing: an ES module's exported binding is
**read-only in the importing module**, so a value more than one module writes
cannot be an exported `let`. Those live on the `S` object in `js/state.js`.
Anything only one module touches stays a plain `let` in that module — do not
add to `S` reflexively.

## Deploying to a Home Assistant box

```bash
tools/deploy-to-ha.sh              # copy + rebuild
tools/deploy-to-ha.sh --prune      # ...and list files on the box that no longer exist locally
tools/deploy-to-ha.sh --live       # ...and run the live smoke suite afterwards
tools/deploy-to-ha.sh --no-rebuild # copy only
```

It lives outside `claude-code-ui/` on purpose — CI triggers on
`claude-code-ui/**`, and editing a deploy script should not queue an image
build. The manual sequence is still documented under **Deploy Workflow** below;
the script exists because that sequence has traps in it (chiefly: copying the
repo restores the `image:` key, which then has to be stripped again or the
rebuild fails with `AppRebuildImageBasedError`).

**A rebuild restarts the app**, so any in-progress chat drops.

## Testing

```bash
cd claude-code-ui
npm install                # dev-only; server/package.json is the runtime manifest
npm run test:changed       # fast local check: only the tiers the changed files can break (see test/run-changed.mjs)
npm test                   # unit + server integration + CLI
npm run test:browser       # the real UI in headless Chrome (needs Chrome; CHROME_PATH to point it)
npm run test:live          # smoke test against the deployed app on the real HA box
npm run test:live -- --with-agent    # ...plus one real agent turn (spends tokens)
npm run test:live -- --mutating      # ...plus a write to the live conversation
```

`test/` is **not** copied into the image, and its dependencies live in
`claude-code-ui/package.json` rather than `server/package.json` — adding a test
dependency must never bust the Dockerfile's `npm install` layer. A unit test
asserts the two manifests agree on anything they share.

| Layer | What it does |
|---|---|
| `test/unit/` | pure functions — transcript parsing, the clock, permission labels |
| `test/integration/` | boots the real `server/index.js` in a child process and drives the real WebSocket protocol. The Agent SDK is replaced by a **scripted stub** via a module-resolution hook (`--import test/helpers/sdk-loader.mjs`), so production code is untouched and no 240 MB SDK is needed |
| `test/cli/` | runs the real `ha-tools` (incl. `logs`) / `ha-context` against a fake Home Assistant (WebSocket + Supervisor REST) |
| `test/browser/` | drives the actual UI in headless Chrome, and asserts a clean console — in a no-build-step app there is nothing else to catch a typo'd identifier. `ui.test.mjs` is the main flow plus the two phone-layout suites (the app alone, and the app inside a stand-in for HA's panel page — request-interception serves that shell same-origin, and it is deliberately 100px taller than the screen, which is the geometry that broke), `modules.test.mjs` proves every module loads and runs, `interactions.test.mjs` goes deeper into the paths no wire assertion can stand in for (setting a question aside, paging a dialog, opening a folded run, find navigation, scroll anchoring) |
| `test/parity/` | `npm run test:parity` — the old `ha-ws-client` binary this app once shipped (pinned by sha256) and the built-in one, run against the same fake HA inside an unprivileged user+network namespace (the old binary hard-codes `ws://supervisor`), `--json` compared command by command. Not part of `npm test`: it downloads a binary |
| `test/live/` | the part only the real thing can answer: does the Supervisor token authenticate, do the tools reach a live instance, is the log endpoint still there. Read-only by default |

The integration tests are **characterisation tests**: they were written against
the behaviour as it was, and they are what makes a restructure safe. When one
fails after a change, the question is whether the behaviour was meant to change
— not whether to update the assertion.

The live suite needs the **`debug` app option on**; without it the `/diag`
routes are not registered and every probe returns the SPA. It also needs an **HA
admin token** for the `/diag` checks (`HA_API_TOKEN`, or `HOME_ASSISTANT_TOKEN_NICK`
as privd delivers it — `prsecret Home-assistant-token-nick -- npm run test:live`);
without one those checks are *skipped*, not failed. It reaches the
container through SSH (the app's IP is on Docker's internal network) — override
with `HA_SSH_HOST` / `HA_SSH_PORT` / `HA_SSH_USER` / `HA_SSH_KEY`, or pass
`--local` when running inside the container.

### Agent memory (CLAUDE.md)

`ha-context.sh` writes the live Home Assistant context to `~/.claude/ha-context.md` (i.e. `/data/home/.claude/ha-context.md`), regenerated on every start. `run.sh` seeds `~/.claude/CLAUDE.md` **once** with a `@ha-context.md` import line and never overwrites it, so the user's own instructions are user-editable and persist across restarts/updates (everything under `/data` is persistent). Claude Code resolves the `@ha-context.md` import relative to CLAUDE.md's directory.

## Deploy Workflow

SSH key: `~/.ssh/ha_claude`. Host: `192.168.1.10:222`. **User: `hassio`**, not `root` —
this HA install uses the community "Advanced SSH & Web Terminal" app (the
official "Terminal & SSH" app has no protection-mode toggle). `hassio` has
genuine passwordless root via `wheel` (`sudo -n whoami` → `root`), so anything
needing root goes through `sudo`, not a different login.

```bash
# Copy to app directory on HA host. -O forces the legacy SCP protocol — this
# app has no SFTP subsystem, so a modern scp fails with "Connection closed"
# without it. /addons/ itself is root-owned (mkdir there needs sudo), but the
# existing claude-code-ui/ dir is hassio-owned, so copy INTO it, not onto
# /addons/ directly.
scp -O -P 222 -r claude-code-ui/* hassio@192.168.1.10:/addons/claude-code-ui/

# scp MERGES, it doesn't mirror — files removed locally since the last deploy
# stay on the host unless deleted explicitly. Diff scripts/ against the repo
# after a deploy, or track deletions by hand as below.
ssh -p 222 hassio@192.168.1.10 "rm -f /addons/claude-code-ui/scripts/<removed-file>"

# If scp reports "Permission denied" on individual files: a previous rebuild
# (which runs as root) left some files root-owned inside the hassio-owned
# directory. Fix ownership, then retry the copy:
ssh -p 222 hassio@192.168.1.10 "sudo chown -R hassio:hassio /addons/claude-code-ui"

# IMPORTANT: strip the `image:` key from the REMOTE copy so the Supervisor
# builds from the Dockerfile. config.yaml ships `image:` for STORE installs
# (prebuilt image), but with it present `need_build` is false (ATTR_IMAGE not
# in data) and `ha apps rebuild` errors (AppRebuildImageBasedError) / `update`
# pulls the published image instead of your local changes.
ssh -p 222 hassio@192.168.1.10 "sed -i '/^image:/d' /addons/claude-code-ui/config.yaml"

# `ha` CLI calls need a LOGIN shell. Non-interactive `ssh host "ha ..."` doesn't
# source the profile script that exports SUPERVISOR_TOKEN, so a bare `ha`
# command fails `unauthorized: missing or invalid API token` even with
# protection mode off and everything else correct. Wrap every `ha` call:
ssh -p 222 hassio@192.168.1.10 "bash -lc 'ha apps rebuild local_claude-code-ui'"   # same version
ssh -p 222 hassio@192.168.1.10 "bash -lc 'ha apps update local_claude-code-ui'"    # after a version bump
ssh -p 222 hassio@192.168.1.10 "bash -lc 'ha apps info local_claude-code-ui'"      # state / version
ssh -p 222 hassio@192.168.1.10 "bash -lc 'ha apps logs local_claude-code-ui'"      # startup / runtime logs

# To shell into the running container: `ha apps exec` is not a real subcommand
# (it silently falls through to something else). Use docker directly — the
# container is named app_<slug>, not addon_<slug>:
ssh -p 222 hassio@192.168.1.10 "sudo docker exec app_local_claude-code-ui ha-tools --help"
```

To bust Docker layer cache for shell script changes, bump `ARG SCRIPTS_VER` in the Dockerfile.

Rebuilding restarts the app — any in-progress Claude Code UI session on HA drops.

## Releasing

**Do not bump `version:` on every commit.** Home Assistant reads that value
straight off `master` to decide whether an update is available, so bumping it
tells every installed user there's a new release — and if CI hasn't published a
matching image tag yet, their update *fails*. The version and the published
image must stay in lockstep.

The rule is therefore: **`version:` in `config.yaml` names the latest released
image; a bump *is* the release.** Ordinary commits leave it alone. CI enforces
this — it runs on every push touching `claude-code-ui/**`, but the `version` job
checks GHCR and skips the build entirely when that version is already published,
so a published tag is never silently overwritten.

Day to day, land changes with the version untouched and add them under
`## Unreleased` at the top of `CHANGELOG.md`. To cut a release:

1. Rename the `## Unreleased` heading to the new version number
2. Bump `version:` in `config.yaml` to match
3. Commit and push **to the `next` branch** (`git push origin HEAD:next`), never
   straight to `master`. CI tests and builds there; the `promote` job then
   fast-forwards `master` to that commit **only once the images exist**, so
   Home Assistant (which polls `master` on its own schedule) never offers a
   version it cannot pull. Pushing a bump straight to master is what made the
   0.3.0 update fail with "manifest unknown" for a few minutes. Non-release
   commits go through `next` the same way (promoted once the tests pass).

`workflow_dispatch` takes a `force` input to rebuild and overwrite an
already-published version; use it only to repair a broken publish.

**Agent SDK updates** arrive as Dependabot PRs (`.github/dependabot.yml`:
weekly, SDK only, held back until a release is 3 days old). A PR runs the tests
plus an **image smoke test** — builds the amd64 image, runs `claude --version`,
imports `query` — and never publishes. Merging one is not a release: add a line
under `## Unreleased` and ship it with the next version bump.

## Prebuilt images (CI)

`.github/workflows/build.yml` builds a multi-arch image with the Home Assistant
`builder` composite actions (`prepare-multi-arch-matrix` → `build-image` →
`publish-multi-arch-manifest`, pinned to `2026.06.0`) and pushes it to
`ghcr.io/xionic/claude-code-ui:<version>` + `:latest` — but only when that
version isn't already published (see **Releasing** above). The new builder does **not** read
`build.yaml`, so the workflow passes `BUILD_FROM` per arch. Store installs pull
this image (via the `image:` key in config.yaml); local dev builds from source
after the `sed` strip above. **One-time GHCR setup:** after the first successful
run, set the `claude-code-ui` package visibility to **public** so users can pull
anonymously.

## Environment

- **Platform**: Raspberry Pi 4 (aarch64), Home Assistant OS
- **`SUPERVISOR_TOKEN`**: Injected automatically by HA Supervisor; authenticates REST calls via `http://supervisor/core/api/`
- **`ANTHROPIC_CONFIG_DIR`**: `/data/.config/claude` — persists Claude auth credentials across restarts
- **`WORK_DIR`**: `/config` (HA config directory, mounted read-write)

### Folder maps

`config.yaml` uses the current Supervisor map types with **explicit `path` pins**:
`homeassistant_config` → `/config` (its default is `/homeassistant`) and
`all_app_configs` → `/addon_configs` (its default is `/app_configs`). The pins are
deliberate — `WORK_DIR`, the persisted Claude session keys (`~/.claude.json` is
keyed on the project dir `/config`), the `/addon_configs` guard in
`server/index.js`, and the ESPHome fallback in `run.sh` are all written against
these paths, so taking the new defaults would be a breaking change, not a rename.
The legacy names (`config`, `all_addon_configs`) still work but log deprecation
advisories; `all_app_configs` requires **Supervisor 2026.07+**.

## Authentication

Claude authenticates via device flow (`claude auth login`) or `ANTHROPIC_API_KEY` in app config. Credentials persist in `/data/.config/claude/.credentials.json`. The server checks this on connect and shows a login screen if unauthenticated.

## HA Tool Access

Patterns for interacting with HA at runtime:

| Tool | Use case | Auth |
|------|----------|------|
| **ha-tools state / states-filter / entities / template / call …** | Entity states, registry search, Jinja templates, service calls (`call` changes HA) | `$SUPERVISOR_TOKEN` auto |
| **ha-tools running / trace-stuck / trace-timeline / trace-summary / traces** | Automation **and script** traces (`--domain script\|automation`, or `script.x`), what is executing right now and for how long, and which step an unfinished run is waiting on. `trace` / `trace-latest` print the whole raw trace | `$SUPERVISOR_TOKEN` auto |
| **ha-tools history** / **stats** | State history / long-term statistics over a window (a trailing hours number, `--hours`, `--days`, or `--from`/`--to`) — wraps `history/history_during_period` + `recorder/statistics_during_period` | `$SUPERVISOR_TOKEN` auto |
| **ha-tools timeline** | Several entities' state changes merged onto one clock (`--between HH:MM-HH:MM`) — the core automation-debugging move | `$SUPERVISOR_TOKEN` auto |
| **ha-tools automation** | `list` / `show` (config HA has loaded) / `yaml` (its block in `automations.yaml`, numbered) | `$SUPERVISOR_TOKEN` auto |
| **ha-tools config-check** / **reload** | Validate config then reload a domain — REST-only, previously hand-rolled curl. Both read the Core log across the call to catch per-entity errors HA only logs (`--no-log-scan` opts out); `reload --expect <entity_id>` asserts the entity materialised | `$SUPERVISOR_TOKEN` auto |
| **ha-tools trace-watch** | Block until an automation actually fires, then report the trace (incl. condition-blocked runs). Waits 100s by default | `$SUPERVISOR_TOKEN` auto |
| **ha-tools lovelace** | Lovelace dashboards (list / get / save / create / delete) over WebSocket | `$SUPERVISOR_TOKEN` auto |
| **ha-tools logs** | Core / host / Supervisor / per-app logs via the Supervisor journald endpoints | `$SUPERVISOR_TOKEN` auto |
| **REST curl** | States, services (`/api/...`) | `Authorization: Bearer $SUPERVISOR_TOKEN` |
| **Direct YAML edit** | YAML-mode dashboards & all config files in `/config` | file is on disk, no auth |

**Safety:** the agent is instructed (via `ha-context.sh` CLAUDE.md + the plugin SKILL.md) to never edit `/config/.storage/*` or the recorder DB without asking the user first — they need a restart, bypass validation, and corrupt easily.

### ha-tools

`ha-tools` is this app's one CLI — a single name, on purpose. The consumer is an
agent: two spellings of a tool are a choice it has to make for no benefit, and every
alias is another line in the context it carries. (The third-party `ha-ws-client`
binary and the `ha-history` / `ha-stats` / `ha-timeline` / `ha-lovelace` / `ha-logs`
shortcuts were removed outright, along with the duplicate commands `trace-debug`,
`history-full`, `states-json` and `watch` — a clean break, no compatibility shims.)
`ha-tools --help` maps every HA command available in the container. `ha-tools.sh`
execs Node for everything except `logs`, which is a bash script.

The WebSocket subcommands share `scripts/lib/ha-ws.cjs`, which owns the connect →
`auth_required` → `auth_ok` handshake and turns each command into a promise keyed
on the message id. Add a new helper by adding a definition to `commands/*.cjs`
(see below) — not a function in `ha-tools.cjs`, and not another top-level script.

#### One tool, one contract (`commands/*.cjs`)

`ha-tools.cjs` is only a dispatcher: it loads every module in `commands/` into one
table and generates `--help` from it. Each command is a plain definition —
`{ name, usage, summary, flags, min, examples, run }` — and `lib/ha-command.cjs`
supplies argument parsing, `--help` (stdout, exit 0, with examples), usage errors
(stderr, exit 2), the HA-timezone clock and the output shapes. A new command is its
definition and its `run()`; `ha-tools.sh` has no command list to forget. Definition
options beyond the above: `formats: ['tsv']` (extra `--format` values), `ws: false`
(REST-only commands — `config-check` and `reload` — must not need a WebSocket to
work), `validate(parsed)`, `mutates: true` (marks the command `[changes HA]` in the
help — an agent under a permission mode should be able to tell a read from a write),
and `listing` / `range` / `showAge`, which opt in to `--max-items`, `--from`/`--to` and
`--show-age`.

- **Shared flags work in any position**, including before the command
  (`ha-tools --json state x`): `--json`, `--compact`, `--format`, `--no-headers`,
  `--utc`. **A command accepts a flag only if it acts on it**: `--max-items`,
  `--from`/`--to` and `--show-age` are opt-in per command, and an undeclared flag is a
  usage error — an ignored flag is an agent believing it filtered when it didn't.
  (`--no-timestamps` was accepted by everything and honoured by nothing; it is gone.)
  `--compact` is lossless: a list is one line per item, a document is its complete JSON
  on one line — never a prefix of it.
- **`--json` is one envelope everywhere**, on one line:
  `{"success":…,"command":…,"data":…,"count"?:…,"timezone"?:…}`. A list command's
  `data` is the array and `count` its length; `timezone` is present whenever the
  command formatted times, so the zone travels with them. **`success` always agrees
  with the exit code**: a failure prints `{"success":false,"command":…,"error":…}`
  (an invalid `config-check` or a `reload --expect` that missed keeps its `data`
  too), on top of the stderr message and the non-zero exit. The default output of a
  *document* command (`lovelace get`, `automation show`, `config-check`, `reload`,
  `state`, the traces) is the bare pretty JSON, so `lovelace get x > f` followed by
  `lovelace save f` round-trips — and `save` accepts a `--json` envelope too.
- **Windows are spelled one way across `history`, `stats`, `timeline`, `logbook`,
  `attrs`:** a trailing hours number (`history x 6`), `--hours N`, `--days N` (may be
  a fraction), or `--from`/`--to`. Two of the first three is a usage error, not a
  quiet pick. With no `--to` no `end_time` is sent: HA reads that as "up to now".
  (They used to mean two different things — a date range under `ha-tools`, "last N hours"
  under `ha-ws-client` — which is why they were merged.)
- **Where the Go tool re-serialised HA's data through a struct** (dropping most
  fields), `data` is HA's raw value — a superset, which `npm run test:parity` checks.
- **`fire-event` is new** — SKILL.md documented it but the Go tool never had it.
- **`ha-history` / `ha-stats` used to print HA's raw object by default**; now `--json` is
  the envelope (the raw points are its `data`) and the default is text.
- **`trace-watch` waits 100s by default**, not 15 minutes: a foreground command is cut off at
  about two minutes, so a longer default meant the agent never saw a result. For a longer wait
  it passes `--timeout` and runs the command in the background.

#### Traces, scripts and running work (`commands/traces.cjs`)

HA's trace API is domain-generic (`trace/list` / `trace/get` take `domain:
"automation" | "script"`); the Go tool hard-coded `automation`. Every trace command now
takes `--domain script|automation` **or** reads it from `script.x` / `automation.x`
(a conflict is exit 2; a bare name tries automation first and falls back to script,
saying so on stderr).

- **item_id.** An automation's trace key is its `attributes.id`. A script's was verified
  live to be its **object id** (`nick_blind_creep_open`); the resolver still checks the
  trace list and falls back to the registry `unique_id`, rather than assuming.
- **Newest run = newest `timestamp.start`, never "the first listed".** HA lists traces
  **oldest first** (verified live), so the Go tool's `traces[0]` "latest" was actually
  the *oldest* stored run for `trace-latest` / `trace-summary` / `automation-config`.
- **Script steps are `sequence/…`, not `action/…`.** The Go tool's `trace-actions` kept
  only `action/` paths, so it was empty for scripts; it is now every step except
  top-level trigger/condition. Nested paths (`sequence/1/parallel/0/sequence/2`,
  `…/choose/0/sequence/0`, `…/default/0`, `…/if/condition/0`, `…/then/0`,
  `…/repeat/sequence/0`) resolve back into the config via `lib/ha-trace.cjs`'s
  `configAt()`. HA writes the word `condition` under `if` where the config has the
  list directly — a real-instance finding the fixtures didn't have.
- **Timeline and vars are chronological.** The Go tool iterated a map, so order was random.
- **`running`** lists scripts that are `on` and automations with `current > 0` (an
  automation's `on` only means *enabled*), joined to the running traces (`state:
  running`) for how long. If no running trace is stored the duration is `null`/`?` —
  never guessed from `last_triggered`. The **effect** column states what the mode does
  to the next trigger (`single` → dropped, `queued` → queues or drops when full, …);
  it never says "stuck", per the design rules below.
- **`trace-stuck`** finds open steps: one a trace records as mid-wait (`delay` with
  `done: false`, `wait` with `completed: false`), or the trace's own `last_step` with no
  result yet. The first kind is *explicit*; the second is flagged `[inferred from
  last_step]`. A parallel script can wait in several branches — all are listed, deepest
  first. A step with a `child_id` (a script call) is followed into the child's run, to a
  depth of 5. A `wait_template` is rendered once, now, without the run's variables
  (and says so); `--no-render` skips that.

#### Design rules (the consumer is an agent, not a person)

These came out of a real debugging session's feedback and are worth holding to,
because the failure modes are asymmetric: a human discards a bad diagnostic, an
agent believes it and spends three tool calls acting on it.

- **Never state an inferred cause as fact.** Say what failed
  (`websocket automation/config failed (…)`), not what you guess caused it. The
  the old upstream `ha-ws-client automation-config` announced "blueprint automation with
  no stored traces" from a branch that can only run when the automation is *not*
  a blueprint, and while traces exist — that message cost an agent several calls.
- **Empty is `[]`, broken is a non-zero exit.** `success: true` with a `null`
  payload is indistinguishable from a failed query, so an agent abandons the tool.
  `timeline` goes further and names entities that returned nothing at all, since
  "no events" and "you typo'd the entity_id" otherwise look identical.
- **Output shape is an API.** Flat rows with a header, or JSON with a documented
  top level. If the shape is unknown-nested, the caller writes a recursive walker
  to find the payload — a whole tool call spent on plumbing.
- **Do the plumbing here.** Merging several entities' histories onto one clock is
  the common debugging move, so it's `timeline`, not a script the agent rewrites
  each session.

#### Time

`lib/ha-time.cjs` is the only place that formats a timestamp. Everything prints
Home Assistant's configured timezone (fetched per-run via `get_config`) with an
explicit offset — `2026-08-12 23:27:42+01:00` — and `--utc` opts out.

The container clock is **UTC and never inherits HA's timezone**, so `new Date()`
formatting would silently shift every reported time by the user's offset. HA also
hands out three formats depending on the API — epoch floats (history), UTC ISO
(state attributes), local (`now()` in templates) — and an agent doing arithmetic
across two of them gets it wrong quietly. `toMillis()` normalises all three.

`ha-ws-client` was a third-party MIT Go binary
([schoolboyqueue/home-assistant-blueprints](https://github.com/schoolboyqueue/home-assistant-blueprints)
v1.8.1, downloaded per-arch in the Dockerfile) and was deliberately left alone while it
was good enough. **It was absorbed on 2026-10-18**: it hard-coded the `automation` trace
domain, reported the *oldest* run as the latest, panicked now and then ("concurrent write
to websocket connection" in `stats-multi`), and could not be extended without owning Go
and cross-compilation. Its name is not kept as an alias (one name for the agent);
`scripts/commands/NOTICE` carries its MIT licence.
**`npm run test:parity` is the regression net**: it runs the pinned old binary and the
built-in implementation against the same fake Home Assistant and compares their `--json`
for every command, with each *intended* difference written down in the test (anything
else is a regression). Run it before changing a ported command.

Everything here connects to
`ws://supervisor/core/api/websocket` with `$SUPERVISOR_TOKEN`. Lovelace is
WebSocket-only (the REST `/api/lovelace/*` endpoints 404). Full command reference
is in `plugins/homeassistant-config/skills/homeassistant-config/SKILL.md`.

### Logs — journald only (HA 2025.11+)

**`/config/home-assistant.log` no longer exists** on HAOS/Supervised, and the Core
REST endpoint **`/api/error_log` was removed with it** — it returns 404 while
remaining listed in the HA developer docs, so it looks available and isn't.
Verified against Core 2026.8.1: `/api/config` and `/api/states` answer 401
unauthenticated (route present) while `/api/error_log` answers 404, same as a
nonexistent route.

Logs now come from the Supervisor's journald endpoints, which need `hassio_api`
(config.yaml grants it): `core/logs`, `host/logs`, `supervisor/logs`,
`addons/self/logs`, `host/logs/identifiers[/<id>]`, `host/logs/boots`. They take
`?lines=N`, `?boot=N`, `?verbose`, `?follow`, return **plain text**, not JSON,
and **colour it with ANSI escapes** — strip with `sed 's/\x1b\[[0-9;]*m//g'` or
the codes land in whatever you generate. `scripts/ha-logs.sh` (exposed as
`ha-tools logs`) wraps all of this; `section_recent_errors()` in `ha-context.sh` uses
`core/logs` for the startup context.

**Validate on the HTTP status, never on the body.** This endpoint's removal went
unnoticed for months precisely because `section_recent_errors()` only checked for
*empty* output: the body `404: Not Found` is short, non-empty, plausible text, so
it was pasted into Claude's context as though it were the error log. Content
sniffing can't fix that either — only Core/host/Supervisor logs are
timestamp-first; an app's log is raw container stdout with no guaranteed shape.

### Diagnostics

`GET /diag` runs a read-only auth/connectivity probe from inside the container: reports `$SUPERVISOR_TOKEN` presence, then exercises `ha-tools`, REST, and `ha-tools lovelace` with the live token. Use it to confirm what authenticates without theorising.

All diagnostic routes are **only registered when the `debug` app option is `true`** (default `false`); otherwise they're absent and requests fall through to the SPA. Enable via the app **Configuration** tab, or the Supervisor API (`POST /addons/local_claude-code-ui/options` with the full options object incl. `"debug": true`, then restart). The Supervisor token is available as `$SUPERVISOR_TOKEN` inside the SSH & Web Terminal app.

#### They need a Home Assistant admin token (`server/lib/ha-auth.js`)

Every `/diag` route requires `Authorization: Bearer <token>`, where the token is a
Home Assistant **long-lived access token** belonging to an **admin** user. Missing
or rejected → 401, valid but not an admin → 403, Home Assistant unreachable → 503:
it **fails closed**, because an unvalidatable token must never be treated as valid.

These endpoints were unauthenticated until 1.14.0, which mattered more than
"diagnostics" suggests: `/diag/query` and `/diag/feed` run a real turn with every
tool auto-approved (code execution, `/config` write access), `/diag/conv?clear=1`
clears the conversation, and `/diag/grep` / `/diag/sesslist` hand back transcripts.
Nothing on the LAN could reach them — the port is unpublished and the container
sits on the `hassio` bridge alone — but every other app, Core and the Supervisor
could. The guard is mounted on the group (`app.use('/diag', requireHaAdmin)`), so a
route added later is covered without anyone remembering to.

**Validated against Core directly (`homeassistant:8123`), never the Supervisor
proxy.** Measured: `http://supervisor/core/api/` answers **200** to this app's own
`SUPERVISOR_TOKEN`, so validating there would accept the add-on's own credentials —
and every other app's — as a user key; Core answers **401** to that token and 200
only to real Core tokens. One WebSocket round-trip does both jobs: the `auth`
handshake proves the token is genuine, then `auth/current_user` reports `is_admin`
(there is no REST endpoint for the second part). Verdicts are cached ~5 min keyed on
a SHA-256 of the token, never the token itself; `unreachable` is never cached.

The live suite reads the token from `HA_API_TOKEN` or `HOME_ASSISTANT_TOKEN_NICK`
(what privd delivers), and **skips** the /diag checks when neither is set:
`prsecret Home-assistant-token-nick -- npm run test:live`.

Endpoints:
- `GET /diag` — env + auth probes (`ha-tools`, REST, `ha-tools lovelace`) and the persisted-MCP extract from `~/.claude.json`.
- `GET /diag/config` — dumps the Claude config files the SDK may load settings/MCP from.
- `GET /diag/query?q=...` — runs a **real headless agent query** with tools auto-approved and returns the streamed events (init `mcp_servers`/`tools`, every `tool_use`/`tool_result`, text, result). This is the fastest way to emulate a user prompt and see which tools load and what errors come back.
- `GET /diag/conv` — inspect the persisted conversation (transcript length, resume id, file status). `?clear=1` clears it.
- `GET /diag/feed?q=...` — drive one real turn through the persistence path (records + saves + resumes), for verifying chat persistence without a browser.

```bash
IP=$(ha apps info local_claude-code-ui --raw-json | jq -r .data.ip_address)
# HA_TOKEN: Profile → Security → Long-lived access tokens, on an admin account.
curl -H "Authorization: Bearer $HA_TOKEN" http://$IP:7681/diag | jq .
curl -H "Authorization: Bearer $HA_TOKEN" \
  "http://$IP:7681/diag/query?q=Tell%20me%20the%20car%20battery%20state" | jq '.events'
```

**ha-mcp has been removed entirely** — it was unreliable (broken WebSocket auth; mis-reports dashboards; the SDK doesn't invoke `canUseTool` for MCP tools so they bypass prompts). Use `ha-tools` + direct YAML edits, which run as Bash/Edit calls and honour the permission mode. The `enable_ha_mcp` / `ha_token` app options are gone.

**Important — persisted MCP state:** the Claude CLI persists MCP servers into `~/.claude.json` (`projects["/config"].mcpServers`), and the SDK auto-loads them on every run. An early MCP-enabled build wrote a `home-assistant` server there, which kept loading and causing "Invalid authentication token" errors long after we stopped configuring it. `sanitizeMcpState()` in `server/index.js` strips persisted `mcpServers` (global + per-project) at startup so the app never loads a stale MCP server. **Do not remove it** even though we no longer configure any MCP servers ourselves.

**Important — the account's claude.ai connectors:** from Agent SDK **0.3.26x** the
CLI also auto-fetches the *claude.ai account's* cloud connectors (Gmail, Drive,
Calendar …) and connects them. They arrive over the network from the logged-in
account, not from any file, so `sanitizeMcpState()` cannot see them — the live
suite caught three loading straight after the 0.3.237 → 0.3.274 bump. Every run
therefore passes `settings: MCP_FREE_SETTINGS` (`disableClaudeAiConnectors`,
`server/lib/mcp.js`), which is any-source-true and highest priority as an inline
`settings` object. This is a permission matter, not tidiness: **the SDK does not
invoke `canUseTool` for MCP tools**, so a connector's tools would run with no
prompt in any mode — outside the permission mode the user picked, and reaching
their mailbox rather than their house. `/diag/query` passes the same settings, or
it would report connectors a real turn does not have.

### Other apps' configs (`/addon_configs`)

The `all_app_configs` map in `config.yaml` mounts every other app's config folder at `/addon_configs/<repo>_<slug>/`. HA folder maps are **static** (always mounted; can't be toggled per-option), so access is gated in the app instead: the `allow_addon_configs` option (default **false**) → `ALLOW_ADDON_CONFIGS` env → a **PreToolUse hook** (`ADDON_CONFIGS_HOOKS` in `server/index.js`) that returns `permissionDecision: 'deny'` for any tool call whose serialized input contains `/addon_configs`. A PreToolUse hook is used rather than `canUseTool` because it runs in **every** permission mode — including `auto`, which has no `canUseTool` — and its deny short-circuits the tool before it runs. The hook is only attached when access is disabled (no per-call overhead when enabled). When enabled, `ha-context.sh` appends a section telling Claude the folder exists and how it's laid out; when disabled it's not advertised at all.

## Conversation Persistence

Conversations are Claude Code's own transcripts (`sessions.js`); the app keeps a pointer to the one on screen (`runtime.activeSessionId`, saved to `/data/active-session.json`), shared by every tab. On connect the server replays `{ type: 'history', view, items, running, background, artifacts }`; the client rebuilds the DOM via `renderHistory` (artifact cards included, placed after the reply that wrote them).

**Several conversations run at once (0.5.0, `runs.js`).** `runtime.runs` maps a conversation key to its run — the session id, or a `draft:<uuid>` key for a new conversation until its `init` arrives (then `rekey()` moves the run, and the view if it was on screen, to the real id). A run is **not** tied to a connection, nor to the view: `session_switch` and `new_session` no longer abort anything; `abort` stops the conversation on screen, or `{ key }` from the running list; deleting a conversation stops its run. Transcript events go through `emit(run, msg)`, which broadcasts only while that run is the view (tagged `sid`); the `runs` list (every tab) and `run_finished` (when it ends out of sight) say the rest. Permission prompts and questions are broadcast regardless, tagged with `sid` + `conversation`, so a tab can say whose they are. Each reply's workspace files (`turn_artifacts`) are recorded per conversation in `session-meta.json` (`recordArtifacts`) — what its file tools wrote, plus anything new in the workspace that another run's file tools did not write. `sessionId` is used for SDK `resume`; a stale id is dropped on error so the next prompt starts fresh while keeping the visual transcript.

**Transcripts are never read whole on the hot path (1.9.1).** They reach tens of MB (screenshots, long tool output), and `listSessions()` runs on every connect and after every reply. `sessionTitle()` reads only until the first typed prompt and caches it per file (by inode); `parseSession()` caches the parsed items of the last few conversations and reads only the bytes appended since. A different inode, a smaller size or a changed first 128 bytes means the file was rewritten, and it is parsed again from the start. A half-written last line is left for the next read. `parseSession()` returns a copy, so callers may change it. Tests: `test/unit/sessions-cache.test.mjs`.

## Permission Modes

Selectable in the UI per-prompt; the **default for new chats** comes from the `default_permission_mode` app option (`DEFAULT_PERMISSION_MODE` → sent to the client in the `config` connect message; localStorage overrides it once the user picks one).

- **Ask** — `canUseTool` prompts the user for each tool call
- **Plan** — SDK-native plan mode (`permissionMode: 'plan'`): the model is restricted to read-only tools and proposes a plan. Routed through `canUseTool` too, which auto-allows read-only tools and only prompts on `ExitPlanMode` (the plan-approval step). Like `auto`, a run *started* in plan can't be live-switched.
- **Accept Edits** — file edits (`EDIT_TOOLS`) auto-approved, other tools prompt
- **Bypass** — all tools auto-approved (auto-allow `canUseTool`, not the SDK `bypassPermissions` mode, which the CLI refuses when running as root — it exits 1)
- **Auto** — a model classifier approves/denies each tool, no prompts (`permissionMode: 'auto'`, no `canUseTool`)

**Reasoning effort:** the Settings panel has an effort selector (Low→Max) sent as `effort` on the prompt; the server sets `opts.effort` only when a level is chosen (else the SDK model default, high). Higher effort means longer, quieter thinking — a common cause of the "chat looks stuck" perception.

## Background Tasks

An `Agent` (subagent) or a backgrounded shell command can keep running after the
model's own reply has already ended and the SDK has reported `result`. That used
to break every permission mode, confirmed live against the real SDK/CLI (0.3.284
/ 2.1.284): **`run-query.js` passes the prompt as a streamed `AsyncIterable`
(`lib/input-channel.js`), never a plain string.** A string prompt makes the SDK
mark the query single-turn, and once the session goes idle after `result` it
closes the CLI's stdin — even while a background task is still running. From
then on the CLI can no longer send **any** control request back to this host (a
PreToolUse hook callback, a `canUseTool` ask): every one is denied *inside the
CLI itself*, with its canned "The user doesn't want to take this action right
now" text, before any host code runs at all. A background subagent trying to
deliver its report through SubagentHandback loses exactly this way — repro'd
with a real 120s backgrounded sleep: the hand-back was denied ~110s after
`result`, with no PreToolUse hook log preceding it. Keeping the channel open
until nothing is left running fixes it for every mode (ask/acceptEdits/plan/
bypass go through `canUseTool`; `auto` goes through the PreToolUse hook — both
need the same open channel).

- **Run phase.** Each run in `runtime.runs` is `{channel, q, phase, …}`: `phase` is
  `'turn'` while the model is actively responding, `'background'` once that
  turn's own `result` has arrived but a task it spawned is still live. The
  channel only closes (`maybeEndRun()` in `run-query.js`) once `resultSeen` **and**
  the run's `backgroundTasks` is empty — a single streamed query can legitimately
  emit more than one `result`, one per follow-up turn, which is expected and not
  treated as a fresh prompt.
- **Task tracking.** `system/background_tasks_changed` is the authoritative
  membership signal (REPLACE semantics — swap the set, don't diff it; `ambient`
  tasks are excluded, they're housekeeping not activity). `task_progress` only
  enriches entries already there (`lastTool`/`summary`). `task_notification` is
  what becomes the chat-visible `task_notice` (see Interactive Tools below) —
  it is not relied on for membership.
- **A prompt arriving while `phase === 'background'`** is pushed into the same
  still-open channel (`runQuery` in `run-query.js`) rather than aborting it —
  aborting would kill the background task, which is the bug this exists to
  avoid. `abortRun()` (Stop, or deleting the conversation) still ends it, closing
  the channel and clearing its `backgroundTasks`.
- **The stall watchdog is exempt in the background phase** — that silence is
  expected, not a stall — and logs an occasional heartbeat (~5 min) instead.
  `STALL_WARN_MS`/`STALL_CHECK_MS` (`config.js`) are overridable so a test can
  see the watchdog actually fire without a real 20s wait; the idle measurement
  itself rounds to whole seconds, so an override still needs to clear a 1s floor.
- **Wire protocol:** `background_tasks` (the full current list, replayed on
  reconnect alongside `history.background`), `task_notice` (one background
  task ending), `agent_report` (a delivered SubagentHandback report, live). The
  UI shows a strip above the composer while the list is non-empty
  (`frontend/js/banners.js`'s `refreshBgTasksStrip`).
- **Never raw harness XML.** A background task's own `<task-notification>` and
  a delivered hand-back report arrive as `user`-role transcript lines stamped
  `origin.kind` (`'task-notification'` / `'peer'`) — never `'human'` and never
  unstamped. `sessions.js`'s `lineToItems`/`sessionTitle` route every non-human
  origin away from an ordinary user bubble/title; `isHarnessEcho` and
  `parseTaskNotification` do the same for older-CLI shapes with no origin at
  all. This covers both the live stream and a reloaded transcript — the actual
  incident was a `<task-notification>` rendering as if the user had typed it.

## The model picker

**The `<option>` list in `index.html` is a fallback, not the source of truth. Do
not "fix" a stale model list by editing it.** After `system/init`, `run-query.js`
asks the live query for `supportedModels()` — the catalog Claude Code's own
`/model` picker is built from, already filtered to what the logged-in account may
run — caches it on `runtime.cachedModels`, and broadcasts `models`. The client
rebuilds the dropdown from that. It is cached and replayed in the greeting
exactly like `cachedSlashCommands`, so a tab connecting later gets it without
waiting for a turn; the static options only ever show before the first run of a
boot.

The call is fire-and-forget and wrapped in try/catch: a CLI that doesn't
implement it leaves the static list in place rather than emptying the dropdown.

Two things about the live catalog that the shapes have to tolerate, both seen on
a real account:

- **Its `value`s are mostly aliases, not ids** — `sonnet`, `haiku`, `opus[1m]`,
  `default` — while this app has always stored full ids. Every row also carries
  `resolvedModel` (`sonnet` → `claude-sonnet-5`), which is what matches a stored
  id to its row; without it a stored `claude-sonnet-5` would look absent and be
  appended as a duplicate. A stored id that matches nothing is *kept* and shown
  by name (`ensureModelOption`), never silently swapped for another model.
- **A row's `value` can differ between runs** — the Fable row arrived as
  `claude-fable-5-1` on one turn and `claude-fable-5-1[1m]` on the next. The
  catalog is forwarded verbatim; both spellings run.

## Auto-Continue on Usage Limit

When a **claude.ai subscription** hits its **5-hour** usage limit mid-run, the SDK emits a `rate_limit_event` with `status: 'rejected'`, `rateLimitType: 'five_hour'`, and a `resetsAt` epoch. If the **Auto-continue on limit** Settings toggle is on, the server persists that and resumes the conversation automatically once the limit resets. (This is a genuine, first-class SDK signal — not log-scraping.)

- **Subscription-only.** Gated on `isSubscriptionAuth()` (`!ANTHROPIC_API_KEY && .credentials.json` present). API-key auth surfaces plain 429s with no reset time to schedule against, so the toggle is shown disabled. The `rate_limit_event` itself is only emitted for subscription users.
- **5-hour only.** `seven_day`/`overage` rejections are broadcast (`rate_limit`) and logged but never auto-resumed — waiting out a week unattended is not the intent.
- **State is server-owned**, persisted to `/data/auto-continue.json` as `{ enabled, pending }`. The toggle is *not* localStorage (the resume must fire with **no browser open**). `enabled` is the user toggle; `pending` is a scheduled resume `{ resetsAt, rateLimitType, model, effort, permissionMode, attempts }`.
- **Survives restarts.** On boot, `loadAutoContinue()` + a re-arm block reschedule a saved `pending` (fires ~immediately if `resetsAt` already elapsed during downtime). `setTimeout`'s ~24.8-day ceiling covers a 5-hour wait.
- **Loop safety.** `attempts` is capped at `AUTO_CONTINUE_MAX_ATTEMPTS` (3): if a resume is immediately re-limited it backs off and eventually gives up (`auto_continue_gaveup`).
- **The resume** is a headless `runQuery` (a fake `{ readyState: 3 }` socket) with a short "continue where you left off" prompt, reusing the interrupted run's model/effort/permission mode. If that run needs a **permission prompt**, it is broadcast to whatever's connected — and now **waits** even if nothing is, exactly like a question, rather than denying to end the run cleanly (see `pendingPermissions` under Interactive Tools above). An unattended resume can therefore sit waiting on an unanswered prompt until someone opens the app. A manual prompt / new chat / session switch supersedes a pending resume (`cancelAutoContinue`).
- **When it's off, the limit is still surfaced.** `autoContinue.offer` (persisted alongside `enabled`/`pending`) records a limit that stopped a run while nothing could be scheduled. The client shows the reset time and a **Resume automatically** button; pressing it just sends `set_auto_continue`, and the server schedules *that* offer rather than only affecting the next limit. An offer is dropped on a new prompt / new session / session switch, or once `resetsAt` is more than `LIMIT_OFFER_GRACE_MS` past (`liveLimitOffer()`).
- **Wire protocol:** server→client `auto_continue_pending` (banner + countdown), `auto_continue_resuming`, `auto_continue_cancelled`, `auto_continue_gaveup`, `auto_continue_state`, `limit_notice` (the in-transcript note at the point the run stopped), `limit_offer` / `limit_offer_cleared`, plus raw `rate_limit`; client→server `set_auto_continue`, `cancel_auto_continue`. Connect `config` carries `autoContinue` + `autoContinueSupported`, and replays `auto_continue_pending` or `limit_offer`.
- **Testing without a real limit:** `GET /diag/autocontinue?simulate=<seconds>` (debug option on) arms a resume that fires after N seconds against the active session, exercising the full schedule→resume path.
- **A rejection can still throw, and the throw lies.** Confirmed live: `rate_limit_event(status:'rejected')` fires (setting `limitHit`) — then the query still emits a `'result'` event claiming `subtype:'success'` (cost $0, 1 turn) — then the async generator *throws*, landing in the `catch` block with `err.message` like `"Claude Code returned an error result: You've hit your session limit · resets 1am (Europe/London)"`. None of that later noise is trustworthy: `limitHit`, set from the real `rate_limit_event`, is. So once `limitHit` is set for a run, the `'result'` handler no longer touches an `endedSuccessfully` flag (removed — a `'success'` subtype can't override a rejection that already happened), and the `catch` block skips both the generic `error` broadcast (the `finally` block's `limit_notice` already explains it) **and** the stale-resume-id drop (`resuming` branch) — that drop used to fire here every time, silently swapping `activeSessionId` to `null` so the *next* prompt started a brand-new session instead of resuming the interrupted one. Nothing was actually lost (the old transcript is still on disk, just no longer `activeSessionId`, findable in the session list), but it read as if the conversation had vanished.

## Branding

This is Soufiane's personal fork (`name`/`slug` in `config.yaml`:
`Soufassistant`/`soufassistant`), forked from the upstream `xionic/home-assistant-claude-code`
project (AGPL-3.0 — see the repo-root `README.md`'s Credits section and
`LICENSE`; this fork keeps the same license, which AGPL requires). There is
**no `image:` key** in `config.yaml` — no CI publishes an image for this fork
(yet), so every install, local or otherwise, builds from the Dockerfile. If
CI is set up later to publish one, the key can be reintroduced (see the
upstream project's `.github/workflows/build.yml` for the pattern this
project used). `icon.png`/`logo.png` were regenerated (teal/white, script not
kept in the repo — a plain PIL script, trivial to redo if the mark needs to
change) to match the new brand colors (`frontend/styles.css`'s `:root`
variables — `--accent`/`--bg`/`--surface`/`--surface-2`/`--border` — plus a
handful of hardcoded accent-blue hex values that were swapped to teal
equivalents; status colors — success green, error red, warning amber — were
deliberately left alone, they're semantic, not brand).

**Full-width desktop layout.** `#app` used to cap at `max-width: 860px` with
`margin: 0 auto`, which is correct for a phone but left the `--bg` background
showing as side bars on anything wider — reported as "black bars" on desktop.
`#app` is now full-bleed (no cap); `.bubble` instead caps its own width at
`min(82%, 760px)` above `1000px` viewports so a reply doesn't stretch into an
unreadable line length on a wide monitor. Header/messages/composer are not
separately constrained — they fill `#app` edge to edge, which is the normal
look for a desktop chat app and is what actually fixes the "bars" complaint
(a centered, narrower reading column would just reintroduce them in a
different color).

## Task List, Workspace, Scheduled Tasks, Team panel, and Usage panel

Local, self-hosted analogues of a few things Claude's hosted products
(including "Cowork") give for free — there is no public API to embed those
products' own UI or backend here, so each is a from-scratch equivalent built
on the same Agent SDK this app already drives. `plugins/productivity-tools`
is the one skill that tells Claude about all three.

**Task list (`server/lib/tasks.js`, `scripts/claude-tasks.cjs`).** A plain
Node CLI, run via Bash like `ha-tools` (so it goes through the ordinary
permission system), `POST`s to this app's own `/internal/tasks` — loopback
only, guarded by `server/lib/internal.js`: each Docker container has its own
network namespace, so 127.0.0.1 here is unreachable from anywhere outside
this container, which is the same trust boundary a Bash call already sits
inside. `tasks.js` owns validation (ids/descriptions length-capped, status
restricted to `pending`/`in_progress`/`completed`, list capped at
`MAX_TASKS`), persistence (`/data/tasks.json`, same pattern as
`auto-continue.js`), and broadcasting `{type:'tasks', tasks}` to every tab —
replayed on connect in `ws-protocol.js`'s `greet()`. The frontend
(`frontend/js/tasks.js`) is a header button that only appears once the list
is non-empty, opening a panel built from the same CSS as Sessions.

**Workspace (`server/lib/workspace.js`, `frontend/js/workspace.js`).** A folder
separate from `/config` for anything worth keeping — default `/data/workspace`,
but the root is **chosen in the Workspace panel** ("Folder…", persisted in
`/data/workspace-config.json`; `validateRoot()` only accepts folders inside
/config, /data, /share or /media, never `.storage` or `/data/secrets`). Its
top-level folders are **projects** (chips in the panel; "+ Project" creates
one; double-click / the Cowork selector marks the active one). Served
read-only at `/workspace/<relPath>` by a small middleware that rebuilds the
`express.static` handler when the root changes; listed at `/api/workspace`
(bounded walk, dot-entries and node_modules skipped, `MAX_ENTRIES` cap). The
socket carries the rest: `workspace_state` ({root, defaultRoot, activeProject,
projects, sync}) in the greeting and on change; `workspace_set_root`,
`workspace_create_project`, `workspace_set_active` from the panel. **Sync
status:** when `WORKSPACE_SYNC_LOG` (default `/data/tools/drive-sync.log`, an
rclone bisync log) exists, `parseSyncLog()` reports the last
`Bisync successful` line and any later ERROR, plus a count of `*.conflict*`
files. rclone logs nothing at NOTICE on success, so the sync script writes
that marker line itself. The app never runs the sync.
`run-query.js` re-broadcasts the listing after every turn, and the system
prompt names the current root (modes.js `workspacePrompt()`), so Claude writes
where the user is looking.

**Artifact viewer (`frontend/js/artifacts.js`).** A pane beside the chat (full
screen under 1000px) previewing a workspace file: HTML in an iframe with
`sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"`
and **no `allow-same-origin`** (opaque origin: the page cannot touch the app,
its cookies or its socket — verified in Chromium); Markdown rendered by marked
into a script-less sandboxed `srcdoc`; images/SVG via `<img>`; PDF via the
browser viewer; CSV/TSV as a table; text as `<pre>`. After each reply, files
whose mtime is newer than the prompt (`S.runStartedAt`, set in composer.js)
get an "Artifacts" card in the transcript and the newest previewable one opens
(Settings → "Open artifacts automatically").

**Modes: Chat / Code / Cowork (`server/lib/modes.js`, `frontend/js/modes.js`).**
A switch in the header (a select in the composer under 700px) sent with every
prompt as `mode` (+ `project` for Cowork). `modeOptions()` returns the SDK
overrides: **code** — unchanged agent, plus the workspace note appended to the
`claude_code` preset; **chat** — `tools: ['WebSearch','WebFetch']`,
`plugins: []`, `settingSources: []` and a plain-string system prompt
(no files, shell, HA or CLAUDE.md); **cowork** — `additionalDirectories:
[project]`, a preset append telling Claude to build/test inside the project,
and `coworkWriteGuard()` as a PreToolUse hook that denies Write/Edit/
MultiEdit/NotebookEdit outside the project (or /tmp) **in every permission
mode**. Bash is not fenced (documented to the user). The cwd stays `WORK_DIR` in
all modes on purpose — the transcript store is keyed on cwd, so switching modes
must not split the Sessions list. Each session's last mode/project is kept in
`/data/session-modes.json` and pushed as `session_modes`; opening a session
restores its mode. A Cowork prompt with no valid project is refused before
anything is aborted. A chat turn does not overwrite the cached slash commands.

**Conversations (`server/lib/session-tools.js`, `frontend/js/sessions.js`).**
Custom titles and pins live in `/data/session-meta.json` (the transcript is not
touched; `decoratedSessions()` overlays them, pins first). Search is a
case-insensitive scan of every conversation's prompts and replies
(`parseSession`), with a snippet. Export writes Markdown to
`<workspace>/Conversations/`. Duplicate uses the SDK's `forkSession(id, {dir:
WORK_DIR})` (the stub implements it as a copy). The ⋯ menu holds these; ✕ stays
a direct delete (a browser test clicks `.session-del`).

**Changes and restore (`session-tools.js` listTurns/rewindTo, `frontend/js/changes.js`).**
Every non-chat turn runs with `enableFileCheckpointing: true`. `listTurns()`
pairs each human prompt (its transcript `uuid`) with the Write/Edit/MultiEdit/
NotebookEdit calls made answering it, which the panel shows as a simple
before/after. "Restore files to before this message" calls `rewindTo()`: a
**promptless Query that resumes the session** with checkpointing on and calls
`rewindFiles(uuid, {dryRun})` — verified live to work on a finished
conversation, spending no tokens. Dry run first (files, ±lines), then the real
one after confirmation; refused while that conversation is running. Only
file-tool changes are tracked, not Bash; conversations from before 0.4.0 have
no checkpoints.

**Document editors (`server/lib/office-edit.js`, `frontend/js/doc-editor.js`).**
✎ on a .docx/.pptx/.xlsx/.pdf/.png/.jpg/.webp opens one of doc-editor.js's
editors instead of the textarea; each mount returns `{ dirty(), save(force) }`
and artifacts.js keeps the same Save/Cancel/conflict flow. Office files are
ZIPs of XML: `zip.js` now reads (`readZip`, STORE/DEFLATE via node's zlib, no
ZIP64) and writes deflated (`makeZip(files, { deflate })`). **docx/pptx**:
`leafElements()` finds paragraphs that hold no other paragraph (skipping
`mc:Fallback`, Word's duplicate of a text box); a paragraph's text is its
`w:t`/`a:t` nodes plus fixed tokens (tab, break); `editParagraph()` applies a
**word-level LCS diff** (`diffHunks`) hunk by hunk from the end, rewriting only
the text nodes each hunk touches — formatting of untouched runs survives. pptx
lists slides in `sldIdLst` order with their notes slide (via the slide's rels),
drops sldNum/dt/sldImg placeholders, and labels paragraphs by shape name.
**xlsx**: shared strings + inline strings + formulas read; `setCell()` writes
inline strings / numbers / booleans / `<f>` keeping the cell's `s` style,
inserts rows and cells in order, drops the row's `spans`, refuses a shared
formula's anchor; any save sets `calcPr fullCalcOnLoad="1"` and removes
`calcChain.xml` (+ its rel and content-type). **pdf**: `pdfseparate` +
`pdfunite` in the new order (~8 s for 14 pages on a Green — the Save button
says "Saving…" and leaving is blocked meanwhile). **images**: canvas in the
browser, POSTed raw to `/api/workspace-binary` (png/jpg/jpeg/webp only).
Every save: mtime check (conflict as in the text editor), per-paragraph
`old` text check, a copy of the previous file in `DATA_DIR/cache/edit-backups`
(last 40), written via a dot-named `.tmp` + rename (the Drive sync excludes
`*.tmp`). Routes: `GET/POST /api/doc`, `POST /api/workspace-binary`, all
behind `editTarget()` (no dot-path, inside the workspace).

**Resizable viewer.** `#artifact-resizer` on the pane's left edge (≥1000px):
pointer drag sets `--artifact-w` on `<html>` (used by the pane's width and
`#app`'s margin), clamped to leave the chat 380px; persisted in
localStorage `artifactWidth`; double-click resets; arrow keys ±40px.
`body.artifact-resizing` turns off iframe pointer events during the drag.
✨ (`#artifact-ask`) pre-fills the prompt with the file's path.

**File editor (`workspace.js` writeWorkspaceFile/deleteWorkspaceFile, `artifacts.js`).**
Text formats only (`EDITABLE_EXT`), 2 MB max, never dot-paths or outside the
root. Markdown/HTML/SVG get a live preview beside the textarea (sandboxed
srcdoc; HTML with a `<base>` to its folder, scripts allowed, no
allow-same-origin); CSV/TSV open as a grid (`mountCsv`) that saves as text. The editor records the file's mtime when it opens (`workspace_stat`) and
a save with a stale mtime returns `conflict` (Claude or the Drive sync changed
it) — the user can overwrite. "+ File" creates with `create: true` (refuses to
replace). Plain `<textarea>` (no build step, no CDN): Ctrl/⌘+S saves, Tab
indents.

**Live previews (`server/lib/previews.js`).** `/preview/<port>/…` reverse-proxies
to `127.0.0.1:<port>` for ports `PREVIEW_PORT_MIN..MAX` (8100–8199) only;
anything else is a 404, so it is not an open proxy. Cookies/Authorization are
not forwarded, `X-Frame-Options`/CSP are dropped, redirects to absolute paths
are rewritten under the preview prefix (using `X-Ingress-Path`), and responses
get `Access-Control-Allow-Origin: *` with preflights answered locally — the
viewer iframe has no `allow-same-origin`, so the page's own `fetch()`es come
from an opaque origin. WebSockets are not proxied. Running previews are read
from `/proc/net/tcp{,6}` LISTEN sockets; Stop SIGTERMs the owning pid (found via
`/proc/<pid>/fd`). The Cowork prompt tells Claude the port range and to use
relative URLs. `/preview/<port>` (no slash) redirects — an exact regex route,
because Express's non-strict routing would otherwise loop.

**Outside clicks.** Panels close on a click outside them, but a click that
re-renders the panel detaches its own target — handlers return early on
`!e.target.isConnected` (that bug closed the Workspace panel on a project-chip
click in 0.3.0).

**Adding to a working turn (`steer`).** While a turn runs, the composer's
button is Stop with an empty box and Send with a draft; a send then carries
`steer: true`, and `runQuery` pushes the text into the run's input channel
(the same path a prompt takes into a backgrounded run) instead of aborting it —
without `steer`, a prompt still replaces the working turn. The CLI takes it in
at its next step. `run.queuedInputs` counts such messages: while it is non-zero
the run is not closed on a `result`, but on `session_state_changed: idle` (or,
if no turn ever starts, the `FOLLOW_UP_GRACE_MS` timer) — closing on the first
`result` would cut off the answer to the added message. The same timer covers
the follow-up turn the CLI runs when the last background task ends (0.5.3).
Tested in `integration/steer.test.mjs` and `interactions.test.mjs`.

**Clarifying questions.** `CLARIFY_PROMPT` (modes.js) is appended in every
mode: ask with AskUserQuestion before starting only when the ambiguity changes
the result, 1–3 questions of 2–3 options, no "Other" (the dialog adds a free
text box to every question). Chat mode's tool list includes AskUserQuestion —
verified against the real SDK: it is only exposed when canUseTool is set,
which the app always does except in `auto` (where the PreToolUse hook answers).

**Image generation (`server/lib/image-gen.js`).** An in-process MCP server
(`createSdkMcpServer`, server `soufassistant`, tool `generate_image`) added to
every run's `opts.mcpServers` — MCP tools are exposed even when `opts.tools`
restricts the built-ins (verified with the real SDK), so Chat mode has it too.
It fetches from Pollinations (free, no key; `IMAGE_GEN_URL` overrides the base,
which the unit test points at a local fake), saves into `<workspace>/Images/`
or the Cowork project's `Images/`, and adds the file to `run.writtenPaths`, so
the reply's artifact card lists it; `artifactCard()` shows image thumbnails
inline (tap opens the viewer). Auto-approved: `IMAGE_TOOL` in `allowedTools`
and in canUseTool (it only ever adds a new file). The constant lives in
config.js so permissions.js does not pull the SDK in. `zod` (v4, the SDK's
peer) is a server dependency for the tool schema; the stub SDK exports `tool`
and `createSdkMcpServer` as plain definitions.

**The message box keeps the keyboard's dictionary.** `#prompt-input` is
`spellcheck="true" autocorrect="on"`, no `autocomplete="off"`, and `lang=""`
(unknown, so the browser spell-checks in the user's own languages rather than
the page's `en`). `spellcheck="false"` makes Chrome on Android flag the field
"no suggestions" to the IME, and `autocorrect="off"` does the same on iOS — that
is how the phone keyboard lost its suggestions and dictionary. Asserted in
`interactions.test.mjs`.

**Header panels as one family (`frontend/js/panels.js`).** Each panel module
calls `registerPanel(panelEl, closeFn)`; a MutationObserver on the panel's
`hidden` class notices it opening, so no open function changed. Rules: one
panel at a time (opening one closes the others), Escape closes it (unless a
confirm/permission/question overlay is up), `openArtifact`/`openPreview` call
`closeAllPanels()` — under 1000px the viewer covers the whole frame, header
included, so a panel left open floated over the document with its button out
of reach — and a click into the viewer's iframe (seen as the window losing
focus to an IFRAME, since iframe clicks never reach this document) closes them
too. A new panel must register, or it will stack with the others.

**Artifacts of older replies.** `history.artifacts` is the recorded list
(`recordArtifacts`, from 0.5.0) merged with `inferArtifacts(items, entries)`:
workspace files whose mtime falls in one reply's window (its prompt's `ts` to
its last item's, −1.5 s/+120 s) — the same heuristic as the live
`runArtifacts`, applied to the transcript. It covers conversations from before
0.5.0 and files a reply wrote through the shell (a `cp`, a converter). The
greeting now also sends the `workspace` listing, which the Artifacts menu's
"Recent in the workspace" reads.

**Skills panel (`server/lib/skills.js`, `server/lib/zip.js`, `frontend/js/skills.js`).**
Discovers SKILL.md files from three sources: **account** (`~/.claude/skills/
synced/<bucket>/` — claude.ai-enabled skills the CLI syncs down; last sync from
the bucket's `manifest.json`), **plugin** (the loaded plugins' `skills/`), and
**local** (`~/.claude/skills/<name>/`, editable). Switching one off is applied
per run as inline `settings.skillOverrides: {name: 'off'}` — keyed by the bare
name *and* the invocation name the CLI reported in the init slash commands
(e.g. `anthropic-skills:pptx`); unmatched keys are ignored, so a wrong guess
can never hide a different skill. The SDK's `skills` allow-list option was
deliberately not used: a wrong name there would hide skills. Local skills are
created/edited/deleted from the panel (`skill_save` / `skill_delete`);
`/api/skills/export?id=` zips any skill (STORE method, no dependency) for
upload at claude.ai → Settings → Capabilities — there is no public API to push
a skill to an account; once uploaded it syncs back down as an account skill.
Sharing (0.9.0): `POST /api/skills/import` (raw .zip or SKILL.md;
`skillsInArchive()` takes every shallowest folder holding a SKILL.md, skips
`..`, dot and `__MACOSX` entries; an existing skill is skipped unless
`?replace=1`), `GET /api/skills/bundle` (all local skills, one deflated zip),
`POST /api/skills/share` (one zip per local skill into the shared folder:
`<root>/01_Templates/Skills` when `01_Templates` exists, else `<root>/Skills`),
`GET /api/skills/shared` + `POST /api/skills/import-shared` (install a zip
from that folder — so a Drive folder becomes a skill library).

**1.6.1 — upload into the drop folder (`depot.receive`, hub.js `depotDrop`).** `POST /api/depot/upload?name=`
(raw body, 100 MB) writes the bare base name (no path, `SKIP` names refused, ` (n)` instead of overwriting) into
`depotDir` as `.part`, backdates its mtime past `DEPOT_STABLE_MS`, renames it, then runs `watchDepot` at once.
Deliberately **not** under the vault's API prefix: `vaultGuard` denies any tool input mentioning that prefix,
which would block editing this route — and the route is write-only (it reads nothing back), so the
agent reaching it only adds a file to be pseudonymised. The Hub's drop zone stops propagation so a
file dropped there never reaches the composer's own drop (which would attach it to a message).

**1.6.0 — drop folder, lighter strict mode, shield per conversation (`depot.js`, `vault.js`, `confidential.js`).**
`depot.js`: `depotDir(root)` = `DEPOT_DIR` or `<parent of the workspace>/Depot_confidentiel` (outside the
Drive-synced workspace on purpose). `tick(root)` (every 15 s from hub-routes `startHub`, skipped while the
vault is locked): a file stable for `DEPOT_STABLE_MS` (10 s) is `ingest`ed — names learnt from its name and
`vault.fileText()`, original → `keepOriginal('Dépôt/<rel>')`, masked copy in place (`state.depot` entry);
images are renamed / stripped and released at once (`image (à vérifier)`, as after an anonymisation);
an unsupported or failed file goes to the vault only. A pending file is released (`recordFile`, moved to
`<workspace>/Confidentiel/<rel>`) when `suspects()` on its name + text finds nothing; otherwise the Hub
(`depotSection`, `GET /api…/vault` → `depot`) lists the unknown words and `POST …/vault/depot/resolve`
(`resolve`: protect → addEntity + re-mask in place, ignore → addIgnored, `force`) decides.
`protectedRoots()` always puts `CONF_DIR` ('Confidentiel') first and creates it. `strictGuard`: a Bash
command not starting with `cd <absolute allowed dir>` is rewritten to start with `cd <first root>`
(`updatedInput`, no permission decision, so `canUseTool` still runs — verified with the real SDK);
relative `cd`s are allowed (no `..`), `cd -` / bare `cd` / pushd / popd denied; read targets are checked
on their `realpathSync` too. Namespaces (bwrap, unshare) are not available in the app container, so the
guard stays pattern-based. Front: the shield is per conversation (`confidentialBySession` in localStorage,
≤ 500); a draft's toggle also sets its mode's default and is handed to the session id when it arrives
(`shieldForConversation(id, fresh)` from connection.js `sessions`; `shieldNewConversation()` on `cleared`).

**1.5.9 — screening of the whole message (`lexicon.js`, `sensitive.js`).**
`lexicon.js`: /usr/share/dict word lists (wfrench, wamerican, wbritish, wdutch in the
Dockerfile) loaded by `ready()` in chunks (setImmediate every 20k lines: ~6 s on a Green
without blocking), warmed 10 s after boot (hub-routes `startHub`), awaited by the
`preview` route; `languages()` by function words picks the lists (dominant + English);
`unknownWords()` = lowercase tokens (code, URLs, e-mails blanked) no list knows.
`suspects()` adds mail headers / greeting / signature people (before the capitalised
runs, so they come out as `personne`) and the unknown words (`why`); `auto` covers a
candidate only for company / person hits (an e-mail containing a name does not).
`sensitive.js`: `sensitivePassages()` = sentences matching category regexes, with
offsets and a neutral mention. `namesCheck()` in confidential.js shows names + passages,
returns the text to send (mask / rewrite / keep), and fails closed when the check errors;
the composer sends and shows that text.

**1.5.8 — pre-send check.** `suspects()` runs `CAP` on the original text (not the
masked one): no sentence-start exception any more, only `STARTERS` (FR/EN/NL openers,
days, months) are dropped from the start of a run; at a sentence / line start, a first
word followed by a particle or by a protected name is split off and asked alone. A run
containing a protected variant plus other capitalised words is proposed whole with
`group` (the alias), same kind; the alert shows « groupe avec … ».

**1.5.7 — erase the vault.** `vault.wipe()` removes VAULT_DIR whole (works locked);
the `wipe` route needs `{ confirm: 'EFFACER' }`; Hub `wipeSection()` (also shown
when locked).

**1.5.6 — old formats, documents with pictures (`vault.js`).**
`LEGACY` (doc/rtf/odt → docx, xls/ods → xlsx, ppt/odp → pptx): `convertLegacy()`
runs soffice with its own `-env:UserInstallation` profile and caches the result by
sha256 for 15 min, so the `office-media` listing and the masking see the same media
names; `transformFile` writes `withOoxmlExt(dst)`, `how: 'doc→docx'`. A failed
conversion: attachment not sent (note); in `anonymizeTree` the original goes to the
vault only (`au coffre seulement`). `docsToCheck()` (state.files Office entries
without `imagesChecked`, media counted per mtime) and `saveDocMedia()` (repainted /
blanked / just checked) behind the `office-save` route and the Hub section
*Documents avec images*; the `office-media` route also takes a workspace `path`.

**1.5.5 — Office files, the gaps (`vault.js` transformOffice, `confidential.js` officePictures).**
`transformOffice(buf, kind, fn, { masking, media, blankMedia, notes })`: with
`masking`, authors (`w:author`/`author`, persons' `displayName`, commentAuthors
`name`) and core/app creators are learnt as people first; external
`Relationship` targets → `maskUrl` (mailto masked, foreign host →
`lien-masque.invalid`); docx parts also get `w:delText` / `w:instrText`
(HYPERLINK fields) and a text-node fallback; attributes: sheet `name` (≤ 31),
table `name`/`displayName` (identifier-safe) + `tableColumn name`, pivot
`v|n|name|caption`; embeddings: OOXML recursed, others emptied (+ note); media:
`media` map (repainted in the browser) replaces, `blankMedia` blanks non-paintable
formats (`BLANK` gif/svg/emf/wmf), JPEG/PNG metadata stripped (`stripPng`).
`officeMedia()` and its `office-media` route (hub-routes.js) list the pictures;
`officePictures()` in the composer's pre-send asks check / blank / keep, the
attachment carries `redactedMedia` + `blankMedia` (uploads.js) into
`maskAttachments`. `vaultGuard` checks the recursive tool and the parent path
in the same command segment.

**1.5.0 — redaction of pictures and plans (`server/lib/redact.js`, `frontend/js/redact.js`).**
`POST /api/vault/redact` → `redact.analyze()`: an image is OCR'd as is
(tesseract TSV, every word kept even at low confidence, `parseTsv`); a PDF is
rendered by pdftoppm (≤ 200 dpi, longest side ≤ 7000 px, ≤ 10 pages) and its
words come from `pdftotext -bbox-layout` (`parseBbox`, points → px), with OCR
only for a page without text. Lines → `vault.sensitiveSpans()` (dictionary,
PATTERNS, URL, postal code + town, street, `LABEL_RE` title-block / form
fields, `DWG_RE`, legal forms, titles; `suspects()` as non-sure suggestions,
minus tags with digits / short acronyms / labels) → `boxesFor()` (union of the
overlapping words, padded). The browser editor (`redactAttachment`) paints the
boxes on canvases and exports PNG: one picture, or a 1568 px overview + 1800 px
tiles with 80 px overlap (≤ 60 pictures). `preSendCheck(text, atts)` returns
`{ replaced: Map }`, the composer sends those PNGs with `redacted: true`;
`maskAttachments` masks their names and `markSafe()`s every masked / redacted
attachment path, the only uploads `strictGuard` lets the agent read.
`imagesToCheck()` / `saveRedacted()` + `/api/vault/redact/save` mask workspace
pictures in place (original → vault). Tesseract (fra, eng, nld) is in the
Dockerfile; the real-tool tests skip without poppler / tesseract.

**1.4.0 — encrypted vault, strict mode, pre-send check (`vault.js`, `confidential.js`).**
Encryption: `coffre.enc` = { scrypt params, salt, `wrapped` (the random data key
sealed by the passphrase key), `state` (the table sealed by the data key) };
seal = AES-256-GCM, iv(12)|tag(16)|data. Real files (originals, real versions)
→ `blobs/<random id>.enc`, listed in `state.blobs`; `putReal()` writes the old
plain layout when there is no passphrase. `load()` throws `VaultLocked` when
encrypted without the key, so `mask()` can never fall back to clear text;
UI getters (`listEntities`, `revealMap`, `listReels`) return empty instead.
`setPassphrase` migrates a plain vault (then deletes `coffre.json`,
`originaux/`, `reels/`) or rewraps the key. ws-protocol `prompt` answers
`vault_locked` (with the text, put back in the box) and runs nothing; the
socket gets `vault_status` on connect and on lock/unlock. **Strict mode**:
`strictGuard(roots, cwd)` is added to a run's PreToolUse when `confidential`
(run-query.js) — read tools only under `protectedRoots()` (folders anonymised,
from `state.roots` + `state.files`) and /tmp (+ ~/.claude skills/plugins), no
WebFetch/WebSearch, no MCP but `generate_image`, Bash must start with
`cd <protected>`, no network commands / `~` / `..` / absolute paths outside
(system dirs allowed). Pattern-based, documented as such. `CONFIDENTIAL_PROMPT`
tells the model. **Pre-send check**: `suspects(text)` (capitalised runs and
acronyms not known, exempt or in `state.ignored`; a lone sentence-initial word
skipped; kind guessed, `COMPANY` words → client) behind `/api/vault/preview`;
`preSendCheck()` in the composer's submit, before the bubble. Routes:
`/api/vault/{unlock,lock,passphrase,preview,ignore}`; `vaultGuard` also denies
any tool input naming `api/vault`, and `RECURSIVE` only matches in command
position. Browser tests that need tools turn the shield off with
`evaluateOnNewDocument` (it is on by default everywhere now).

**1.3.0 — confidential mode (`server/lib/vault.js`, `frontend/js/confidential.js`).**
Vault = `DATA_DIR/.coffre-souf/` (`coffre.json`: entities {real, alias, kind,
variants, auto}, exempt list, file index; `originaux/`; `reels/`). `mask()`
= dictionary (longest variant first, case-insensitive, spaces ≙ `[\s_-]+`,
Unicode-aware boundaries) after `detect()` has learnt pattern hits (e-mail,
IBAN, BE VAT, phones, offer refs `20YY_MM-NNNN`), companies before a legal form
(the name only — the form stays in the text) and people after a title.
`reveal()` = alias → canonical real name. Files: text as text, docx/pptx by
paragraph through office-edit (`partParagraphs`/`setPartParagraphs`, so a
name split across runs is caught and formatting kept), xlsx/charts/docProps by
text nodes, PDF → `.pdf.txt`. **The guard** `vaultGuard` is in every run's
PreToolUse (permissions.js `hooksFor`, and `ADDON_CONFIGS_HOOKS` for
scheduled runs): denies any tool input containing the vault name/path, Grep/
Glob rooted at `/`, `/data` or the vault's parent, and recursive Bash tools
on those. Not encryption — accident-proofing, said in the docs. **Prompt**:
ws-protocol `prompt` masks `msg.text` and the saved attachments when
`msg.confidential` (sent by the composer's shield), broadcasts `vault_map`
when the dictionary grew; run-query appends `CONFIDENTIAL_PROMPT`. **Screen**:
`vault_map` (alias → real) is sent to the browser on connect; links.js
`renderMarkdown` calls `revealDom` (text nodes → `<span class=pii>`), tool
rows and replayed user bubbles call `reveal`. Mind the `g` regex
`lastIndex` when testing nodes. Routes `/api/vault*` in hub-routes.js
(`registerVaultRoutes`): list/add/delete/exempt, local `scan`, `anonymize`
(dry run, then originals → vault, masked copies in place, renamed, empty dirs
pruned, PDF regenerated from the masked sibling .docx), `particularize`
(real version + PDF in `reels/`), `reel` download. The anonymize report only
ever names masked paths.

**1.6.2 — background decor.** `theme.css` (after the base `body` rule, which
would otherwise reset `background-image`) paints radial glows on `body` and two
fixed `z-index: -1` pseudo-elements: `body::before` (grid + engraving + frieze,
`--decor-b`) and `body::after` (rays, `--decor-a`), each a colour masked by
`frontend/decor/*.svg`. Those SVGs are white masks generated on the HA side by
`/config/soufassistant_theme/export_app.py` — regenerate rather than edit. Per
theme tokens: `--decor-a/-b` and `--decor-a-op/-b-op`. Nothing in the app may
give `html` a background, or the decor ends up behind it.

**1.2.0 — identity, icons, phone layout.** `frontend/js/icons.js` is the one
icon set (`icon()`, `setIcon()` keeps a button's other children, `toolIcon()`
/ `toolLabel()` for tool rows, `LOGO()`); fonts are bundled in
`frontend/fonts/` (Barlow Condensed, JetBrains Mono — OFL, see LICENSES.md),
no CDN. Themes: `dark` | `light` | `signal` | `auto`. Layout classes set by
shell.js from media queries: `body.layout-sidebar` (≥ 1024px) and
`body.layout-drawer` (< 700px: `.topbar` added before the header, the header
becomes a fixed off-canvas drawer — `body.drawer-open` — panels become bottom
sheets). Both share the sidebar rules (`:is(.layout-sidebar, .layout-drawer)`);
700–1023px keeps the compact row the browser tests use. The composer is
regrouped into `.composer-left` (attach, toolbox, roles) and `.composer-right`
(mode pill, mic, call, send) by moving the existing nodes. The old mode
switches/project selects stay in the DOM for modes.js but are hidden; the
mode pill / title open `.mode-pop` (a sheet on phones) and call `setMode`.
The usage ring/bar mirror `#usage-btn .usage-badge` through a
MutationObserver. transcript.js renders tool rows with `data-tool`, an icon
and `toolLabel(name)` (the raw name is the row's title).

**1.1.0 — the design layer (`frontend/theme.css`, `frontend/js/shell.js`).**
`theme.css` loads after styles.css and owns the look: tokens for
`html[data-theme="dark"|"light"]` (set before first paint by an inline script
in index.html from localStorage `theme` = dark|light|auto, and by
`shell.js applyTheme`), controls, conversation, composer, home, palette. Its
desktop block (≥ 1024px) turns `.header` into an absolute left sidebar of
width `--sb` (68px when `body.sidebar-collapsed`): `.header-right` becomes a
column and `order` places New chat, Search, recents, the panel rows and the
permission select; panels become sheets at `left: var(--sb)`. **No element
moved and no id changed** — shell.js only appends: `.nav-label` spans in the
header buttons (hidden below 1024px), the wordmark, the collapse button,
`#palette-btn`, `#menu-btn` (phones only), the `.sidebar-recents` list
(`renderRecents()`, called by connection.js on every `sessions` message), the
`.home` screen (shown while `#messages` has no children, via a
MutationObserver) and the ⌘K palette (`fuzzyScore`, actions click the
existing buttons). Below 700px the header hides the panel buttons that the
palette reaches; 700–1023px tightens the row so all of them still fit (the
browser tests run at 800px and click them). Font shorthands with `inherit`
as the family are invalid CSS — use font-family: inherit separately.

**1.0.0 — the Hub, the ✚ menu and the app's own tools.**
`server/lib/internal-tools.js` builds the one in-process MCP server
("soufassistant") every run and every scheduled task gets: `generate_image`
(image-gen.js), `browser_*` (browser.js, when Chromium exists), `gmail_*` /
`calendar_*` (google.js, when connected), `publish_app` / `list_published_apps`
(apps.js, not in Chat). Its `allowed` list (read-only tools) is merged into
`allowedTools`; click/type/select/press, drafts, events and publishing go
through the permission mode. Routes for everything below are in
`server/lib/hub-routes.js`; the UI is `frontend/js/hub.js` (panel, tabs) and
`frontend/js/toolbox.js` (the composer's ✚ menu, chips, `toolboxFields()` sent
with each prompt; research/autonomous reset after one send).
- **Agents** (`agents.js`, AGENTS_FILE): `{icon,name,description,instructions,
  mode,model,effort,skills,research}` + `sessions` map. `agentPrompt()` goes
  first in the appended system prompt; model/effort apply when the prompt set
  none; `skills` is an allow-list → `agentSkillOverrides()` merges `off` for the
  rest into `skillOverrides`. A new conversation's agent is recorded at `init`
  (like roles). A fixed `mode` is applied client-side (it clicks the mode).
- **Deep research / autonomous** (`modes.js` `researchPrompt(dir)`,
  `AUTONOMOUS_PROMPT`; run-query flags `research`, `autonomous`). Research
  defaults effort to high and, in Chat, adds Write/Read fenced to the workspace
  with `coworkWriteGuard`. Autonomous replaces canUseTool with allow-all +
  AskUserQuestion denied ("decide yourself"); hooks (config guard, Cowork fence)
  still apply.
- **Skill suggestion**: `run.toolUses` counts tool_use blocks; a successful
  non-chat turn with ≥ SKILL_SUGGEST_STEPS (12) that wrote no SKILL.md emits
  `skill_suggestion`; artifacts.js shows the card, whose button sends a prompt
  asking Claude to write the skill (localStorage `suggestSkills` = off hides it).
- **Memory** (`memory.js`): reads/writes Claude Code's own auto-memory in
  STORE_DIR/memory (one file per fact + MEMORY.md index); `dangling` = index
  lines without a file, `cleanDangling()` drops them.
- **Project knowledge** (`knowledge.js`): `PROJECT.md` + `Knowledge/` in a
  project folder. `knowledgePrompt()` lists files (code/cowork) or inlines their
  text (chat; 60k chars, docx/pptx via office-edit's paragraph scan, xlsx via
  sheetCells, PDF via pdftotext; cached by mtime). A `project` sent in Chat/Code
  mode brings only this, never the Cowork write fence.
- **Google** (`google.js`, CONNECTORS_DIR/google.json mode 600): the user's
  own Desktop OAuth client; loopback redirect `http://127.0.0.1:53682/` that
  does not load — the user pastes the address back (`codeFrom`). Refresh token
  never leaves the server. Drafts only (no send tool); events with
  `sendUpdates=none`.
- **Browser** (`browser.js`, puppeteer-core in server/package.json, Debian
  `chromium` in the Dockerfile): one headless browser, a tab per conversation
  key, closed after 10 min idle, profile in BROWSER_PROFILE_DIR. Snapshot =
  page text + `[n] role "label"` list (elements tagged `data-souf-ref`); every
  action returns a new snapshot and stores a JPEG (`browser_frame` →
  `GET /api/browser/frame?key=`) that the viewer's "Live browser" view shows.
- **Published apps** (`apps.js`, APPS_FILE): `/apps/<slug>/` — static (express
  .static on the project, `entry` at `/`) or server (`bash -lc command` with
  `$PORT` in 8200–8299, restarted with backoff, started at boot by
  `startHub()`, proxied like previews). Every response gets
  `Content-Security-Policy: sandbox …` without allow-same-origin.
- **Shares** (`shares.js`): HA serves `<config>/www` at `/local/` without login,
  so a share is SHARE_DIR/<24-byte token>/index.html. Same origin as HA's
  frontend → never script there: marked (the frontend's own copy, run in a vm)
  with raw HTML escaped and unsafe hrefs dropped, a CSP meta; HTML/SVG files
  only inside `<iframe sandbox="allow-scripts …" srcdoc>` (that page alone has
  no CSP meta, since a srcdoc frame inherits it). Base URL = HA external_url.

**Scheduled tasks (`server/lib/scheduler.js`, `server/lib/cron.js`).** A
persisted list (`/data/scheduled-tasks.json`) of `{name, cron, prompt,
enabled}`, ticked every `SCHEDULER_TICK_MS` against `cron.js` — a small,
dependency-free 5-field matcher in the spirit of `ha-time.cjs`/`ha-trace.cjs`
(own the small pieces of logic rather than pulling in a package for this).

Deliberately **not** run through `run-query.js` / the single shared
conversation this app otherwise models (see **Conversation Persistence**
below): a scheduled prompt firing into whatever the user happens to be
chatting about right now — or `abortActive()`-ing a run already in progress —
would be exactly wrong. A firing instead calls the SDK's `query()` directly,
as its own run with its own (resumable) session id, and never touches
`runtime.activeSessionId` or broadcasts into the visible transcript — only
`anyRunning()` (runs.js) is checked, and only to skip a tick while something
else is running (a manual "run now" instead reports `scheduled_run_busy`).
It resumes the *same* session id on every firing (`entry.lastSessionId`), so
a daily check-in genuinely continues yesterday's rather than starting cold.
Nobody is there to answer a prompt, so its `canUseTool` allows every ordinary
tool automatically (still behind `ADDON_CONFIGS_HOOKS`, same as every other
mode) and **denies** `AskUserQuestion` with a message telling the model to
use its own judgement — consistent with how every other mode here intercepts
that tool via `canUseTool` rather than the SDK's own (non-functional, see
**Interactive Tools** above) dialog transport. A hard `AbortController`
timeout (`SCHEDULED_RUN_TIMEOUT_MS`, default 15 min) guarantees one stuck
unattended prompt can never block every later firing. The run still writes to
Claude Code's ordinary on-disk session store, so it is inspectable from the
Sessions panel afterwards; the result reaches the user only through
`notify.js` (a short summary kept on the entry, not the full transcript) and
the Scheduled-tasks panel's own last-run line.

`frontend/js/scheduled.js` is the panel: list, an inline add/edit form,
run-now/edit/delete per entry. There is deliberately no tool for Claude to
create one of these on its own behalf mid-conversation — an unattended prompt
that runs with every tool pre-approved is something a person should set up
deliberately from the panel, not something reached for in the middle of a
chat; the skill tells Claude to say so if asked.

**Team panel (`server/lib/team.js`, `scripts/team-notes.cjs`).** A persisted
list (`/data/team.json`) of `{id, name, role, notes, lastOneOnOne,
createdAt}` — a lightweight 1:1/roster tracker for a project or team lead.
Unlike the task list (Claude-driven only) or scheduled tasks (UI-driven
only), **both sides write to the same state**: the person edits a card
directly from the Team panel (`frontend/js/team.js` — list, inline add/edit
form, a one-tap "1:1 today" stamp, delete), and Claude can log a dated note
via the `team-notes` CLI (same shape as `claude-tasks` — a plain Node http
client against the loopback-only `/internal/team`, guarded by
`internal.js`). Both paths converge on `team.js`'s `upsert()`/`addNote()`/
`remove()`, which broadcast one `{type:'team_members', members}` update —
there is no separate reconciliation step. `addNote()` matches an existing
member case-insensitively by name (so "log a note about Bernard" updates the
same card rather than creating a duplicate), creates one if none matches, and
appends a `[YYYY-MM-DD] ...` line to `notes` rather than overwriting it. The
skill instructs Claude to log only what the user actually said, and to leave
out health/HR/disciplinary detail entirely rather than writing a softened
version of it.

**Usage panel (`frontend/js/usage-panel.js`, `server/lib/plan-usage.js`).** A
permanently-visible header button with two sections, plus a badge on the button
showing the 5-hour session % (coloured: normal < 75 % ≤ warn < 90 % ≤ high).

1. **Plan limits** — the claude.ai subscription meters Claude Desktop shows: the
   5-hour session window, the weekly window(s) (overall, and per model when the
   plan has one), and the monthly extra-usage budget when enabled, each with a
   bar and a "resets in …" countdown. Source: the SDK's **experimental**
   structured `/usage` control request
   (`usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`, called with
   `skip_behaviors: true`). The method name lives in one constant
   (`USAGE_METHOD`) and `normalizePlanUsage()` turns any unknown shape into
   "unavailable" rather than throwing — expect to touch this when the SDK
   stabilizes the API. Fetched from the active run's Query when there is one,
   otherwise from a **probe**: a Query that is never sent a prompt, asked the
   control request, then closed — no tokens spent (~4 s on a Green). Refreshed
   after every `result`, on any non-`allowed` `rate_limit_event`, when the panel
   opens (`plan_usage_refresh`), when a tab connects, and every 5 min while a tab
   is connected and nothing is running; never more than once a minute and never
   concurrently. API-key logins never fetch (`isSubscriptionAuth()`). There is no
   monthly *token* limit on claude.ai plans — the only monthly figure is the
   extra-usage budget. The probe sets `SOUFASSISTANT_USAGE_PROBE=1` in its env:
   the real CLI ignores it, the test stub uses it so a probe never consumes a
   scripted run.
2. **This conversation** — `S.usage`, the per-session totals accumulated from
   `result` events (`connection.js`'s `result` case, `transcript.js`'s
   `renderHistory`), resetting on New chat.

## WhatsApp

The assistant answers WhatsApp messages from the household (Hermes Agent's
messaging gateway, done with Meta's Cloud API and its **free test number**,
which may talk to up to five numbers verified in Meta's console).

- **The path in.** Meta must reach a public HTTPS URL. The app sits behind
  ingress, but Home Assistant itself is public (Tailscale Funnel). So
  `whatsapp-relay.js` installs a small custom integration, `soufassistant_relay`
  (embedded as a string, `RELAY_PY`), into `/config/custom_components`, and
  appends `soufassistant_relay: {target: http://<app hostname>:7681}` to
  `configuration.yaml`. It registers an unauthenticated view at
  `/api/soufassistant/whatsapp` that forwards GET and POST unchanged, signature
  header included, to this app's `/whatsapp/webhook`. The relay holds no secret.
  The app checks `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the app
  secret) and answers Meta's `hub.challenge` with its own verify token.
  `?ping=1` on the view is how the Hub learns that the relay is loaded. Home
  Assistant needs one restart after the install; the Hub offers it after a
  config check.
- **Settings** live in `CONNECTORS_DIR/whatsapp.json` (mode 600): phone number id,
  permanent System User token, app secret, verify token, public URL, contacts
  `{number, name, profile, person}`. `status()` never returns a secret.
  `WHATSAPP_GRAPH_URL` points the Graph calls at a fake under test.
- **Conversations** (`whatsapp-bridge.js`). Each run is its own SDK query (like
  `scheduler.js`), never `runQuery`, so it does not touch the conversation on
  screen.
  - There is one session per number, in `/data/whatsapp-sessions.json`. It is
    resumed, and a new one starts after 24 h idle or on `/nouveau`. The session
    is titled `📱 <name> · …`.
  - Messages are handled in order per person, and Meta's redeliveries are
    deduplicated by message id.
  - A message arriving mid-turn is pushed into the run's input channel. The
    channel closes once `results > pushed`.
  - The reply is the turn's top-level assistant text, sent at `result`.
  - Voice notes (Ogg Opus) go through `opusdec --rate 16000` → `wavToPcm` →
    `stt.transcribe`. Pictures and documents are saved to `UPLOAD_DIR`, and that
    person may always `Read` what they sent.
- **Policy** (`whatsapp-policy.js`, pure). `classify()` returns
  `allow | ask | deny` per profile. A Bash command is recognised only if it is
  one plain command with no shell operator outside single quotes. `ha-tools`
  read commands and everyday service domains are allowed. Sensitive domains
  (`lock`, `alarm_control_panel`, `siren`, `homeassistant`, …) and sensitive
  entities (garage, portail, …) are always `ask`. `ask` sends Oui / Non reply
  buttons and waits for the person's next message: a button, or "oui"/"non"
  typed by hand. It times out after 30 min to deny. `AskUserQuestion` becomes
  buttons (≤3 options) or a numbered list.
  - **`owner`**: default setting sources, so CLAUDE.md, memory and skills load,
    plus the app's tools.
  - **`family`**: `settingSources: []`, its own `autoMemoryDirectory`
    (`~/.claude/whatsapp-memory/<number>`), only the homeassistant-config
    plugin, and file-writing tools and subagents disallowed.
  - **Both** get `ADDON_CONFIGS_HOOKS` (vault + other apps' configs), plus
    `confidentialFence` (the Confidentiel roots and the drop folder).
- **Outbound.** A scheduled task's optional `deliver` (a contact number) sends
  its whole reply. `send_whatsapp` / `send_whatsapp_file` (internal-tools.js)
  are offered whenever WhatsApp is set up, and are never auto-allowed. A
  free-form message only reaches someone who wrote in the last 24 h (error
  131047, explained by `explainError`).

- **Linked device (`transport: 'web'`, 1.8.0).** Instead of Meta's Cloud API,
  the bot's number is linked by QR code, as Hermes Agent does.
  `whatsapp-web/sidecar.mjs` (Baileys, pinned) needs Node 20+, so it runs under
  `/opt/node22`, which the Dockerfile downloads, as a child of the server.
  `whatsapp-web.js` spawns it and talks to it in JSON lines (`state`,
  `message`, `reply`, `log` out; `send`, `file`, `read`, `logout` in). It
  restarts it with backoff, and its login lives in `DATA_DIR/whatsapp-web-auth`.
  - Every sender in `whatsapp.js` branches on `isWeb()`.
  - `sendButtons` becomes a numbered list, and `fromWeb` → `applyButtonReply`
    maps a typed "1" or "Oui" back to the button id the bridge waits for.
  - Received media is saved by the sidecar in `DATA_DIR/whatsapp-web-media`.
    `mediaId` is that path, and `takeMedia` reads it once and then deletes it.
  - The sidecar drops groups, statuses, channels and its own messages, and
    resolves LIDs to phone numbers. The bridge still decides who is answered.
  - No 24 h window, and `MAX_CONTACTS_WEB` (20).
  - Tests: `test/helpers/fake-wa-sidecar.mjs` stands in for Baileys, selected
    through `WHATSAPP_NODE` / `WHATSAPP_SIDECAR`.

## Brainstorm

The call screen has a **Call | Brainstorm** switch (`voice.js`, `localStorage.callKind`).
A brainstorm keeps the call's rhythm, but each prompt also carries `brainstorm: 'on'`
(and Sonnet 5.5 at low effort instead of Haiku when "Fast model during calls" is on):
`run-query.js` appends `brainstormPrompt()` after `VOICE_PROMPT`, with the last 8 kB of
`Banque_idees.md` so Claude can link to earlier ideas. Hanging up after at least one
brainstorm prompt sends one more turn ("Fais la synthèse du brainstorm.") with
`brainstorm: 'wrapup'` — queued until the reply in flight ends. `voiceFields(text)` only
flags the prompt whose text is that request, because the composer's submit is async.
The wrap-up turn collects the top-level text into `run.wrapup`, and at a successful `result`
`saveWrapup()` → `saveBrainstorm()` writes `<root>/06_Brainstorms/AAAA-MM-JJ_Brainstorm_<Sujet>.md`.
The server writes it, not Claude, so this works in Chat/Cowork and with no permission prompt.
Everything after `<!-- banque -->` is appended to the bank under a dated heading that links the note.
Then `brainstorm_saved` → a toast with Open. Under the shield the folder is `Confidentiel/Brainstorms`.
The env var `BRAINSTORM_DIR` overrides the folder (tests).

## Model independence (1.11.0)

Goal: the user can switch to another AI provider (imposed by their IT, or after the
Claude subscription ends) almost transparently. Keep it that way:

- **Never import `@anthropic-ai/claude-agent-sdk` outside `server/lib/engine.js`.**
  `engine.query()` merges `provider.providerEnv()` over the caller's env and runs
  `mapModel()` on `options.model`, so callers keep asking for `sonnet`, `haiku` or a
  Claude id and get the active provider's `main` / `fast` model.
- The switch is Claude Code's own: `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`,
  `ANTHROPIC_API_KEY=""`, `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL`,
  `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`. `anthropic` providers are called
  directly; `litellm` ones through the local gateway (`127.0.0.1:4000`, model names
  `main` and `fast`, `drop_params: true`, keys passed as env, never in its config file).
- With another provider active, `isAuthenticated()` is true without Claude credentials
  and `isSubscriptionAuth()` is false (no plan meters, no auto-continue). The picker gets
  `provider.catalog()` instead of `supportedModels()`; switching back broadcasts
  `models` with `reset: true` so the browser restores its static list.
- Prefer open formats for anything new the assistant learns or keeps: Markdown/JSON
  data, `SKILL.md` skills, MCP tools, CLI commands. Avoid new hard dependencies on
  Anthropic-only features (server tools, claude.ai connectors).
- `mcp-http.js` exposes only the data layer (`managerTools` + `recallTools`), with
  `managerPrompt()` as the server's `instructions`. Stateless Streamable HTTP, a fresh
  `McpServer` per request. Node 18 needs the `globalThis.crypto` polyfill at the top.
- `portability.js` checks: reply, Read a temp file, `ha-tools state sun.sun`,
  `search_conversations`, knowing the `homeassistant-config` skill. Read-only `canUseTool`.

## Manager toolkit (1.9.1)

The jobs a manager uses the app for most (triage a mail, keep track of who owes what, know a client before a meeting, plan the week) have their own path rather than a fresh prompt each time.

- **✉ Mail (`frontend/js/mail.js`).** A composer button opens a dialog. You paste a thread and pick what to do (reply / summary / forward to X), the reply language and an optional "what I want to answer". `mailPrompt()` builds a message that starts with `✉ Mail à traiter — …` and fills the composer, then `inputForm.requestSubmit()` sends it. The confidential pre-send check therefore runs on it as usual. The answer format lives in `managerPrompt()` (manager.js), which is appended to every non-voice run's system prompt, so the UI only marks the message.
- **Suivis (`server/lib/followups.js`, `frontend/js/work.js`).** `/data/followups.json` holds `{ items, lastReminder }`.
  - An item has `{ id(8 hex), kind: todo|waiting|money, title, who, client, due: YYYY-MM-DD|null, amount, note, status: open|done, doneAt, sessionId, source: claude|user }`.
  - Text goes through `vault.mask(…, { learn: false })`: names the vault knows become pseudonyms, and nothing new is learnt. The UI reveals with the vault map, like the transcript.
  - An open item with the same kind and the same title is a duplicate and is not added again. Closed items older than 90 days are dropped.
  - `bucket()` (overdue / today / week ≤ 7 d / later / undated) exists on both sides, with the same rule.
  - `remind()` ticks every minute and sends one `notify('followup', …)` a day after 08:30 when something is overdue or due today. The notification carries only the pseudonymised title.
  - WebSocket: `followups` (greeting + every change), `followup_added` (a toast), `followup_save {item, sessionId?}`, `followup_delete {id}`, `followup_error`.
- **Fiches (`server/lib/client-files.js`).** `<workspace>/Confidentiel/Fiches/<name>.md`, synced to the Drive, so pseudonyms only.
  - `fileName()` refuses a name the vault would mask and strips path characters and `..`.
  - `note()` adds `- <date> — <fact>` under `## Journal`, newest first, creating the file from `template()` if needed. `replace()` rewrites the file whole. Both mask before writing and broadcast `client_files`.
  - The tools refuse to write unless the run is confidential (`ctx.confidential`). Reading is always allowed.
- **Tools (`manager.js managerTools`).** These are in-process MCP tools on the `soufassistant` server: `followup_add`, `followup_list`, `followup_update`, `client_file_read`, `client_file_note`, `client_file_write`. They are added when `internalTools({ manager: true })`, which run-query and the scheduler pass and WhatsApp does not.
  - All are in `allowed`, so they run without a prompt. The user sees each one as a toast or a badge.
  - `reveal: !confidential` shows real names in the tool output of an unshielded, watched chat. Scheduled and confidential runs keep the pseudonyms.
  - `sessionId` comes from `ctx.key()`, read at call time. A draft key or a `scheduled:` / `whatsapp:` key stores null.
- **Briefing du lundi.** A scheduled task named `BRIEFING_NAME` with `BRIEFING_CRON` (`0 8 * * 1`) and `BRIEFING_PROMPT`. `briefing_set {enabled}` creates or removes it by name, and *Le préparer maintenant* is `run_scheduled_now`.
- **Readable steps (`transcript.js`).** `stepText(name, input)` is the phrase shown on a row: a Bash call's `description`, a subagent's task, or words built from the input. The raw `getInputSummary()` goes to the tooltip. `failureReason(output)` picks an error's own message and skips exit codes, stack frames, carets and code lines. It is shown as `.tool-call-why` and in the folded header (`Échec : <step> — <why>`). `thinking.js setThinkingStep()` names the running step. The manager prompt asks for French `description`s.
- **Language (`frontend/js/i18n.js`).** `t(fr, en)` follows `navigator.language`. The browser tests run in English, so assertions keep English strings. `LOCALE` gives 24-hour times in French.
- **Sidebar.** `work.js` adds the *Travail* heading with *Suivis* (badge: overdue + today, red when overdue) and *Fiches clients*. The section is placed with flex `order: 2` before *Outils*. `.nav-item.hidden` really hides: *Tâches* while empty, and *Équipe* while the roster is empty.
- Tests: `unit/manager.test.mjs`, `integration/followups.test.mjs`, `browser/work.test.mjs`.

## Assistant layer (1.10)

The point of 1.10 is that the user delegates and validates instead of watching every step.

- **Trust mode (`trust.js`, `permissions.js`).** `permissionMode: 'trust'` is the default: `DEFAULT_PERMISSION_MODE`, `config.yaml`, and a one-time front migration of a stored `ask`. `classify(tool, input, { workspace, extra })` decides:
  - read tools and the app's own safe MCP tools are `allow`;
  - file tools are `allow` inside the workspace, `/tmp` or the Cowork project (`run.trustDirs`), otherwise `ask`;
  - Bash is `ask` when any `ACT_SHELL` pattern matches (ha-tools call / reload / lovelace save, rm / mv / chmod, git push, package installs, curl POST, sudo, rclone…) or when a `>` / `tee` target lies outside those roots;
  - anything unknown is `ask`.

  Deliberately pattern-based: it is a convenience on top of the same canUseTool prompt, not a sandbox.
- **Delegation (`delegations.js`).** A `prompt` with `delegate: true` (built by `delegate.js` → `toolbox.setDelegate` → composer) goes through the same masking and attachment handling, then `delegations.start()` instead of `runQuery`.
  - **How a task runs.** Each task is its own `query()`: preset prompt + `DELEGATE_PROMPT` + manager + profile (+ confidential prompt and strict guard). `delegatedCanUseTool` applies the trust rules and denies `ask` outcomes and questions with a message that puts them under « Points à trancher » or « Hypothèses prises ».
  - **What is tracked.** TodoWrite inputs become `plan`; `steps` and `lastStep` come from tool uses. Updates are broadcast as `delegations`, at most every 1.5 s.
  - **The review.** The final text goes through `parseReview()` (`## À valider` block). Then `notify('delegation')`.
  - **Rework.** It resumes `sessionId` with the comment.
  - **Limits.** `MAX_PARALLEL` = 2, with a queue. Tasks still running at start-up are marked failed (« relance-la »).
  - **WS messages.** `delegation_started`, `delegation_approve`, `delegation_rework`, `delegation_cancel`, `delegation_delete`.
- **Profile, templates, feedback (`assistant.js`).** Stored in `/data/assistant.json`.
  - `profilePrompt({ confidential })` is appended to every non-wrap-up run; it is masked when the run is confidential. `learned()` turns a 👎 reason given ≥ 3 times among the last 30 votes into a wish (« plus court »).
  - Templates are `{ slug, name, text, cat }`, seeded with `SEED_RECIPES`. `commands.js` lists them first under « / », and `useRecipe` selects the first « … ».
  - `/api/rewrite` runs `rewrite({ text, style, confidential })`, a one-shot Sonnet call with no tools that masks and reveals around the call.
  - `profile_autofill` drafts the profile from the memory, the roles and CLAUDE.md. Nothing is saved until the user saves.
- **Replies (`reply-actions.js`).** `attachReplyActions()` runs from `appendResultLine` (live), `attachAllReplyActions()` after `renderHistory`. `actionsFor(md)` adds *ready* when there is a ```text block, and *qa* when a .pptx / .docx / .xlsx is named. The actions send fixed prompts through the composer. The QA checklist and the citation rule `[source : rel/path]` live in `managerPrompt()`, and `links.js linkifySources()` makes the citations chips.
- **Simple / expert (`experience.js`).** `body.simple-mode` (the default) hides the technical UI via CSS (theme.css « 1.10 » block). In simple mode, a chat-mode conversation switches to Code. The Settings get an Assistant block (expert switch, trust rules) and French labels.
- **Day board (`shell.js` renderHome).** Cards: `suggestions()` (review → late follow-ups → a meeting without a brief, max 3), À valider, En cours, Réunions (`meetings` message), Suivis. Then the quick actions.
- **Mon assistant (`assistant-panel.js`).** Tabs Profil / Offres / Néerlandais / Siri. Offers and Dutch come from `memoirs.js` via the `offer_save`, `offer_search` and `dutch_note` tools (manager tools, allowed). WS `memoirs` carries them, along with `offer_status` / `offer_delete` / `dutch_delete`.
- **Assist (`assist.js`).** *Installer* writes `/config/packages/soufassistant_assist.yaml`: `rest_command.soufassistant_assist` → `<app>/assist` with `X-Soufassistant-Token`, plus a conversation-trigger automation that uses `set_conversation_response`. It then reloads rest_command and automation.
  - `/assist` checks the token (timing-safe) and runs one short query: Sonnet, max 8 turns, manager + `gas_meter_set` tools, read tools, `delegatedCanUseTool` (so no house actions). It speaks in 1–3 sentences, and resumes the same session within 10 minutes.
  - `gas_meter_set` refuses a value outside −5 / +200 m³ of the current index (`plausible`).
- **Meetings (`meetings.js`, `meeting.js`).**
  - **Day view and briefs.** With Google connected, `tick()` every 5 min fetches the day's events (`google.eventsBetween`) and writes a brief `BRIEF_BEFORE_MIN` (30) before each one: `quick()` over the related follow-ups and fiches (`related()`), all masked. It is pushed with `notify('meeting')`. `meeting_brief` writes it on demand.
  - **Recording.** The front records the microphone (ScriptProcessor) and sends 16 kHz PCM to `/api/stt` every `CHUNK_S` (30) s, one chunk at a time. *Terminer* sends the transcript with the MoM instructions through the composer.
  - **Interpreter.** Energy VAD (pause ≥ 0.9 s after ≥ 0.6 s of speech, or 15 s) → STT in the source language → `/api/rewrite` (style nl / fr) → `/api/tts`.
- **Dossiers.** `auto-titles.js` asks for `{ title, dossier }`. `parseNaming()` maps the dossier onto known fiches, the categories or a pseudonym, and falls back to Travail. The dossier is stored in `session-meta.json` `folders`, shown as `folder` in `decoratedSessions()`, filtered as chips in the Sessions panel, and set with `session_folder`.
- Tests: `unit/trust.test.mjs`, `unit/assistant.test.mjs`, `integration/assistant.test.mjs`, `browser/assistant.test.mjs`.

## Memory review and recall

- **`memory-review.js`.** After a successful non-chat, non-confidential turn
  (`run-query.js`) or an owner WhatsApp turn, the conversation's turn counter
  grows. Every `REVIEW_EVERY` (6) turns, a pass runs with `resume` +
  `forkSession: true` + `persistSession: false`: the original transcript gets
  nothing, and the Sessions panel gets no entry. Its `canUseTool` (`memoryOnly`)
  allows only Read/Write/Edit/Glob inside the memory folder. Facts that changed
  are broadcast as `memory_reviewed` (a toast). The setting is in
  `/data/memory-review.json`, toggled in Hub › Memory.
- **`search_conversations` / `read_conversation`** (internal-tools.js,
  auto-allowed) wrap `searchSessions` / `sessionToMarkdown`. They skip the
  current conversation and any conversation whose text holds pseudonyms
  (`vault.isAliasLike`), since the shield itself is only known to the browser.
- The workspace prompt (`modes.js`) asks Claude to offer to fix a skill that
  proved wrong, and points it at `search_conversations`.

## Notifications

"Tell me when Claude needs me" is **server-delivered through Home Assistant**, not
a browser feature: a phone that has backgrounded the page drops the WebSocket and
suspends JS, so only the server (which outlives the socket) can reach it. The cues
are the SDK's own, not heuristics:

- **needs permission** — `canUseTool` being invoked (`permissions.js`);
- **asks a question** — `askQuestion()` (`dialogs.js`), which covers the
  `canUseTool` and auto-mode hook paths;
- **reply finished** — `system/session_state_changed` with `state: 'idle'`, the
  SDK's "authoritative turn-over signal". The CLI only emits it when
  `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1`, which `run-query.js` passes via
  `opts.env`. If a CLI never sends it, the run's genuine end (the `finally`) stands
  in. **Not** `result`: one run can emit several.

`server/lib/notify.js` owns settings (`/data/notify.json`, server-owned like
auto-continue), the pure `shouldPush()` rule (service chosen, kind enabled, no
visible tab, 10 s per-kind cooldown), the `notify.<service>` call (tag
`claude-code-ui`, `url`/`clickAction` = the ingress panel), a matching
`claude_code_ui_attention` bus event, and `clear_notification` once nothing is
pending. Tabs report `presence` (`visibilityState` + focus); a dropped socket
counts as not watching. `frontend/js/notify.js` adds the title badge / optional
`Notification` for desktop. Wire: `presence`, `set_notify`, `test_notify` →
`notify_state`, `notify_test`.

## Logging & the "chat hangs" symptom

Reported symptom: a response stops coming, then resumes minutes later (not a true hang — usually long silent thinking, a slow tool, a retry/backoff, or auto-compaction). Instrumentation added for it:
- **Server** (`server/index.js`): milestone logs always at INFO — query start (mode/effort/model/resume), result (duration/turns/cost), compaction, errors. A **stall watchdog** logs a WARN when no SDK event arrives for ≥20s during a run. Context usage is logged each turn (WARN ≥90%). The `verbose_logging` app option (`VERBOSE_LOGGING`) adds per-event DEBUG logs (each text/tool_use/tool_result). All go to the app log.
- **Frontend**: the Working indicator shows **elapsed seconds** (restarts each quiet stretch) and the context indicator turns amber→red with a `/compact` nudge as the window fills.
- **/compact echo**: slash-command runs are recorded in the transcript as user messages wrapped in `<command-name>…`/`<local-command-stdout>…`. `isCommandEcho()` in `lineToItems` filters them so `/compact` doesn't pollute the chat.

**Live mid-prompt switching:** ask/acceptEdits/bypass all route through a single `canUseTool` that reads the module-level `activePermMode` at call time, so changing the dropdown mid-run takes effect immediately (the client sends `set_perm_mode`). Switching to bypass/acceptEdits also auto-resolves any pending permission prompt (server emits `permission_resolved` so the UI dismisses the card). **Caveat:** `auto` is SDK-native with no `canUseTool`, so a run *started* in auto can't be live-switched — the change applies to the next prompt. `canUseTool` is also not invoked for external MCP server tools (none are configured now).

## Interactive Tools & Context Usage

- **AskUserQuestion** is intercepted before the tool runs, and never executes. The SDK's own dialog transport is not the route it takes: the tool call completes inside the CLI subprocess with a canned "The user did not answer the questions." and no `request_user_dialog` is ever sent, whatever `supportedDialogKinds`/`toolConfig` declare. (That silent failure is why the tool used to be in `disallowedTools`.) Instead:
  - `canUseTool` short-circuits `AskUserQuestion`, emits the existing `user_dialog` message, and turns the answer into a **`deny` whose message is the user's answer** — `canUseTool` has no "succeeded with this result" shape, and a denial's message is what reaches the model as the tool result. See `formatQuestionDenial()`.
  - `auto` mode has no `canUseTool`, so there the same interception runs as a **PreToolUse hook** (`askQuestionHook`), registered only for `auto` and scoped to `matcher: 'AskUserQuestion'` — every other tool call in `auto` mode skips it rather than round-tripping through it for nothing. `hooksFor(mode)` composes it with the (unmatched, sees every call) `/addon_configs` guard.
  - Because the answer arrives as `is_error: true`, both the live stream and `parseSession` correlate `tool_use` id → tool name and flag it `answered` so the UI renders it as an answer, not a failure (`isQuestionAnswer()`).
  - Pending questions live in a **module-level** `pendingDialogs` map, not per-connection, and **wait indefinitely** — a tab disconnecting (backgrounded app, phone asleep, closed browser) does *not* cancel one, however long it's been. A question belongs to the run, not to the socket that happened to be open when it was asked: any tab can answer it, and one that connects later — in ten minutes or tomorrow — is shown every entry still in `pendingDialogs` and can answer it then. The only things that end the wait are an actual answer, Skip, or the run itself ending (the tool call's own abort signal — Stop, a new prompt, a session switch). This used to auto-cancel on the last disconnect on the theory that nobody would come back; a phone backgrounding its browser drops the WebSocket routinely, so that read as the question silently vanishing while you were away. **Permission prompts now get the same treatment.** `permissions.js`'s `pendingPermissions` is module-level too — a prompt is `broadcast()` to every connected tab (not just the one that triggered it), replayed to a tab that connects afterwards (`greet()`), and answerable from any of them; answering on one dismisses it on the rest via `permission_resolved`. It is **not** denied just because nobody is connected at the moment it's raised (including a headless auto-continue resume with no browser open) — it waits, exactly like a question. Only an abort (Stop, a new prompt, a session switch, or the run itself ending) ends it. **More than one can be pending at once** — a main agent and a background subagent can each have a tool call waiting on an answer simultaneously (see Background Tasks above). The frontend (`dialogs.js`) queues them in `pendingPerms`: `showPermissionPrompt` only opens a card when none is already showing, `closePermission(id)` removes whichever one just resolved — even if it was never shown, because it was answered elsewhere before its turn came — and opens the next queued one, and `laterPermission` sets aside only the one on screen, never jumping the queue. The strip's count (`refreshQuestionStrip`) reflects every pending one, shown or not.
  - `onUserDialog` + `supportedDialogKinds` + `toolConfig` are still registered — the documented contract, harmless, and it feeds the same map should a future CLI build start using it. If it ever does, remove the by-hand path rather than leaving the two racing.
- **Questions and permission prompts can be set aside.** ✕ (or a backdrop tap) hides the card without answering; the request stays pending server-side and `#question-strip` above the composer is the way back. A dismissed question is not re-opened by the reconnect replay.
- **Context indicator** uses `query.getContextUsage()` (cache-inclusive `totalTokens` / `maxTokens` / `autoCompactThreshold` / `isAutoCompactEnabled`), broadcast as `context_usage` after each result and after compaction. The frontend shows tokens and **% toward auto-compaction**. The old input+output math undercounted because it ignored `cache_read_input_tokens`.
- **Compaction** is handled by the SDK (auto + `/compact`); the server forwards the `system`/`compact_boundary` event as `compacted` so the UI shows a divider and refreshes the indicator.

## Chat UI notes

- **Tool-call runs fold as they arrive**, not at the end of the turn — `refreshToolGroup()` runs on every call *and* every result, collapsing at ≥2 calls unless the user has opened the group (`_st.touched`, which a search hit also sets). The folded header carries the running call's name+argument, then the tool names and any failure count, so folding costs no information that was being watched.
- **Layout is a fixed frame with one scroller.** `html, body { overflow: hidden; overscroll-behavior: none }` and `#app` sized by `js/viewport.js`; `.messages` adds `overscroll-behavior: contain`. Without these, on a *mobile browser* (not the HA app) a swipe past the end of the transcript chained to the Home Assistant page behind the ingress iframe and scrolled its header — and the app's own — out of reach.
- **The frame is measured, not assumed — `js/viewport.js`.** `100dvh` is the wrong height inside the ingress iframe: `dvh` resolves against the *iframe's* viewport, and HA sizes that iframe against the large viewport, so on a mobile browser it hangs below the bottom of the screen while the URL bar is showing. The composer went with it, `overscroll-behavior` meant nothing in the app could scroll it back, and dragging HA's own toolbar to reach it took the app's header off the top instead. Ingress is same-origin (the access `links.js` already uses for more-info dialogs), so the module walks the frame chain, intersects the iframe's box with the topmost `visualViewport`, and publishes `--app-top` / `--app-height`; `#app` and the overlays position against those, and remeasure on resize, orientation change, visual-viewport moves and any ancestor scroll. The on-screen keyboard shrinks the same visual viewport, so the composer stays above it for free.
  - **The `100dvh` fallback must stay reachable.** When the parent can't be read (cross-origin, no `frameElement`) the custom properties go unset, the CSS falls back to `100dvh`, and `html.viewport-unmeasured` puts `overscroll-behavior` back to `auto`. If we can't guarantee the whole app is on screen, the user has to be able to scroll the page behind us to reach it — being stranded is much worse than a swipe nudging HA.
  - Dialogs are `position: absolute` inside `#app`, not `fixed`. Fixed would size them to the iframe again and put a centred dialog's buttons below the fold. Anything else reaching for `vh` wants `var(--app-height, 100dvh)` for the same reason.
  - **Fitting the band has a sting in its tail, and `keepChromeOnScreen()` is the answer.** It works just as well when the page *above* us has been scrolled away: HA's panel page is over-tall for the same URL-bar reason, so dragging its toolbar scrolls it off the top, we re-fit into the space it vacated, and the app looks completely normal with HA's menu button gone. Before we measured, the app's own header vanished at the same time, which at least announced what had happened — the fix turned a self-correcting annoyance into a stable, invisible one. So we scroll the ancestor back to the top ourselves, **after a 200ms settle** (correcting mid-gesture wrestles the finger still on the screen), and only when the panel really is the page's whole content — an ancestor with scrolling of its own to do is left alone. Both halves are asserted in `ui.test.mjs`.
- **`.chat-scroll` exists solely to anchor the ↑/↓ prompt arrows.** They can't be children of `.messages`: absolutely-positioned children of a scroll container scroll with its content.
- Prompt-arrow visibility is driven by real scroll gestures only — `markProgrammaticScroll()` fences off the app's own scrolling (streaming, jumps) so a streamed token can't flash them on.

## Key Files

| File | Purpose |
|------|---------|
| `config.yaml` | App manifest, options schema |
| `build.yaml` | Docker build args (base image) |
| `Dockerfile` | Image build: Node, Agent SDK binary, the `ha-tools`/`claude-tasks` symlinks, plugins |
| `run.sh` | Entrypoint: env init, packages, HA context, start server |
| `server/index.js` | Composition root — wires `server/lib/` and listens |
| `server/lib/` | The server proper, one module per concern (see **Server layout**) |
| `frontend/index.html` | Chat UI shell |
| `frontend/app.js` | Browser composition root |
| `frontend/js/` | The UI modules (see **Frontend layout**) |
| `frontend/styles.css` | Dark theme styles |
| `package.json` | Dev/test manifest — **not** shipped in the image |
| `test/` | Unit, integration, CLI, browser and live suites (see **Testing**) |
| `plugins/homeassistant-config/PLUGIN.md` | Plugin manifest |
| `plugins/homeassistant-config/skills/homeassistant-config/SKILL.md` | HA YAML patterns + tool docs |
| `plugins/productivity-tools/skills/productivity-tools/SKILL.md` | `claude-tasks` / workspace / scheduled-tasks / `team-notes` instructions |
| `scripts/claude-tasks.cjs` / `.sh` | The task-list CLI (see **Task List, Workspace, Scheduled Tasks, Team panel, and Usage panel**) |
| `scripts/team-notes.cjs` / `.sh` | The Team-panel notes CLI (same section) |
| `server/lib/tasks.js`, `workspace.js`, `scheduler.js`, `cron.js`, `team.js`, `internal.js` | See **Task List, Workspace, Scheduled Tasks, Team panel, and Usage panel** |
| `frontend/js/usage-panel.js` | The live Usage panel (same section) |
