#!/usr/bin/env bash
# The OWNER runs this in their own terminal: asks for the Discord bot's key,
# the Claude key and the Discord ids, and puts them in the live server's
# production.env (docs/discord-bot-setup.md). Keys never appear on screen, in
# a log or in a command line. Enter = skip, and what is there stays.
# They count from the server's next restart (a release restarts it).
#   --test FILE   write to a local file instead of the live server
# The server's address: BYMR_SRV, or else the one in .claude/scripts/release.sh.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
if [ "${1:-}" = "--test" ]; then [ -f "${2:-}" ] || { echo "Usage: set-discord-keys.sh --test FILE"; exit 1; }
else [ -t 0 ] || { echo "Run this in your own terminal window."; exit 1; }; fi
lines=""
save() { # name, value, pattern, hint
  [ -z "$2" ] && { echo "  skipped"; return; }
  [[ "$2" =~ $3 ]] || { echo "  That does not look right: $4 Nothing was saved."; exit 1; }
  lines+="$1=$2"$'\n'; echo "  ok (${#2} characters)"
}
secret() { local v=""; read -rsp "$2 (hidden; Enter to skip): " v || true; echo; save "$1" "$(printf %s "$v" | tr -d '[:space:]')" "$3" "$4"; }
plain() { local v=""; read -rp "$2 (Enter to skip): " v || true; save "$1" "$(printf %s "$v" | tr -d '[:space:]')" "$3" "$4"; }
one='^[0-9]{15,21}$'
many='^[0-9]{15,21}(,[0-9]{15,21})*$'
secret DISCORD_BOT_TOKEN "Discord bot token" '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' "it has three parts with a dot between them."
secret ANTHROPIC_API_KEY "Claude API key" '^sk-ant-[A-Za-z0-9_-]+$' "it must start with sk-ant-."
plain DISCORD_BOT_GUILD_ID "Server ID" "$one" "it is a long number."
plain DISCORD_BOT_SUGGESTIONS_CHANNEL_ID "Suggestions channel ID" "$one" "it is a long number."
plain DISCORD_BOT_TICKET_PARENT_IDS "Ticket category or channel IDs, commas between them" "$many" "long numbers with commas between them."
plain DISCORD_BOT_TICKET_IGNORE_IDS "Channels in there that are no tickets, commas between them" "$many" "long numbers with commas between them."
plain DISCORD_BOT_TEAM_IDS "Your team's user IDs, commas between them" "$many" "long numbers with commas between them."
[ -z "$lines" ] && { echo "Nothing to save."; exit 0; }
# Reads KEY=VALUE lines from stdin, replaces those keys in the file, keeps its owner and mode.
remote='set -eu; umask 077; new=$(mktemp); out=$(mktemp); trap "rm -f $new $out" EXIT; cat > "$new"; awk -F= '"'"'NR==FNR{k[$1]=1;next} !($1 in k)'"'"' "$new" "$f" > "$out"; [ -z "$(tail -c1 "$out")" ] || echo >> "$out"; cat "$new" >> "$out"; cat "$out" > "$f"; echo "Saved:"; cut -d= -f1 "$new" | sed "s/^/  /"'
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
