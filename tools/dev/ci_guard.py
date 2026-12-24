"""Find existing CI evidence for an exact branch tip. Read-only unless --request-full is set."""
import argparse
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import quote, urlencode

PREVIOUS_EXPECTED = {
    "changes", "web", "server", "server shard 1", "server shard 2", "layout",
    "layout shard 1 (desktop-large,phone-upright,phone-upright-bars)",
    "layout shard 2 (desktop,ipad-side-short,phone-side)",
    "layout shard 3 (ipad-upright,ipad-side-bars)",
    "layout shard 4 (ipad-small-upright,ipad-pro-side)",
    "layout shard 5 (ipad-split,odd-980)", "tutorial",
    "tutorial 1 (phone-upright,phone-side)", "tutorial 2 (desktop,phone-upright-classic)",
}
# A patch based on main may still run one of the two pre-split workflows.
# Only those exact workflow blobs qualify for the older coverage checks.
PREVIOUS_WORKFLOWS = {
    "cc8d5e93088e74192faf2ed2b1f3f31f244e736b",
    "82b6f8d110e1a16d6e739c790d674a05e97978e9",
}
PAIRS = (
    "desktop-large,phone-upright-bars", "desktop,phone-side",
    "ipad-pro-side,phone-upright", "ipad-upright,ipad-side-short",
    "ipad-side-bars,odd-980", "ipad-small-upright,ipad-split",
)
SPLIT_EXPECTED = {
    "changes", "web", "web shard 1", "web shard 2", "server", "server shard 1", "server shard 2",
    "layout", "tutorial", "tutorial 1 (phone-upright,phone-side)", "tutorial 2 (desktop,phone-upright-classic)",
    *(f"layout shard {part} ({pair})" for part in ("windows", "yard") for pair in PAIRS),
}
SPLIT_WORKFLOW = "07905bd93620a80de7363a959621c3e40b429d23"
EXPECTED = SPLIT_EXPECTED | {"server shard 3", "production"}
ACTIVE = {"requested", "queued", "pending", "waiting", "in_progress"}


def decide(runs, sha, branch, mode, expected=EXPECTED):
    if mode not in {"pr", "candidate"}:
        raise ValueError("Choose pr or candidate")
    events = {"pull_request"} if mode == "pr" else {"push", "schedule", "workflow_dispatch"}
    eligible = sorted((r for r in runs if r["head_sha"] == sha and r["head_branch"] == branch
                       and r["event"] in events), key=lambda r: r["id"], reverse=True)
    if not eligible:
        return ("await-pr" if mode == "pr" else "no-run"), None
    latest = eligible[0]
    for run in eligible[:1] if mode == "pr" else eligible:
        if run["status"] in ACTIVE:
            return "watch", run["id"]
        if run["status"] != "completed":
            return "inspect", run["id"]
    if mode == "pr" or latest["conclusion"] != "success":
        return "inspect", latest["id"]
    jobs = latest.get("jobs", [])
    # The independent compatibility job exists only on newer workflows.
    # Full server shards supersede it, so its only acceptable result here is skipped.
    cross = [j for j in jobs if j["name"] == "server-from-web"]
    if len(cross) == 1 and cross[0]["conclusion"] == "skipped":
        jobs = [j for j in jobs if j["name"] != "server-from-web"]
    complete = (len(jobs) == len(expected) and {j["name"] for j in jobs} == expected
                and all(j["conclusion"] == "success" for j in jobs))
    return ("review-full" if complete else "coverage-gap"), latest["id"]


def api(endpoint):
    return json.loads(subprocess.check_output(["gh", "api", "--method", "GET", endpoint], text=True))


def lookup(repo, sha, branch, mode, *, current_only=False):
    query = urlencode({"head_sha": sha, "per_page": 100})
    data = api(f"repos/{repo}/actions/workflows/ci.yml/runs?{query}")
    if data["total_count"] != len(data["workflow_runs"]):
        raise ValueError("Incomplete run list. Inspect Actions manually.")
    runs = [r for r in data["workflow_runs"] if r["path"] == ".github/workflows/ci.yml"
            and (r.get("head_repository") or {}).get("full_name") == repo]
    verdict, run_id = decide(runs, sha, branch, mode)
    if verdict == "coverage-gap":
        run = next(r for r in runs if r["id"] == run_id)
        jobs = api(f"repos/{repo}/actions/runs/{run_id}/jobs?filter=latest&per_page=100")
        if jobs["total_count"] != len(jobs["jobs"]):
            raise ValueError("Incomplete job list")
        if any(j["head_sha"] != sha or j["run_id"] != run_id for j in jobs["jobs"]):
            raise ValueError("Job evidence does not match the candidate run")
        run["jobs"] = jobs["jobs"]
        expected = EXPECTED
        names = {j["name"] for j in run["jobs"]} - {"server-from-web"}
        if current_only:
            builds = [j for j in run["jobs"] if j["name"] == "production"]
            steps = {s["name"] for j in builds for s in j["steps"] if s["conclusion"] == "success"}
            if not {"Production game build", "Production website build"} <= steps:
                return "coverage-gap", run_id
        elif names in (PREVIOUS_EXPECTED, SPLIT_EXPECTED):
            blob = subprocess.check_output(
                ["git", "rev-parse", "--verify", f"{sha}:.github/workflows/ci.yml"], text=True).strip()
            if blob == SPLIT_WORKFLOW:
                expected = SPLIT_EXPECTED
            elif blob in PREVIOUS_WORKFLOWS:
                expected = PREVIOUS_EXPECTED
        verdict, run_id = decide(runs, sha, branch, mode, expected)
    return verdict, run_id


def verify_tip(repo, sha, branch):
    ref = api(f"repos/{repo}/git/ref/heads/{quote(branch, safe='')}")
    if ref["ref"] != "refs/heads/" + branch or ref["object"]["sha"] != sha:
        raise ValueError("Remote tip differs from the candidate")


def request_full(repo, sha, branch, common):
    """Reserve one dispatch per SHA across linked checkouts, including API visibility lag."""
    verdict, run = lookup(repo, sha, branch, "candidate")
    if verdict not in {"no-run", "coverage-gap"}:
        return verdict, run
    folder = common / "bymr-ci"
    folder.mkdir(mode=0o700, exist_ok=True)
    claim = folder / sha
    try:
        with claim.open("x") as f:
            f.write(f"{repo} {branch} {sha}\n")
    except FileExistsError:
        return "already-requested", None
    # Check the ref last. A second lookup can take several network round trips,
    # and a query failure here cannot have dispatched anything.
    ready = False
    try:
        verdict, run = lookup(repo, sha, branch, "candidate")
        if verdict not in {"no-run", "coverage-gap"}:
            return verdict, run
        verify_tip(repo, sha, branch)
        ready = True
    finally:
        if not ready:
            claim.unlink()
    # Keep the claim after any ambiguous dispatch response. A network failure
    # can happen after GitHub accepted the request. Inspect Actions before retrying.
    subprocess.run(["gh", "workflow", "run", "ci.yml", "--repo", repo,
                    "--ref", branch, "-f", "full=true"], check=True)
    return "requested", None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["pr", "candidate"])
    parser.add_argument("--branch", help="Local branch name, default current branch")
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--request-full", action="store_true",
                        help="explicitly request missing candidate coverage once on GitHub")
    options.add_argument("--require-full", metavar="SHA",
                         help="check a remote candidate at this exact SHA, failing unless fully green")
    args = parser.parse_args()
    if (args.request_full or args.require_full is not None) and args.mode != "candidate":
        parser.error("Only candidate mode can request or require a full run")
    if args.require_full is not None and not re.fullmatch("[0-9a-f]{40}", args.require_full):
        parser.error("Supply the full candidate commit SHA")
    branch = args.branch or subprocess.check_output(["git", "branch", "--show-current"], text=True).strip()
    if not branch:
        parser.error("Detached HEAD needs --branch")
    subprocess.run(["git", "check-ref-format", f"refs/heads/{branch}"], check=True)
    sha = args.require_full or subprocess.check_output(
        ["git", "rev-parse", "--verify", f"refs/heads/{branch}"], text=True).strip()
    repo = subprocess.check_output(["gh", "repo", "view", "--json", "nameWithOwner",
                                    "--jq", ".nameWithOwner"], text=True).strip()
    if args.request_full:
        common = Path(subprocess.check_output(
            ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True).strip())
        verdict, run = request_full(repo, sha, branch, common)
    else:
        verdict, run = lookup(repo, sha, branch, args.mode)
    print(branch, sha, verdict)
    if run:
        print(f"https://github.com/{repo}/actions/runs/{run}")
    if args.require_full:
        if verdict != "review-full":
            parser.exit(1, "A complete successful candidate run is required.\n")
        verify_tip(repo, sha, branch)
    print("CI evidence only. Verify the merged tree and obtain release approval separately.")


if __name__ == "__main__":
    main()
