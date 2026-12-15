# Verification

These are results from the December 15, 2026 local test runs. They describe the checked revisions and machines. A future KSU release can change independently.

## What passed

| Exercise | Observed result |
| --- | --- |
| Project and storage model | 18 Node tests, including keyframes, file validation, revision conflicts, uncertain writes, billed-request boundaries, pixel conversion and frame size limits. |
| Editor | Desktop and phone layouts from 320 to 1,440 CSS pixels, keyboard, mouse, touch, undo, redo, timeline, import, save, reopen, preview and export cancellation. |
| Accessibility | No violations in the eight tested views under the selected axe-core WCAG A and AA tags. Automated checks do not cover every accessibility requirement. |
| Artwork | Three workflows at seven sizes. Standalone ad pages opened from disk. The CTA opened a controlled local response. The test observed no unexpected network requests or browser errors. |
| Exports | Seven interactive ads, seven stills and seven movies in separate ZIPs. The product demo, solar explainer and an additional synthetic project also produced standalone HTML and video. |
| Browser video | Ten five-second movies per run with a synthetic project. All 1,500 frames passed at 2,048 sampled RGB locations per frame. The maximum frame mean absolute RGB difference was 2.988 on a 0–255 scale. |
| Cross-machine | The ten individual movies from the same projects matched byte for byte on two Linux hosts running the same Chromium build, including the portable edition. ZIP timestamps can differ. Another export in a different browser configuration had small pixel changes. Its 150 frames passed, with a maximum frame mean RGB difference of 1.880. |
| WebOS | Fresh registrations, admission checks, signed My Files create/update, relaunch, double-click window reuse, custom images, stale save recovery, account separation and mobile layout. The shared FFmpeg worker loaded only for MP4. No render or upload command ran during encoding. |
| Catalog rehearsal | The Files bundle reproduced against the sampled published hash before integration. The check preserved 178 other catalog entries, the original 180 profile IDs and 21 preview entries. The proposed editor and tool bring the profile to 182 IDs. Only Motion Studio needs an extra preview slot. |
| Restricted preview | The upstream gateway accepted 21 previews and rejected 22. The proposed fixture accepted the additional Motion Studio slot. Revocation blocked the protected asset and disabled the open window after refreshing preview state. |
| WebOS movies | Each local qualification run generated an additional 970 × 250 movie. All 150 frames in each passed against the standalone Cardboard reference. The maximum frame mean RGB difference was 1.956. |

A separate visible Chromium run tested the [manual preview](WEBOS.md#try-my-files-by-hand). It saved to the temporary My Files store, exported the same project twice under distinct filenames and kept those device copies after the desktop closed.

The WebOS runs covered the template parent, release base, newer overlay parent and overlay with the larger catalog. The catalog rehearsal exercises the actual desktop, Files, Motion Studio, preview gateway and shared engine with temporary accounts. It does not exercise every unrelated application or install the full site.

## Run the browser checks

Follow the [setup](../README.md#build-the-local-editor) first. Install a Chromium headless shell with the project's Playwright version. Install native FFmpeg and FFprobe to inspect video downloads. Point `FFMPEG` and `FFPROBE` at the two executables if they are outside PATH.

```sh
npx playwright install chromium --only-shell
npm test
npm run verify
MOTION_OUTPUT=artifacts/portable-test npm run test:portable
npm run verify -- artifacts/portable-test
npm run test:stress
node tests/stress.mjs --chroma
```

`npm test` builds the static editor, runs unit and accessibility checks, then drives the browser against a local server. `npm run test:portable` opens the single HTML file directly with browser networking disabled. `node tests/browser.mjs --disk` reads the built files through Playwright interception in an offline context. The tests deny unexpected requests and collect screenshots and worker lifecycle results. For every run, use a dedicated `MOTION_OUTPUT` directory for generated artifacts.

A default run creates nine movies and verifies 1,350 frames. Set `MOTION_TEST_BRIEF` to a saved five-second project with a distinct name to repeat the ten-movie test. The variable names an existing local file. It makes no inference request. With a completed WebOS test, pass its output directory as a second argument to the verifier.

```sh
MOTION_TEST_BRIEF=artifacts/brief.motion.json npm test
npm run verify -- artifacts/browser artifacts/webos
```

On Linux with user and network namespaces enabled, the following also disconnects the test process tree from external networks. It raises only the loopback interface inside the new namespace. Run it after installing all tools.

```sh
unshare --user --map-current-user --net --keep-caps bash -ec '
  ip link set lo up
  MOTION_EXPECT_OFFLINE=1 npm test
  npm run verify
  MOTION_OUTPUT=artifacts/portable-test npm run test:portable
  npm run verify -- artifacts/portable-test
'
```

The development machine ran with loopback only. The second machine used Chromium offline mode with intercepted disk assets and a separate direct-file run. The [WebOS fixtures](WEBOS.md) used loopback only, a private database socket and disposable users.

## Video measurements

[The verifier](../tests/frames.mjs) samples the opaque canvas before YUV conversion and reuses the reference on identical successive poses. Native FFprobe validates frame rate, dimensions, duration, stream count, pixel format and BT.709 color tags. Native FFmpeg then decodes every frame to RGB. The normal acceptance limit is a mean absolute difference under 7 for each frame, with a separate luma check. The comparison samples the same grid across the full duration.

The [encoder input](../src/pixels.mjs) is one planar YUV 4:2:0 buffer at 30 fps. A 970 × 250 ten-second clip needs exactly 109,125,000 bytes, below the WebOS tool's 128 MiB input limit. Direct conversion avoids waiting for hundreds of asynchronous image files and avoids a second lossy JPEG encode. The longest test imported a synthetic textured image and verified all 300 frames. Its worst frame mean RGB error was 3.772.

The additional `--chroma` diagnostic uses deliberately uncorrelated color noise. It checks brightness and reports RGB loss separately. Its peak frame mean RGB error was 9.407, above the regular artwork limit, with peak luma error 2.307. The format averages color over each group of four pixels. Use the PNG or interactive page when exact color detail matters.

A sampled seven-movie Cardboard batch took 10.1 seconds on the development machine and 6.5 seconds on the second host. In those runs the summed browser-process RSS peaked at about 859 and 947 MiB respectively. These process sums include the browser and may count shared pages more than once. Actual peak memory and timing depend on the browser and device. Physical phones, Safari and Firefox were not qualified.

## Live API boundary

Two synthetic, metered copywriting checks used `https://api.ksu.codes/v1/models` and `/v1/chat/completions`. The `qwen4-llm-49-gpu` request reported 144 input and 36 output tokens. The `qwen4-llm-60-gpu` request reported 173 input and 35 output tokens. Both drafts opened in the editor and rendered offline. The command accepts text only and holds the credential outside the browser. No account data, billing identifiers, raw responses, keys, synthetic projects or media outputs are needed in Git.

## Source revisions

| Input | Revision |
| --- | --- |
| [Application template](https://github.com/CC-David-CC/general-webos-app-templates) | `59b5b4d28dee5ca56870f86995040bb46e2457f351fb8ca9e1abcdb8b2d8c062` |
| WebOS template parent | `01f69992619c79bcdb42d89ebec3107f9e349808` |
| WebOS base parent | `c96c53fcc598594715e8d210d7c1cc4779b92377` |
| Earlier routing overlay | `c71eaa981ed593c2a6162b0a94c1ed63dce1e1f4` |
| [WebOS overlay parent](https://github.com/CC-David-CC/WebOS/tree/adf56bf75254974644a5b395c6b39b79e71b66cb) | `adf56bf75254974644a5b395c6b39b79e71b66cb` |
| Desktop at overlay | `985049790f6cc1655e8837ba80acecce8a37a5c8` |
| Files at overlay | `73dd9888577828f702c32d2210287e13c0631adf` |
| Shared WebOS FFmpeg engine | `f076ef7e2a765721c9e858bf6c737f0d0c5391bb` |
| Public viewer-release.json SHA-256 | `64bb5a7f2ef53be788a69df6a870dcdda523a44d7115af1ec38c748a9e43d571` |
| Earlier routing snapshot SHA-256 | `dbfe6eacb8c07ad9c49bdff61d3728c7490a93e365c14187df8fcdc147c211e0` |
| FFmpeg WebAssembly core SHA-256 | `9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7` |

The tests used Node 24.22.3, npm 11.19.1, Playwright 1.66.0, Chromium 160.0.8195.19 and native FFmpeg/FFprobe 7.0.2 or 8.0.1. WebOS used Python 3.12.15, Playwright 1.56.0, Chromium 141.0.7390.37 and PostgreSQL 18.3. The current fixture applied 18 Accounts, 12 Ledger and 62 Files migrations in a new cluster. The browser core is `@ffmpeg/core` 0.12.10 with the [upstream build recipe](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/71aa99d37c02a7b4c435275ca9ef50e612f6efa1).
