# V1.86.5 validation

The previous approach could finish on a bright region near the wrist, then join that region to an impact position. The new cage recovery checks the barrel's separation from the visible grip and matches the shaft against the first visible extension. The side-view recovery checks the position of the first extended shaft and ends the trail there. A lighter curve is used for the blur interval. A separate blue path follows the tracked wrists or moving batting gloves.

- **Video (4).mov** shows the dark shaft lowering behind the hands before the visible extension. The browser regression checks the barrel near its visible positions at about 0.195, 0.261, and 0.361 seconds in the source. The overlay is visible during playback and holds through the recoil that starts around 0.395 seconds. Ball contact is unconfirmed in this clip.
- **Video_1 (1).mov** supports a partial barrel path near 2.42 seconds. The test compares the initial orange position to the lowered shaft and checks its separation from the glove. The orange stroke stops near contact and the blue hand path is available independently. The net obscures the barrel earlier in the swing.
- The browser tests cover first-scan playback, replay after analysis, the canvas colors and independent toggles, scrubbing, and stable marks after contact. They run on Chromium and WebKit with an iPhone 15 profile. Physical iPhone Safari remains untested.
- Chromium also recovered this same cage swing after a false early impact was injected and in a separate run that disabled contact estimates and rejected all seek-based recovery windows.
- The outdoor regression exercised the five analysis cards, playback controls, saved comparison frames, and manual annotations. The 60 fps and 120 fps synthetic contact fixtures passed in both browser engines. A replacement check confirmed that both trails clear while the manual session speed is preserved.

# V1.86.4 validation

The previous build finished the automatic scan after both videos had already played to the end. On review of `Video_1 (1).mov`, it also left the approach blank at 2.33 s because the first observed barrel positions were two frames apart. The updated renderer progressively connects the supported approach observations. The scan can retry short, differently timed frame windows before saving its first result.

The browser regressions exercise the first playback, the replay cued by analysis, and actual canvas output while each hitter swings. The cage clip has a trail before the detected contact around 2.42 s. The early side-view swing has a visible trail before 0.27 s, and the saved trail holds through the recoil. The cage fallback test disables contact estimates and rejects the first recovery window, then checks that the same automatic scan still recovers the trail. A Chromium run also rejected every seek-based recovery window and verified the trail from frames decoded in order.

# V1.86.3 validation

In `Video (4).mov`, the main scan favored the later reset. Its earlier retry found some barrel candidates, but the rendering filter rejected a gap during the fast swing. The focused retry uses the hitter's grip movement to select the early swing and to check the direction of the visible extension. In Chromium 156 and WebKit 26.5 with the iPhone 15 profile, the recovered trail begins near 0.12 s and holds from the end of the swing through the reset. The browser test also checks both states of the trail toggle and verifies that no contact mark or speed estimate is generated for this clip.

In `Video_1 (1).mov`, the net and foreshortened bat left few usable observations near 2.42 s. A local pass anchored to the visible gloves and barrel checks the approach and holds the displayed path at contact. A separate browser regression disables the contact estimator and checks that the same swing still draws its barrel path without a contact ring.

# V1.86.2 validation

FFmpeg encoded individually rendered frames with a known contact time of 1.004 s, a launch angle of 25.3°, a projected exit velocity of 95.7 mph, and a projected barrel speed of 54.8 mph. The browser decoded the H.264 video, and the production ball and bat trackers analyzed its pixels using the fixture's hitter guide.

| Browser | Source fps | Frames in 0.51 s | Contact (s) | Exit velocity (mph) | Launch angle | Bat speed (mph) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium 156 | 60 | 31 | 1.0040 | 89.1 | 25.34° | 54.2 |
| Chromium 156 | 120 | 62 | 1.0039 | 91.6 | 25.27° | 61.9 |
| WebKit 26.5, iPhone 15 profile | 60 | 31 | 1.0040 | 90.3 | 25.32° | 54.9 |
| WebKit 26.5, iPhone 15 profile | 120 | 62 | 1.0040 | 91.9 | 25.27° | 61.9 |

Both engines automatically filled the three metric cards when saving the 120 fps fixture. A 120 fps pitch with a swing and no hit produced no contact result. A 30 fps fixture left the existing scan in charge. Before correcting the WebKit decoder's two-frame timestamp offset, the 60 fps fixture put contact 33 ms late.

The GitHub build estimates the timestamp offset across the capture window. The 120 fps browser fixture also checks that an unstable playback clock during decoder startup cannot shift the contact marker.

The supplied live-action clips contain about 30 frames per second. Real 60/120 fps video, physical iPhone playback, and comparison with a radar or bat sensor remain unverified. Distance and speed are camera-view estimates.

# V1.86.1 validation

In the side-angle `Video (4).mov`, the swing begins near the opening of the 2.42-second clip. V1.86.0 began gathering ball evidence at 1.28 seconds during the later reset. A failed first pass in V1.86.1 now retries the omitted portion. Chromium 156.0.8078.79 and WebKit 26.5 with an iPhone 15 profile checked frames from 0.05 through 1.38 seconds. The retry withheld ball estimates and removed a previously saved pose-only contact guess. The clip still lacks confirmed post-impact flight.

The original outdoor clip produced five populated estimate cards in Chromium and iPhone-profile WebKit. The re-encoded recovery fixture also populated all five in Chromium. Separate desktop scans of the original clip produced 33 to 36 mph projected barrel approach estimates, which shows the sensitivity to the selected barrel observations. Reopening a saved result preserves its displayed readings. Seventeen Node.js tests passed. Physical iPhone Safari verification remains pending.

# V1.86.0 validation

The two supplied MOVs were filmed through a net from behind the plate. In V1.85.9, `Video_1 (1).mov` asked for a hitter selection and then lost the pose through the swing. `Video (3).mov` completed the pose scan but returned no confirmed contact. V1.86.0 checks more than one opening frame, retains a bat detection guide when full pose landmarks are obscured, and looks for a bright ball reversing direction around the visible swing in the down-the-cage view. A local audio transient can refine the contact time of a visually supported event.

The detected contact times for the two clips were about 2.42 and 2.08 seconds. Both show a rendered barrel path and a projected image flight angle. The first clip supports a camera-view barrel speed. The second supports a camera-view hand speed when the grip track remains stable. Exit velocity and carry remain unavailable in this view because resolving those measurements would require speed along the camera axis.

The desktop queue test saved the second clip while the first was actively scanning. Both saved sessions completed analysis without starting the second scan manually. The original outdoor clip passed the desktop browser regression with the five contact cards populated. Both cage clips passed the rendered-trail and contact-hold checks in Chromium 156.0.8078.79 and WebKit 26.5 with an iPhone 15 profile. Seventeen Node.js tests passed. Physical iPhone Safari verification remains pending.

# V1.85.9 validation

The V1.85.8 blur estimate averaged barrel displacement between observations before and after impact. V1.85.9 computes the average camera-plane approach from the confirmed pre-contact barrel observation to detected ball impact, with the post-contact observation still used for corroboration. On the original desktop clip the interval averaged in V1.85.8 was about 100 ms, and the approach in V1.85.9 was about 83 ms.

The same original 5.77-second MOV yielded the following estimates in Chromium. The settings use regulation diameters of 2.90 inches for Baseball and 3.82 inches for Fastpitch Softball.

| Session sport | Exit velocity | Launch angle | Modeled carry | Hand speed | Barrel approach speed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseball | 56.9 mph | 27.9° | 149 ft | 11.4 mph | 36 mph |
| Fastpitch Softball | 74.9 mph | 27.9° | 208 ft | 15.1 mph | 47 mph |

Chromium 156.0.8078.79 and WebKit 26.5 with an iPhone 15 profile passed the full original-clip browser suite, including playback, frame stepping, drawing, and a fixed trail after contact. The desktop suite changed the session sport through the editor and verified the five cards after switching back. The separate desktop recovery test filled all five cards from the re-encoded clip, including a 32 mph camera-plane approach estimate, with the trail held at contact.

Seventeen Node.js tests passed, including approach-speed timing, negative contact cases, and equivalence between recalibrating a saved estimate and analyzing the same observations with the other sport selected. The clip has no independent speed or distance reference. Physical iPhone Safari verification remains pending.

# V1.85.8 validation

Desktop Chromium reproduced “The video did not confirm contact” in V1.85.7 on a CRF 28 H.264 copy of the original swing. In that scan the tracked torso shifted toward the catcher and the accepted pose samples stopped before contact. Flight observations were still present. V1.85.8 used those flight observations to narrow a second barrel search, checked the barrel against visible grip evidence, and reopened a saved version of the unsuccessful session with all five cards populated. The recovered overlay reached the contact point and held through the finish.

| Tested input and browser | Exit velocity | Launch angle | Modeled carry | Hand speed | Barrel speed near contact |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original MOV, Chromium 156.0.8078.79 | 56.9 mph | 27.9° | 149 ft | 11.4 mph | 26 mph |
| Original MOV, WebKit 26.5 with iPhone 15 profile | 57.5 mph | 27.9° | 152 ft | 11.1 mph | 24 mph |
| Re-encoded MP4, Chromium 156.0.8078.79 | 47.1 mph | 28.0° | 110 ft | 15.9 mph | 21 mph |

The difference across encodes shows the sensitivity of these single-camera estimates to the available observations. Sixteen Node.js tests passed, including an uninterrupted-pitch case and a check that the recovery withholds a result when the grip lacks support. Physical iPhone Safari and the specific browser session in the user's screenshot remain unverified.

# V1.85.7 validation

The full 5.77-second source video populated all five cards in V1.85.6. A manual rescan with a saved 4.625–5.77 second selection reproduced the blank cards and “The video did not confirm contact.” The trim shifted the timestamps used to seek individual frames and produced a barrel track without enough evidence near impact. In V1.85.7 the main analysis controls use the complete short video and keep the saved trim for playback and selected-swing analysis.

The browser regression verified a new upload, desktop rescanning from the end of the video with that same trim present, and automatic WebKit recovery of an older blank result. The tests used the original clip without manual measurement entries or marks. Both browsers found contact near 5.20 seconds.

| Browser | Exit velocity | Launch angle | Modeled carry | Hand speed | Barrel speed near contact |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop Chromium 156.0.8078.79 | 56.9 mph | 27.9° | 149 ft | 11.4 mph | 26 mph |
| WebKit 26.5 with iPhone 15 profile | 57.5 mph | 27.9° | 152 ft | 11.1 mph | 24 mph |

On the supplied clip, the softer, lighter part of the trail now runs from an observed barrel position to the detected contact point. The app labels that short section as estimated through blur. The overlay reaches contact and holds through follow-through. Browser tests verified playback, seeks, playback speed, frame stepping, prior video annotations, pose marking selection, comparison capture, and persistence. Fourteen Node.js tests passed. Physical iPhone Safari verification remains pending.

# V1.85.6 validation

The V1.85.5 playback on the original 5.77-second MOV reproduced a thick orange bend from the setup and a long line across the hitter during contact blur. V1.85.6 shows a thin, translucent barrel trace from sustained swing motion. On this clip the last supported barrel point precedes impact, so the contact ring is separate.

Chromium 156.0.8078.79 and WebKit 26.5 with an iPhone 15 profile verified that the trail grows during playback, the ring appears at the estimated contact time near 5.20 seconds, and the overlay stays pixel-identical into follow-through. Both engines verified that selecting a pose marking hides the barrel trace, switching back restores it, and manual marks and saved sessions still render. Frame stepping, playback speed, View expansion, comparison capture, five automatic metric cards, and replacing a saved video also passed.

The before-and-after desktop scans produced identical raw barrel positions and five contact estimates. Thirteen Node.js tests passed, including a regression for setup movement and a gap around contact. The iPhone profile ran in Linux WebKit. Physical iPhone Safari verification remains pending.

# V1.85.5 validation

Desktop Chromium 156.0.8078.79 automatically analyzed the original 5.77-second MOV after saving it as a new web session. WebKit 26.5 with an iPhone 15 profile did the same after loading a saved session with an older scan and missing performance results. Both runs used the Baseball sport selection. The playback video remained usable while the analysis player processed the clip. The desktop run also re-entered History during the scan and retained the in-flight result.

| Browser | Exit velocity | Launch angle | Modeled carry | Hand speed | Bat speed across blur |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop Chromium | 56.9 mph | 27.9° | 149 ft | 11.4 mph | 26 mph |
| WebKit with iPhone profile | 57.5 mph | 27.9° | 152 ft | 11.1 mph | 24 mph |

The visible trail starts at the tracked swing and ends at the estimated contact point around 5.20 seconds. The regression compared the overlay pixels just after contact and near the end of the clip and found identical results on both engines. The overlay still worked during playback, seeks, manual drawing, and reopening a saved session. Both runs also checked video replacement and saved measurement priority. Twelve Node.js tests passed.

The numbers are projected video estimates. Distance is modeled carry, and bat speed averages a short interval across the contact blur. The iPhone profile ran on Linux WebKit. Physical iPhone Safari verification remains pending.

# V1.85.4 validation

In V1.85.3, opening a newly saved video showed five dashes and left the analysis action inside the closed Swing Phase Timing panel. No scan result existed yet. V1.85.4 exposes Analyze swing and its status beside the metric cards and places the bat-trail toggle directly after View.

## Original swing clip

Both browsers loaded the supplied 5.77-second H.264 MOV, used Baseball as the session sport, and ran analysis without measurement entries or frame marks. Contact was estimated at approximately 5.20 seconds.

| Browser | Exit velocity | Launch angle | Modeled carry | Hand speed | Bat speed across blur |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 156.0.8078.79 | 56.9 mph | 27.9° | 149 ft | 11.4 mph | 26 mph |
| WebKit 26.5, iPhone 15 profile | 57.5 mph | 27.9° | 152 ft | 11.1 mph | 24 mph |

The carry model uses the projected initial velocity, a three-foot launch height, gravity, and drag in still air. The blur estimate averages the displacement of observed barrel positions across a short interval bracketing inferred contact. It requires wrist or glove evidence near both grips. These are approximate camera-plane estimates. The clip contains no reference measurements from a radar, sensor, or distance survey.

Both browser runs checked all five cards, the new button placement, scanning from the visible Analyze swing control, playback, speed selection, frame stepping, View expansion, manual drawing, comparisons, restored results after reload, and cleared estimates after replacing the video. Ten Node.js tests passed. Physical iPhone Safari verification remains pending.

# V1.85.3 validation

The saved-session browser regression used the supplied 5.77-second H.264 MOV with Baseball selected and empty measurement fields. The scan detected contact at approximately 5.20 seconds without a time mark.

| Browser | Exit velocity, video estimate | Launch angle, video estimate | Hand speed near contact, video estimate | Bat speed at contact |
| --- | ---: | ---: | ---: | --- |
| Chromium 156.0.8078.79 | 56.9 mph | 27.9° | 11.4 mph | — |
| WebKit 26.5 with iPhone 15 profile | 57.5 mph | 27.9° | 11.1 mph | — |

The barrel missed adjacent observations around contact in this clip. Both runs verified that the estimate cards update in place, survive reopening, and discard measurements tied to a replaced video. A controlled UI test exercised a populated bat speed card and confirmed that a saved measurement takes priority. The runs also rechecked the continuous trail, playback and seeking, speed selection, manual marks, and comparison-frame capture. The WebKit run used Linux iPhone emulation. Physical iPhone Safari verification remains pending.

Nine Node.js tests passed. They covered the trail drawing, calibrated flight and both swing speeds from a known moving-ball fixture, visible-glove fallback, uninterrupted pitch rejection, and blank readings when contact observations or scale are missing. Real-clip readings are camera-plane estimates. The clip has no independent radar or sensor measurements for a comparison.

# V1.85.2 validation

The browser regression suite ran with the supplied 5.77-second, 568×320, 30 fps H.264 QuickTime clip. Both runs used the bundled pose model and the browser's video decoder.

| Environment | Pose samples | Barrel observations in trail | First and last trail observations |
| --- | ---: | ---: | --- |
| Desktop Chromium 156.0.8078.79 | 141 | 24 | 4.650–5.750 s |
| WebKit 26.5 with the iPhone 15 profile | 144 | 16 | 4.917–5.717 s |

Both runs verified that a new session could save the video and complete the scan. The rendered trail grew between the contact and follow-through checks, hid before the swing on a backward seek, and stayed visible during playback and frame stepping. The tests also exercised the trail toggle, playback speed selection, View expansion, comparison-frame capture, and reopening the saved session with its trail and manual drawing intact.

Three Node.js tests passed for linking moving barrel observations across short gaps, rejecting stationary and isolated candidates, and retaining a connected trace after the swing. WebKit ran in a Linux browser with an iPhone emulation profile. A physical iPhone Safari check and accuracy measurement against hand-labeled barrel positions are pending. The trail estimates short gaps where blur hides the barrel.
