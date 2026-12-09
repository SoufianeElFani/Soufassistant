#!/bin/bash
# litellm-setup — install the LiteLLM gateway on first use (server/lib/gateway.js
# runs this when Hub › Modèle picks a provider that needs it: OpenAI, Azure,
# Gemini…). Into a venv under /data, so it survives upgrades; excluded from
# backups (config.yaml backup_exclude). Idempotent: exits at once when present.
set -o pipefail

GATEWAY_DIR="${GATEWAY_DIR:-/data/litellm}"
VENV="$GATEWAY_DIR/venv"
MARKER="$GATEWAY_DIR/.installed"
LOG="$GATEWAY_DIR/setup.log"
# Pinned: a gateway update should be a deliberate app release, not a surprise.
LITELLM_VERSION="${LITELLM_VERSION:-1.112.3}"

mkdir -p "$GATEWAY_DIR"
log() { echo "[$(date -u '+%Y-%m-%dT%H:%M:%SZ')] $*" | tee -a "$LOG"; }

if [ -f "$MARKER" ] && [ -x "$VENV/bin/litellm" ]; then
    exit 0
fi

log "Installing LiteLLM ${LITELLM_VERSION} (first use; a few minutes)…"
export UV_CACHE_DIR="${UV_CACHE_DIR:-/data/.cache/uv}"

# Python 3.12 from uv, not Debian's 3.11.2: on 3.11.2 every LiteLLM 1.112 request
# fails inside its logging dispatcher ("super(type, obj): obj must be an instance…").
if ! uv venv --python 3.12 "$VENV" >>"$LOG" 2>&1; then
    log "ERROR: could not create the Python venv (uv). See $LOG"
    exit 1
fi

if uv pip install --python "$VENV/bin/python" "litellm[proxy]==${LITELLM_VERSION}" >>"$LOG" 2>&1; then
    touch "$MARKER"
    log "LiteLLM installed"
else
    log "ERROR: pip install failed. See $LOG"
    exit 1
fi
