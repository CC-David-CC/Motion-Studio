# Preparing Motion Studio for WebOS

The signed-in build adds **Applications → Animation & Video → Motion Studio** for every signed-in account. Guests cannot launch it. The existing 21 restricted previews keep their grants. FFmpeg loads as a background tool when a user chooses MP4. Browser rendering, manual editing and file exports use no GPU Text credit.

## Build the update

Use a clean local commit with the locked Node dependencies installed. See [WebOS setup](WEBOS.md) for Python, PostgreSQL, Chromium, the source repositories and the public metadata snapshot. The release builder checks the SHA-256 of the exact prior viewer manifest and its source pins. Use a fresh output directory for each run.

Place the 17 source archives listed in [encoder-sources.json](../legal/encoder-sources.json) under `.lab/production/codec`. Each entry records the GitHub project, revision, target filename and expected SHA-256. Fetch each from `https://codeload.github.com/<owner>/<repo>/tar.gz/<revision>` or use the copies from the previous verified archive. Branch names can change. Only matching bytes pass. An alternative directory can be passed to `release.py` with `--encoder-sources`.

```sh
base=.lab/production
mkdir -p artifacts/production
python -B integration/assemble.py "$base/sources" "$base/build" --snapshot "$base/snapshot" --offline --candidate
python -B integration/release.py "$base/snapshot" "$base/build" artifacts/production/release
python -B integration/preflight.py artifacts/production/release "$base/snapshot" --gateway "$base/sources/scripts/app_previews.py"
python -B tests/candidate.py "$base/build" "$base/snapshot" "$base/sources" artifacts/production/release "$base/stage"
python -B tests/webos_ai.py "$base/stage" --paused --out artifacts/production/qa/paused
python -B tests/webos_ai.py "$base/stage" --out artifacts/production/qa/compute
python -B tests/qualify.py "$base/stage" --out artifacts/production/qa
node tests/verify.mjs artifacts/browser artifacts/production/qa
```

Run `npm test` first to prepare the reference videos. The isolated tests use a disposable PostgreSQL database and synthetic accounts. Use `tests/webos_ai.py --adapter` with a reviewed private worker bridge to exercise a real model and the disposable ledger. That mode needs connectivity to the worker.

## Verify and switch

- Keep `release.json`, `sources/`, the rollback and all QA evidence private. The three source bundles require the exact base commits. They preserve the local `webos/motion-studio` branches. The executable in `sources/render-text` belongs on the service host. The only public payload is the verified contents of `viewer-delta.tar`. The help dialog links to the bundled FFmpeg sources and licenses.
- Recheck the active viewer and authenticated service root under the shared WebOS cutover lock. Stage a new directory from the full base inventory. Check every digest and the preview gateway. The optional `--full` flag on preflight verifies a complete base. The test site has only the files exercised by the fixtures.
- The existing WebOS coordinator authenticates the account, quotes the price, reserves credit and settles the job. The bounded adapter receives a prompt on standard input and uses the host's existing private Qwen connection. Never supply a shared developer key or credentials to the viewer. Check the text worker, preserve image restrictions, and check for pending jobs before restarting the service.
- Save both original root configurations and the billing configuration. Switch the signed and public roots together under the lock. Verify both roots, protected routes, guest denial and signed-in launch. Test one quoted job and match its unique request and owner to a single posted Ledger operation. Validate a browser-exported MP4 locally.

## Recovery

Keep the prior immutable root. On failed activation restore both configurations and the original billing settings under the same lock, reload services and verify the old digest and protected routes. If a newer release has taken over, coordinate before changing anything. The offline rollback test restores the original bytes from `rollback/viewer-delta.tar` and removes only paths listed in `newViewerFiles`. Preserve documents, holds, completed jobs and Ledger history. Check pending requests by ID before considering another generation.
