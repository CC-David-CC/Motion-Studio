# Motion Studio

Make a short interactive ad, a product demonstration or a visual explainer in a browser. Start with a miniature building, a portable speaker or a solar diagram. Edit the text and colors, move the artwork and set keyframes. Save an editable project, share a clickable HTML file or render an MP4 on your own device.

**Create with AI** turns a short prompt into an editable animation. Try “A forest green ad for Pine House, a sustainable cabin studio. Invite the viewer to lift the roof.” Choose an animation type or let the model pick a template. Review the preview, select **Edit animation**, then **Save** or **Export → MP4 video**. Rendering runs in the browser even for AI projects.

**[Offline walkthrough](OFFLINE.md) · [WebOS integration and rollback](docs/WEBOS.md) · [Verification](docs/VERIFICATION.md)**

This repository contains the editor, original artwork, build recipes, a WebOS adapter and tests. Publishing the source does not install anything on ksu.codes. The WebOS integration runs in disposable local copies of the desktop.

## Build the local editor

Use a recent Git with SHA-256 support and Node.js 24 with npm. The standalone editor can also be built from an extracted source archive. The WebOS assembly needs a Git checkout.

```sh
git clone https://github.com/CC-David-CC/Motion-Studio.git
cd Motion-Studio
npm ci --ignore-scripts --no-audit --no-fund
npm run offline
```

Double-click `artifacts/offline/Motion-Studio.html` in Chrome or Chromium. This one file includes the editor, fonts, artwork and FFmpeg. Once built, it runs without the internet, Node, an account or a local server. Its SHA-256 checksum is alongside it.

For development, run `npm run dev` and open [the local editor](http://127.0.0.1:4174/). The server binds to loopback and serves a fixed list of static files. Use `npm run build` and refresh after editing the source. `npm start` serves an existing build. Set `PORT` to use a different port.

## Try a project

1. Select **Cardboard Studio**. Click the house to lift its roof and floors. Drag the timeline to 3 seconds to hold that view.
2. Rename the project and change the headline. Try **Orbit Mini** and **Solar power** after saving your edits.
3. Set a duration between 2 and 10 seconds. Drag the diamonds to change timing. Replace the illustration with a still image if you want a zoom effect.
4. Use **Save** to keep an editable `.motion.json`. Open the downloaded file from the editor to continue later.
5. Choose **Export** for a self-contained interactive HTML page, a PNG still or a silent 30 fps H.264 MP4. **All 7 sizes** downloads a ZIP of one format.

For a hands-on test of the signed-in desktop and My Files, see [Try My Files by hand](docs/WEBOS.md#try-my-files-by-hand).

The seven layouts are 970 × 250, 728 × 90, 336 × 280, 300 × 250, 320 × 100, 300 × 600 and 160 × 600. Copy space changes with the aspect ratio. Check the smallest banners before sharing. HTML buttons can navigate to an HTTPS destination on user action. A video records the timeline without clickable controls.

## Where the work runs

| Part | Responsibility |
| --- | --- |
| Browser | Draws the preview, plays interactions, edits projects and generates downloads. |
| Browser FFmpeg worker | Receives a bounded sequence of frames and encodes one MP4 at a time. The desktop supplies `host.tools.createFFmpeg()`. The portable edition embeds its own copy. |
| Node.js | Builds the editor and serves static assets during development. The optional private AI launcher also connects to KSU. |
| WebOS | Owns sign-in, windows, My Files and metered text jobs through the signed compute client. |
| KSU API | Designs animations through the private local launcher or writes copy through the separate brief command. |
| Playwright, axe-core, native FFmpeg and FFprobe | Exercise the editor and independently check browser output during testing. |

No render endpoint receives the frames. The development page and WebOS load the roughly 31 MiB encoder when a movie is requested. The single-file edition already contains those bytes. A ten-second 970 × 250 sequence uses 104.1 MiB of frame data, plus the browser and encoder's working memory. On constrained devices try one size or a shorter clip. The [verification notes](docs/VERIFICATION.md) explain measurements and limits.

## Create with AI

**In WebOS** sign in and choose **Applications → Animation & Video → Motion Studio → Templates → Create with AI**. The host needs a configured GPU text service. The dialog shows the quoted price and balance. WebOS picks the worker and accounts for the request in Ledger. [WebOS setup and tests](docs/WEBOS.md#signed-ai-generation)

**On a private development computer** set `WEBOS_API_KEY` using a credential manager and run the following command from the project directory.

```sh
npm run dev:ai
```

Double-click `artifacts/local/Open-Motion-Studio.html` in Chrome or Chromium. Keep that launcher private. It grants access to the running server's metered AI feature. Restarting the server creates a fresh invitation. The editor removes the invitation from the address bar and remembers it within that browser tab. The server keeps the KSU API key. The plain local URL, `npm start`, `npm run dev`, and the portable file all support manual editing without an invitation.

If port 4174 is occupied, choose `PORT=4175 npm run dev:ai`. A credential manager can also pipe a key directly to `node scripts/serve.mjs --ai --key-stdin` after `npm run build`. Keep the server on loopback. Stop it with Ctrl+C when finished.

1. Open **Create with AI** at the top of Templates. On a phone tap the four-square icon first. Choose an example or enter up to 500 characters.
2. Choose the type, dimensions and length. The local launcher offers **llm-49** and **llm-60**. **Generate** and **Regenerate** each send one metered request. AI sees the brief and design instructions. Keep personal details out of the prompt.
3. Click the artwork to try the interaction. Replay, edit the prompt or go back to the existing preview without another charge. **Edit animation** starts an independent unsaved document. A prompt protects prior unsaved changes.
4. Check names, wording, and claims. Adjust the timeline or replace the illustration. AI can select from the house, speaker or solar artwork, seven color palettes, four motion patterns and four easing curves. The destination starts blank. Only the user can add links or imported pictures.
5. Save a project copy. Reopen it offline for editing and export without calling AI again. The [offline guide](OFFLINE.md) covers project recovery and interrupted requests.

The local bridge accepts a bounded same-origin `POST /api/design` carrying the brief, template, size, duration, model and request ID. It checks the launch session, refuses duplicate IDs, checks the model list and requests up to 300 output tokens. Only a validated project and numeric usage counts return to the editor. The prompt, account, job metadata and credentials stay outside the project format. Failed or canceled requests are never automatically resubmitted.

## Optional KSU copywriting

The separate Node command below makes a **metered** request to `api.ksu.codes`. Supply a key through `WEBOS_API_KEY` in the process environment or pipe it from your local credential manager with `--key-stdin`. Keep keys out of commands, project files and browser storage. Send only a brief you are willing to share with the service.

```sh
npm run brief -- --model qwen4-llm-49-gpu --out artifacts/pine.motion.json "A tiny architecture studio called Pine House. Invite visitors to lift the roof."
```

Open the result with **Open → Open from device**. The command checks model availability, sends one chat request with a 150-token output limit, and validates five text fields. It supplies the template and leaves the destination blank. It refuses an existing filename and does not retry a billable request automatically. The alternate model is `qwen4-llm-60-gpu`. Ordinary tests make no paid calls.

## Test locally

```sh
npx playwright install chromium --only-shell
npm test
npm run verify
MOTION_OUTPUT=artifacts/portable-test npm run test:portable
npm run verify -- artifacts/portable-test
npm run test:stress
```

The first command needs network access once. `npm test` includes offline simulations of the Create with AI workflow. The [live API tests](docs/VERIFICATION.md#live-api-boundary) require explicit opt-in and incur usage charges. The video checks and stress test need native `ffmpeg` and `ffprobe` on PATH or the `FFMPEG` and `FFPROBE` environment variables. The editor's video export uses WebAssembly. Test results go to `artifacts/`. See [testing instructions](docs/VERIFICATION.md) to keep runs separate and to test with networking disabled.

## Source map

- [Prompt and design rules](src/creative.mjs), [Create with AI dialog](src/ai-dialog.mjs) and [local server adapter](scripts/ai.mjs) convert a brief to a version 1 project.
- [Project model](src/project.mjs) defines the workflows, file format, limits, frame rate and interpolation. [Timeline](src/timeline.mjs) handles playback and keyframe editing.
- [Artwork](src/art.mjs), [layout](src/render.mjs) and [interactions](src/stage.mjs) feed the editor and [standalone player](src/player.mjs). They share a seekable timeline using browser APIs.
- [Media import](src/media.mjs) accepts still PNG, JPEG and WebP up to 10 MiB and 16 megapixels, with a maximum side of 8,192 pixels. The project embeds a WebP copy up to 1,280 pixels on the long side. Project files are limited to 2 MiB.
- [Exports](src/export.mjs) and [pixel packing](src/pixels.mjs) produce the media. [Downloads](src/downloads.mjs) handles progress, cancellation and ZIPs.
- [WebOS entry](src/index.mjs) and [Files adapter](src/files.mjs) implement window lifecycle and revision-aware saves. [Local adapter](src/demo.mjs) starts the same editor without a desktop.
- [Prepare and verify the WebOS update](docs/RELEASE.md) covers the archived release changes, staging and rollback. The web app and the production update have separate build procedures.
- [WebOS assembly](integration/assemble.py) and [qualification](tests/qualify.py) use the file-backed application pattern from [general-webos-app-templates](https://github.com/CC-David-CC/general-webos-app-templates).

The Cardboard Studio plates originated in the local Playanimation project. Their [Blender generator](artwork/pavilion.py) and [WebP preparation script](artwork/encode.mjs) are included for rebuilding the artwork. Ordinary builds use the committed WebPs. Motion Studio uses native browser timing and canvas drawing. The separate GSAP and HyperFrames playground remains independent.

## Distribution notes

The [dependency lock](package-lock.json) pins the npm packages. Build outputs carry the DM Sans and DM Serif Display font notices, the fflate notice and the FFmpeg notices as applicable. Read [encoder provenance](legal/NOTICE.txt) and [GPL version 2](legal/GPL-2.txt) before redistributing encoder binaries. The public repository excludes generated sites, compiled dependencies, test projects, credentials and local WebOS fixtures.
