"""Check whether one full run covers a merge tree. Never dispatch CI."""
import argparse
import re
import subprocess

from ci_guard import lookup, verify_tip


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def reusable(repo, base, head, branch):
    # Only accept a direct, two-parent merge, including exactly the tested
    # workflow, lockfiles and build inputs. No history or path approximations.
    commit, *parents = git("rev-list", "--parents", "-1", head).split()
    if len(parents) != 2 or parents[0] != base or commit != head:
        raise ValueError("Expected one merge on the previous tip")
    source = parents[1]
    if git("rev-parse", head + "^{tree}") != git("rev-parse", source + "^{tree}"):
        raise ValueError("The combined tree needs its own checks")
    if not branch:
        # The release script names the exact source branch. Limit main push
        # reuse to the project's release refs, independently verified below.
        subject = git("show", "-s", "--format=%s", head)
        match = re.fullmatch(r"Merge (revamp|patch/[A-Za-z0-9._/-]+) into main for v[\w.-]+", subject)
        if not match:
            raise ValueError("Unknown release source")
        branch = match[1]
    verdict, run = lookup(repo, source, branch, "candidate", current_only=True)
    if verdict != "review-full":
        raise ValueError(f"Incomplete evidence for {source}: {verdict}")
    verify_tip(repo, source, branch)
    return run


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repo")
    parser.add_argument("base")
    parser.add_argument("head")
    parser.add_argument("--branch", help="Approved source for a local merge check")
    args = parser.parse_args()
    print(reusable(args.repo, args.base, args.head, args.branch))
