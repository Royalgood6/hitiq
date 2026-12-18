# HITIQ V1.86.5

HITIQ checks the original video frames around likely contact when the browser can deliver high-frame-rate video. It uses their source timestamps to estimate initial ball flight and barrel speed. The analysis row shows **60 fps source timing** or **120 fps source timing** when that pass supplies the displayed estimates. The usual scan remains available for 30 fps video and when there are too few source frames.

## Open HITIQ

Extract the ZIP and serve the extracted directory over HTTP or HTTPS. For testing on your own computer, run this command from the extracted directory.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open `http://127.0.0.1:8000/`. For iPhone access, use an HTTPS host you control and keep the app files together. Before changing hosts, use **Full backup (videos + data)** from Session History to transfer sessions between browser origins.

## Review bat and hand paths

1. In Hitting Lab, attach a swing video and save the session.
2. Open the saved video. HITIQ starts analysis automatically on the first unscanned short video. **Analyze swing** can scan a different video. If HITIQ asks you to identify the hitter, tap their torso once.
3. Play, scrub, or step through the swing. **Show bat trail** toggles the orange barrel path. A lighter section estimates the path through a short blur. The trail stops at confirmed contact or the first supported extension.
4. **Show hand path** sits next to the bat control. It draws a blue path from the tracked wrists or the visible grip. Show either path or both together.
5. For a longer recording, set a clip range of up to eight seconds around one swing.

The paths estimate two-dimensional movement from the video. Selecting a pose metric switches the video to that marking. If the barrel is hidden by netting, HITIQ may show only a short section near contact. The release ZIP contains the app and its bundled pose runtime. Session backups and swing footage are separate.

If the barrel blurs or the hitter swings near the start of the clip, HITIQ checks a short window around the hand motion for additional barrel observations. A lighter section connects the observations across blur. The trail can appear when there is too little ball evidence to mark contact. A contact ring appears only when the ball scan confirms it.

The initial scan can retry the approach window with different frame offsets. If you play the clip before the trail is ready and playback reaches the end, HITIQ cues a replay from just before the tracked swing. The trail grows during the swing and holds through recoil.

## Review automatic contact estimates

HITIQ can populate the five cards in the background for short saved videos. **Analyze swing** and **Analyze again** in the metric row use the full video for clips up to eight seconds. To analyze a saved trim in a short video, use **Automatic AI Swing Analysis Review** inside **Swing Phase Timing**. A saved measurement takes priority over an automatic estimate. The scan shows progress beside the button.

The contact scan follows the pitch and departing ball near the tracked barrel. Launch angle is relative to the video horizon. Speed estimates use the apparent size of a regulation ball for the session sport and the source video's frame timing. Check the sport shown beside the metric cards. **Edit session** lets you correct the sport and recalculate existing automatic estimates from the same tracked motion.

**Approach est.** marks average barrel speed into detected contact during blur. Use **Analyze again** to apply that method to an older saved scan. The video measures motion in the camera view, so movement toward or away from the lens can raise the true speed beyond the projected estimate. Distance models air carry with 3 feet of launch height, level landing, still air, and no spin. A dash means the video could not support the estimate.

For short down-the-cage clips with confirmed visual contact, HITIQ can use a nearby audio transient to refine impact timing. It still requires visual evidence of both ball and barrel. The **Image flight angle** card describes the visible direction in the video.

For full-speed swings, upload the original 60 or 120 fps recording with normal-speed timing, and leave room in frame for the pitched and batted ball. A side view in good light keeps motion visible across the image. The first pass locates the swing at 30 samples per second. The contact pass reads the original frames in a short window and uses their media timestamps. Changing the playback speed during review has no effect on the measurements.

## Bundled AI runtime

The app includes Google's MediaPipe Tasks Vision 0.10.21 and the official Pose Landmarker Lite float16 model. The upstream license accompanies the bundled runtime. [MediaPipe release](https://github.com/google-ai-edge/mediapipe/tree/v0.10.21) · [Pose Landmarker Lite model](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) · [Apache 2.0 license](vision/LICENSE)

## Tests

Run the standalone bat trail and measurement regression tests with Node.js.

```sh
node --test tests/*.test.cjs
```

The Playwright suite in `tests/browser-regression.cjs` uses the original 568×320 HITIQ benchmark swing clip. With Playwright and Chromium/WebKit installed, point `HITIQ_TEST_VIDEO` at your copy of that clip and run the script while the app is serving. The browser engine version and rendered trail checks are printed in the test output.

`tests/recovery-browser.cjs` checks that a saved session with a failed scan fills its five cards after reopening. It uses an H.264 copy of the benchmark with the original video stream re-encoded at CRF 28.

```sh
ffmpeg -i "$HITIQ_TEST_VIDEO" -map 0:v:0 -c:v libx264 -crf 28 -movflags +faststart benchmark-reencoded.mp4
HITIQ_TEST_COMPRESSED=benchmark-reencoded.mp4 node tests/recovery-browser.cjs
```

The browser tests default to `http://127.0.0.1:8000/`. Set `HITIQ_BASE_URL` if you serve the app at another address.

`tests/native-frames-browser.cjs` uses FFmpeg to generate full-speed test trajectories with distinct source frames at 60 and 120 fps. It checks automatic contact time, launch angle, exit velocity and barrel speed, verifies the metric cards on a saved 120 fps session with a fixture pose guide, and checks that a pitch with no hit stays unconfirmed. Run it with `node tests/native-frames-browser.cjs` for Chromium or add `webkit` for WebKit with the iPhone 15 device profile.

`tests/cage-browser.cjs` checks saved-session analysis of the two supplied batting-cage clips. Set `HITIQ_TEST_CAGE_FIRST` to `Video_1 (1).mov` and `HITIQ_TEST_CAGE_SECOND` to `Video (3).mov`. Pass `webkit` as the script argument to use the iPhone profile.

Set `HITIQ_TEST_CAGE_NO_CONTACT=1` to run the first cage clip with contact estimates disabled and the first barrel recovery forced to miss. The test checks that HITIQ retries within the same scan and draws the visible barrel section on replay.
Set `HITIQ_TEST_CAGE_NO_CONTACT=sequence` to exercise the final fallback that reads the source frames in order.
Set `HITIQ_TEST_CAGE_WRONG_HIT=1` to inject the unsupported early contact candidate observed behind the net and exercise recovery on the first scan.

`tests/early-swing-browser.cjs` checks the automatic retry for `Video (4).mov`. Set `HITIQ_TEST_EARLY_SWING` to the original attachment and use `webkit` for the iPhone profile.
