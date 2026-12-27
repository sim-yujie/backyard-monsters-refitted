"""Prepare the pinned local release outside the game checkout. No production data."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tarfile
from urllib.parse import quote
import zlib

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TRIAL = Path(sys.argv[1]).resolve()
SOURCE = TRIAL / "refitted"
SERVER = SOURCE / "server"
VERSION = "v1.9.9-beta"
COMMIT = "edc27e9b0fd7144f7e8c505182ef99f06ba06a87"
GITHUB = "https://github.com/bym-refitted/backyard-monsters-refitted"


def download(url):
    return subprocess.check_output(["curl", "-fsSL", "--retry", "2", "--max-time", "120", url])


def fetch(file, url, expected):
    target = TRIAL / file
    data = target.read_bytes() if target.exists() else download(url)
    if hashlib.sha256(data).hexdigest() != expected:
        raise RuntimeError(f"Unexpected {file} contents")
    if not target.exists():
        target.write_bytes(data)
    return data


def blob(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()


def asset(line):
    info, path = line.split("\t", 1)
    expected = info.split()[2]
    target = SERVER / path
    target.parent.mkdir(parents=True, exist_ok=True)
    local = ROOT / "server" / path
    mounted = Path("/art") / path
    if local.is_file() and blob(local.read_bytes()) == expected:
        if target.is_symlink() and target.readlink() == mounted:
            return
        if target.exists() or target.is_symlink():
            target.unlink()
        target.symlink_to(mounted)
        return
    if target.is_symlink():
        target.unlink()
    if target.is_file() and blob(target.read_bytes()) == expected:
        return
    raw = download(f"https://raw.githubusercontent.com/bym-refitted/backyard-monsters-refitted/{COMMIT}/server/{quote(path)}")
    if blob(raw) != expected:
        raise RuntimeError(f"Unexpected upstream asset {path}")
    target.write_bytes(raw)


def prepare():
    os.umask(0o077)
    TRIAL.mkdir(parents=True, exist_ok=True)
    for directory in ("site", "launcher"):
        (TRIAL / directory).mkdir(exist_ok=True)
    if not (TRIAL / ".env").exists():
        (TRIAL / ".env").write_text(f"DBPASS={secrets.token_hex(24)}\nKEY={secrets.token_hex(44)}\nTRIAL_PASS={secrets.token_hex(20)}!\n")
    if not SOURCE.exists():
        subprocess.run(["git", "clone", "--depth", "1", "--filter=blob:none", "--no-checkout",
                        "--single-branch", "--branch", VERSION, GITHUB + ".git", SOURCE], check=True)
    if subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=SOURCE, text=True).strip() != COMMIT:
        raise RuntimeError("Expected the pinned Refitted release")
    if not (SERVER / "package.json").exists():
        subprocess.run(["git", "sparse-checkout", "set", "--no-cone", "/server/*", "!/server/public/"], cwd=SOURCE, check=True)
        subprocess.run(["git", "checkout"], cwd=SOURCE, check=True)
    subprocess.run(["bun", "install", "--frozen-lockfile", "--ignore-scripts"], cwd=SERVER, check=True)
    rows = subprocess.check_output(["git", "ls-tree", "-r", "HEAD", "public"], cwd=SERVER, text=True)
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(asset, rows.splitlines()))
    fetch("ruffle.tgz", "https://registry.npmjs.org/@ruffle-rs/ruffle/-/ruffle-0.8.0.tgz",
          "33e36db218a69723bf9263ccaddcabf2a8cf59d4634e28fa89a60d6969357363")
    with tarfile.open(TRIAL / "ruffle.tgz") as archive:
        for item in archive:
            if item.isfile() and (item.name.endswith((".wasm", "/ruffle.js")) or "/LICENSE" in item.name):
                (TRIAL / "site" / Path(item.name).name).write_bytes(archive.extractfile(item).read())
    swf = fetch("local.swf", f"{GITHUB}/releases/download/{VERSION}/bymr-local-{VERSION}.swf",
                "ede19ad94a1ca2c615160cc9016f2e65345a5a04968a1da2a584491918a68038")
    # The official local SWF hard-codes port 3001 for assets even with serverUrl.
    # Only replace that same-length URL. Leave the installed dev game on 3001.
    data = zlib.decompress(swf[8:])
    if swf[:3] != b"CWS" or data.count(b"localhost:3001") != 1:
        raise RuntimeError("Unexpected local SWF configuration")
    (TRIAL / "site/game.swf").write_bytes(swf[:8] + zlib.compress(data.replace(b"localhost:3001", b"localhost:5303")))
    for file in ("init.ts", "seed-trial.ts", "place.ts"):
        shutil.copyfile(HERE / file, SERVER / file)
    shutil.copyfile(HERE / "index.html", TRIAL / "site/index.html")
    shutil.copyfile(HERE / "launcher.ts", TRIAL / "launcher/web.ts")
    shutil.copyfile(HERE / "compose.yaml", TRIAL / "compose.yaml")


if __name__ == "__main__":
    prepare()
