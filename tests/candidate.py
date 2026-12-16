"""Exercise archived production deltas and rollback in an isolated partial WebOS installation."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess as sp
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))
from assemble import git
from preflight import check, read_archive
from release import BRANCH, GATEWAY, REPOS
from snapshot import RELEASE, inventory, verify


def apply_delta(directory, package):
    for name, data in read_archive(package / "viewer-delta.tar").items():
        path = directory / "site" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


def digests(root):
    return {p.relative_to(root): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in root.rglob("*") if p.is_file()}


def smoke(build, base, inputs, package, output):
    receipt = check(package, base, inputs / "scripts" / GATEWAY)
    host = build / "host"
    assert receipt["parent"] == git(host, "rev-parse", "HEAD")
    output.mkdir(mode=0o700)
    with TemporaryDirectory(dir=output) as temp:
        temp = Path(temp)
        def rejected(copy, snapshot, module, message):
            try:
                check(copy, snapshot, module)
            except ValueError as failure:
                assert message in str(failure), str(failure)
            else:
                raise AssertionError("Accepted invalid input " + message)
        wrong = temp / RELEASE
        wrong.write_bytes(b"{}")
        rejected(package, temp, None, "viewer has changed")
        rejected(package, base, wrong, "installed gateway differs")
        broken = temp / "corrupt"
        shutil.copytree(package, broken)
        (broken / "viewer-delta.tar").write_bytes(b"incomplete")
        rejected(broken, base, None, "Different artifact")
        print("PASS  Rejected a stale release, unexpected gateway and corrupt archive", flush=True)
        # Restore the three committed branches using only their base objects and the handoff bundles.
        for name, path in REPOS.items():
            dest = temp / name
            git(inputs, "clone", "-q", "--shared", "--no-checkout", str(inputs / path), str(dest))
            bundle = str(package / "sources" / (name + ".bundle"))
            git(dest, "fetch", "-q", bundle, "refs/heads/" + BRANCH)
            assert git(dest, "rev-parse", "FETCH_HEAD") == git(host / path, "rev-parse", "HEAD")
            assert git(dest, "rev-parse", "FETCH_HEAD^") == git(inputs / path, "rev-parse", "HEAD")
        print("PASS  Restored WebOS, Desktop and runtime commits from the three bundles", flush=True)
        sp.run([sys.executable, "-B", inputs / "scripts/package_viewer_backend.py", "--pinned-components",
                "--output", output / "backend", "--archive", temp / "baseline.tgz"], check=True)
        original, rebuilt = (digests(path / "backend") for path in (output, build))
        assert original.keys() == rebuilt.keys()
        assert {str(k) for k in original if original[k] != rebuilt[k]} == {"backend-release.json"}
        print("PASS  Every backend module and migration matches the previous source build", flush=True)

    # Start with byte-verified public metadata and only the assets this test needs.
    site = output / "site"
    shutil.copytree(base, site)
    rows = inventory((site / RELEASE).read_bytes())
    for asset in (build / "baseline").rglob("*"):
        name = asset.relative_to(build / "baseline").as_posix()
        if asset.is_file() and name in rows and not (site / name).exists():
            verify(rows, name, asset.read_bytes())
            (site / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(asset, site / name)
    env = {**os.environ, "PYTHONPATH": str(build / "backend/packages")}
    for suite in ("test_viewer_apps.py", "test_app_previews.py", "test_component_sources.py"):
        sp.run([sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests", "-p", suite],
               cwd=host, env=env, check=True)
    sp.run(["node", "--test", "tests/office-file-associations.test.mjs"], cwd=host, check=True)
    before = digests(output)
    apply_delta(output, package)
    rows = inventory((site / RELEASE).read_bytes())
    for path in site.rglob("*"):
        if path.is_file() and path != site / RELEASE:
            verify(rows, path.relative_to(site).as_posix(), path.read_bytes())
    sp.run([sys.executable, "-B", host / "scripts/verify_viewer_apps.py", site, "--catalog",
            host / "apps/launchers.json"], check=True)
    applied = digests(output)
    apply_delta(output, package / "rollback")
    for name in receipt["newViewerFiles"]:
        (site / name).unlink()
    assert digests(output) == before
    print("PASS  The rollback archive restored every staged base file byte for byte", flush=True)
    apply_delta(output, package)
    assert digests(output) == applied
    # Keep the laboratory server's local source receipt in sync with its verified source package.
    shutil.copyfile(build / "backend/backend-release.json", output / "backend/backend-release.json")
    assert digests(output / "backend") == rebuilt
    shutil.copyfile(package / "release.json", output / "tested-package.json")
    shutil.copyfile(build / "source.json", output / "source.json")
    shutil.copytree(build / "review", output / "review")
    (output / "host").symlink_to(host, target_is_directory=True)
    print("PASS  Reapplied archived bytes for local browser tests. This directory has partial assets.")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Assertions are required")
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("build", "snapshot", "inputs", "package", "out"):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    smoke(args.build.resolve(), args.snapshot.resolve(), args.inputs.resolve(), args.package.resolve(), args.out.resolve())
