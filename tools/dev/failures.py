"""Group GitHub Actions annotations by assertion and case, across CI runs."""
import argparse
from collections import defaultdict
import re

from ci_guard import api


def signature(message):
    # Strip terminal colours and stack locations. Preserve expected/actual values.
    lines = re.sub(r"\x1b\[[0-9;]*m", "", message).strip().splitlines()
    return "\n".join(line.rstrip() for line in lines if not line.lstrip().startswith("at ")).strip()


def groups(repo, ids):
    result = defaultdict(set)
    for run_id in set(ids):
        base = f"repos/{repo}/actions/runs/{run_id}"
        run = api(base)
        jobs = api(base + "/jobs?per_page=100")
        if jobs["total_count"] != len(jobs["jobs"]):
            raise ValueError("Incomplete job list")
        for job in jobs["jobs"]:
            if job["conclusion"] != "failure":
                continue
            url = job["check_run_url"].rsplit("/", 1)[1]
            page = 1
            found = False
            while True:
                rows = api(f"repos/{repo}/check-runs/{url}/annotations?per_page=100&page={page}")
                for row in rows:
                    if row["annotation_level"] != "failure":
                        continue
                    message = signature(row["message"])
                    if message.startswith("Process completed with exit code"):
                        continue
                    key = (row["path"], row["title"] or "", message)
                    result[key].add((run["head_branch"], run_id, job["name"]))
                    found = True
                if len(rows) < 100:
                    break
                page += 1
            if not found:
                result[(job["html_url"], "", "Inspect the job log")].add((run["head_branch"], run_id, job["name"]))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repo")
    parser.add_argument("runs", type=int, nargs="+")
    args = parser.parse_args()
    for key, hits in sorted(groups(args.repo, args.runs).items(), key=lambda item: -len(item[1])):
        print(*key, sep="\n")
        for hit in sorted(hits):
            print("  ", *hit)
