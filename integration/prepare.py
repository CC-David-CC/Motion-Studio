"""Get only the pinned WebOS inputs for an isolated Motion Studio preview."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import configparser
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys

from assemble import PARENTS, clone, components, git

ORG = "https://github.com/CC-David-CC/"


def sources(host):
    """Read both native gitlinks and independent SHA-256 component locks."""
    modules = configparser.ConfigParser(interpolation=None)
    modules.read(host / ".gitmodules")
    urls = {m["path"]: m["url"].replace("../", ORG) for m in map(modules.__getitem__, modules.sections())}
    pins = json.loads(sp.check_output([sys.executable, "scripts/component_sources.py", "list"], cwd=host))
    for name in components(host):
        if not re.fullmatch(r"(apps|engines|libraries|platform)/[a-z0-9-]+", name):
            raise ValueError("Unexpected WebOS component path")
        pin = pins[name]
        yield name, pin["commit"], pin.get("url") or urls[name]


def prepare(folder, profile, caches, offline):
    def checkout(item):
        name, oid, url = item
        if not re.fullmatch(re.escape(ORG) + r"[A-Za-z0-9_.-]+[.]git", url):
            raise ValueError(f"Review upstream location of {name}")
        if not re.fullmatch("[0-9a-f]{40}|[0-9a-f]{64}", oid):
            raise ValueError(f"Invalid pin for {name}")
        destination = folder / name
        for cache in caches:
            source = cache / name
            if (source / ".git").exists() and sp.run(
                    ["git", "--no-optional-locks", "-C", source, "cat-file", "-e", oid + "^{commit}"],
                    capture_output=True).returncode == 0:
                clone(source, destination, oid)
                break
        else:
            if offline:
                raise ValueError(f"Missing cached source for {name} at {oid}")
            destination.mkdir(parents=True, exist_ok=True)
            fmt = "sha256" if len(oid) == 64 else "sha1"
            git(destination, "init", "-q", "--object-format=" + fmt)
            git(destination, "fetch", "-q", "--no-tags", "--depth=1", url, oid)
            git(destination, "checkout", "--quiet", "--detach", oid)
        if git(destination, "rev-parse", "HEAD") != oid:
            raise ValueError(f"Source mismatch for {name}")
        print(name, oid, flush=True)

    folder.mkdir(mode=0o700)
    checkout((".", PARENTS[profile], ORG + "WebOS.git"))
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(checkout, sources(folder)))


if __name__ == "__main__":
    os.umask(0o077)
    os.environ.update(GIT_LFS_SKIP_SMUDGE="1", GIT_TERMINAL_PROMPT="0", GIT_OPTIONAL_LOCKS="0")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New directory for the pinned sources")
    parser.add_argument("--profile", choices=PARENTS, default="release")
    parser.add_argument("--cache", type=Path, action="append", default=[], help="Reuse objects from an initialized WebOS repo")
    parser.add_argument("--offline", action="store_true", help="Only use the local --cache inputs")
    args = parser.parse_args()
    prepare(args.output.absolute(), args.profile, [p.resolve(strict=True) for p in args.cache], args.offline)
