#!/usr/bin/env bash
# The window sheet's newest pictures (.github/workflows/win-sheet.yml), for
# the lead to look through (it runs on demand since 18 Dec 2026, e.g. in
# release prep: gh workflow run win-sheet.yml --ref revamp).
#
#   tools/win-sheet-fetch.sh                 newest finished run on revamp
#   tools/win-sheet-fetch.sh --branch NAME   newest finished run on another branch
#   tools/win-sheet-fetch.sh --run ID        that run
#
# Downloads its `win-sheet` artifact into
# <main checkout>/archive/win-sheets/<date>-<sha>/ (WIN_SHEET_DIR overrides the
# parent folder), skips the download when that folder is already there, and
# prints the contact sheets' paths, then the windows that did not open.
set -euo pipefail

branch=revamp
run=""
while [ $# -gt 0 ]; do
  case "$1" in
    --branch) branch="$2"; shift 2 ;;
    --run) run="$2"; shift 2 ;;
    -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# The main checkout, also when this runs from a worktree.
common="$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)"
main="$(dirname "$common")"
parent="${WIN_SHEET_DIR:-$main/archive/win-sheets}"
repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner 2>/dev/null || echo sim-yujie/backyard-monsters-refitted)"

# A finished run that made pictures: success, or failure after some pictures (cancelled ones have none merged).
if [ -z "$run" ]; then
  run="$(gh run list -R "$repo" --workflow win-sheet.yml --branch "$branch" --status completed --limit 20 \
    --json databaseId,conclusion \
    --jq '[.[] | select(.conclusion == "success" or .conclusion == "failure")][0].databaseId // empty')"
  if [ -z "$run" ]; then
    echo "No finished window-sheet run on $branch." >&2
    exit 1
  fi
fi

info="$(gh run view "$run" -R "$repo" --json headSha,createdAt,conclusion,url,headBranch \
  --jq '[.headSha[0:9], .createdAt[0:10], .conclusion, .url, .headBranch] | @tsv')"
IFS=$'\t' read -r sha date conclusion url head <<<"$info"
dest="$parent/$date-$sha"
echo "run $run on $head ($conclusion), commit $sha, $date"
echo "$url"

if [ -d "$dest/sheets" ]; then
  echo "already downloaded: $dest"
else
  mkdir -p "$dest"
  if ! gh run download "$run" -R "$repo" -n win-sheet -D "$dest"; then
    rmdir "$dest" 2>/dev/null || true
    echo "Run $run has no win-sheet artifact (still running, cancelled, or expired after 14 days)." >&2
    exit 1
  fi
fi

echo
echo "Contact sheets:"
ls -1 "$dest"/sheets/*.jpg 2>/dev/null || echo "(none)"
echo
for list in "$dest"/sheets/*.txt; do
  [ -e "$list" ] || continue
  head -n 3 "$list"
  sed -n '/^Not opened:/,$p' "$list"
done
