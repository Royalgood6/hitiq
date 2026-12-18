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
        if(version===1865)v.playbackRate=0.25;
      });
    });
    await page.locator('.video-play-toggle').click();
    await page.waitForFunction(() => document.querySelector('.session-card video')?.ended);
    await page.waitForFunction(() => data.sessions[0]?.swingTimingAI?.analysisVersion === 1865, null, { timeout: 120000 });
    await page.waitForFunction(() => reviewStarts.some(start => start.version === 1865 && start.time < 0.12));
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
    const sourceTip = t => trace.points.reduce((best,p) => Math.abs(p.t-t)<Math.abs(best.t-t)?p:best).barrel;
    const upright = sourceTip(0.217), lowered = sourceTip(0.283), extended = trace.points.at(-1);
    // Source frames at 0.195, 0.261 and 0.361 s show the upright shaft,
    // the dark blur behind the hands and first extension before recoil.
    assert.ok(upright.x * 568 > 219 && upright.x * 568 < 254 && upright.y * 320 < 100);
    assert.ok(lowered.x * 568 >= 184 && lowered.x * 568 <= 231 && lowered.y * 320 >= 115 && lowered.y * 320 <= 150);
    assert.ok(extended.t > 0.36 && extended.t < 0.395 && extended.barrel.x * 568 >= 360 && extended.barrel.y * 320 < 156,
      'reach the extended barrel in its source frame before the 0.395 s recoil');
    assert.ok(trace.bridge.exitControl, 'the blur gap uses two tangent handles');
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
    await video.evaluate(v => seekSwingFrame(v, 0.39));
    const orangeOnly = await overlay.evaluate(canvas => canvas.toDataURL());
    const showHands = page.getByRole('button', { name: 'Show hand path' });
    assert.equal(await showHands.getAttribute('aria-pressed'), 'false');
    await showHands.click();
    const colorCount = () => overlay.evaluate(canvas => {
      const { data } = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
      let blue=0, orange=0;
      for (let i=0;i<data.length;i+=4) {
        if (data[i+3]<106) continue;
        if (data[i+2]>196&&data[i]<142) blue++;
        if (data[i]>150&&data[i+2]<165) orange++;
      }
      return { blue,orange };
    });
    const both = await colorCount();
    assert.ok(both.orange > 18 && both.blue > 18,'separate overlays can both be shown');
    await page.getByRole('button',{name:'Hide bat trail'}).click();
    const handsOnly=await colorCount();
    assert.equal(handsOnly.orange,0);
    assert.ok(handsOnly.blue>=both.blue,'the blue trail remains when orange is hidden');
    await video.evaluate(v => seekSwingFrame(v, 0.12));
    assert.equal((await colorCount()).blue, 0, 'future hand movement is hidden');
    await page.locator('.video-play-toggle').click();
    await page.waitForFunction(() => {
      const v=document.querySelector('.session-card video'),c=document.querySelector('.video-annotation-overlay');
      const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      return !v.paused&&v.currentTime>=0.24&&v.currentTime<=0.48&&
        pixels.some((red,i)=>i%4===0&&red<142&&pixels[i+2]>196&&pixels[i+3]>106);
    });
    await video.evaluate(async v => { v.pause(); await seekSwingFrame(v, 0.39); });
    await page.getByRole('button',{name:'Show bat trail'}).click();
    await page.getByRole('button',{name:'Hide hand path'}).click();
    assert.equal(await overlay.evaluate(canvas => canvas.toDataURL()),orangeOnly);
    const hands=result.scan.handTrail;
    assert.ok(hands.length>=4&&hands.at(-1).t>=0.28,'the hand path covers the visible wrist movement into the swing');
    assert.ok(hands.some(p=>p.t>=0.245&&p.t<=0.27&&p.point.x*568>=251&&p.point.x*568<=296),
      'hands track near the handle rather than the distant barrel');
    console.log('Early-swing and independent hand-path regression passed', browser.version(), result.windows);
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
