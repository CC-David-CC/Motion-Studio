"""Open a temporary desktop to try Motion Studio and signed My Files offline."""

import argparse
from contextlib import contextmanager
from pathlib import Path
import re
import secrets
import signal
import tempfile

from playwright.sync_api import Error as BrowserError, sync_playwright

from lab import lab
from qualify import admit, launch, login, verify


def download_to(folder, download):
    name = download.suggested_filename
    if not re.fullmatch(r"[a-z0-9-]+[.](?:motion[.]json|html|mp4|png|zip)", name):
        print("Skipped an unrecognized download. Use the Motion Studio export menu.", flush=True)
        return
    stem, extension = name.split(".", 1)
    target = folder / name
    number = 1
    while target.exists():
        number += 1
        target = folder / f"{stem}-{number}.{extension}"
    download.save_as(target)
    print("Saved", target, flush=True)


@contextmanager
def session(build, downloads):
    if not __debug__:
        raise RuntimeError("Run the fixture without Python optimization")
    verify(build)
    downloads.mkdir(parents=True, exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix="studio-", dir=downloads))
    print("This is a local test account. My Files is cleared when you exit.", flush=True)
    print("Use Export → Project file to keep your work in", folder, flush=True)
    with lab(build) as (origin, db, _), sync_playwright() as pw:
        browser = pw.chromium.launch(headless=False, handle_sigint=False, args=["--start-maximized"])
        try:
            context = browser.new_context(accept_downloads=True, no_viewport=True, service_workers="block")

            def local_only(route):
                if route.request.url.startswith(origin + "/"):
                    return route.continue_()
                print("External link blocked in the offline preview.", flush=True)
                return route.abort()

            context.route("**/*", local_only)
            page = context.new_page()
            page.on("download", lambda download: download_to(folder, download))
            login(page, origin, "studio", secrets.token_urlsafe(18))
            admit(page, db, "studio")
            app = launch(page)
            print("Ready. Close the browser window to finish.", flush=True)
            yield page, app, folder
        finally:
            if browser.is_connected():
                browser.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("build", type=Path, help="Existing local preview from integration/assemble.py")
    parser.add_argument("--downloads", type=Path, default=Path("artifacts/exports"))
    args = parser.parse_args()
    # A signal raised inside Playwright's dispatcher can interrupt its cleanup.
    # Mark the request and let the current browser operation return normally.
    stopping = False

    def request_stop(*_):
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGINT, request_stop)
    signal.signal(signal.SIGTERM, request_stop)
    with session(args.build.resolve(strict=True), args.downloads.resolve()) as (page, _, _):
        while not stopping and not page.is_closed():
            try:
                page.wait_for_timeout(250)
            except BrowserError:
                if not (page.is_closed() or stopping):
                    raise
    print("Temporary desktop stopped. Exported files are still on disk.")


if __name__ == "__main__":
    main()
