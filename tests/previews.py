"""Check the proposed gateway with a temporary profile, no server or account."""

import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess as sp
import sys
from tempfile import TemporaryDirectory


def configured(name, file):
    spec = importlib.util.spec_from_file_location(name, file)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module.configured_apps


def verify_slots(build):
    review = build / "review/rehearsal.json"
    if not review.exists():
        return
    receipt = json.loads(review.read_text())
    profile = json.loads((build / "site/viewer-profile.json").read_text())
    before = receipt["previousPreviews"]
    if receipt.get("audience") == "signed-in":
        assert len(before) == 21 and profile["accountCanaries"] == before
        assert "motion-studio" not in before and "motion-studio" in profile["apps"]
        upstream = sp.check_output(["git", "--no-optional-locks", "-C", build / "host",
                                    "show", "HEAD^:scripts/app_previews.py"])
        assert upstream == (build / "backend/app_previews.py").read_bytes()
        for name, digest in receipt["proposedViewerFiles"].items():
            assert hashlib.sha256((build / "site" / name).read_bytes()).hexdigest() == digest
        print("PASS  Unchanged gateway and all 21 original private previews", flush=True)
        return
    after = before + ["motion-studio"]
    assert len(before) == 21 and len(set(after)) == 22 and profile["accountCanaries"] == after
    for name, digest in receipt["proposedViewerFiles"].items():
        assert hashlib.sha256((build / "site" / name).read_bytes()).hexdigest() == digest
    sys.path.insert(0, str(build / "backend/packages"))
    with TemporaryDirectory(prefix="motion-profile-") as temp:
        root = Path(temp)
        old = root / "old.py"
        old.write_bytes(sp.check_output(["git", "--no-optional-locks", "-C", build / "host",
                                         "show", "HEAD^:scripts/app_previews.py"]))
        upstream = configured("existing_previews", old)
        proposed = configured("proposed_previews", build / "backend/app_previews.py")

        def check(gateway, declared, ok, *, cache=False, setting=None):
            fixture = {**profile, "apps": list(dict.fromkeys(profile["apps"] + declared)),
                       "accountCanaries": declared, "offlineCache": cache}
            (root / "viewer-profile.json").write_text(json.dumps(fixture))
            try:
                actual = gateway(root, ",".join(declared if setting is None else setting))
            except ValueError:
                assert not ok, "Valid preview configuration refused"
            else:
                assert ok and actual == declared, "Invalid preview configuration accepted"

        check(upstream, before, True)
        check(upstream, after, False)
        check(proposed, before, True)
        check(proposed, after, True)
        check(proposed, after + ["extra"], False)
        check(proposed, before + ["extra"], False)
        check(proposed, after, False, setting=before)
        check(proposed, after, False, cache=True)
        check(proposed, before[:-1] + [before[0]], False)
    print("PASS  Existing 21 preview entries, dedicated extra slot, configuration and cache rules", flush=True)
