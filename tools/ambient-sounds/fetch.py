"""Download the CC0 Freesound recordings build.py mixes (their high-quality previews) into a cache folder.

    python fetch.py <cache dir>

sources.json lists each sound: title, author, page, licence (all CC0 1.0) and what it is used for.
Freesound serves previews without an account; CC0 means any copy may be used, commercial use included.
"""
import json
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

cache = sys.argv[1]
os.makedirs(cache, exist_ok=True)
sources = json.load(open(os.path.join(os.path.dirname(__file__), "sources.json")))


def get(item):
    sid, meta = item
    path = os.path.join(cache, f"{sid}.ogg")
    if os.path.exists(path):
        return
    req = urllib.request.Request(meta["preview"], headers={"User-Agent": "Mozilla/5.0"})
    data = urllib.request.urlopen(req, timeout=300).read()
    with open(path, "wb") as f:
        f.write(data)
    print(sid, meta["title"][:60], len(data))


with ThreadPoolExecutor(12) as pool:
    list(pool.map(get, sources.items()))
