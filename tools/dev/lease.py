"""Run a local browser check under a linked-worktree resource lease (Linux)."""
import argparse
from contextlib import contextmanager, ExitStack
import fcntl
import json
import os
from pathlib import Path
import socket
import subprocess
import uuid


@contextmanager
def lease(directory, owner):
    directory.mkdir(mode=0o700, exist_ok=True)
    # Keep the default game, tutorial and layout slots free. Lock files stay
    # put so all checkouts lock the same inode even after a crash.
    for slot in (*range(2, 12), 14, 15):
        with (directory / str(slot)).open("a+") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                continue
            ports = [13300 + 10 * slot + offset for offset in (1, 2, 3)]
            try:
                with ExitStack() as stack:
                    for port in ports:
                        sock = stack.enter_context(socket.socket())
                        sock.bind(("127.0.0.1", port))
            except OSError:
                continue
            db = "bym_test_" + uuid.uuid4().hex
            env = {"DB_NAME": db, "REDIS_URL": f"redis://127.0.0.1:6379/{slot}"}
            for prefix in ("LAYOUT_", "TUTORIAL_"):
                env.update({prefix + key: value for key, value in env.copy().items()
                            if key in ("DB_NAME", "REDIS_URL")})
                for name, port in zip(("SERVER", "CHAT", "WEB"), ports):
                    env[prefix + name + "_PORT"] = str(port)
            lock.truncate(0)
            json.dump(dict(owner=owner, pid=os.getpid(), env=env), lock)
            lock.flush()
            try:
                yield env
            finally:
                lock.truncate(0)
            return
    raise RuntimeError("No free local browser test slot")


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", nargs="+")
    args = parser.parse_args()
    root = Path(git("rev-parse", "--show-toplevel"))
    common = Path(git("rev-parse", "--path-format=absolute", "--git-common-dir"))
    for area in ("server", "web"):
        if not (root / area / "bun.lock").is_file():
            parser.error(f"Missing {area}/bun.lock")
    owner = dict(worktree=str(root), branch=git("branch", "--show-current"), sha=git("rev-parse", "HEAD"))
    with lease(common / "bymr-leases", owner) as env:
        print(owner, env, flush=True)
        raise SystemExit(subprocess.call(args.command, env={**os.environ, **env}))
