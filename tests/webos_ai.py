"""Exercise signed Motion Studio generation, actual queue, Ledger, Files and browser encoding."""
import argparse
import json
from pathlib import Path
import secrets
import subprocess as sp
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from lab import lab
from qualify import admit, button, export, field, launch, login, my_files_save, read, signed_release, verify

ROOT = Path(__file__).resolve().parents[1]
BRIEF = "Sun Path: explain solar power charging a battery. Use gold and a gentle reveal."
PROJECT = "Documents/solar-animation.motion.json"


def node(source, *args, stdin=None):
    return sp.check_output(["node", "--input-type=module", "-e", source, *args],
                           input=stdin, text=True, cwd=ROOT)


def charges(db):
    return db.execute("""
        SELECT r.id,p.state,o.status,o.amount,e.outcome
        FROM webos_compute.request r JOIN webos_compute.payment p USING (id)
        JOIN webos_compute.execution e USING (id)
        JOIN webos_ledger.operations o ON o.reference='gpu:'||r.id AND o.subject=r.owner
        ORDER BY r.submitted_at""").fetchall()


def run(page, origin, db, root, out, live, paused=False):
    requests, errors, submitted = [], [], []
    def intercept(route):
        req = route.request
        if not req.url.startswith(origin + "/"):
            errors.append("external request")
            return route.abort()
        path = urlsplit(req.url).path
        if path == "/gateway/use":
            fields = req.post_data_json
            requests.append(fields.get("operation"))
            if fields.get("operation") == "text-render":
                submitted.append({k:fields[k] for k in ("requestId","prompt","resource")})
        elif req.method == "POST":
            requests.append(path)
        return route.continue_()
    page.route("**/*", intercept)
    page.on("pageerror", lambda error: errors.append(str(error)[:120]))
    page.add_init_script(node("import {capturePixels} from './tests/frames.mjs';console.log('('+capturePixels+')()')"))
    # Unsigned requests to the gateway cannot create jobs or reserve credit.
    denied = page.request.post(origin + "/gateway/use", data={"operation": "text-render",
                               "resource": "gpu-text", "prompt": "Unsigned test"})
    assert denied.status in (400, 401, 403, 415), denied.status
    assert not charges(db)
    print("PASS  Unsigned request denied before queue or Ledger activity", flush=True)
    login(page, origin, "studio", secrets.token_urlsafe(18))
    admit(page, db, "studio")
    app = launch(page)
    ai = app.locator("[data-ai]")
    # Start with a signed, saved source file. The new result must stay separate.
    my_files_save(page, app, "original")
    original = read(page, "Documents/original.motion.json")
    assert original["doc"]["template"] == "cardboard"
    owner = db.execute("SELECT subject FROM webos_identity.account WHERE username='studio'").fetchone()[0]
    pending = "webos-compute-request:" + owner + ":llm"
    page.evaluate("k=>sessionStorage.setItem(k,'unrelated-job')", pending)
    button(app, "Create with AI").click()
    button(ai, "Solar").click()
    if paused:
        expect(ai.locator("[data-notice]")).to_contain_text("paused")
        expect(button(ai, "Generate")).to_be_disabled()
        page.screenshot(path=out / "paused.png")
        button(ai, "Cancel").click()
        field(app, "Headline").fill("Manual editing still works")
        button(app, "Save to My Files").click()
        expect(app).to_have_attribute("aria-busy", "false")
        assert read(page, "Documents/original.motion.json")["doc"]["headline"] == "Manual editing still works"
        assert not submitted and not charges(db) and not errors
        print("PASS  Paused GPU Text blocks submissions and charges while manual editing and saving work", flush=True)
        return
    expect(ai.locator("[data-notice]")).to_contain_text("Insufficient balance")
    expect(button(ai, "Generate")).to_be_disabled()
    assert not charges(db)
    button(ai, "Cancel").click()
    db.execute("SELECT webos_ledger.signup_credit(%s)", (owner,))
    balance = lambda: int(db.execute("SELECT webos_ledger.compute_available(%s)", (owner,)).fetchone()[0])
    initial = balance()
    assert initial > 0
    print("PASS  No credit blocks generation before submission", flush=True)
    button(app, "Create with AI").click()
    expect(ai.locator("[data-notice]")).to_contain_text("Price per request 1 CC.")
    expect(ai.locator("[data-model-wrap]")).to_be_hidden()
    field(ai, "Describe your animation").fill(BRIEF)
    ai.locator("[data-genre]").select_option("solar")
    ai.locator("[data-dimensions]").select_option("970x250")
    ai.locator("[data-seconds]").select_option("4")
    page.screenshot(path=out / "price.png")
    mode = root / "test-mode"
    if not live:
        mode.write_text("delay")
    button(ai, "Generate").click()
    if not live:
        page.wait_for_function("k=>sessionStorage.getItem(k)", arg=pending+":motion-studio")
        button(ai, "Stop waiting").click()
        expect(ai).to_be_hidden()
        button(app, "Create with AI").click()
        button(ai, "Check request").click()
    expect(button(ai, "Edit animation")).to_be_visible(timeout=135000 if live else 15000)
    expect(ai.locator("[data-notice]")).to_contain_text("Available balance")
    assert page.evaluate("k=>sessionStorage.getItem(k)", pending) == "unrelated-job"
    assert page.evaluate("k=>sessionStorage.getItem(k)", pending+":motion-studio") is None
    assert requests.count("text-render") == 1 and requests.count("compute-status") >= 1
    job, = charges(db)
    assert job[1:] == ("charged","posted",1,"done") and balance() == initial-1
    page.screenshot(path=out / "generated.png")
    print("PASS  One signed text request, one matching charge, isolated pending IDs", flush=True)
    if live:
        usage = (json.loads((root / "usage.json").read_text()) if live == "api"
                 else {"transport": "installed WebOS text adapter", "ledgerCharges": 1})
        (out / "usage.json").write_text(json.dumps(usage))
        print("PASS  Live worker", usage, flush=True)
    else:
        # Resubmit the same job ID and exact payload. The queue must serve the
        # existing outcome and leave both balance and request count unchanged.
        # A replay belongs only in this deterministic local test.
        result = page.evaluate("""async fields=>{
            const {files}=await serverFileContext();
            return files.request('text-render',fields);
        }""", submitted[0])
        assert result["job"] == job[0] and result["state"] == "done"
        assert charges(db) == [job] and balance() == initial-1
        print("PASS  Replayed job ID reuses the same receipt", flush=True)
    button(ai, "Edit animation").click()
    expect(app.locator("[data-state]")).to_have_text("Unsaved changes")
    expect(app.locator("[data-template=solar]")).to_have_attribute("aria-current", "true")
    my_files_save(page, app, "solar-animation")
    saved = read(page, PROJECT)
    project = saved["doc"]
    assert project["duration"] == 4 and project["size"] == "970x250"
    assert project["template"] == "solar" and project["asset"] is None and not project["url"]
    assert BRIEF not in json.dumps(project)
    assert read(page, "Documents/original.motion.json") == original
    button(page, "Close").click()
    expect(app).to_have_count(0)
    app = launch(page)
    button(app, "Open project").click()
    button(app, "Open from My Files").click()
    button(page, "Open folder Documents").click()
    button(page, "Choose file solar-animation.motion.json").click()
    expect(field(app, "Headline")).to_have_value(project["headline"])
    expect(app).to_have_attribute("aria-busy","false")
    before = len(requests)
    assert json.loads(export(page, app, out, "json").read_bytes()) == project
    export(page, app, out, "html")
    export(page, app, out, "png")
    page.evaluate("window.capture={}")
    video = export(page, app, out, "mp4")
    assert not set(requests[before:]).intersection({"text-render","image-render","/gateway/upload"})
    samples = page.evaluate("window.capture['970x250']")
    result = node("""
        import {verifyVideo,writeReference} from './tests/frames.mjs';
        let data='';
        for await (const chunk of process.stdin) data+=chunk;
        const {project,samples}=JSON.parse(data);
        await writeReference(process.argv[1],project,samples);
        console.log(JSON.stringify(await verifyVideo(process.argv[2])));
    """, str(out), str(video), stdin=json.dumps(dict(project=project,samples=samples)))
    (out / "verified.json").write_text(result)
    assert json.loads(result)["frames"] == 120
    print("PASS  Independent My Files save and reopen, HTML, PNG and 120 verified browser video frames", flush=True)
    if not live:
        button(app, "Create with AI").click()
        button(ai, "Solar").click()
        ai.locator("[data-genre]").select_option("solar")
        for flag, message, states in [
            ("fail", "released", ("released","released",1,"failed")),
            ("invalid", "unusable", ("charged","posted",1,"done")),
        ]:
            mode.write_text(flag)
            button(ai, "Generate").click()
            expect(ai.locator("[data-feedback]")).to_contain_text(message,timeout=16000)
            assert charges(db)[-1][1:] == states
            assert read(page, PROJECT) == saved
            expect(field(app, "Headline")).to_have_value(project["headline"])
        assert len(charges(db)) == 3 and balance() == initial-2
        if signed_release(page):
            button(ai, "Cancel").click()
            expect(ai).to_be_hidden()
            button(page, "Session: studio").click()
            button(page, "Sign out").click()
            expect(page.locator(".motion-studio")).to_have_count(0)
            expect(button(page, "Session: Anon")).to_be_visible()
            print("PASS  Signing out closes the editor", flush=True)
        else:
            db.execute("DELETE FROM webos_files.app_preview WHERE app='motion-studio' AND subject=%s", (owner,))
            page.evaluate("refreshPreviewApps()")
            expect(ai).to_be_hidden()
            expect(page.locator(".window:has(.motion-studio)")).to_have_attribute("inert","")
            print("PASS  Revoking preview admission dismisses the active AI dialog", flush=True)
        print("PASS  Resume without resubmission, release on worker failure, invalid answer keeps draft", flush=True)
    assert not errors, errors


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Assertions are required")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("build",type=Path)
    parser.add_argument("--out",type=Path,default=Path("artifacts/webos-ai"))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--adapter", type=Path, help="Exercise a trusted WebOS text worker with one synthetic brief")
    mode.add_argument("--paused", action="store_true", help="Test the paused GPU service policy")
    mode.add_argument("--live",action="store_true",help="One paid synthetic test using a key from stdin")
    args = parser.parse_args()
    build = args.build.resolve(strict=True)
    out = args.out.resolve()
    out.mkdir(mode=0o700,parents=True,exist_ok=True)
    verify(build)
    key = sys.stdin.read().strip() if args.live else None
    if args.live and not key:
        parser.error("Provide a test key via stdin")
    adapter = args.adapter.resolve(strict=True) if args.adapter else None
    with lab(build,compute=True,live_key=key,paused=args.paused,adapter=adapter) as (origin,db,root), sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width":1370,"height":850})
        page.set_default_timeout(9000)
        try:
            run(page,origin,db,root,out,"api" if args.live else adapter,args.paused)
        except Exception:
            page.screenshot(path=out / "failure.png")
            raise
        finally:
            browser.close()
    print("PASS  Temporary test identities and ledger removed")
