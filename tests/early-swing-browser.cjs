const assert = require('node:assert/strict');
const { chromium, webkit, devices } = require('playwright');

const clip = process.env.HITIQ_TEST_EARLY_SWING;
if (!clip) throw new Error('Set HITIQ_TEST_EARLY_SWING to the original Video (4).mov.');
const baseURL = process.env.HITIQ_BASE_URL || 'http://127.0.0.1:8000/';
const mobile = process.argv[2] === 'webkit';

async function run() {
  const browser = await (mobile ? webkit : chromium).launch({
    executablePath: mobile ? process.env.HITIQ_WEBKIT : process.env.HITIQ_CHROMIUM,
  });
  try {
    const page = await browser.newPage(mobile ? devices['iPhone 15'] : {});
    page.on('dialog', dialog => dialog.dismiss());
    await page.goto(baseURL);
    await page.locator('[data-page="lab"]').first().click();
    await page.locator('#videoInput').setInputFiles(clip);
    await page.evaluate(async () => {
      const file = document.getElementById('videoInput').files[0];
      await storeVideo('early-swing-video', file);
      data.sessions.push({
        id: 'early-swing', name: 'Early swing before reset', date: '2026-12-15',
        playerId: data.players[0].id, player: data.players[0].name, sport: 'Baseball', angle: 'Side',
        videoId: 'early-swing-video', videoName: file.name, videoSize: file.size,
        swingTimingEvents: { contact: 1.78 },
        swingTimingAI: { analysisVersion: 1860, estimated: ['contact'], performance: null, scannedAt: '2026-12-15T00:00:00Z' },
      });
      persistSwingAnnotationData();
      window.frameChecks = [];
      const capture = HITIQContactMetrics.createBallObserver;
      HITIQContactMetrics.createBallObserver = (...args) => {
        const inspector = capture(...args);
        frameChecks.push(inspector.frames);
        return inspector;
      };
    });
    await page.locator('[data-page="history"]').first().click();
    const video = page.locator('.session-card video');
    await video.evaluate(v => {
      window.reviewStarts = [];
      v.addEventListener('play', () => {
        const version=data.sessions[0].swingTimingAI.analysisVersion;
        reviewStarts.push({ time: v.currentTime, version });
        if(version===1864)v.playbackRate=0.25;
      });
    });
    await page.locator('.video-play-toggle').click();
    await page.waitForFunction(() => document.querySelector('.session-card video')?.ended);
    await page.waitForFunction(() => data.sessions[0]?.swingTimingAI?.analysisVersion === 1864, null, { timeout: 120000 });
    await page.waitForFunction(() => reviewStarts.some(start => start.version === 1864 && start.time < 0.12));
    await page.waitForFunction(() => {
      const v=document.querySelector('.session-card video'),c=document.querySelector('.video-annotation-overlay');
      return !v.paused&&v.currentTime>=0.18&&v.currentTime<=0.27&&
        c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((n,i)=>i%4===3&&n>100);
    });
    const result = await page.evaluate(() => ({
      windows: frameChecks.map(frames => [frames[0]?.t, frames.at(-1)?.t]),
      status: document.querySelector('.analysis-status')?.textContent,
      scan: data.sessions[0]?.swingTimingAI,
      marks: data.sessions[0]?.swingTimingEvents,
    }));
    assert.ok(result.windows[0][0] >= 1.20, 'the first pass favors the reset');
    assert.ok(result.windows.some(([first, last]) => first < 0.10 && last > 0.45),
      'the automatic retry covers the first swing and its initial ball flight');
    assert.equal(result.scan.performance, null, 'the clip does not support a reliable contact estimate');
    assert.equal(result.marks.contact, undefined, 'the old pose-only contact is cleared');
    assert.match(result.status, /did not confirm contact/);
    assert.match(await page.locator('[data-metric="ev"]').innerText(), /—/);
    assert.match(await page.locator('[data-metric="distance"]').innerText(), /—/);
    const trace = result.scan.barrelTrace;
    assert.ok(trace?.points.length >= 5 && trace.bridge, 'recover the early barrel positions around blur');
    assert.equal(trace.contact, null);
    assert.ok(trace.points[0].t < 0.22 && trace.points.at(-1).t < 0.45, 'keep the trail within the early swing');
    assert.ok((trace.points.at(-1).barrel.x - trace.points[0].barrel.x) * 568 > 40, 'reach the extended barrel');
    const overlay = page.locator('.video-annotation-overlay');
    const orangePixels = () => overlay.evaluate(canvas => {
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 150 && data[i + 2] < 165 && data[i + 3] > 100) count++;
      }
      return count;
    });
    await video.evaluate(async v => { v.pause(); await seekSwingFrame(v, 0.215); });
    assert.ok(await orangePixels() >= 12, 'the line is visible during the forward swing');
    await video.evaluate(v => seekSwingFrame(v, 0.39));
    assert.ok(await orangePixels() >= 18, 'render an actual line over the clip');
    const pause = await overlay.evaluate(canvas => canvas.toDataURL());
    await video.evaluate(v => seekSwingFrame(v, 1.55));
    assert.equal(await overlay.evaluate(canvas => canvas.toDataURL()), pause, 'hold the trail through the reset');
    await page.getByRole('button', { name: 'Hide bat trail' }).click();
    assert.equal(await orangePixels(), 0, 'hide the recovered trail');
    await page.getByRole('button', { name: 'Show bat trail' }).click();
    assert.ok(await orangePixels() >= 18, 'toggle the recovered trail back on');
    console.log('Early-swing regression passed', browser.version(), result.windows);
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
