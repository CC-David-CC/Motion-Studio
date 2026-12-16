# Verification

These are results from local testing on December 15 and 16, 2026. They describe the checked revisions and machines. A future KSU release can change independently.

## What passed

| Exercise | Observed result |
| --- | --- |
| Project and storage model | 21 Node tests, including keyframes, file validation, revision conflicts, uncertain writes, billed-request boundaries, pixel conversion and frame size limits. |
| Editor | Desktop and phone layouts from 320 to 1,440 CSS pixels, keyboard, mouse, touch, undo, redo, timeline, import, save, reopen, preview and export cancellation. |
| Accessibility | No violations in the eleven tested views under the selected axe-core WCAG A and AA tags. Automated checks do not cover every accessibility requirement. |
| Artwork | Three workflows at seven sizes. Standalone ad pages opened from disk. The CTA opened a controlled local response. The test observed no unexpected network requests or browser errors. |
| Exports | Seven interactive ads, seven stills and seven movies in separate ZIPs. The product demo, solar explainer and an additional synthetic project also produced standalone HTML and video. |
| Browser video | Ten five-second movies per run with a synthetic project. All 1,500 frames passed at 2,048 sampled RGB locations per frame. The maximum frame mean absolute RGB difference was 2.988 on a 0–255 scale. |
| Cross-machine | The ten individual movies from the same projects matched byte for byte on two Linux hosts running the same Chromium build, including the portable edition. ZIP timestamps can differ. Another export in a different browser configuration had small pixel changes. Its 150 frames passed, with a maximum frame mean RGB difference of 1.880. |
| WebOS | Fresh registrations, admission checks, signed My Files create/update, relaunch, double-click window reuse, custom images, stale save recovery, account separation and mobile layout. The shared FFmpeg worker loaded only for MP4. No render or upload command ran during encoding. |
| Create with AI | Prompt, desktop and phone controls, changing the prompt without another submission, regeneration, duplicate clicks, cancel, invalid output, timeout and an unavailable model. Unapplied JSON and unsaved work remain protected. |
| WebOS release archives | The package test replays the viewer update and verifies the unchanged preview gateway on local base files, hashes the staged files, restores the previous bytes and reapplies the update. Browser tests then run against the extracted update. [Coverage and limits](RELEASE.md) |
| Signed generation | Empty balance, test grant, quote, submission, recovery, replay of the same ID, one matching Ledger charge, failed-worker release, invalid output, independent save and preview revocation. |
| Catalog rehearsal | The Files bundle reproduced against the sampled published hash before integration. The check preserved 178 other catalog entries, the original 180 profile IDs and 21 preview entries. The initial rehearsal listed 182 IDs. The release candidate has 181 launcher IDs and a separate shared FFmpeg tool. The signed-in release uses no additional preview slot. |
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

The default editor suite creates nine movies for `npm run verify` to check across 1,350 frames. `npm test` also runs `npm run test:ai` with a deterministic provider on loopback and independently verifies another eight videos and 1,200 frames. Set `MOTION_TEST_BRIEF` to a saved five-second project with a distinct name to repeat the ten-movie test. The variable names an existing local file. It makes no inference request. With a completed WebOS test, pass its output directory as a second argument to the verifier.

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

The development machine ran with loopback only. The second machine used Chromium offline mode with intercepted disk assets and a separate direct-file run. The [WebOS fixtures](WEBOS.md) used a loopback desktop, a private database socket and disposable users. Only explicitly selected live workers contacted KSU.

## Video measurements

[The verifier](../tests/frames.mjs) samples the opaque canvas before YUV conversion and reuses the reference on identical successive poses. Native FFprobe validates frame rate, dimensions, duration, stream count, pixel format and BT.709 color tags. Native FFmpeg then decodes every frame to RGB. The normal acceptance limit is a mean absolute difference under 7 for each frame, with a separate luma check. The comparison samples the same grid across the full duration.

The [encoder input](../src/pixels.mjs) is one planar YUV 4:2:0 buffer at 30 fps. A 970 × 250 ten-second clip needs exactly 109,125,000 bytes, below the WebOS tool's 128 MiB input limit. Direct conversion avoids waiting for hundreds of asynchronous image files and avoids a second lossy JPEG encode. The longest test imported a synthetic textured image and verified all 300 frames. Its worst frame mean RGB error was 3.772.

The additional `--chroma` diagnostic uses deliberately uncorrelated color noise. It checks brightness and reports RGB loss separately. Its peak frame mean RGB error was 9.407, above the regular artwork limit, with peak luma error 2.307. The format averages color over each group of four pixels. Use the PNG or interactive page when exact color detail matters.

A sampled seven-movie Cardboard batch took 10.1 seconds on the development machine and 6.5 seconds on the second host. In those runs the summed browser-process RSS peaked at about 859 and 947 MiB respectively. These process sums include the browser and may count shared pages more than once. Actual peak memory and timing depend on the browser and device. Physical phones, Safari and Firefox were not qualified.

## Live API boundary

**Create with AI** received real designs from KSU on two passes with synthetic prompts. The first browser pass reported 346 tokens for llm-49 and 345 for llm-60. The first signed WebOS worker reported 345 tokens. The revised prompt and private launcher pass reported 376 for llm-49, 373 for llm-60 and 372 for a signed WebOS job on llm-49. Total reported usage for these six calls was 2,157 tokens. Token counts do not state a monetary price.

Each live pass covered seven Pine House exports, one Echo Mini demo and a four-second Sun Path explainer. All 1,320 frames per pass were checked. Reopening the saved Echo Mini design also verified the updated product badge and color offline. The paid KSU requests used the authorized local test credential. The separate WebOS ledger entries used synthetic credits in a temporary cluster. No live WebOS accounts, balances or deployments were changed.

To repeat the paid checks, use a private credential manager that emits the key on standard output. Pipe its output to the following commands separately. Run the local editor build first. The second command requires the [assembled WebOS lab](WEBOS.md#reproduce-a-disposable-preview).

```sh
node tests/create.mjs --live
python -B tests/webos_ai.py .lab/preview --live --out artifacts/webos-live
```

The first command makes two metered design requests through the browser. The second permits one fixed synthetic brief through a disposable worker. Normal tests use local fixtures only. The automated test on the second computer never needs a key.

Two earlier synthetic, metered copywriting checks used `https://api.ksu.codes/v1/models` and `/v1/chat/completions`. The `qwen4-llm-49-gpu` request reported 144 input and 36 output tokens. The `qwen4-llm-60-gpu` request reported 173 input and 35 output tokens. Both drafts opened in the editor and rendered offline. The command accepts text only and holds the credential outside the browser. No account data, billing identifiers, raw responses, keys, synthetic projects or media outputs are needed in Git.

## Source revisions

| Input | Revision |
| --- | --- |
| [Application template](https://github.com/CC-David-CC/general-webos-app-templates) | `59b5b4d28dee5ca56870f86995040bb46e2457f351fb8ca9e1abcdb8b2d8c062` |
| WebOS template parent | `01f69992619c79bcdb42d89ebec3107f9e349808` |
| WebOS base parent | `c96c53fcc598594715e8d210d7c1cc4779b92377` |
| Earlier routing overlay | `c71eaa981ed593c2a6162b0a94c1ed63dce1e1f4` |
| Drawing overlay parent | `adf56bf75254974644a5b395c6b39b79e71b66cb` |
| [Release overlay parent](https://github.com/CC-David-CC/WebOS/tree/606acebea3f984b77183b6495985ebc9f09691d0) | `606acebea3f984b77183b6495985ebc9f09691d0` |
| Drawing windows parent | `4d132562a761d10ccf106565481cb7ec0003f362` |
| [Story recovery parent](https://github.com/CC-David-CC/WebOS/tree/b72817a8bd86ed61a6349afd2a690959bcbe2b21) | `b72817a8bd86ed61a6349afd2a690959bcbe2b21` |
| Runtime at overlay | `9226c283a74fc5f3182cfcaf164640ff93d014c8` |
| Storage at overlay | `4cf3ca44b4ceb3a8c62488c80420e91d4825e1f5` |
| Desktop for the release candidate | `64bcffa0ce0e86c4c9a4d902594601a98a25f63b` |
| Desktop at story recovery | `d9d9a329613d0c0dba3847657e3b0350e76d522b` |
| Files at overlay | `394ddf04577fab27c8bb328e9804066ddcd74330` |
| Shared WebOS FFmpeg engine | `f076ef7e2a765721c9e858bf6c737f0d0c5391bb` |
| Candidate base viewer-release.json SHA-256 | `1a1797a42e4451e8e220664094bb6cd595cdfdfa2dfcc876f3e28595f1fcb155` |
| Drawing windows snapshot SHA-256 | `a5bd38ad0697f8c5712ab403c895716bf3f66b7f3e0c9a449c429cb0f5dcfe71` |
| Story recovery snapshot SHA-256 | `6fd134cc9e20818523e7713c01d93c326dd769dc442a404fe91807039ed461b1` |
| Earlier drawing snapshot SHA-256 | `64bb5a7f2ef53be788a69df6a870dcdda523a44d7115af1ec38c748a9e43d571` |
| Earlier routing snapshot SHA-256 | `dbfe6eacb8c07ad9c49bdff61d3728c7490a93e365c14187df8fcdc147c211e0` |
| FFmpeg WebAssembly core SHA-256 | `9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7` |

The tests used Node 24.22.3, npm 11.19.1, Playwright 1.66.0, Chromium 160.0.8195.19 and native FFmpeg/FFprobe 7.0.2 or 8.0.1. WebOS used Python 3.12.15, Playwright 1.56.0, Chromium 141.0.7390.37 and PostgreSQL 18.3. The current fixture applied 18 Accounts, 12 Ledger and 62 Files migrations in a new cluster. The AI workflow also applied the two existing queue migrations. The browser core is `@ffmpeg/core` 0.12.10 with the [upstream build recipe](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/71aa99d37c02a7b4c435275ca9ef50e612f6efa1).
