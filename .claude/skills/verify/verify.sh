#!/usr/bin/env bash
# Starts a throwaway database and the real API, runs checks.mjs against them, then removes everything.
# Usage: verify.sh            API checks (about 10 seconds)
#        verify.sh --ui       API checks, then build the web app and check its screens (about a minute)
#        verify.sh --serve    start the seeded API and keep it running for manual testing; Ctrl-C removes it
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
cd "$ROOT"
UI=0; SERVE=0
case "${1:-}" in --ui) UI=1 ;; --serve) SERVE=1 ;; "") ;; *) sed -n 3,5p "$0" >&2; exit 2 ;; esac

MYSQLD="$(command -v mariadbd || command -v mysqld || true)"
INSTALL="$(command -v mariadb-install-db || true)"
CLIENT="$(command -v mariadb || command -v mysql || true)"
if [ -z "$MYSQLD" ] || [ -z "$INSTALL" ] || [ -z "$CLIENT" ]; then
  echo "MariaDB is needed (Ubuntu: apt-get install -y mariadb-server; macOS: brew install mariadb)" >&2; exit 2
fi
[ -d node_modules ] || { echo "Run: pnpm install --frozen-lockfile" >&2; exit 2; }

TMP="$(mktemp -d)"; chmod 755 "$TMP"
port() { node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
DB_PORT="$(port)"; API_PORT="$(port)"; WEB_PORT="$(port)"; SMS_PORT="$(port)"; ML_PORT="$(port)"
PIDS=()
cleanup() {
  for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null || true; done
  wait 2>/dev/null || true
  if [ -n "${VERIFY_KEEP:-}" ]; then echo "Logs kept in $TMP"; else rm -rf "$TMP"; fi
}
trap cleanup EXIT

AS_USER=(); [ "$(id -u)" = 0 ] && AS_USER=(--user=root)
"$INSTALL" --no-defaults "${AS_USER[@]}" --datadir="$TMP/db" --auth-root-authentication-method=normal >"$TMP/install.log" 2>&1 \
  || { tail -20 "$TMP/install.log"; exit 2; }
"$MYSQLD" --no-defaults "${AS_USER[@]}" --datadir="$TMP/db" --port="$DB_PORT" --bind-address=127.0.0.1 \
  --socket="$TMP/s.sock" --pid-file="$TMP/db.pid" >"$TMP/db.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 100); do "$CLIENT" --no-defaults -uroot --socket="$TMP/s.sock" -e 'select 1' >/dev/null 2>&1 && break; sleep .2; done
"$CLIENT" --no-defaults -uroot --socket="$TMP/s.sock" \
  -e "create database verify; create user 'v'@'127.0.0.1' identified by 'v'; grant all on verify.* to 'v'@'127.0.0.1';"

# Set every variable here so a developer's .env can never point these checks at a real service.
export DATABASE_URL="mysql://v:v@127.0.0.1:$DB_PORT/verify"
export JWT_SECRET="verify-only-secret-not-for-real-use" VITE_APP_ID="verify" OWNER_OPEN_ID="" OAUTH_SERVER_URL="http://127.0.0.1:9"
export INFERMEDICA_APP_ID="" INFERMEDICA_APP_KEY="" ML_SERVICE_URL="http://127.0.0.1:$ML_PORT" VERIFY_ML_PORT="$ML_PORT"
export BUILT_IN_FORGE_API_URL="" BUILT_IN_FORGE_API_KEY=""
export INTERNAL_SERVICE_TOKEN="verify-only-service-token" ALLOWED_ORIGINS="http://127.0.0.1:$WEB_PORT" TRUST_PROXY_HOPS=1
# Sign-in codes go to a stand-in SMS gateway: checks.mjs, or the small receiver below with --serve.
export SMS_WEBHOOK_URL="http://127.0.0.1:$SMS_PORT/" SMS_WEBHOOK_TOKEN="verify-only-sms-token" VERIFY_SMS_PORT="$SMS_PORT"
export NODE_ENV=production PORT="$API_PORT" CI=1

# The web build takes most of the time and needs nothing from the API, so it runs alongside the API checks.
# Set VERIFY_WEB_DIR to an existing export to skip the build while working on the checks themselves.
WEB_DIR="${VERIFY_WEB_DIR:-$TMP/web}"; WEB_PID=""
if [ "$UI" = 1 ] && [ -z "${VERIFY_WEB_DIR:-}" ]; then
  # NativeWind writes this file mid-build, and Metro then rejects it on a fresh clone. Creating it first avoids that.
  CSS=node_modules/react-native-css-interop/.cache; mkdir -p "$CSS"; [ -f "$CSS/web.css" ] || touch "$CSS/web.css"
  # An empty base URL makes the app call its own address; screens.cjs forwards /api to the real API.
  # --clear matters: Expo's cache can otherwise keep an API address from an earlier build.
  EXPO_PUBLIC_API_BASE_URL="" node node_modules/expo/bin/cli export --clear --platform web --output-dir "$WEB_DIR" >"$TMP/web.log" 2>&1 &
  WEB_PID=$!; PIDS+=("$WEB_PID")
fi

npx drizzle-kit migrate >"$TMP/migrate.log" 2>&1 || { echo "MIGRATIONS FAILED"; tail -20 "$TMP/migrate.log"; exit 1; }
npx tsx scripts/seed-database.ts >"$TMP/seed.log" 2>&1 || { echo "SEED FAILED"; tail -20 "$TMP/seed.log"; exit 1; }
# Plain node, not npx: npx does not pass the stop signal on, which would leave the server running afterwards.
node --import tsx server/_core/index.ts >"$TMP/api.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 100); do curl -fsS --noproxy '*' "http://127.0.0.1:$API_PORT/api/health" >/dev/null 2>&1 && break; sleep .2; done

export VERIFY_API="http://127.0.0.1:$API_PORT" VERIFY_API_LOG="$TMP/api.log"
if [ "$SERVE" = 1 ]; then
  node -e 'require("http").createServer((q,r)=>{let b="";q.on("data",(d)=>b+=d).on("end",()=>{console.log("SMS",b);r.end()})}).listen(+process.env.VERIFY_SMS_PORT,"127.0.0.1")' &
  PIDS+=($!)
  echo "API: $VERIFY_API  Database: $DATABASE_URL  Log: $VERIFY_API_LOG"; wait; exit 0
fi
STATUS=0
cp "$HERE/checks.mjs" "$ROOT/.verify-checks.mjs"   # run from the repo root so imports resolve
node "$ROOT/.verify-checks.mjs" || STATUS=1
rm -f "$ROOT/.verify-checks.mjs"

if [ "$UI" = 1 ]; then
  echo; echo "Screens"
  OUT="$ROOT/.verify-shots"; mkdir -p "$OUT"
  if [ -n "$WEB_PID" ]; then wait "$WEB_PID" || { echo "WEB BUILD FAILED"; tail -30 "$TMP/web.log"; exit 1; }; fi
  WEB_DIR="$WEB_DIR" WEB_PORT="$WEB_PORT" SHOTS="$OUT" node "$HERE/screens.cjs" || STATUS=1
fi
exit $STATUS
