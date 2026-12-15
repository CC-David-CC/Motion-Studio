# Make an animation offline

**The easiest way to start** is to double-click `artifacts/offline/Motion-Studio.html` in Chromium or Chrome. You can move this one file to a different folder. It holds the editor, artwork, fonts and video encoder. The file works with Wi-Fi off. Keep your own projects in a folder you can find again.

If you’re reading this on GitHub, download or clone the source first. The standalone editor is a local build output. Run the [setup steps](README.md#build-the-local-editor) once and then `npm run offline`. The command creates `artifacts/offline/Motion-Studio.html` and its checksum.

## A first project in five minutes

1. Pick **Cardboard Studio** for a clickable ad, **Orbit Mini** for a product demo or **Solar power** for an explainer. In narrow windows the four-square button opens Templates.
2. Click the artwork to see what a visitor can do. Drag it to reposition it. With a keyboard, tab to the artwork, use the arrow keys to move it and press Enter or Space to activate it.
3. Click the project name in the top bar and enter a new name. Edit **Brand**, **Headline**, **Emphasis** and **Caption** under **Design**. In a small window, open **Edit** with the sliders button. The caption is hidden in the shortest formats.
4. Give the button an HTTPS destination or clear the destination to make it control the animation. Links open a new tab only on a click. External pages need internet access.
5. Use the size menu above the canvas. Try **970 × 250** and **300 × 600**. In **Preview**, click or tap the artwork. Close Preview with Escape.
6. Choose **Save**. In the local editor this downloads a `.motion.json` file. Verify the file in Downloads before closing the tab. **Open → Open from device** brings it back. You can also drop the project onto the editor.

Switching templates starts a fresh project. Keep a copy before switching. The editor asks before discarding unsaved edits. There is no background cloud save.

## Create with AI, then work offline

New AI requests need a connection. In the portable edition you can open any previously generated `.motion.json` file. If you have the example kit, try the AI designs in **Examples**.

1. In a signed-in WebOS session with GPU access or the local private launcher, open **Templates → Create with AI**. Choose **Architecture**, **Audio** or **Solar** to see an example. You can replace the text with your own idea.
2. Pick a size and duration. **Choose for me** selects among three illustrations. An interactive ad uses a house, a product demo uses a speaker and an explainer uses solar panels. You can import another image after opening the draft.
3. Read the usage notice or WebOS price. Choose **Generate** once. Send only a brief you are comfortable sharing with the service.
4. Try **Replay** or click the picture. **Edit prompt → Back to preview** returns to your last result for free. **Regenerate** starts another billed request. Check the wording and any claims before sharing.
5. Choose **Edit animation** to start a new project. If prompted, download a copy of your unsaved work first. Save the result. In WebOS use **Export → Project file** to put a copy on your device.
6. Disconnect, open **Motion-Studio.html**, choose **Open → Open from device** and select the saved file. Change the text or timing, then choose **Export → MP4 video → Render MP4**. Rendering uses only your computer.

**If the connection drops**, reopen Create with AI in the same WebOS tab and choose **Check request**. This looks up the existing job. Stop waiting can leave a request running. WebOS retains results temporarily, so save the draft promptly. A new Generate click can incur another charge. Check Ledger or local API usage if the result is uncertain.

## Slow it down or change the motion

- The play button runs the timeline. The curved arrow replays from the start. The loop icon repeats playback. The speed menu changes preview speed only.
- Drag the time ruler to about **3.00 s** on the original five-second Cardboard timeline. The roof, floors and terrain separate. At **1.46 s** the house is assembled.
- Select **Motion** to change the exported duration, easing and artwork placement. **Pose** controls how far the effect has progressed. In the house template, 0% means assembled and 100% means fully separated.
- A diamond records one pose at a time. Click a diamond to select it. Move the Pose slider to edit it. Click between diamonds, choose **Add keyframe** and set a different pose. Drag a middle diamond to retime it or focus it and use Left and Right. The first and last diamonds stay at the endpoints.
- **Undo** and **Redo** restore editing steps. Use Ctrl or Command with Z and Shift+Z outside text fields. The JSON tab lets you edit the same project data as text. Choose **Apply** to validate it or **Reset** to discard unapplied JSON.

For a custom image, choose **Import image** or drag a PNG, JPEG or WebP into the editor. The picture replaces the illustration. Its pose controls a gentle zoom. The project stores a resized WebP copy, so moving the project doesn't break the image. The trash button restores the template artwork. Keep your original image if you want its full resolution.

## Choose a file to take away

| Choose | What you get |
| --- | --- |
| **Save** or **Export → Project file** | An editable `.motion.json` with text, settings, keyframes and any imported image. |
| **Export → Interactive HTML** | A self-contained animation. Double-click the file, tap the artwork, or tab to a button and press Enter. The visitor can interact with it. |
| **Export → MP4 video** | A silent H.264 movie at 30 frames per second. The movement follows the timeline. A movie has no clickable controls. |
| **Export → PNG image** | A still at the current playhead position, at the selected pixel dimensions. |
| **Sizes → All 7 sizes** | One ZIP of seven HTML files, PNGs or MP4s. Extract it before opening the files. Movies render one at a time. |

No account, AI key or remote render service is needed for these local actions. A standalone HTML animation plays once on load unless the browser requests reduced motion. Preview zoom and speed never change the exported dimensions or frame rate.

## What happens on my computer?

The browser draws the pictures. For a movie it puts frames into memory and gives them to FFmpeg in a separate browser worker. FFmpeg compresses them into one MP4. The worker is released when the job ends or when you cancel. Your device provides the memory and processing power. Leaving the tab in front can help on a busy computer.

The packaged editor contains its own encoder. The development page fetches the same tool from the local computer on the first video export. A WebOS installation supplies its own shared browser tool. Signing in and saving to **My Files** need the WebOS service. Downloading the local project and opening it in the packaged editor lets you work disconnected.

## Recover or restart

- **No file after Save** — Check browser download permissions, the Downloads folder and available disk space. Local saves are downloads. Your browser might add a number to the name.
- **My Files reports a conflict** — Your draft stays open. Use **Open → Save as in My Files** with a different name. Reopen the original only when you are ready to discard your local edits.
- **Video looks stuck** — Keep the tab active, cancel other video work and try one size or a shorter duration. The first encode starts a roughly 31 MiB WebAssembly engine. High-detail images need more working memory.
- **No internet** — Use the single-file editor. If you have the unpacked project and installed Node, you can also use the local server below. Keep that terminal open while using it.

```sh
cd ~/Projects/Motion-Studio
npm start
```

Open [127.0.0.1 on port 4174](http://127.0.0.1:4174/). If the link already works, you can skip the command. Stop a server you started in a terminal with Ctrl+C. After editing source code, use `npm run build` and refresh the page. Use `npm run offline` to rebuild the double-clickable editor.
