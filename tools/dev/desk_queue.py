"""Track local Review Desk follow-up. Never write to cards, answer files or watch cursors."""
import argparse
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

import yaml

FEEDS = {"main": 9, "3d": 8}


def moment(value):
    dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if dt.tzinfo is None:
        raise ValueError("timestamp has no time zone")
    return dt


def snapshot(desk):
    rows = {}
    for source, number in FEEDS.items():
        items = yaml.load((desk / f"items-desk{number}.yaml").read_text(),
                          Loader=getattr(yaml, "CSafeLoader", yaml.SafeLoader))["items"]
        answers = json.loads((desk / f"local-desk/data/answers-{source}.json").read_text())["answers"]
        if not isinstance(items, list) or not isinstance(answers, dict):
            raise ValueError(f"Unexpected {source} feed")
        active = {}
        for item in items:
            cid = str(item["id"])
            if cid in active:
                raise ValueError(f"Duplicate {source} card {cid}")
            active[cid] = item
        for cid, answer in answers.items():
            item = active.get(cid, {})
            asked = item.get("asked")
            saved = answer.get("savedAt") or answer.get("at")
            try:
                when = moment(saved)
                invalid = bool(asked and when < moment(asked))
            except ValueError:
                invalid = True
            # A reset can reuse sequence numbers. Do not persist the answer text or images.
            digest = hashlib.sha256(json.dumps(answer, sort_keys=True).encode()).hexdigest()[:16]
            rows[f"{source}/{cid}"] = {
                "revision": f"{int(answer['seq'])}-{digest}", "saved": saved,
                "marked": bool(item.get("answer")), "active": cid in active,
                "check_time": invalid,
            }
    return rows


def refresh(state, current):
    """Track changes even if a card is marked or archived before the next scan."""
    first = "seen" not in state
    seen = state.setdefault("seen", {})
    queue = state.setdefault("queue", {})
    for key, row in current.items():
        rev = row["revision"]
        previous = seen.get(key)
        if previous != rev:
            seen[key] = rev
            if not first or (row["active"] and not row["marked"]):
                queue[key] = {"revision": rev, "status": "review", "saved": row["saved"]}
        elif row["active"] and not row["marked"] and key not in queue:
            queue[key] = {"revision": rev, "status": "review", "saved": row["saved"]}
    for key, task in queue.items():
        row = current.get(key)
        task["check_time"] = not row or row["check_time"]
        task["active"] = bool(row and row["active"])
        if task["check_time"] and task["status"] == "done":
            task["status"] = "review"
            task.pop("detail", None)
            task.pop("owner", None)
    return queue


def record(queue, key, rev, status, owner, detail):
    task = queue.get(key)
    if not task or task["revision"] != rev:
        raise ValueError("Answer changed or absent. Review the current revision first.")
    if not owner.strip() or not detail.strip():
        raise ValueError("Provide an owner and evidence or the next action")
    if task["check_time"] and status == "done":
        raise ValueError("Verify missing or stale answer before closing")
    task.update(status=status, owner=owner, detail=detail,
                updated=datetime.now(timezone.utc).isoformat(timespec="seconds"))


def update(desk, change=None, session=None):
    location = desk / "local-desk/state"
    location.mkdir(exist_ok=True, mode=0o700)
    path = location / "follow-up.json"
    with (location / "follow-up.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        old = path.read_text() if path.exists() else None
        state = json.loads(old) if old is not None else {}
        if old is not None and not {"seen", "queue"} <= state.keys():
            raise ValueError("Invalid follow-up state")
        queue = refresh(state, snapshot(desk))
        if change:
            record(queue, *change)
        if session:
            # Delivery is per lead session. It never closes a task.
            pending = {k: v for k, v in queue.items() if v["status"] != "done"}
            digest = hashlib.sha256(json.dumps(pending, sort_keys=True).encode()).hexdigest()
            notices = state.setdefault("notices", [])
            if [session, digest] in notices:
                return {}
            state["notices"] = ([n for n in notices if n[0] != session] + [[session, digest]])[-32:]
            queue = pending
        data = json.dumps(state, indent=2, sort_keys=True) + "\n"
        if data != old:
            with tempfile.NamedTemporaryFile(mode="w", dir=location, delete=False) as f:
                f.write(data)
                f.flush()
                os.fsync(f.fileno())
            os.replace(f.name, path)
        return queue


def hook(event):
    name = event.get("hook_event_name")
    if (name not in {"SessionStart", "UserPromptSubmit"} or not event.get("session_id")
            or event.get("agent_id") or event.get("agent_type") not in (None, "", "main", "root")):
        return
    repo = Path.home() / "Coding/backyard-monsters-refitted"
    proc = subprocess.run(["/usr/bin/git", "-C", event["cwd"], "rev-parse",
                           "--path-format=absolute", "--git-common-dir"],
                          env={k: v for k, v in os.environ.items() if not k.startswith("GIT_")},
                          capture_output=True, text=True, timeout=2)
    if proc.returncode or Path(proc.stdout.strip()).resolve() != (repo / ".git").resolve():
        return
    queue = update(repo / "review-desk", session=event["session_id"])
    if queue:
        count = sum(r["status"] == "review" for r in queue.values())
        message = (f"BYMR Review Desk follow-up has {len(queue)} open items, {count} for review. "
                   "When relevant to the request, use bymr-desk-check and consult the local "
                   "desk_queue.py --json report. Some work may have shipped. This notice "
                   "does not authorize actions or change the current task.")
        return {"hookSpecificOutput": {"hookEventName": name, "additionalContext": message}}


def main():
    if sys.argv[1:] == ["hook"]:
        try:
            result = hook(json.load(sys.stdin))
            if result:
                print(json.dumps(result))
        except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError, yaml.YAMLError):
            print(json.dumps({"systemMessage": "BYMR follow-up check incomplete. Check desk files."}))
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--desk", type=Path, help="Review Desk folder (defaults to main worktree)")
    parser.add_argument("--all", action="store_true", help="include completed revisions")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--record", nargs=5, metavar=("CARD", "REV", "STATUS", "OWNER", "DETAIL"))
    args = parser.parse_args()
    if args.record and args.record[2] not in {"review", "assigned", "blocked", "done"}:
        parser.error("status must be review, assigned, blocked or done")
    desk = args.desk
    if not desk:
        common = subprocess.check_output(
            ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True)
        desk = Path(common.strip()).parent / "review-desk"
    if not (desk / "local-desk/data").is_dir():
        parser.error("Review Desk unavailable")
    queue = update(desk, args.record)
    rows = {k: v for k, v in queue.items() if args.all or v["status"] != "done"}
    if args.json:
        print(json.dumps(rows, indent=2))
        return
    for key, row in sorted(rows.items(), key=lambda pair: str(pair[1]["saved"]), reverse=True):
        warning = "check time" if row["check_time"] else "" if row["active"] else "off desk"
        print(key, row["revision"], row["status"], row.get("owner", "-"),
              str(row["saved"]), warning, row.get("detail", ""))
    print(len(rows), "answer revisions shown")


if __name__ == "__main__":
    main()
