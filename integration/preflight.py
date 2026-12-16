"""Check the private candidate and its exact rollback offline. All inputs are read-only."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import tarfile

from release import BASE, CACHE, BRIDGES, GATEWAY, REPLACE, REPOS, SOURCES, record
from rehearse import APP, TOOL, CHANGES, catalog, require
from snapshot import CATALOG, PROFILE, RECEIPT, RELEASE, inventory, sha, verify


def read_archive(path):
    files = {}
    with tarfile.open(path, "r:") as archive:
        for item in archive:
            name = item.name
            require(item.isfile() and name and name not in files and not Path(name).is_absolute()
                    and ".." not in Path(name).parts and Path(name).as_posix() == name,
                    "Unexpected member in " + path.name)
            files[name] = archive.extractfile(item).read()
    return files


def source_pins_match(new, receipt):
    doc = json.loads(new[RELEASE])
    build = json.loads(new[RECEIPT])
    return (doc["appOverlays"] == build["appOverlays"]
            and doc["motionStudio"] == build["motionStudio"]
            and doc["motionStudio"]["sourceCommit"] == receipt["components"]["apps/motion-studio"]
            and doc["motionStudio"]["toolCommit"] == receipt["components"]["engines/ffmpeg"]
            and all(doc["components"][name] == pin for name, pin in receipt["components"].items()))


def check(folder, snapshot, gateway=None, full=False):
    receipt = json.loads((folder / "release.json").read_bytes())
    require(receipt["schema"] == "motion-studio-candidate/1", "Unknown update")
    require(sha((snapshot / RELEASE).read_bytes()) == receipt["previousRelease"] == BASE,
            "The viewer has changed since qualification")
    expected = {"viewer-delta.tar", "rollback/viewer-delta.tar", "sources/render-text"}
    expected.update(f"sources/{repo}.bundle" for repo in REPOS)
    require(receipt["artifacts"].keys() == expected, "Incomplete package inventory")
    for name in expected:
        path = folder / name
        require(not path.is_symlink() and path.resolve().is_relative_to(folder.resolve()) and
                record(path.read_bytes()) == receipt["artifacts"][name], "Different artifact " + name)

    old, new = [read_archive(d / "viewer-delta.tar") for d in (folder / "rollback", folder)]
    require(old.keys() == set(receipt["replacedViewerFiles"]) == {*REPLACE, RELEASE},
            "Unexpected rollback paths")
    require(sha(old[RELEASE]) == BASE and sha(new[RELEASE]) == receipt["release"], "Different viewer manifests")
    rows, updated = inventory(old[RELEASE]), inventory(new[RELEASE])
    for path in REPLACE:
        verify(rows, path, old[path])
        if path not in BRIDGES or (snapshot / path).exists():
            require((snapshot / path).read_bytes() == old[path], "Different input " + path)
    if full:
        for name, item in rows.items():
            path = snapshot / name
            require(not path.is_symlink() and path.resolve().is_relative_to(snapshot.resolve())
                    and path.stat().st_size == item["bytes"], "Wrong local file " + name)
            with path.open("rb") as f:
                require(hashlib.file_digest(f, "sha256").hexdigest() == item["sha256"], "Modified " + name)
    require(rows.keys() <= updated.keys(), "Removed base files")
    require({k for k, v in updated.items() if v != rows.get(k)} == new.keys() - {RELEASE},
            "Unrelated change or missing delta file")
    for path in new.keys() - {RELEASE}:
        verify(updated, path, new[path])
    profile = json.loads(old[PROFILE])
    previews = profile["accountCanaries"]
    require(receipt["audience"] == "signed-in" and receipt["previews"] == {"previous": previews, "current": previews} and
            len(previews) == 21 and not profile["offlineCache"], "Preview configuration mismatch")
    require(json.loads(new[PROFILE]) == {**profile, "apps": profile["apps"] + [APP],
            "backgroundTools": [TOOL]}, "Profile changed unexpectedly")
    before, after = (catalog(json.loads(doc[CATALOG])) for doc in (old, new))
    require(list(after) == [*before, APP, TOOL] and all(before[k] == after[k] for k in before if k != "files"),
            "Other catalog entries changed")
    added = {SOURCES}
    legal = Path(__file__).resolve().parents[1] / "legal"
    with tarfile.open(fileobj=io.BytesIO(new[SOURCES]), mode="r:") as archive:
        wanted = {name: sha((legal / name).read_bytes())
                  for name in ("NOTICE.txt", "GPL-2.txt", "encoder-sources.json")}
        wanted.update({row["file"]: row["sha256"] for row in json.loads((legal / "encoder-sources.json").read_bytes())})
        require(sorted(archive.getnames()) == sorted([*wanted, "README.txt"]) and
                all(item.isfile() for item in archive), "Unexpected encoder source inventory")
        for name, digest in wanted.items():
            require(sha(archive.extractfile(name).read()) == digest, "Encoder source mismatch " + name)
    for key in CHANGES:
        entry = after[key]
        require(entry["path"] == f"assets/desktop/apps/{key}/{entry['bundleSHA256']}/index.mjs", "Invalid bundle")
        for name, row in entry["files"].items():
            path = str(Path(entry["path"]).parent / name)
            require(record(new[path]) == row, "Incorrect package file " + path)
            added.add(path)
    require(new.keys() == old.keys() | added and updated.keys() - rows.keys() == added
            and sorted(added) == receipt["newViewerFiles"], "Unexpected new assets")
    for name in (RECEIPT, RELEASE):
        previous, current = (json.loads(data[name]) for data in (old, new))
        last = current["appOverlays"][-1]
        require(current["appOverlays"][:-1] == previous["appOverlays"] and last["previousRelease"] == BASE
                and last["parentCommit"] == receipt["parent"] and last["components"] == receipt["components"]
                and current["apps"] == profile["apps"] + [APP] and current["backgroundTools"] == [TOOL]
                and not current.get("developmentOnly"), "Invalid release history")
    require(json.loads(new[CACHE])["version"] == "webos-viewer-cache-disabled/1", "Check cache policy")
    require(source_pins_match(new, receipt), "Proposed source and package pins differ")
    if gateway:
        require(sha(gateway.read_bytes()) == receipt["gatewaySHA256"], "The installed gateway differs")
    print(f"PASS  {len(rows)-len(REPLACE):,} unmodified inventory records, {len(REPLACE)} replacements, "
          f"{len(added)} added assets and unchanged preview gateway")
    return receipt


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    parser.add_argument("base", type=Path, help="Verified metadata snapshot or complete previous viewer")
    parser.add_argument("--gateway", type=Path, help="Existing app_previews.py for byte comparison")
    parser.add_argument("--full", action="store_true", help="Hash every asset of a complete local viewer")
    args = parser.parse_args()
    result = check(args.package, args.base, args.gateway, args.full)
    print("Verified previous viewer", result["previousRelease"], "and candidate", result["release"])
    print("Base coverage:", "all asset bytes" if args.full else "metadata and changed inputs")
    print("Gateway comparison:", "matched supplied file" if args.gateway else "no installed gateway supplied")
