"""Save the public KSU viewer metadata used for an offline compatibility check.

Read-only. No API key, session, redirects, private files or app preview downloads.
"""

import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import re

RELEASE = "viewer-release.json"
PROFILE = "viewer-profile.json"
CATALOG = "assets/desktop/apps.json"
RECEIPT = "viewer-build.json"
FIXED = (PROFILE, CATALOG, RECEIPT, "index.html", "app.js", "assets/desktop/cache-manifest.json")
LIMIT = 24 * 1024 * 1024


def sha(data):
    return hashlib.sha256(data).hexdigest()


def public_file(name):
    connection = http.client.HTTPSConnection("ksu.codes", timeout=35)
    try:
        connection.request("GET", "/" + name, headers={"Cache-Control": "no-cache"})
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError(f"Public viewer returned {response.status} for {name}")
        data = response.read(LIMIT + 1)
        if len(data) > LIMIT:
            raise ValueError("Review changed viewer file sizes")
        return data
    finally:
        connection.close()


def inventory(data):
    release = json.loads(data)
    if release["schema"] != "webos-existing-viewer-release/1":
        raise ValueError("Review the viewer release schema")
    entries = {entry["path"]: entry for entry in release["files"]}
    if len(entries) != len(release["files"]):
        raise ValueError("Duplicate release files")
    return entries


def layout_styles(index):
    return re.findall(r'href="(wordcraft/webos-layout-[a-f0-9]+\.css)"', index.decode())


def verify(entries, key, data):
    if len(data) != entries[key]["bytes"] or sha(data) != entries[key]["sha256"]:
        raise ValueError(f"Mixed releases or locally changed input at {key}. Capture a consistent snapshot.")


def snapshot(folder):
    folder.mkdir(mode=0o700)
    raw = public_file(RELEASE)
    entries = inventory(raw)
    for name in FIXED:
        data = public_file(name)
        verify(entries, name, data)
        dest = folder / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    for name in layout_styles((folder / "index.html").read_bytes()):
        data = public_file(name)
        verify(entries, name, data)
        dest = folder / name
        dest.parent.mkdir(exist_ok=True)
        dest.write_bytes(data)
    (folder / RELEASE).write_bytes(raw)
    print("Verified public desktop snapshot", sha(raw))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New private directory")
    snapshot(parser.parse_args().output.absolute())
