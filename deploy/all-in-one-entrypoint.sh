#!/usr/bin/env bash
set -Eeuo pipefail

export PGDATA=/data/postgres
export PGHOST=/run/postgresql
export PGPORT=5432
export DATABASE_URL='postgresql://tgvault@localhost/tgvault?host=/run/postgresql'
export PORT=51947

# A single Clash/Mihomo mixed-port address can proxy both HTTPS Bot API calls
# and GramJS MTProto connections. Explicit variables still take precedence.
if [[ -n "${PROXY_HOST:-}" ]]; then
    proxy_endpoint="${PROXY_HOST#*://}"
    export HTTP_PROXY="${HTTP_PROXY:-http://$proxy_endpoint}"
    export HTTPS_PROXY="${HTTPS_PROXY:-http://$proxy_endpoint}"
    export http_proxy="${http_proxy:-$HTTP_PROXY}"
    export https_proxy="${https_proxy:-$HTTPS_PROXY}"
    export TELEGRAM_PROXY_URL="${TELEGRAM_PROXY_URL:-socks5://$proxy_endpoint}"
    export NODE_USE_ENV_PROXY="${NODE_USE_ENV_PROXY:-1}"
    export NO_PROXY="${NO_PROXY:-localhost,127.0.0.1,::1}"
    export no_proxy="${no_proxy:-$NO_PROXY}"
fi

UPDATE_DIR="${TG_VAULT_UPDATE_DIR:-/data/updates}"
APP_OVERLAY_DIR="${TG_VAULT_APP_OVERLAY_DIR:-/data/app-current}"
APP_PREVIOUS_DIR="${TG_VAULT_APP_PREVIOUS_DIR:-/data/app-previous}"
RESTART_EXIT_CODE=75

link_overlay_runtime() {
    local target="$1"
    if [[ -d /app/node_modules ]]; then
        ln -sfn /app/node_modules "$target/node_modules"
    fi
    if [[ -f /app/package.json && ! -f "$target/package.json" ]]; then
        ln -sfn /app/package.json "$target/package.json"
    fi
}

apply_pending_update() {
    local flag="$UPDATE_DIR/apply.flag"
    local staged="$UPDATE_DIR/staged/extracted"
    if [[ ! -f "$flag" ]]; then
        return 0
    fi
    if [[ -f "$staged/dist/index.js" && -f "$staged/public/index.html" ]]; then
        rm -rf "$APP_PREVIOUS_DIR"
        if [[ -d "$APP_OVERLAY_DIR" ]]; then
            mv "$APP_OVERLAY_DIR" "$APP_PREVIOUS_DIR"
        fi
        mv "$staged" "$APP_OVERLAY_DIR"
        cp -f "$flag" "$APP_OVERLAY_DIR/.applied-meta.json" 2>/dev/null || true
        link_overlay_runtime "$APP_OVERLAY_DIR"
        chown -R node:node "$APP_OVERLAY_DIR" 2>/dev/null || true
    fi
    rm -f "$flag"
}

resolve_app_root() {
    # If the user pulled a newer Docker image, discard any overlay applied on an older image revision.
    if [[ -f "$APP_OVERLAY_DIR/dist/index.js" && -f "$APP_OVERLAY_DIR/public/index.html" ]]; then
        local image_rev="${TG_VAULT_IMAGE_REVISION:-}"
        local applied_image_rev=""
        if [[ -f "$APP_OVERLAY_DIR/.applied-meta.json" ]]; then
            applied_image_rev="$(node -e "try{const m=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(String(m.imageRevision||''))}catch{}" "$APP_OVERLAY_DIR/.applied-meta.json" 2>/dev/null || true)"
        fi
        local norm_image="${image_rev:0:12}"
        local norm_applied="${applied_image_rev:0:12}"
        norm_image="${norm_image,,}"
        norm_applied="${norm_applied,,}"
        if [[ -z "$norm_image" || -z "$norm_applied" || "$norm_image" == "$norm_applied" ]]; then
            link_overlay_runtime "$APP_OVERLAY_DIR"
            printf '%s\n' "$APP_OVERLAY_DIR"
            return 0
        fi
        rm -rf "$APP_OVERLAY_DIR"
    fi
    printf '/app\n'
}

mkdir -p "$PGDATA" "$PGHOST" /data/{uploads,thumbnails,previews,chunks,secrets,logs} "$UPDATE_DIR"
# Only fix directory ownership; avoid scanning potentially terabytes of uploads.
chown node:node /data /data/{uploads,thumbnails,previews,chunks,secrets,logs} "$UPDATE_DIR"
chown postgres:postgres "$PGDATA" "$PGHOST"
chmod 700 "$PGDATA"
chmod 755 "$PGHOST"

if [[ ! -s "$PGDATA/PG_VERSION" ]]; then
    su-exec postgres initdb -D "$PGDATA" --auth-local=trust --auth-host=reject --encoding=UTF8 --locale=C
fi
if [[ "$(cat "$PGDATA/PG_VERSION")" != 17 ]]; then
    echo 'PostgreSQL major version mismatch: back up and migrate the database before upgrading.' >&2
    exit 1
fi

pg_pid=''
app_pid=''
stopping=0
shutdown() {
    stopping=1
    trap '' TERM INT
    if [[ -n "$app_pid" ]]; then
        kill -TERM "$app_pid" 2>/dev/null || true
        wait "$app_pid" 2>/dev/null || true
    fi
    if [[ -n "$pg_pid" ]]; then
        kill -INT "$pg_pid" 2>/dev/null || true
        wait "$pg_pid" 2>/dev/null || true
    fi
}
trap 'stopping=1; exit 0' TERM INT
trap shutdown EXIT

# PostgreSQL accepts Unix socket connections only, with no TCP listener.
su-exec postgres postgres -D "$PGDATA" -k "$PGHOST" -c listen_addresses='' &
pg_pid=$!
for ((i=0; i<60; i++)); do
    if su-exec postgres pg_isready -q; then break; fi
    kill -0 "$pg_pid" 2>/dev/null || exit 1
    sleep 1
done
su-exec postgres pg_isready -q || exit 1
if [[ "$(su-exec postgres psql -d postgres -Atc "SELECT 1 FROM pg_roles WHERE rolname='tgvault'")" != 1 ]]; then
    su-exec postgres createuser tgvault
fi
if [[ "$(su-exec postgres psql -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname='tgvault'")" != 1 ]]; then
    su-exec postgres createdb -O tgvault tgvault
fi

# In-container supervision loop: exit code 75 applies a verified staged bundle
# atomically and restarts Node without stopping PostgreSQL or needing Docker Socket.
while true; do
    apply_pending_update
    app_root="$(resolve_app_root)"
    export FRONTEND_DIR="$app_root/public"
    if [[ -f "$app_root/.applied-meta.json" ]]; then
        export TG_VAULT_APP_VERSION="$(node -e "try{const m=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(String(m.version||''))}catch{}" "$app_root/.applied-meta.json" 2>/dev/null || true)"
        export TG_VAULT_APP_REVISION="$(node -e "try{const m=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(String(m.revision||''))}catch{}" "$app_root/.applied-meta.json" 2>/dev/null || true)"
    else
        unset TG_VAULT_APP_VERSION TG_VAULT_APP_REVISION || true
    fi

    started_at="$(date +%s)"
    su-exec node node "$app_root/dist/index.js" &
    app_pid=$!

    set +e
    wait -n "$pg_pid" "$app_pid"
    status=$?
    set -e

    if (( stopping == 1 )); then
        exit 0
    fi

    # If PostgreSQL died, stop the container so restart policies can recover it.
    if ! kill -0 "$pg_pid" 2>/dev/null; then
        if [[ "$status" == 0 ]]; then status=1; fi
        exit "$status"
    fi

    # If Node exited with code 75, loop to apply staged update and restart Node in place.
    if [[ "$status" == "$RESTART_EXIT_CODE" ]]; then
        app_pid=''
        continue
    fi

    # Safety rollback: if an applied overlay crashes within 10s of startup, roll back and retry once.
    elapsed="$(( $(date +%s) - started_at ))"
    if [[ "$app_root" == "$APP_OVERLAY_DIR" && "$elapsed" -lt 10 ]]; then
        echo "Applied update overlay crashed within ${elapsed}s (exit $status); rolling back." >&2
        rm -rf "$APP_OVERLAY_DIR"
        if [[ -d "$APP_PREVIOUS_DIR" ]]; then
            mv "$APP_PREVIOUS_DIR" "$APP_OVERLAY_DIR"
        fi
        app_pid=''
        continue
    fi

    if [[ "$status" == 0 ]]; then status=1; fi
    exit "$status"
done
