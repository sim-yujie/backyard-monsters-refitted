# The filming rig's settings, every one overridable from the environment. Sourced by the other scripts.
# A batch helper sets its own ports, database and Redis slot, never the owner's (3001, 3021, 5173, db bym).
LABFX_HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LABFX_WT="$(cd "$LABFX_HERE/../.." && pwd)"
LABFX_MAIN="$(dirname "$(cd "$LABFX_WT" && cd "$(git rev-parse --git-common-dir)" && pwd)")"
export LABFX_WT LABFX_MAIN
export LABFX_PORT="${LABFX_PORT:-3631}"              # game server
export LABFX_CHAT_PORT="${LABFX_CHAT_PORT:-3632}"    # chat socket
export LABFX_VITE_PORT="${LABFX_VITE_PORT:-5631}"    # game page
export LABFX_DB="${LABFX_DB:-labfx_pilot_db}"        # this helper's own database copy
export LABFX_SOURCE_DB="${LABFX_SOURCE_DB:-inferno_mon}"  # copied from (has yardtester); never bym
export LABFX_REDIS_SLOT="${LABFX_REDIS_SLOT:-15}"
export LABFX_REDIS_URL="redis://localhost:6379/$LABFX_REDIS_SLOT"
export LABFX_LOGS="${LABFX_LOGS:-$LABFX_MAIN/archive/logs}"
export LABFX_SHOTS="${LABFX_SHOTS:-$LABFX_WT/shots/labfx}"
export LABFX_ATTACKER="${LABFX_ATTACKER:-2503}"      # yardtester's basesaveid: flings the army
export LABFX_TARGET="${LABFX_TARGET:-2526}"          # agenttester's: a copy of yardtester's yard, the target
export PATH="$HOME/.bun/bin:$PATH"
export NODE_OPTIONS=--no-webstorage
case "$LABFX_DB" in bym|bym_*) echo "refusing: LABFX_DB=$LABFX_DB is the owner's database" >&2; exit 1 ;; esac
# The headless browser playwright drives (the newest installed headless shell when not set).
export LABFX_CHROME="${LABFX_CHROME:-$(ls -d "$HOME"/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell 2> /dev/null | sort -V | tail -1)}"
