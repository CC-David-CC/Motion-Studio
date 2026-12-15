# WebOS integration and rollback

Motion Studio is a file-backed API 2 editor. Its launcher is **Applications → Animation & Video → Motion Studio**. The integration follows the [WebOS app template](https://github.com/CC-David-CC/general-webos-app-templates/tree/59b5b4d28dee5ca56870f86995040bb46e2457f351fb8ca9e1abcdb8b2d8c062). The app ID is `motion-studio` and the component path is `apps/motion-studio`. The source is an independent SHA-256 Git repository.

**Local preview only.** The helper scripts have no deploy command. They create disposable copies, a private viewer build and a local backend package. The full-catalog rehearsal carries only the subset of browser assets needed by the tests. Never replace a site, launcher catalog or live backend with a fixture directory.

## Interface with the desktop

| Responsibility | Contract |
| --- | --- |
| Launcher | Signed-in account, visible after preview admission. Guests can use the independent offline edition. FFmpeg is a background tool. |
| Window | `mount(host)` returns the view, lifecycle and cleanup functions. Closing a dirty document asks before discard. Disposal stops work, closes the worker, revokes download URLs and releases listeners. |
| Files | A version 1 UTF-8 `.motion.json` is the entire project. The signed Files service owns identity, revision history, storage limits and the account namespace. No Motion Studio database, media directory or service is required. |
| Open | Double-click a project in My Files or use **Open → Open from My Files**. A second open focuses the existing document. An existing Text Editor route remains available. Regular JSON keeps its previous association. |
| Save | First save asks for a folder and name. Later saves pass the bound hash and accepted revision. A stale save keeps the draft. **Save as in My Files** creates a separate document. An uncertain write is checked against saved bytes before changing the binding. |
| Device | A local project or image enters through a file picker or drag and drop. Exports are device downloads. A portable project contains no account identifier, access grant or server path. |
| Video | The editor calls `host.tools.createFFmpeg()` for an MP4 export. The real [WebOS engine](https://github.com/CC-David-CC/engine-ffmpeg/tree/f076ef7e2a765721c9e858bf6c737f0d0c5391bb) starts a browser worker. The host serves static tool assets. Rendering uses no gateway command, server FFmpeg or AI service. |

The desktop provides the tool loader. The sampled public catalog did not register its FFmpeg bundle. [The viewer addition](../integration/viewer.mjs.in) resolves the existing engine's two worker imports to hashed same-origin files and compares dependency integrity before registering the tool. It skips registration if a tool is already present. Recheck that tool's contract if the deployment has since gained one.

## Reproduce a disposable preview

Run from a committed Motion Studio checkout as an ordinary Linux user. Use Git with SHA-256 support, Node.js 24, npm, Python 3.12 and PostgreSQL 18 client and server programs on PATH. The required PostgreSQL commands include `initdb`, `pg_ctl`, `postgres` and `psql`. No running database is needed.

```sh
mkdir -p .lab
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install playwright==1.56.0
python -m playwright install chromium --only-shell
python -B integration/prepare.py .lab/sources
python -B integration/assemble.py .lab/sources .lab/preview
python -m pip install -r .lab/preview/backend/backend-requirements.lock
python -B tests/qualify.py .lab/preview --out artifacts/webos
```

- Choose new source and build directories for each preparation or assembly. The scripts refuse to replace an existing directory. Preparation reads the pinned upstream WebOS parent and fetches the selected workspaces, gateway and tool inputs from their GitHub repositories.
- If an initialized checkout already contains the pinned objects, pass it directly in place of `.lab/sources`. Alternatively use `--cache /path/to/WebOS` with the preparation script. Shared clones depend on their original object stores.
- With the Git objects and npm cache available, `--offline` on preparation restricts it to the supplied caches. On assembly it restricts npm to its cache. Install Python, the pinned dependencies and both Playwright browser versions before disconnecting.
- Both scripts default to `--profile release`, the tested overlay parent. Use `--profile template` on both for the original template baseline or `--profile base` for the earlier release parent. Use `--profile routing` to reproduce the previous routing overlay in the pin table. Each creates a development-only `files-preview` viewer.
- The test creates a loopback gateway, a temporary issuer and a PostgreSQL cluster accessible over a private Unix socket. It creates synthetic accounts, restricts admission to the fixture and removes the temporary identity, session and database state on exit. Test evidence is kept in the selected output folder.

## Try My Files by hand

After building a fixture, use a graphical Linux session with the same Python environment. Install the visible Chromium build once, then use the second command whenever you want to try the desktop.

```sh
python -m playwright install chromium
python -B tests/drive.py .lab/preview
```

The [manual preview](../tests/drive.py) opens Chromium, creates a temporary local account and launches the editor. It blocks nonlocal browser requests. Change the headline, choose **Save**, pick **Documents**, and save the project. Close the editor window inside WebOS. Use **Applications → System Tools → Files** and double-click the project to bring it back.

**Export → Project file** keeps an editable copy on your real computer. Wait for the terminal to print the saved path in `artifacts/exports/studio-…/`. Successive exports with the same name receive a number. The `--downloads` option changes the parent folder. Closing the browser or pressing Ctrl+C in the terminal removes the temporary desktop, account and My Files contents. Only exported files survive. Use test data.

## Rehearse against the larger catalog

The [public release record](https://ksu.codes/viewer-release.json) contains a base parent and subsequent overlays. The tested overlays included newer Desktop, Files and account sources, followed by a change to two drawing applications. The [pin table](VERIFICATION.md#source-revisions) records the exact sample. The code checks both the overlay and the published file hashes.

```sh
python -B integration/snapshot.py .lab/metadata
python -B integration/assemble.py .lab/sources .lab/rehearsal --snapshot .lab/metadata --offline
python -B tests/qualify.py .lab/rehearsal --out artifacts/rehearsal
npm run verify -- artifacts/browser artifacts/rehearsal
```

Only the first command reads the site. It uses public HTTPS GETs without login. The last command uses the reference generated by `npm test` in the repository root. Keep the metadata and results private. If an upstream release changes, compare the new effective pins and file hashes before updating the integration. Save an existing verified snapshot to repeat the same experiment offline.

The rehearsal first reproduces the published Files bundle. It changes the launcher in the shipped desktop copy, preserving menu additions from earlier releases. It replaces the Files entry and adds the editor and background tool. It retains unrelated catalog entries, the prior preview list and the other viewer profile settings. KSU's full application payloads are unnecessary for this scoped check.

**Preview capacity matters.** The sampled viewer had all 21 preview slots in use. The matching `scripts/app_previews.py` rejects a 22nd entry. In the snapshot rehearsal only, the disposable parent accepts one additional entry if Motion Studio is included. The tests verify the old list, the new list and rejection of mismatched, cached, duplicate or unrelated expanded profiles. The proposed extra slot needs operator review for a future deployment. Do not remove an existing preview to make room.

Inspect `.lab/rehearsal/review/` for `rehearsal.json`, `desktop.patch` and `webos.patch`. They describe the local experiment, changed bundle hashes, base hashes and source changes. The patches refer to private fixture commits. For a release, rebuild and repin in the maintained repositories.

## Before any future release

1. Obtain separate deployment approval. Capture the current viewer, backend, profile, cache state, immutable source pins and the prior set of preview grants. Recheck the effective release overlays, preview limit, Files association rules and availability of the shared FFmpeg tool.
2. Review the Desktop registration, new component lock, Files changes and any required preview slot change. Build the maintained full release with the reviewed Desktop and app commits. Preserve existing apps, overlays, protected routes, unrelated preview IDs, guest behavior, cache policy and file associations. Produce new viewer and backend receipts, matching inventories and checksums.
3. Review the [third-party notices](../legal/NOTICE.txt), upstream build recipe and corresponding source distribution for the FFmpeg and x264 binaries before distributing them. The repository contains a dependency lock and build recipe. Compiled engine binaries are local build outputs.
4. Coordinate `accountCanaries` with `WEBOS_ACCOUNT_CANARIES`, the online-only viewer profile and admission for explicitly approved immutable account subjects. Test guest, unenrolled, enrolled and revoked states in staging. No app-specific schema change or account migration is needed for Motion Studio.
5. Check the complete deployed browser matrix, quotas, worker startup, project recovery, the seven sizes and export cancellation on the intended devices. Observe startup, denied operations, save conflicts and browser memory. Keep document content, file paths, access tokens and account credentials out of diagnostics.

## Rollback

Restrict new access to Motion Studio if a release fails. Preserve existing project files and accepted revisions. Restore the last compatible viewer, catalog, backend, preview configuration and cache policy together. Restore previous preview membership, confirm that unrelated applications still launch and check fresh sign-in and already-open windows. Retain a way to open or download existing `.motion.json` projects. The standalone editor can read them offline. No project table needs to be dropped or migrated.
