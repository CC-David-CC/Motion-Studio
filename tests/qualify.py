"""Run a signed-in WebOS exercise with only local fixture accounts and files."""

import argparse
import base64
from collections import Counter
import hashlib
import json
from pathlib import Path
import secrets
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from lab import lab
from previews import verify_slots

APP = "motion-studio"
PROJECT = "Documents/cardboard-studio.motion.json"


def verify(build):
    source = json.loads((build / "source.json").read_bytes())
    receipt = json.loads((build / "site/viewer-build.json").read_bytes())
    catalog = json.loads((build / "site/assets/desktop/apps.json").read_bytes())
    lock = json.loads((build / "host/component-sources.json").read_bytes())["components"]["apps/motion-studio"]
    assert lock["objectFormat"] == "sha256" and lock["commit"] == source["app"]
    assert receipt["motionStudio"]["sourceCommit"] == source["app"]
    assert receipt["motionStudio"]["toolCommit"] == source["engine"]
    if (build / "tested-package.json").exists():
        package = json.loads((build / "tested-package.json").read_bytes())
        manifest = (build / "site/viewer-release.json").read_bytes()
        assert hashlib.sha256(manifest).hexdigest() == package["release"]
        assert hashlib.sha256((build / "backend/app_previews.py").read_bytes()).hexdigest() == package["gatewaySHA256"]
        assert "developmentOnly" not in receipt and receipt["backgroundTools"] == ["ffmpeg"]
        assert receipt["appOverlays"][-1]["parentCommit"] == package["parent"]
        assert receipt["apps"].count(APP) == 1 and "ffmpeg" not in receipt["apps"]
    else:
        assert receipt["developmentOnly"] and receipt["profile"] == "files-preview"
    selected = {}
    for name, files in [
        (APP, {"index.mjs", "OFL.txt", "fflate-LICENSE.txt"}),
        ("ffmpeg", {"index.mjs", "workers/engine.mjs", "ffmpeg-core.js", "ffmpeg-core.wasm", "NOTICE.txt", "GPL-2.txt"}),
    ]:
        app, = [a for a in catalog["apps"] if a["id"] == name]
        assert set(app["files"]) == files
        folder = (build / "site" / app["path"]).parent
        assert {str(p.relative_to(folder)) for p in folder.rglob("*") if p.is_file()} == files
        for file, entry in app["files"].items():
            data = (folder / file).read_bytes()
            assert len(data) == entry["bytes"] and hashlib.sha256(data).hexdigest() == entry["sha256"]
            if name == APP:
                assert data == (build / "host/apps/motion-studio/dist/app" / file).read_bytes()
            if file == "ffmpeg-core.wasm":
                assert entry["sha256"] == "9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7"
        selected[name] = app["path"]
    print("PASS  Pinned desktop preview, editor and shared FFmpeg inventory", flush=True)
    return selected


def button(scope, text):
    return scope.get_by_role("button", name=text, exact=True)


def field(scope, text):
    return scope.get_by_role("textbox", name=text, exact=True)


def login(page, origin, username, password, register=True):
    page.goto(origin)
    button(page, "Session: Anon").click()
    action = "Register" if register else "Sign in"
    button(page, action).click()
    field(page, "Username").fill(username)
    field(page, "Password").fill(password)
    if register:
        field(page, "Confirm password").fill(password)
    button(page, action).click()
    expect(button(page, "Session: " + username)).to_be_visible(timeout=20000)


def signed_release(page):
    page.wait_for_function("!!window.CODI_VIEWER_PROFILE")
    return page.evaluate("!window.CODI_VIEWER_PROFILE.accountCanaries.includes('motion-studio')")


def admit(page, db, username):
    if signed_release(page):
        assert not db.execute("SELECT 1 FROM webos_files.app_preview WHERE app='motion-studio'").fetchone()
        return
    db.execute("""INSERT INTO webos_files.app_preview(app, subject)
                  SELECT 'motion-studio', subject FROM webos_identity.account WHERE username=%s""", (username,))
    page.evaluate("refreshPreviewApps()")


def launch(page):
    button(page, "Applications").click()
    page.get_by_role("menuitem", name="Animation & Video", exact=True).hover()
    page.get_by_role("menuitem", name="Motion Studio", exact=True).click()
    app = page.locator(".motion-studio")
    expect(app).to_have_attribute("data-ready", "true", timeout=12000)
    return app


def read(page, path=PROJECT):
    return page.evaluate("""async path => {
        const {files}=await serverFileContext();
        try {
            const file=await files.read(path);
            return {doc:JSON.parse(new TextDecoder().decode(file.data)), hash:file.sha256};
        } catch (error) { return {status:error.status}; }
    }""", path)


def my_files_save(page, app, name=None, save_as=False):
    if save_as:
        button(app, "Open project").click()
        button(app, "Save as in My Files").click()
    else:
        button(app, "Save to My Files").click()
    button(page, "Open folder Documents").click()
    button(page, "Use this folder").click()
    if name:
        field(page, "File name").fill(name)
    button(page, "Save").click()
    expect(app).to_have_attribute("aria-busy", "false")


def open_project(page, app):
    button(app, "Open project").click()
    button(app, "Open from My Files").click()
    button(page, "Open folder Documents").click()
    button(page, "Choose file " + Path(PROJECT).name).click()
    expect(app).to_have_attribute("aria-busy", "false")


def export(page, app, folder, kind):
    button(app, "Export").click()
    app.locator(f'[data-format="{kind}"]').click()
    with page.expect_download(timeout=90000) as event:
        app.locator('[data-cmd="render"]').click()
    result = event.value
    assert result.suggested_filename.endswith("." + kind)
    result.save_as(folder / result.suggested_filename)
    button(app, "Done").click()
    return folder / result.suggested_filename


def images(page, app, out):
    # Use the built-in artwork thumbnail so the test needs no photo or fixture file.
    encoded = app.locator(".thumb canvas").first.evaluate("c => c.toDataURL('image/png').split(',')[1]")
    app.locator("[data-open-image]").set_input_files({
        "name": "device.png", "mimeType": "image/png", "buffer": base64.b64decode(encoded)})
    label = app.locator(".asset-label")
    expect(label).to_be_visible()
    expect(label).to_contain_text("device.png")
    button(app, "Restore template artwork").click()
    expect(label).to_be_hidden()
    page.evaluate("""async encoded => {
        const {files}=await serverFileContext();
        const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
        await files.write('Documents/picture.png',bytes,null,{previousRevision:null});
    }""", encoded)
    button(app, "Image from My Files").click()
    button(page, "Open folder Documents").click()
    button(page, "Choose file picture.png").click()
    expect(label).to_be_visible()
    expect(label).to_contain_text("picture.png")
    button(app, "Save to My Files").click()
    expect(app).to_have_attribute("aria-busy", "false")
    embedded = read(page)["doc"]["asset"]
    assert embedded["name"] == "picture.png" and embedded["src"].startswith("data:image/webp;base64,")
    button(page.locator(".window:has(.motion-studio)"), "Close").click()
    expect(app).to_have_count(0)
    app = launch(page)
    open_project(page, app)
    expect(app.locator(".asset-label")).to_contain_text("picture.png")
    app.screenshot(path=out / "imported.png")
    print("PASS  Device and My Files artwork import, restore and reopen under WebOS image policy", flush=True)



def from_files(page, out):
    button(page, "Applications").click()
    page.get_by_role("menuitem", name="System Tools", exact=True).hover()
    page.get_by_role("menuitem", name="Files", exact=True).click()
    view = page.locator(".webos-files-browser")
    view.locator('[title="Documents"]').first.dblclick()
    selected = view.locator('[title="cardboard-studio.motion.json"]').first
    selected.dblclick()
    app = page.locator(".motion-studio")
    expect(app).to_have_attribute("data-ready", "true", timeout=15000)
    expect(field(app, "Headline")).to_have_value("Other edit")
    expect(app.locator("[data-state]")).to_have_text("Saved in My Files")
    window = page.locator(".window:has(.motion-studio)")
    expect(window.locator(".caption-text")).to_contain_text("cardboard-studio.motion.json")
    field(app, "Headline").fill("Still open")
    # Bring the Files window forward without opening another account session.
    page.evaluate("""() => {
      const id=document.querySelector('.window:has(.webos-files)').dataset.window;
      for (const d of desktopLab.surfaces.values()) {
        const w=d.windows.find(w=>String(w.id)===id);
        if (w) { d.activateWindow(w); return; }
      }
      throw Error("Files window missing.");
    }""")
    selected.dblclick()
    expect(page.locator('.window.focused .motion-studio')).to_be_visible()
    expect(app).to_have_count(1)
    expect(field(app, "Headline")).to_have_value("Still open")
    button(app, "Save to My Files").click()
    expect(app).to_have_attribute("aria-busy", "false")
    assert read(page)["doc"]["headline"] == "Still open"
    page.screenshot(path=out / "opened-from-files.png")
    print("PASS  My Files double-click, window reuse and save to original path", flush=True)
    images(page, app, out)


def exercise(browser, origin, db, paths, out):
    errors, assets, external = [], [], []
    denials, network_console = [], []
    def tab():
        page = browser.new_page(viewport={"width": 1360, "height": 850})
        page.set_default_timeout(9500)
        def record_response(r):
            if r.status < 400:
                return
            path = urlsplit(r.url).path
            fields = r.request.post_data_json if path == "/gateway/use" else {}
            denials.append((r.status, path, fields.get("operation"), fields.get("path")))

        def console(message):
            if message.type != "error":
                return
            path = urlsplit(message.location["url"]).path
            if message.text.startswith("Failed to load resource:") and path in ("/gateway/use", "/gateway/upload"):
                network_console.append(path)
            else:
                errors.append(message.text[:180])

        page.on("response", record_response)
        page.on("pageerror", lambda e: errors.append(str(e)[:180]))
        page.on("console", console)

        def intercept(route):
            url = route.request.url
            if url.startswith(origin + "/"):
                assets.append(urlsplit(url).path)
                return route.continue_()
            external.append(urlsplit(url).hostname)
            return route.abort()
        page.route("**/*", intercept)
        return page

    page = tab()
    try:
        password = secrets.token_urlsafe(18)
        page.goto(origin)
        released = signed_release(page)
        assert page.request.get(origin + "/" + paths[APP]).status == (200 if released else 403)
        button(page, "Applications").click()
        page.get_by_role("menuitem", name="Animation & Video", exact=True).hover()
        expect(page.get_by_role("menuitem", name="Motion Studio", exact=True)).to_have_count(0)
        expect(page.get_by_role("menuitem", name="FFmpeg", exact=True)).to_have_count(0)
        page.keyboard.press("Escape")
        login(page, origin, "alex", password)
        button(page, "Applications").click()
        page.get_by_role("menuitem", name="Animation & Video", exact=True).hover()
        expect(page.get_by_role("menuitem", name="Motion Studio", exact=True)).to_have_count(1 if released else 0)
        expect(page.get_by_role("menuitem", name="FFmpeg", exact=True)).to_have_count(0)
        page.keyboard.press("Escape")
        print("PASS  Guest hidden, signed-in launcher visible without a preview grant" if released else
              "PASS  Guest and unenrolled menus exclude Motion Studio", flush=True)
        admit(page, db, "alex")
        app = launch(page)
        app.screenshot(path=out / "desktop.png")
        assert not any("/apps/ffmpeg/" in p for p in assets)
        field(app, "Headline").fill("Make it take")
        my_files_save(page, app)
        expect(app.locator(".toast")).to_contain_text(PROJECT)
        first = read(page)
        assert first["doc"]["headline"] == "Make it take" and first["doc"]["version"] == 1
        field(app, "Headline").fill("From flat to")
        button(app, "Save to My Files").click()
        expect(app).to_have_attribute("aria-busy", "false")
        second = read(page)
        assert first["hash"] != second["hash"] and second["doc"]["headline"] == "From flat to"
        print("PASS  Registration, launcher and signed My Files create/update", flush=True)

        field(app, "Headline").fill("Unsaved")
        button(page, "Close").click()
        button(page, "Cancel").click()
        expect(field(app, "Headline")).to_have_value("Unsaved")
        button(app, "Undo").click()
        button(page, "Close").click()
        expect(app).to_have_count(0)
        app = launch(page)
        open_project(page, app)
        expect(field(app, "Headline")).to_have_value("From flat to")
        expect(app.locator("[data-state]")).to_have_text("Saved in My Files")
        page.set_viewport_size({"width": 375, "height": 730})
        expect(app).to_have_css("width", "375px")
        assert app.evaluate("el => el.scrollWidth <= el.clientWidth")
        button(app, "Edit design").click()
        expect(field(app, "Headline")).to_be_visible()
        button(app, "Close inspector").click()
        app.screenshot(path=out / "mobile.png")
        page.set_viewport_size({"width": 1360, "height": 850})
        print("PASS  Dirty close cancellation, undo, reopen and narrow WebOS layout", flush=True)

        html = export(page, app, out, "html")
        assert "motion-data" in html.read_text()
        assert not any("/apps/ffmpeg/" in p for p in assets)
        start = len(assets)
        mp4 = export(page, app, out, "mp4")
        assert mp4.read_bytes()[4:8] == b"ftyp"
        fetched = assets[start:]
        assert any(p.endswith("/workers/engine.mjs") for p in fetched)
        assert any(p.endswith("/ffmpeg-core.wasm") for p in fetched)
        assert not any(p.startswith(("/gateway/use", "/gateway/upload")) for p in fetched), fetched
        print("PASS  HTML and MP4 using the WebOS FFmpeg worker, no render or upload request", flush=True)

        # A second writer changes the saved bytes while the visible view owns a draft.
        field(app, "Headline").fill("Keep this")
        page.evaluate("""async path => {
            const {files}=await serverFileContext(), current=await files.read(path);
            const doc=JSON.parse(new TextDecoder().decode(current.data));
            doc.headline="Other edit";
            await files.write(path,new TextEncoder().encode(JSON.stringify(doc)),current.sha256,
                {previousRevision:current.acceptedRevision??null});
        }""", PROJECT)
        button(app, "Save to My Files").click()
        expect(app.locator(".toast")).to_contain_text("Save as")
        assert read(page)["doc"]["headline"] == "Other edit"
        expect(field(app, "Headline")).to_have_value("Keep this")
        my_files_save(page, app, "rescued", True)
        assert read(page, "Documents/rescued.motion.json")["doc"]["headline"] == "Keep this"
        print("PASS  Stale save retains the draft, Save as preserves both projects", flush=True)

        other = tab()
        login(other, origin, "blair", secrets.token_urlsafe(18))
        admit(other, db, "blair")
        launch(other)
        assert read(other).get("status") == 404
        assert read(other, "Documents/rescued.motion.json").get("status") == 404
        other.close()
        fresh = tab()
        login(fresh, origin, "alex", password, False)
        app = launch(fresh)
        open_project(fresh, app)
        expect(field(app, "Headline")).to_have_value("Other edit")
        button(fresh, "Close").click()
        expect(app).to_have_count(0)
        try:
            from_files(fresh, out)
        except Exception:
            fresh.screenshot(path=out / "files-failure.png")
            raise
        if released:
            assert "/" + paths[APP] in assets
            assert not any(p.startswith("/app-previews/") and p.endswith(paths[APP]) for p in assets)
            assert not db.execute("SELECT 1 FROM webos_files.app_preview WHERE app='motion-studio'").fetchone()
            print("PASS  Both registered accounts opened the production bundle without preview grants", flush=True)
        else:
            # Exercise the actual enrolled asset route again after the fixture loses its grant.
            asset = next(p for p in reversed(assets) if p.startswith("/app-previews/") and p.endswith(paths[APP]))
            assert fresh.request.get(origin + asset).status == 200
            db.execute("""DELETE FROM webos_files.app_preview WHERE app='motion-studio'
                          AND subject=(SELECT subject FROM webos_identity.account WHERE username='alex')""")
            assert fresh.request.get(origin + asset).status == 403
            fresh.evaluate("refreshPreviewApps()")
            expect(fresh.locator(".window:has(.motion-studio)")).to_have_attribute("inert", "")
            print("PASS  Revocation blocks the enrolled asset route and disables the open editor", flush=True)
        fresh.close()
        # Each fresh desktop probes its optional panel layout. The two
        # cross-account reads and the stale upload must fail in exactly this way.
        expected = [(404, "/gateway/use", "version", "WebOS Settings.json")] * 3 + [
            (409, "/gateway/upload", None, None),
            (404, "/gateway/use", "read-binary", PROJECT),
            (404, "/gateway/use", "read-binary", "Documents/rescued.motion.json"),
        ]
        assert Counter(denials) == Counter(expected), denials
        assert not (Counter(network_console) - Counter(item[1] for item in denials)), network_console
        assert not errors, errors
        assert not external, external
        print("PASS  Independent accounts, fresh sign-in, expected denials only, no external requests", flush=True)
    except Exception:
        if not page.is_closed():
            page.screenshot(path=out / "failure.png")
        print("Browser errors", errors[:6], "External hosts", external, flush=True)
        raise


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without Python optimization so assertions execute")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("build", type=Path)
    parser.add_argument("--out", type=Path, default=Path("artifacts/webos"))
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    build = args.build.resolve(strict=True)
    paths = verify(build)
    verify_slots(build)
    with lab(build) as (origin, db, _), sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            print("Chromium", browser.version, "PostgreSQL", db.info.server_version, flush=True)
            exercise(browser, origin, db, paths, args.out)
        finally:
            browser.close()
    print("PASS  Local preview stopped, temporary cluster and identities removed")
