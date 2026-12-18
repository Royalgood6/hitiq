const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium, webkit, devices } = require('playwright');

const width = 640, height = 360;
const contact = { t: 1.004, x: 242, y: 169 };
const grip = { x: 169, y: contact.y };
const outgoing = { x: 4150, y: -1960 }, incoming = { x: -2850, y: 450 };
const radius = 3.95, angularSpeed = 36, batLength = contact.x - grip.x;
const unit = 2.9 / (radius * 2) / 17.6;
const expected = { ev: Math.hypot(outgoing.x, outgoing.y) * unit,
  launch: Math.atan2(-outgoing.y, outgoing.x) * 180 / Math.PI, batSpeed: batLength * angularSpeed * unit };

function paint(frame, x, y, dx, dy, radius, color) {
  const extent = radius + 0.5;
  const squared = dx * dx + dy * dy;
  for (let py = Math.max(0, Math.floor(y + Math.min(0, dy) - extent));
      py < Math.min(height, y + Math.max(0, dy) + extent); py++) {
    for (let px = Math.max(0, Math.floor(x + Math.min(0, dx) - extent));
        px < Math.min(width, x + Math.max(0, dx) + extent); px++) {
      const pos = squared ? Math.max(0, Math.min(1, ((px - x) * dx + (py - y) * dy) / squared)) : 0;
      const alpha = Math.max(0, Math.min(1, extent - Math.hypot(px - x - dx * pos, py - y - dy * pos)));
      const index = (py * width + px) * 3;
      for (let ch = 0; ch < 3; ch++) frame[index + ch] += (color[ch] - frame[index + ch]) * alpha;
    }
  }
}

function fixture(directory, fps, hit = true) {
  const output = path.join(directory, `${fps}-${hit}.mp4`);
  const pixelsPerFrame = width * height * 3;
  const frames = Math.round(1.35 * fps);
  const rgb = Buffer.alloc(frames * pixelsPerFrame, 43);
  for (let index = 0; index < frames; index++) {
    const frame = rgb.subarray(index * pixelsPerFrame, (index + 1) * pixelsPerFrame);
    const t = index / fps;
    const elapsed = t - contact.t;
    const angle = Math.max(-2.03, Math.min(1.95, elapsed * angularSpeed));
    paint(frame, grip.x, grip.y, Math.cos(angle) * batLength, Math.sin(angle) * batLength, 2.5, [180, 180, 184]);
    const velocity = hit && elapsed > 0 ? outgoing : incoming;
    // Each image is rendered at its own source timestamp with a brief exposure.
    const exposure = 0.00065;
    paint(frame, contact.x + velocity.x * (elapsed - exposure), contact.y + velocity.y * (elapsed - exposure),
      velocity.x * exposure * 2, velocity.y * exposure * 2, radius, [245, 245, 234]);
  }
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pixel_format', 'rgb24',
    '-video_size', `${width}x${height}`, '-framerate', String(fps), '-i', '-', '-c:v', 'libx264', '-threads', '1',
    '-pix_fmt', 'yuv420p', '-crf', '12', '-movflags', '+faststart', output], { input: rgb });
  assert.equal(result.status, 0, String(result.error || result.stderr));
  return output;
}

async function scan(page, file, unstableStartup = false) {
  await page.locator('#videoInput').setInputFiles(file);
  return page.evaluate(async ({ width, height, grip, unstableStartup }) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01';
    const source = URL.createObjectURL(document.querySelector('#videoInput').files[0]);
    video.src = source;
    document.body.append(video);
    try {
      await waitForSwingVideo(video);
      if (unstableStartup) {
        // Keep the decoded frames and their native timestamps. Simulate jitter
        // in the playback clock during the decoder's initial callbacks.
        const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
        const requestFrame = video.requestVideoFrameCallback.bind(video);
        let count = 0, jitter = 0;
        Object.defineProperty(video, 'currentTime', {
          get: () => clock.get.call(video) + jitter,
          set: time => clock.set.call(video, time),
        });
        video.requestVideoFrameCallback = callback => requestFrame((now, metadata) => {
          jitter = count < 7 ? (count % 2 ? -1 : 1) / 120 : 0;
          count++;
          try { callback(now, metadata); } finally { jitter = 0; }
        });
      }
      return await HITIQNativeImpact.scan(video, {
        start: 0.74, end: 1.25, pose: [], sport: 'Baseball', seek: seekSwingFrame, cancelled: () => false,
        guide: () => ({ shoulder: { x: 112 / width, y: 176 / height }, grip: { x: grip.x / width, y: grip.y / height }, scale: 75 / height }),
      });
    } finally {
      URL.revokeObjectURL(source);
      video.remove();
    }
  }, { width, height, grip, unstableStartup });
}

const close = (actual, value, tolerance) => assert.ok(Number.isFinite(actual) && Math.abs(actual - value) <= tolerance,
  `expected ${actual} within ${tolerance} of ${value}`);

async function checkSavedSession(page, file) {
  await page.evaluate(({ width, height, grip }) => {
    // The rendered target contains a bat and a ball. Supply the fixture's pose
    // guide so this test exercises the saved-session scan and real pixel trackers.
    const point = (x, y) => ({ x: x / width, y: y / height, visibility: 1 });
    window.swingHitterTarget = () => ({ ...point(112, 213.5), shoulder: point(112, 176), scale: 75 / height });
    window.hitiqFocusedInference = (_model, _video, _target, _state, time) => {
      const lm = Array.from({ length: 33 }, () => ({ visibility: 0 }));
      for (const [index, x, y] of [[0, 110, 132], [11, 103, 176], [12, 121, 176], [23, 102, 251], [24, 122, 251],
        [27, 100, 318], [28, 128, 318], [15, grip.x - (time < 0.95 ? 12 : 0), grip.y], [16, grip.x, grip.y]]) {
        lm[index] = point(x, y);
      }
      return { landmarks: [lm] };
    };
  }, { width, height, grip });
  await page.locator('[data-page="lab"]').first().click();
  await page.locator('#sessionName').fill('Known 120 fps contact');
  await page.locator('#videoInput').setInputFiles(file);
  await page.locator('#saveSession').click();
  await page.waitForFunction(() => data.sessions[0]?.swingTimingAI?.scannedAt ||
    /Could not complete/.test(document.querySelector('.swing-ai-status')?.textContent || ''), null, { timeout: 120000 });
  const { performance, nativeScan, message } = await page.evaluate(() => data.sessions[0].swingTimingAI);
  assert.equal(nativeScan?.applied, true, message);
  assert.equal(performance?.nativeFrameRate, 120, message);
  close(performance.contact, contact.t, 0.008);
  for (const [field, tolerance] of [['ev', 10], ['launch', 3], ['batSpeed', 9]]) {
    close(performance[field], expected[field], tolerance);
    assert.match(await page.locator(`.session-metrics-top [data-metric="${field}"]`).innerText(), /Est\./i);
  }
  assert.match(await page.locator('.analysis-status').innerText(), /120 fps source timing/);
  console.log('Saved-session metric cards populated from native frames', nativeScan);
}

async function run() {
  const mobile = process.argv[2] === 'webkit';
  const browser = await (mobile ? webkit : chromium).launch({
    executablePath: mobile ? process.env.HITIQ_WEBKIT : process.env.HITIQ_CHROMIUM,
  });
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hitiq-source-frames-'));
  try {
    const page = await browser.newPage(mobile ? devices['iPhone 15'] : {});
    page.on('dialog', dialog => dialog.dismiss());
    await page.goto(process.env.HITIQ_BASE_URL || 'http://127.0.0.1:8000/');
    for (const fps of [60, 120]) {
      const scanResult = await scan(page, fixture(directory, fps), fps === 120);
      console.log(browser.version(), `${fps} fps`, scanResult?.timing, scanResult?.result);
      assert.equal(scanResult?.timing.fps, fps, 'native frame rate identified from source presentation timestamps');
      assert.ok(scanResult.timing.frameCount >= fps * 0.46);
      const { result, trail } = scanResult;
      assert.ok(trail.length >= 5, 'pixel detector follows the rendered bat');
      close(result?.contact, contact.t, 0.008);
      close(result?.ev, expected.ev, 10);
      close(result?.launch, expected.launch, 3);
      close(result?.batSpeed, expected.batSpeed, 9);
      assert.equal(result.batMethod, 'adjacent');
    }
    const noHit = await scan(page, fixture(directory, 120, false));
    assert.equal(noHit?.timing.fps, 120);
    assert.equal(noHit.result, null, 'bat motion and an uninterrupted pitch do not establish contact');
    assert.equal(await scan(page, fixture(directory, 30)), null, 'the existing low frame rate path handles this clip');
    await checkSavedSession(page, path.join(directory, '120-true.mp4'));
  } finally {
    await browser.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
