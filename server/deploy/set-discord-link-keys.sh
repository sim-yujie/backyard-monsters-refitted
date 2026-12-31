#!/usr/bin/env bash
# The OWNER runs this in their own terminal: asks for the keys of "Connect
# Discord" and puts them in the live server's production.env
# (docs/discord-link-setup.md). Keys never appear on screen, in a log or in a
# command line. Enter = skip, and what is there stays. The scrambling key
# (DISCORD_LINK_HASH_KEY) is made here once and never replaced.
# They count from the server's next restart (a release restarts it).
#   --from-dev    copy the four keys this PC's game uses (server/.env) instead of asking
#   --test FILE   write to a local file instead of the live server
#   DEV_ENV=FILE  the file --from-dev reads (default: server/.env)
# The server's address: BYMR_SRV, or else the one in .claude/scripts/release.sh.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
DEV=""; if [ "${1:-}" = "--from-dev" ]; then DEV=${DEV_ENV:-$ROOT/server/.env}; shift; [ -f "$DEV" ] || { echo "No file $DEV. Nothing was saved."; exit 1; }; fi
if [ "${1:-}" = "--test" ]; then [ -f "${2:-}" ] || { echo "Usage: set-discord-link-keys.sh --test FILE"; exit 1; }
else [ -t 0 ] || { echo "Run this in your own terminal window."; exit 1; }; fi
lines=""
save() { # name, value, pattern, hint
  [ -z "$2" ] && { echo "  skipped"; return; }
  [[ "$2" =~ $3 ]] || { echo "  That does not look right: $4 Nothing was saved."; exit 1; }
  lines+="$1=$2"$'\n'; echo "  ok (${#2} characters)"
}
# The last value of a key in the PC's own file, without quotes; never printed.
dev() { sed -n "s/^$1=//p" "$DEV" | tail -n 1 | tr -d "\"'[:space:]"; }
secret() { local v=""; if [ -n "$DEV" ]; then echo "$2, from this PC:"; save "$1" "$(dev "$1")" "$3" "$4"; return; fi; read -rsp "$2 (hidden; Enter to skip): " v || true; echo; save "$1" "$(printf %s "$v" | tr -d '[:space:]')" "$3" "$4"; }
plain() { local v=""; if [ -n "$DEV" ]; then echo "$2, from this PC:"; save "$1" "$(dev "$1")" "$3" "$4"; return; fi; read -rp "$2 (Enter to skip): " v || true; save "$1" "$(printf %s "$v" | tr -d '[:space:]')" "$3" "$4"; }
one='^[0-9]{15,21}$'
plain DISCORD_LINK_CLIENT_ID "Client ID" "$one" "it is a long number."
secret DISCORD_LINK_CLIENT_SECRET "Client Secret" '^[A-Za-z0-9_-]{20,}$' "it is about 32 letters and numbers, with no dots."
secret DISCORD_LINK_BOT_TOKEN "Bot token" '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' "it has three parts with a dot between them."
plain DISCORD_LINK_GUILD_ID "Server ID" "$one" "it is a long number."
[ -z "$lines" ] && { echo "Nothing to save."; exit 0; }
lines+="DISCORD_LINK_HASH_KEY=$(openssl rand -hex 32)"$'\n'
# Reads KEY=VALUE lines from stdin, replaces those keys in the file, keeps its owner and mode. A filled scrambling key stays.
remote='set -eu; umask 077; new=$(mktemp); out=$(mktemp); trap "rm -f $new $out" EXIT; cat > "$new"; if grep -q "^DISCORD_LINK_HASH_KEY=..*" "$f"; then sed -i "/^DISCORD_LINK_HASH_KEY=/d" "$new"; fi; awk -F= '"'"'NR==FNR{k[$1]=1;next} !($1 in k)'"'"' "$new" "$f" > "$out"; [ -z "$(tail -c1 "$out")" ] || echo >> "$out"; cat "$new" >> "$out"; cat "$out" > "$f"; echo "Saved:"; cut -d= -f1 "$new" | sed "s/^/  /"; one=$(sed -n "s/^DISCORD_LINK_GUILD_ID=//p" "$f"); two=$(sed -n "s/^DISCORD_BOT_GUILD_ID=//p" "$f"); if [ -n "$two" ]; then if [ "$one" = "$two" ]; then echo "Same Discord server as the reader bot: yes"; else echo "WATCH OUT: this is another Discord server than the reader bot'"'"'s. Tell Claude."; fi; fi'
if [ "${1:-}" = "--test" ]; then
  printf %s "$lines" | f=$2 bash -c "$remote"
else
  srv=${BYMR_SRV:-}
  if [ -z "$srv" ] && [ -f "$ROOT/.claude/scripts/release.sh" ]; then
    srv=$(sed -n 's/^SRV=\${BYMR_SRV:-\(.*\)}$/\1/p' "$ROOT/.claude/scripts/release.sh")
  fi
  [ -n "$srv" ] || { echo "Server address not found. Nothing was saved. Run it as: BYMR_SRV=user@address bash $0"; exit 1; }
  printf %s "$lines" | ssh -i "${BYMR_SSH_KEY:-$HOME/.ssh/bymr_server}" -o ConnectTimeout=20 "$srv" "f=/opt/bymr/server/production.env; $remote"
fi
echo "Done. They count from the next release or server restart."
