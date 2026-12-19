#!/usr/bin/env bash
# Review Desk slip guard (18 Dec 2026): the cards the owner has answered that
# are still open on the desk (no `answer:` in the yaml yet), so no answer is
# missed. Copy it next to desk-read.sh in the main checkout's .claude/scripts.
#
#   desk-open-answered.sh main|3d [--json]
#
#   main -> review-desk/items-desk9.yaml, 3d -> review-desk/items-desk8.yaml;
#   answers from review-desk/local-desk/data/answers-<source>.json (what
#   desk-read.sh reads). One line per card, newest answer first, then a count.
#   A card asked again after the answer (its `asked:` is later) is marked
#   "asked again after this answer": the answer may be for the old question.
#   Exit 0 always; DESK_DIR points at another desk folder (tests).
set -euo pipefail
src=${1:?usage: desk-open-answered.sh main|3d [--json]}
case "$src" in
  main) yaml=items-desk9.yaml ;;
  3d) yaml=items-desk8.yaml ;;
  *) echo "usage: desk-open-answered.sh main|3d [--json]" >&2; exit 2 ;;
esac
DESK=${DESK_DIR:-/home/yujiesim/Coding/backyard-monsters-refitted/review-desk}
exec python3 - "$src" "$DESK/$yaml" "$DESK/local-desk/data/answers-$src.json" "${2:-}" <<'PY'
import json, sys
import yaml

src, yaml_path, answers_path, flag = sys.argv[1:5]
with open(yaml_path, encoding="utf-8") as f:
    items = (yaml.safe_load(f) or {}).get("items") or []
try:
    with open(answers_path, encoding="utf-8") as f:
        answers = json.load(f).get("answers", {})
except FileNotFoundError:
    answers = {}

flat = lambda s: " / ".join(x.strip() for x in str(s or "").splitlines() if x.strip())
slips = []
for item in items:
    cid = item.get("id")
    if not cid or item.get("answer") or cid not in answers:
        continue
    a = answers[cid]
    saved = str(a.get("savedAt") or a.get("at") or "")
    asked = str(item.get("asked") or "")
    slips.append((a.get("seq", 0), cid, item, a, saved, bool(asked and saved and asked > saved)))
slips.sort(key=lambda s: s[0], reverse=True)

if flag == "--json":
    print(json.dumps({cid: {"title": item.get("title"), "answer": a, "askedAgain": again}
                      for _, cid, item, a, _, again in slips}, ensure_ascii=False, indent=1))
    sys.exit(0)
for _, cid, item, a, saved, again in slips:
    parts = [f"{saved[:19].replace('T', ' ')}Z [{src}] {cid}: {a.get('choice') or '-'}"]
    if a.get("rows"):
        parts.append("rows " + " ".join(
            f"{k}={v.get('choice') or '-'}" + (f" ({flat(v.get('note'))})" if v.get("note") else "")
            for k, v in a["rows"].items()))
    if a.get("note"):
        parts.append(f"note: {flat(a['note'])}")
    if a.get("imageFiles"):
        parts.append("pictures: " + " ".join(a["imageFiles"]))
    if again:
        parts.append(f"asked again after this answer ({item.get('asked')})")
    print(" | ".join(parts))
print(f"{len(slips)} open card(s) on the {src} desk with an owner answer not yet acted on"
      + (" (add `answer:` to each once done)" if slips else ""))
PY
