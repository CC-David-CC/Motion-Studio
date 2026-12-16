"""Prepare a private, reversible WebOS update from an exact release and committed sources.

This tool has no server address, credentials, deployment command or write path into the base.
The only deployable content it prepares is an incremental update to the stated base.
"""
import argparse
import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess as sp
import sys
import tarfile

from assemble import COMPONENT, PARENTS, git, register_launcher
from rehearse import APP, TOOL, CHANGES, catalog, load, require
from snapshot import CATALOG, PROFILE, RECEIPT, RELEASE, inventory, sha, verify

BASE = "1a1797a42e4451e8e220664094bb6cd595cdfdfa2dfcc876f3e28595f1fcb155"
CACHE = "assets/desktop/cache-manifest.json"
BRIDGES = ("desktop-apps.js", "assets/desktop/compute-client.mjs")
REPLACE = ("app.js", CATALOG, PROFILE, RECEIPT, CACHE, *BRIDGES)
GATEWAY = "app_previews.py"
REPOS = {"webos": ".", "desktop": "platform/desktop", "runtime": "platform/runtime"}
ENGINE = "engines/ffmpeg"
BRANCH = "webos/motion-studio"
SOURCES = "notices/ffmpeg-core-0.12.10-sources.tar"
ROOT = Path(__file__).resolve().parents[1]


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode() + b"\n"


def record(data):
    return {"bytes": len(data), "sha256": sha(data)}


def archive(path, files):
    # Use fixed metadata so the same checkout and inputs give identical archives.
    with tarfile.open(path, "x", format=tarfile.USTAR_FORMAT) as store:
        for name, data in sorted(files.items()):
            require(name and not Path(name).is_absolute() and ".." not in Path(name).parts
                    and Path(name).as_posix() == name, "Unsafe archive path")
            item = tarfile.TarInfo(name)
            item.size = len(data)
            item.mode = 0o644
            store.addfile(item, io.BytesIO(data))


def blob(repo, key):
    return sp.check_output(["git", "--no-optional-locks", "-C", repo, "show", key])


def source_chain(host, base, pins, folder):
    heads = {}
    for name, path in REPOS.items():
        repo = host / path
        old = base["appOverlays"][-1]["parentCommit"] if path == "." else base["components"][path]
        require(git(repo, "branch", "--show-current") == BRANCH and
                git(repo, "rev-parse", "HEAD^") == old, f"Unexpected {name} parent or branch")
        require(not git(repo, "status", "--porcelain"), f"Uncommitted {name} changes")
        heads[path] = git(repo, "rev-parse", "HEAD")
        if path != ".":
            require(heads[path] == pins[path]["commit"], f"Unpinned {path}")
        bundle = folder / (name + ".bundle")
        git(repo, "bundle", "create", str(bundle), "refs/heads/" + BRANCH, "^HEAD^")
        git(repo, "bundle", "verify", str(bundle))
    return heads


def collect_assets(build, base, old_rows, before, after, fixture):
    site = build / "site"
    require(set(after) == set(before) | {APP, TOOL}, "Wrong catalog IDs")
    require(all(after[k] == v for k, v in before.items() if k != "files"), "Other catalog entry changed")
    require(catalog(load(build / "baseline", CATALOG))["files"] == before["files"], "Files baseline differs")
    require(after["files"]["files"]["index.css"] == before["files"]["files"]["index.css"],
            "Files styles changed")
    require(fixture["editorBundle"] == after[APP]["bundleSHA256"] and
            fixture["toolBundle"] == after[TOOL]["bundleSHA256"], "Mismatched app or tool")
    originals, changes = {}, {}
    for name in REPLACE:
        data = ((build / "baseline" if name in BRIDGES else base) / name).read_bytes()
        verify(old_rows, name, data)
        originals[name] = data
        if name not in (RECEIPT, CACHE):
            changes[name] = (site / name).read_bytes()
    for key in CHANGES:
        app = after[key]
        prefix = f"assets/desktop/apps/{key}/{app['bundleSHA256']}/"
        require(app["path"] == prefix + "index.mjs", "Unexpected bundle root")
        for name, row in app["files"].items():
            require(not Path(name).is_absolute() and ".." not in Path(name).parts, "Unsafe asset")
            path = prefix + name
            data = (site / path).read_bytes()
            require(path not in old_rows and record(data) == row, f"Unverified or preexisting asset {path}")
            changes[path] = data
    verify(old_rows, "bootstrap.js", (site / "bootstrap.js").read_bytes())
    cache = json.loads(originals[CACHE])
    require(cache["version"] == "webos-viewer-cache-disabled/1", "Unexpected cache policy")
    cache["id"] = sha((site / "bootstrap.js").read_bytes() + changes[PROFILE] + changes[CATALOG])
    changes[CACHE] = encode(cache)
    return originals, changes


def source_updates(host, build, base_build, fixture):
    inputs = {r["path"]: r["sha256"] for r in base_build["sourceInputs"]}
    require(len(inputs) == len(base_build["sourceInputs"]), "Duplicate base source")
    baseline = {r["path"]: r["sha256"] for r in load(build / "baseline", RECEIPT)["sourceInputs"]}
    updates = {}
    for row in fixture["sourceInputs"]:
        path, digest = row["path"], row["sha256"]
        if baseline.get(path) == digest:
            continue
        if path in baseline:
            require(inputs.get(path) == baseline[path], "Stale upstream input " + path)
        else:
            require(path.startswith((COMPONENT + "/", ENGINE + "/")) and path not in inputs,
                    "Unexpected new source " + path)
        require(sha((host / path).read_bytes()) == digest, "Changed input " + path)
        updates[path] = digest
    builder = "scripts/build_viewer.mjs"
    require(inputs[builder] == sha(blob(host, "HEAD^:" + builder)), "Unexpected viewer builder")
    updates[builder] = sha(blob(host, "HEAD:" + builder))
    delta = {k: {"previous": inputs.get(k), "current": v} for k, v in sorted(updates.items())}
    inputs.update(updates)
    base_build["sourceInputs"] = [{"path": k, "sha256": v} for k, v in sorted(inputs.items())]
    return delta

def encoder_archive(directory):
    legal = ROOT / "legal"
    files = {name: (legal / name).read_bytes()
             for name in ("NOTICE.txt", "GPL-2.txt", "encoder-sources.json")}
    files["README.txt"] = (
        "FFmpeg WebAssembly core 0.12.10 and codec source distribution\n"
        "Extract ffmpegwasm-ffmpeg.wasm.tar.gz for the build scripts and Dockerfile.\n"
        "The other archives contain sources selected by that recipe. See each project's\n"
        "license and encoder-sources.json for the URLs, revisions and SHA-256 hashes.\n"
        "Some upstream revisions are branches. Use the bundled snapshots for those.\n"
    ).encode()
    for row in json.loads(files["encoder-sources.json"]):
        name = row["file"]
        require(Path(name).name == name and name.endswith(".tar.gz") and name not in files,
                "Invalid encoder source name")
        data = (directory / name).read_bytes()
        require(sha(data) == row["sha256"], "Encoder source differs " + name)
        files[name] = data
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "sources.tar"
        archive(path, files)
        return path.read_bytes()


def package(base, build, out, codecs):
    raw = (base / RELEASE).read_bytes()
    require(sha(raw) == BASE, "Different public release. Review and retest before packaging.")
    old = json.loads(raw)
    rows = inventory(raw)
    host, site = build / "host", build / "site"
    info = load(build, "source.json")
    require(info["profile"] == "release" and info["parent"] == PARENTS["release"], "Wrong assembly")
    require(info["app"] == git(Path(__file__).resolve().parents[1], "rev-parse", "HEAD"),
            "Run from the same committed Motion Studio checkout")
    sys.path.insert(0, str(host / "scripts"))
    from component_sources import read_pins, verify_release
    from verify_viewer_apps import check_apps

    verify_release(old)
    pins = read_pins(host)
    before_pins = read_pins(host, "HEAD^")
    require(all(before_pins[name]["commit"] == oid for name, oid in old["components"].items() if name != "."),
            "Deployed components differ from selected parent")
    require(set(pins) == set(before_pins) | {COMPONENT} and
            all(pins[k] == v for k, v in before_pins.items() if k not in REPOS.values()), "Unrelated pins changed")
    for key, field in [(COMPONENT, "app"), (ENGINE, "engine")]:
        require(pins[key]["commit"] == info[field] == git(host / key, "rev-parse", "HEAD") and
                not git(host / key, "status", "--porcelain"), "Dirty or unpinned " + key)
    out.mkdir(mode=0o700)
    source = out / "sources"
    source.mkdir()
    heads = source_chain(host, old, pins, source)
    (source / "render-text").write_bytes((ROOT / "integration/render-text").read_bytes())
    base_build, fixture = load(base, RECEIPT), load(site, RECEIPT)
    require(fixture["developmentOnly"] and fixture["profile"] == "files-preview" and
            not base_build.get("developmentOnly") and old["appOverlays"] == base_build["appOverlays"],
            "Unexpected input receipts")
    meta = fixture["motionStudio"]
    require(meta["sourceCommit"] == info["app"] and meta["toolCommit"] == info["engine"],
            "Different editor or encoder revision")
    previous, profile = load(base, PROFILE), load(site, PROFILE)
    initial, updated = load(base, CATALOG), load(site, CATALOG)
    before, after = map(catalog, (initial, updated))
    expected = {**previous, "apps": previous["apps"] + [APP], "backgroundTools": [TOOL]}
    require(profile == expected and len(profile["accountCanaries"]) == 21 and not profile["offlineCache"],
            "Unexpected viewer access settings")
    require(updated == {**initial, "apps": [after["files"] if x["id"] == "files" else x for x in initial["apps"]]
                        + [after[APP], after[TOOL]]}, "Catalog order or settings changed")
    check_apps(old, base_build, previous, initial)
    originals, changes = collect_assets(build, base, rows, before, after, meta)
    # The public app.js includes menu additions made after its source commit.
    # Independently reapply only our launcher edits to that exact public file.
    with TemporaryDirectory() as temp:
        launcher = Path(temp) / "app.js"
        launcher.write_bytes(originals["app.js"])
        register_launcher(launcher)
        require(launcher.read_bytes() == changes["app.js"], "Unable to reproduce overlay launcher")
    sources = source_updates(host, build, base_build, fixture)
    selected = {key: pins[key]["commit"] for key in ("platform/desktop", "platform/runtime", COMPONENT, ENGINE)}
    overlay = {
        "stage": "motion-studio", "parentCommit": heads["."], "previousRelease": BASE,
        "catalogSHA256": sha(changes[CATALOG]), "components": selected, "sourceInputs": sources,
        "changedSources": [k for k, v in sources.items() if v["previous"] is not None],
        "addedSources": [k for k, v in sources.items() if v["previous"] is None],
        "bundles": {key: {"previous": before.get(key, {}).get("bundleSHA256"),
                          "current": after[key]["bundleSHA256"]} for key in CHANGES},
        "runtime": {name: {"previous": sha(originals[name]), "current": sha(changes[name])}
                    for name in REPLACE if name != RECEIPT}}
    # Preserve the base parent and all subsequent overlays, like the active viewer.
    for doc in (base_build, old):
        doc["appOverlays"].append(overlay)
        doc["apps"] = profile["apps"]
        doc["backgroundTools"] = [TOOL]
        doc["browserStudioSources"][APP] = info["app"]
        doc["motionStudio"] = meta
    old["components"].update(selected)
    old["sourceObjectFormats"].update({key: pins[key]["objectFormat"] for key in selected})
    old["lockedSources"][COMPONENT] = pins[COMPONENT]
    changes[RECEIPT] = encode(base_build)
    manifest = {entry["path"]: entry for entry in old["files"]}
    require(SOURCES not in manifest, "Review existing encoder archive before publishing")
    changes[SOURCES] = encoder_archive(codecs)
    manifest.update({name: {"path": name, **record(data)} for name, data in changes.items()})
    old["files"] = [manifest[name] for name in sorted(manifest)]
    verify_release(old)
    counts = check_apps(old, base_build, profile, updated, load(host, "apps/launchers.json"))
    additions = sorted(set(changes) - set(originals))
    changes[RELEASE] = encode(old)
    originals[RELEASE] = raw

    gateway = (build / "backend" / GATEWAY).read_bytes()
    original = blob(host, "HEAD^:scripts/" + GATEWAY)
    require(gateway == original == blob(host, "HEAD:scripts/" + GATEWAY), "Unexpected preview gateway change")
    rollback = out / "rollback"
    rollback.mkdir()
    archive(out / "viewer-delta.tar", changes)
    archive(rollback / "viewer-delta.tar", originals)
    receipt = {
        "schema": "motion-studio-candidate/1", "previousRelease": BASE, "release": sha(changes[RELEASE]),
        "baseParent": info["parent"], "parent": heads["."], "components": selected, "counts": counts,
        "audience": "signed-in", "gatewaySHA256": sha(gateway),
        "previews": {"previous": previous["accountCanaries"], "current": profile["accountCanaries"]},
        "replacedViewerFiles": sorted(originals), "newViewerFiles": additions,
        "artifacts": {p.relative_to(out).as_posix(): record(p.read_bytes()) for p in sorted(out.rglob("*")) if p.is_file()}}
    (out / "release.json").write_bytes(encode(receipt))
    print(f"Prepared {counts['launchers']} launchers and {counts['bundles']} bundles, including one background tool.")
    print("Candidate", receipt["release"])


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("snapshot", "build", "out"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--encoder-sources", type=Path, default=ROOT / ".lab/production/codec")
    args = parser.parse_args()
    package(args.snapshot.resolve(strict=True), args.build.resolve(strict=True), args.out.absolute(), args.encoder_sources.resolve(strict=True))
