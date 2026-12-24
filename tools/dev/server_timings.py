"""Rebuild Bun's timing weights from complete GitHub Actions run logs."""
from datetime import datetime
import json
from pathlib import Path
import re
from statistics import median
import subprocess
import sys


def sample(path, expected):
    active = {}
    times = {}
    with path.open() as log:
        for line in log:
            fields = line.rstrip().split("\t", 2)
            if len(fields) != 3 or not fields[0].startswith("server shard ") or not fields[1].startswith("Tests ("):
                continue
            shard, _, line = fields
            stamp, _, message = line.partition(" ")
            match = re.fullmatch(r"##\[group\](.+):", message)
            if match and match[1] in expected:
                if shard in active or match[1] in times or any(name == match[1] for name, _ in active.values()):
                    raise ValueError(f"Repeated or unfinished test group in {path}")
                active[shard] = (match[1], datetime.fromisoformat(stamp))
            elif message == "##[endgroup]" and shard in active:
                name, start = active.pop(shard)
                times[name] = max(1, round((datetime.fromisoformat(stamp) - start).total_seconds() * 1000))
    if set(times) != expected:
        raise ValueError(f"{path} missing {len(expected - times.keys())} test files")
    return times


if __name__ == "__main__":
    paths = [Path(path) for path in sys.argv[1:]]
    if len(paths) < 3:
        sys.exit("Supply at least three full logs from gh run view ID --log")
    files = subprocess.check_output(["git", "ls-files", "-z", "server"], text=True).split("\0")
    expected = {p[7:] for p in files if re.search(r"/[^/]*[._](test|spec)\.[^/]*$", p)}
    runs = [sample(path, expected) for path in paths]
    times = {k: round(median(r[k] for r in runs)) for k in sorted(expected)}
    print(json.dumps({"version": 1, "files": times}, indent=2))
