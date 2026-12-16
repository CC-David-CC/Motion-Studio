"""Rehearse an additive desktop update on disk. Never contacts or changes the site.

The local viewer has the full catalog and only the assets needed by these tests.
It must never be copied over a release. Keep the base and the review diff private.
"""

import json
from pathlib import Path
import shutil
import subprocess as sp

from snapshot import CATALOG, FIXED, PROFILE, RECEIPT, RELEASE, inventory, layout_styles, sha, verify

APP = "motion-studio"
TOOL = "ffmpeg"
CHANGES = ("files", APP, TOOL)


def require(condition, detail):
    if not condition:
        raise ValueError(f"Review the WebOS release before continuing. {detail}")


def load(folder, name):
    return json.loads((folder / name).read_bytes())


def write(folder, name, data):
    (folder / name).write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n")


def catalog(data):
    items = {item["id"]: item for item in data["apps"]}
    require(len(items) == len(data["apps"]) and data["hostAPI"] == 2, "Unexpected catalog")
    return items


def inspect(folder, host, parent, pins):
    raw = (folder / RELEASE).read_bytes()
    entries = inventory(raw)
    for name in FIXED:
        verify(entries, name, (folder / name).read_bytes())
    for name in layout_styles((folder / "index.html").read_bytes()):
        verify(entries, name, (folder / name).read_bytes())
    release = json.loads(raw)
    profile = load(folder, PROFILE)
    build = load(folder, RECEIPT)
    apps = catalog(load(folder, CATALOG))
    require(release["appOverlays"][-1]["parentCommit"] == parent, "Changed overlay parent")
    require(release["apps"] == build["apps"] == profile["apps"], "Mixed app lists")
    require(not profile["offlineCache"], "Preview requires the online profile")
    for name in (APP, TOOL):
        require(name not in profile["apps"] and name not in apps, f"Existing app or tool {name}")
    require(len(set(profile["accountCanaries"])) == len(profile["accountCanaries"]) == 21,
            "The preview count has changed")
    for name, oid in release["components"].items():
        if name in pins and (host / name / ".git").exists():
            require(pins[name]["commit"] == oid, f"Different component {name}")
    inputs = {entry["path"]: entry["sha256"] for entry in build["sourceInputs"]}
    for name in ("platform/desktop/active-system/app.js", "assembly/viewer/account-app.mjs",
                 "assembly/viewer/file-associations.mjs"):
        require(sha((host / name).read_bytes()) == inputs[name], f"Changed upstream source {name}")


def blend(folder, output, launcher, candidate=False):
    """Preserve the shipped menu overlays and every unrelated catalog entry."""
    site = output / "site"
    entries = inventory((folder / RELEASE).read_bytes())
    previous = load(folder, PROFILE)
    before = load(folder, CATALOG)
    original = catalog(before)
    baseline = catalog(load(output / "baseline", CATALOG))
    require(baseline["files"] == original["files"], "Upstream Files did not reproduce")
    built = catalog(load(site, CATALOG))
    require(built["files"]["files"]["index.css"] == original["files"]["files"]["index.css"],
            "Unexpected Files style changes")
    compute = ["desktop-apps.js", "assets/desktop/compute-client.mjs"]
    for name in compute:
        verify(entries, name, (output / "baseline" / name).read_bytes())
        require((site / name).read_bytes() != (output / "baseline" / name).read_bytes(), "Missing AI integration")
    for name in ("bootstrap.js", "style.css", "reference.js", "terminal.js",
                 "assets/desktop/apps.mjs", "assets/desktop/app-inventory-limits.mjs",
                 "assets/desktop/account-services.mjs", "assets/desktop/app-instance.mjs"):
        verify(entries, name, (site / name).read_bytes())

    # Shipped app.js contains menu overlays beyond the upstream Desktop Git tree.
    for name in ("app.js", "index.html", *layout_styles((folder / "index.html").read_bytes())):
        (site / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(folder / name, site / name)
    launcher(site / "app.js")
    merged = {**before, "apps": [built["files"] if a["id"] == "files" else a for a in before["apps"]]
              + [built[APP], built[TOOL]]}
    write(site, CATALOG, merged)
    require((site / CATALOG).stat().st_size < 3*1024*1024 and len(merged["apps"]) <= 256, "Catalog exceeds loader limit")
    profile = {**previous, "apps": previous["apps"] + [APP, TOOL],
               "accountCanaries": previous["accountCanaries"] + [APP]}
    if candidate:
        require("backgroundTools" not in previous, "Review existing WebOS tool registration")
        profile = {**previous, "apps": previous["apps"] + [APP], "backgroundTools": [TOOL]}
    write(site, PROFILE, profile)
    require(load(site, PROFILE) == profile, "Viewer profile changed")
    current = catalog(load(site, CATALOG))
    require(set(current) == set(original) | {APP, TOOL}, "Wrong app IDs")
    require(all(current[k] == item for k, item in original.items() if k != "files"), "Unrelated app changed")

    # Preserve the developmentOnly mark in the fixture receipt. This is not a release builder.
    review = output / "review"
    review.mkdir()
    host = output / "host"
    for name, repo in [("webos", host), ("desktop", host / "platform/desktop"),
                       ("runtime", host / "platform/runtime")]:
        patch = sp.check_output(["git", "--no-optional-locks", "-C", repo, "diff", "--no-ext-diff", "HEAD^", "HEAD"])
        (review / (name + ".patch")).write_bytes(patch)
    paths = ["app.js", PROFILE, CATALOG, *compute]
    for name in CHANGES:
        app = current[name]
        prefix = "assets/desktop/apps/" + name + "/" + app["bundleSHA256"] + "/"
        require(app["path"] == prefix + "index.mjs", f"Unexpected entry path for {name}")
        for relative, record in app["files"].items():
            path = prefix + relative
            require(relative and ".." not in Path(relative).parts and not relative.startswith("/"), "Unsafe asset name")
            verify({path: record}, path, (site / path).read_bytes())
            paths.append(path)
    report = {
        "developmentOnly": True,
        "purpose": "Local release rehearsal. Partial asset inventory. Never publish this directory.",
        "source": load(output, "source.json"),
        "baseReleaseSHA256": sha((folder / RELEASE).read_bytes()),
        "baseFileHashes": {name: entries[name]["sha256"] for name in (*FIXED, *compute)},
        "profileEntriesBefore": len(previous["apps"]),
        "profileEntriesAfter": len(profile["apps"]),
        "unchangedCatalogEntries": len(original)-1,
        "previousPreviews": previous["accountCanaries"],
        "previewAddition": None if candidate else APP,
        "audience": "signed-in" if candidate else "preview",
        "previousFilesBundle": original["files"]["bundleSHA256"],
        "proposedBundles": {key: current[key]["bundleSHA256"] for key in CHANGES},
        "proposedViewerFiles": {path: sha((site / path).read_bytes()) for path in paths},
        "proposedPreviewModuleSHA256": sha((output / "backend/app_previews.py").read_bytes()),
    }
    (review / "rehearsal.json").write_text(json.dumps(report, indent=2) + "\n")
    print("Reproduced Files, retained the other catalog entries and preserved all previous preview IDs.")
