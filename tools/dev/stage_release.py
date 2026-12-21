"""Rehearse incremental transfer into a fresh local directory. Never activate it."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

from reuse_ci import git


def manifest(root):
    entries = {}
    for path in root.rglob("*"):
        if path.is_symlink():
            raise ValueError("A release stage cannot include symbolic links")
        if path.is_file():
            with path.open("rb") as f:
                entries[str(path.relative_to(root))] = [path.stat().st_mode & 0o777,
                                                       hashlib.file_digest(f, "sha256").hexdigest()]
    return entries


def transfer(source, target, previous=None):
    expected = manifest(source)
    target.mkdir(mode=0o700)
    # A previous directory supplies content only. No hard links, in-place
    # updates or deletion from a previous release, even on verification failure.
    args = ["rsync", "-rp", "--checksum", "--stats"]
    if previous and previous.is_dir():
        args.append("--copy-dest=" + str(previous.resolve()))
    args.extend([str(source.resolve()) + "/", str(target.resolve()) + "/"])
    stats = subprocess.check_output(args, text=True)
    if manifest(target) != expected:
        raise ValueError("Staged files differ from the archive. Retry in a new directory without --previous")
    return expected, stats


def stage(ref, output, previous=None):
    sha = git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}")
    output.mkdir(mode=0o700)
    with TemporaryDirectory(dir=output) as tmp:
        root = Path(tmp)
        archive = root / "export.tar"
        subprocess.run(["git", "archive", "--format=tar", "-o", str(archive),
                        sha, "server", "web/public"], check=True)
        # Python's data filter rejects archive paths escaping the staging area.
        shutil.unpack_archive(archive, root, filter="data")
        source = root / "server"
        stamp = (source / "src/config/release-stamp.txt").read_text().strip()
        if "$Format" in stamp or not stamp or not sha.startswith(stamp.split()[-1]):
            raise ValueError("The exported release stamp does not match the candidate")
        if not (source / "src/utils/pagePictures.ts").is_file():
            raise ValueError("Use the original transfer for versions before page pictures")
        shutil.copytree(root / "web/public", source / "page-pictures", dirs_exist_ok=True)
        files, stats = transfer(source, output / "server", previous / "server" if previous else None)
        (output / "manifest.json").write_text(json.dumps(dict(commit=sha, stamp=stamp, files=files), sort_keys=True))
        return stats


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ref")
    parser.add_argument("output", type=Path)
    parser.add_argument("--previous", type=Path)
    args = parser.parse_args()
    print(stage(args.ref, args.output, args.previous))
