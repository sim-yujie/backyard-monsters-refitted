"""Print or run first-pass tests for a diff. Keep the regular pre-merge checks."""
import argparse
from pathlib import Path
import shlex
import subprocess

ROOT = Path(__file__).resolve().parents[2]
BOUNDARY = "web/src/game/combat/rules/boundary.test.ts"
CRYSTALS = "web/src/ui/events/crystalArt.test.ts"
RAIDS = ("server/src/services/raids/raidFight.test.ts",
         "server/src/services/events/waves/waves.test.ts",
         "server/src/services/base/combat/rulesStamp.test.ts")


def changed(base):
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=ROOT, text=True)
    fork = git("merge-base", "--", base, "HEAD").strip()
    # Treat moves as deletion plus addition so both sides affect the plan.
    diff = git("diff", "--no-renames", "--name-only", "-z", fork, "--")
    new = git("ls-files", "--others", "--exclude-standard", "-z")
    return sorted(set((diff + new).split("\0")) - {""})


def plan(paths, root=ROOT):
    tests = set()
    broad = set()
    sync = False
    tooling = False
    for path in paths:
        name = Path(path)
        if name.is_absolute() or ".." in name.parts:
            raise ValueError("Use repository-relative paths")
        if path.startswith(("tools/dev/", ".github/workflows/ci.yml", ".github/scripts/server-from-web.sh")):
            tooling = True
            if path.startswith("tools/dev/"):
                continue
        if path in {"README.md", "CONTRIBUTING.md"}:
            continue
        if path.startswith("docs/releases/"):
            tests.add("web/src/data/gameVersion.test.ts")
            continue
        if path.startswith(("web/src/game/combat/rules/", "server/src/game-rules/combat/")):
            tests.update((BOUNDARY, *RAIDS))
            sync = True
        if path == "web/src/game/events/crystals.ts" and (root / name).is_file():
            # The shared logic is tested by its consumers, without a sibling test.
            tests.update((CRYSTALS, "web/src/ui/monsters/CrystalAbilities.test.ts",
                          "web/src/game/baiter/baiterKrampus.test.ts",
                          "server/src/services/events/championCrystals.test.ts"))
            continue
        if path.startswith("web/src/ui/events/crystal") or path.startswith("web/public/events/crystal/"):
            tests.add(CRYSTALS)
            if path.startswith("web/public/"):
                continue
        if path.startswith(("server/src/services/raids/", "server/src/services/events/waves/")):
            tests.update(RAIDS)
        if path.startswith(("web/src/", "server/src/")) and path.endswith((".ts", ".tsx")):
            near = name if path.endswith((".test.ts", ".test.tsx")) else name.with_suffix(".test.ts")
            if (root / near).is_file() and ".db.test." not in str(near):
                tests.add(str(near))
                continue
            if path.startswith("web/src/game/yard/planner/"):
                tests.add("web/src/game/yard/planner/")
                continue
        # Global inputs, absent tests, deletions and unknown files require a broader pass.
        broad.update(("web", "server"))
    commands = []
    if tooling:
        commands.append((".", ["python3", "-m", "unittest", "discover", "-s", "tools/dev"]))
    if sync:
        commands.append(("web", ["node", "tools/sync-combat-rules.mjs", "--check"]))
    for area in ("web", "server"):
        selected = sorted(p for p in tests if p.startswith(area + "/"))
        if area in broad or any(not (root / p).exists() for p in selected):
            commands.append((area, ["bun", "run", "test"]))
        elif selected:
            args = ["bun", "run", "test"] if area == "web" else ["bun", "test", "--isolate"]
            commands.append((area, args + ["./" + p.split("/", 1)[1] for p in selected]))
    return commands


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="origin/revamp")
    parser.add_argument("--run", action="store_true")
    parser.add_argument("paths", nargs="*", help="optional explicit paths instead of git diff")
    args = parser.parse_args()
    paths = args.paths or changed(args.base)
    if not paths:
        parser.exit(message="No changed paths. No tests selected.\n")
    for path in paths:
        print("Input", path)
    commands = plan(paths)
    if not commands:
        parser.exit(message="Documentation only. No game tests selected.\n")
    for area, command in commands:
        if command == ["bun", "run", "test"]:
            print("Broad fallback for global, missing or unmapped inputs", flush=True)
        print(f"(cd {area} && {shlex.join(command)})", flush=True)
        if args.run:
            subprocess.run(command, cwd=ROOT / area, check=True)
