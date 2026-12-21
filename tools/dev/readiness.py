"""Read-only release evidence. A report never approves a release."""
import argparse
import json
import re
from urllib.parse import urlencode

from ci_guard import api, lookup, verify_tip
from reuse_ci import git


def sheet(repo, sha, branch):
    url = f"repos/{repo}/actions"
    runs = api(f"{url}/workflows/win-sheet.yml/runs?" + urlencode(dict(head_sha=sha, per_page=100)))
    if runs["total_count"] != len(runs["workflow_runs"]):
        raise ValueError("Incomplete sheet history")
    eligible = [r for r in runs["workflow_runs"] if r["head_sha"] == sha and r["head_branch"] == branch
                and r["event"] == "workflow_dispatch" and r["path"] == ".github/workflows/win-sheet.yml"
                and (r.get("head_repository") or {}).get("full_name") == repo]
    if not eligible or any(r["status"] != "completed" for r in eligible):
        return None
    latest = max(eligible, key=lambda r: r["id"])
    if latest["conclusion"] != "success":
        return None
    artifacts = api(f'{url}/runs/{latest["id"]}/artifacts?per_page=100')
    matching = [a for a in artifacts["artifacts"] if a["name"] == "win-sheet" and not a["expired"]
                and a["size_in_bytes"] > 0]
    if artifacts["total_count"] == len(artifacts["artifacts"]) and len(matching) == 1:
        return latest["id"]
    return None


def report(repo, branch, tag):
    sha = git("rev-parse", "--verify", f"refs/heads/{branch}")
    main = git("rev-parse", "--verify", "refs/remotes/origin/main")
    verify_tip(repo, main, "main")
    ci, run = lookup(repo, sha, branch, "candidate", current_only=True)
    pictures = sheet(repo, sha, branch)
    notes = f"docs/releases/{tag}.md"
    ready = (ci == "review-full" and pictures is not None and
             git("ls-tree", "--name-only", sha, "--", notes) == notes and
             f'GAME_VERSION = "{tag[1:]}"' in git("show", sha + ":web/src/data/gameVersion.ts"))
    verify_tip(repo, sha, branch)
    return dict(status="pending human review" if ready else "blocked", branch=branch, commit=sha,
                tree=git("rev-parse", sha+"^{tree}"), main=main, ci=ci, run=run, win_sheet=pictures,
                notes=git("ls-tree", "--name-only", sha, "--", notes) or None,
                migrations=git("diff", "--name-status", main, sha, "--", "server/src/database/migrations").splitlines(),
                configuration=git("diff", "--name-status", main, sha, "--", "server/production.env.example",
                                  "server/deploy", "server/docker-compose.prod.yml", "web/vercel.json").splitlines(),
                pending=["Review all pictures and release notes", "Verify merged tree, migrations and environment",
                         "Confirm backup and rollback plan", "Obtain explicit owner release approval"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repo")
    parser.add_argument("branch")
    parser.add_argument("tag")
    args = parser.parse_args()
    if not re.fullmatch(r"v2\.0\.0-beta\.\d+(?:\.\d+)*", args.tag):
        parser.error("Supply the candidate release tag")
    result = report(args.repo, args.branch, args.tag)
    print(json.dumps(result, indent=2))
    raise SystemExit(int(result["status"] == "blocked"))
