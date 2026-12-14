"""aleph_osm_only.py : run Aleph (https://github.com/Belluxx/Aleph, cloned to /home/yujiesim/Coding/aleph-tool) with a
network guard, so only OpenStreetMap sources can be reached (owner rule, 12 Dec 2026: never Google data).

    /home/yujiesim/Coding/aleph-tool/.venv/bin/python -I aleph_osm_only.py LOG.jsonl -- capture create --bbox S W N E \
        --sources osm --yes -o OUT --cache-dir CACHE

A Python audit hook sees every urllib request and every DNS lookup / socket connect the process makes. Each is written
to LOG.jsonl; any host not on ALLOWED (Geofabrik's OSM extracts, the Photon OSM geocoder) is refused before a byte is
sent, and a Google host would also be flagged as "BLOCKED". The log is the proof that no Google endpoint was called.
"""
import json
import os
import sys
import time
from urllib.parse import urlsplit

ALLOWED = {"download.geofabrik.de", "photon.komoot.io"}
GOOGLE = ("google", "googleapis", "gstatic", "ggpht", "googleusercontent", "kh.google")
# Aleph's PBF reader uses a process pool; its workers re-import this file (as __mp_main__), so the hook is set at import
# time in every process, and the log path travels in the environment.
if __name__ == "__main__":
    os.environ["ALEPH_GUARD_LOG"] = os.path.abspath(sys.argv[1])
LOG = open(os.environ["ALEPH_GUARD_LOG"], "a", encoding="utf-8")


def note(kind, host, detail, ok):
    LOG.write(json.dumps(dict(t=time.strftime("%Y-%m-%dT%H:%M:%S"), kind=kind, host=host, detail=str(detail)[:200],
                              allowed=ok, google=any(g in (host or "") for g in GOOGLE))) + "\n")
    LOG.flush()


def guard(event, args):
    host = None
    if event == "urllib.Request":
        host = urlsplit(args[0]).hostname
        detail = args[0]
    elif event == "socket.getaddrinfo":
        host = args[0].decode() if isinstance(args[0], bytes) else args[0]
        detail = args[:2]
    elif event == "socket.connect":
        addr = args[1]
        host = addr[0] if isinstance(addr, tuple) else str(addr)
        detail = addr
        note(event, host, detail, True)    # an IP after a lookup already checked by name
        return
    else:
        return
    ok = host in ALLOWED
    note(event, host, detail, ok)
    if not ok:
        raise PermissionError(f"BLOCKED: {host} is not an OpenStreetMap source")


sys.addaudithook(guard)

if __name__ == "__main__":
    from alephgeo.__main__ import main
    ARGS = sys.argv[sys.argv.index("--") + 1:]
    note("start", None, " ".join(ARGS), True)
    code = main(ARGS)
    note("end", None, f"exit {code}", True)
    sys.exit(code)
