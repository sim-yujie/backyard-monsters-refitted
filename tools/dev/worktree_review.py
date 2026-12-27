"""Read-only first pass over registered helper worktrees. Never authorizes removal."""
import csv
from pathlib import Path
import subprocess
import sys

KEEP = {"merge-beta5-approved", "release-hotfix", "champ-sheets-l3", "tower-fx",
        "inferno-plan", "outline-compare", "korath-mouth", "krallen-mouth"}


def git(*args):
    return subprocess.check_output(["git", "--no-optional-locks", *args], timeout=60).decode(
        errors="surrogateescape")


def inventory(root, base):
    history = set(git("rev-list", base).splitlines())
    for record in git("worktree", "list", "--porcelain", "-z").split("\0\0"):
        fields = dict(s.partition(" ")[::2] for s in record.split("\0") if s)
        if "worktree" not in fields:
            continue
        path = Path(fields["worktree"])
        if path.parent != root / "worktrees":
            continue
        head = fields.get("HEAD", "")
        branch = fields.get("branch", "").removeprefix("refs/heads/")
        counts = ["", "", ""]
        if (path.name in KEEP or branch in {"fix/korath-mouth", "fix/krallen-mouth"}
                or "locked" in fields or "prunable" in fields or not path.is_dir()
                or path.resolve() != path):
            reason = "protected or unavailable"
        elif head not in history:
            reason = "outside base history"
        else:
            try:
                # Git expands only the worktree being checked. Do not read file contents
                # from untracked directories or follow ignored package links.
                status = git("-C", str(path), "status", "--porcelain=v1", "-z",
                             "--no-renames", "--ignored=matching", "--untracked-files=normal")
                entries = [x for x in status.split("\0") if x]
                untracked = sum(x.startswith("?? ") for x in entries)
                ignored = sum(x.startswith("!! ") for x in entries)
                tracked = len(entries) - untracked - ignored
                counts = [tracked, untracked, ignored]
                reason = ("tracked changes" if tracked else "untracked content" if untracked
                          else "ignored content" if ignored else "review ownership and references")
                if git("-C", str(path), "rev-parse", "HEAD").strip() != head:
                    reason = "changed during scan"
            except (OSError, subprocess.SubprocessError):
                reason = "scan incomplete"
        yield (path.name, branch, head, base, reason, *counts)


if __name__ == "__main__":
    root = Path(git("rev-parse", "--path-format=absolute", "--git-common-dir").strip()).parent
    base = git("rev-parse", "--verify", "refs/remotes/origin/revamp").strip()
    out = csv.writer(sys.stdout)
    out.writerow(["helper", "branch", "head", "local_revamp", "hold_reason",
                  "tracked_changes", "untracked_entries", "ignored_entries"])
    out.writerows(inventory(root, base))
