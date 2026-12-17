#!/usr/bin/env bash
# Takes one backup of the game database, then deletes the backups the keep
# rule below no longer needs (docs/deploy.md, "Backups").
#
#   backup.sh                         one backup, then prune
#   backup.sh --prune-only            only prune
#   backup.sh --prune-only --dry-run  only print what pruning would delete
#
# The backup service in docker-compose.prod.yml runs this once when it starts
# and then every day at BACKUP_HOUR (UTC); each release runs it once more
# before the update (the pre-release backup). Each backup is one file,
# bym-YYYYMMDD-HHMMSS.dump (UTC) in pg_dump's compressed "custom" format,
# which restore.sh reads back.
#
# Keep rule (owner, 17 Dec 2026, desk card server-tidy1). Ages are counted in
# UTC days from the NEWEST backup, not from the clock, so if backups ever stop
# being made, nothing more is deleted. A backup is kept when ANY of these holds:
#   1. it is the newest backup;
#   2. it is from the last KEEP_ALL_DAYS days (default 3: the newest backup's
#      day and the two before), so every pre-release backup stays 3 days;
#   3. it is the last backup of its day, and that day is one of the last
#      KEEP_DAILY_DAYS days (default 7): one a day for a week;
#   4. it is the last backup of its week (Monday to Sunday, UTC; normally
#      Sunday's nightly backup), and that week is the newest backup's week or
#      one of the KEEP_WEEKLY_WEEKS weeks before it (default 8): one a week
#      for 8 weeks, reaching back about 2 months (at most 62 days).
# Everything else named bym-YYYYMMDD-HHMMSS.dump goes, and so does any
# .partial a crash left behind more than a day ago. Other files are never touched.
#
# Settings, all from the environment:
#   PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE - the database (libpq's own names)
#   BACKUP_DIR        - where the files go (default /backups)
#   KEEP_ALL_DAYS     - default 3
#   KEEP_DAILY_DAYS   - default 7
#   KEEP_WEEKLY_WEEKS - default 8
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/backups}"
KEEP_ALL_DAYS="${KEEP_ALL_DAYS:-3}"
KEEP_DAILY_DAYS="${KEEP_DAILY_DAYS:-7}"
KEEP_WEEKLY_WEEKS="${KEEP_WEEKLY_WEEKS:-8}"

prune_only=0
dry_run=0
for arg in "$@"; do
  case "$arg" in
    --prune-only) prune_only=1 ;;
    --dry-run) dry_run=1 ;;
    *) echo "backup.sh: unknown argument $arg (use --prune-only, --dry-run)" >&2; exit 2 ;;
  esac
done
[ "$dry_run" = 1 ] && [ "$prune_only" = 0 ] && { echo "backup.sh: --dry-run needs --prune-only" >&2; exit 2; }

for n in "$KEEP_ALL_DAYS" "$KEEP_DAILY_DAYS" "$KEEP_WEEKLY_WEEKS"; do
  [[ $n =~ ^[1-9][0-9]*$ ]] || { echo "backup.sh: keep settings must be whole numbers of 1 or more" >&2; exit 2; }
done

mkdir -p "$BACKUP_DIR"

backup() {
  local stamp target partial
  stamp="$(date -u +%Y%m%d-%H%M%S)"
  target="$BACKUP_DIR/bym-$stamp.dump"
  partial="$target.partial"

  # Written under a .partial name first, so a backup cut short (disk full, the
  # database going away) is never mistaken for a good one.
  if ! pg_dump --format=custom --compress=6 --file="$partial"; then
    rm -f "$partial"
    echo "$(date -u +%FT%TZ) backup FAILED" >&2
    exit 1
  fi
  mv "$partial" "$target"

  echo "$(date -u +%FT%TZ) backup written: $target ($(du -h "$target" | cut -f1))"
}

# Days since 1970-01-01 (UTC) of a YYYYMMDD date.
epoch_day() { echo $(( $(date -u -d "$1" +%s) / 86400 )); }

prune() {
  local -a names=()
  local name
  # Only exact backup names; sorted by name is sorted by time.
  while IFS= read -r name; do
    [[ $name =~ ^bym-[0-9]{8}-[0-9]{6}\.dump$ ]] && names+=("$name")
  done < <(ls -1 "$BACKUP_DIR" | LC_ALL=C sort)

  local count=${#names[@]}
  local -a gone=()
  if [ "$count" -gt 0 ]; then
    local -a days=() weeks=()
    local i
    for ((i = 0; i < count; i++)); do
      days[i]=$(epoch_day "${names[i]:4:8}")
      # Monday-to-Sunday weeks: 1970-01-01 was a Thursday.
      weeks[i]=$(( (days[i] + 3) / 7 ))
    done
    local newest_day=${days[count - 1]} newest_week=${weeks[count - 1]}

    for ((i = 0; i < count; i++)); do
      local age=$(( newest_day - days[i] )) weeks_back=$(( newest_week - weeks[i] ))
      local last_of_day=0 last_of_week=0
      if [ "$i" -eq $((count - 1)) ] || [ "${days[i + 1]}" != "${days[i]}" ]; then last_of_day=1; fi
      if [ "$i" -eq $((count - 1)) ] || [ "${weeks[i + 1]}" != "${weeks[i]}" ]; then last_of_week=1; fi

      if [ "$i" -eq $((count - 1)) ] ||
        [ "$age" -lt "$KEEP_ALL_DAYS" ] ||
        { [ "$last_of_day" = 1 ] && [ "$age" -lt "$KEEP_DAILY_DAYS" ]; } ||
        { [ "$last_of_week" = 1 ] && [ "$weeks_back" -le "$KEEP_WEEKLY_WEEKS" ]; }; then
        continue
      fi
      gone+=("${names[i]}")
    done
  fi
  local kept=$(( count - ${#gone[@]} ))

  # A backup a crash cut short more than a day ago (never one being written now).
  while IFS= read -r name; do
    gone+=("$name")
  done < <(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'bym-*.dump.partial' -mmin +1440 -printf '%f\n' | LC_ALL=C sort)

  for name in ${gone[@]+"${gone[@]}"}; do
    if [ "$dry_run" = 1 ]; then
      echo "would delete $name"
    else
      rm -f -- "${BACKUP_DIR:?}/$name"
      echo "deleted $name"
    fi
  done
  echo "$(date -u +%FT%TZ) backups: ${#gone[@]} $([ "$dry_run" = 1 ] && echo "would go" || echo deleted), $kept kept"
}

[ "$prune_only" = 1 ] || backup
prune
