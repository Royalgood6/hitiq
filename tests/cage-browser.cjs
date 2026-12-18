const assert = require('node:assert/strict');
const { chromium, webkit, devices } = require('playwright');

const baseURL = process.env.HITIQ_BASE_URL || 'http://127.0.0.1:8000/';
const clips = [
  { path: process.env.HITIQ_TEST_CAGE_FIRST, contact: 2.42, metric: 'batSpeed', netRecovery: true },
  { path: process.env.HITIQ_TEST_CAGE_SECOND, contact: 2.085, metric: 'handSpeed' },
];
if (clips.some(clip => !clip.path)) throw new Error('Set HITIQ_TEST_CAGE_FIRST and HITIQ_TEST_CAGE_SECOND to the two cage clips.');
const mobile = process.argv[2] === 'webkit';

async function checkClip(browser, clip) {
  const page = await browser.newPage(mobile ? devices['iPhone 15'] : { viewport: { width: 1200, height: 880 } });
  page.on('dialog', dialog => dialog.dismiss());
  try {
    await page.goto(baseURL);
    if(clip.skipRecovery)await page.evaluate(skip=>{
      HITIQContactMetrics.estimate = () => null;
      window.glovePasses = 0;
      const recover = HITIQBatTrail.recoverGlovedSwing;
      HITIQBatTrail.recoverGlovedSwing = (...args) => ++glovePasses <= skip ? null : recover(...args);
    },clip.skipRecovery);
    await page.locator('[data-page="lab"]').first().click();
    await page.locator('#sessionName').fill('Cage playback test');
    await page.locator('#videoInput').setInputFiles(clip.path);
    await page.locator('#saveSession').click();
    const player = page.locator('.session-card video');
    if(clip.netRecovery){
      await player.evaluate(v => {
        window.reviewStarts = [];
        v.addEventListener('play', () => {
          const version=data.sessions[0].swingTimingAI?.analysisVersion;
          reviewStarts.push({ time: v.currentTime, version });
          if(version===1864)v.playbackRate=0.25;
        });
      });
      await page.locator('.video-play-toggle').click();
      await page.waitForFunction(() => document.querySelector('.session-card video')?.ended);
    }
    await page.waitForFunction(() => /estimates ready|did not confirm|Could not complete|Tap the hitter/.test(
      document.querySelector('.analysis-status')?.textContent || ''), null, { timeout: 180000 });
    const { scan, status } = await page.evaluate(() => ({
      scan: data.sessions[0]?.swingTimingAI,
      status: document.querySelector('.analysis-status')?.textContent,
    }));
    console.log(clip.path, status, scan?.performance, scan?.barrelTrace?.points.map(p=>p.t));
    const performance = scan?.performance;
    assert.equal(scan?.analysisVersion, 1864);
    if(clip.skipRecovery)assert.ok(await page.evaluate(() => glovePasses) > clip.skipRecovery,
      'try alternate frames during the first scan');
    if(clip.netRecovery){
      await page.waitForFunction(() => reviewStarts.some(start =>
        start.version === 1864 && start.time > 2.0 && start.time < 2.30));
      await page.waitForFunction(() => {
        const v=document.querySelector('.session-card video'),c=document.querySelector('.video-annotation-overlay');
        return !v.paused&&v.currentTime>=2.31&&v.currentTime<=2.37&&
          c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((n,i)=>i%4===3&&n>100);
      });
    }
    const withoutContact=clip.noContact||clip.netRecovery&&!performance;
    if(withoutContact){
      assert.equal(performance, null);
      assert.match(await page.locator('[data-metric="ev"]').innerText(), /—/);
    }else{
      assert.ok(performance?.cageView, status);
      assert.ok(Math.abs(performance.contact - clip.contact) < 0.07);
      assert.ok(Number.isFinite(performance[clip.metric]));
      assert.equal(performance.ev, null);
      assert.equal(performance.distance, null);
      assert.match(await page.locator('.session-metrics-top').innerText(), /Image flight angle/);
    }

    const trace = await page.evaluate(() => {
      const { barrelTrace, batTrail, performance } = data.sessions[0].swingTimingAI;
      return barrelTrace ?? HITIQBatTrail.throughContact(batTrail, performance?.contact, 568 / 320,
        performance?.contactPoint, performance?.batBlurStart, 0.14);
    });
    assert.ok(trace.points.length >= (clip.netRecovery?2:1), 'observed barrel motion');
    if(clip.netRecovery)assert.ok(trace.points[0].t > 2.24 && trace.points[0].t < 2.4,'the trace belongs to the earlier swing');
    if(withoutContact)assert.equal(trace.contact,null);
    else assert.deepEqual(trace.bridge?.end, performance.contactPoint, 'the barrel trace reaches detected contact');
    const canvas = page.locator('.video-annotation-overlay');
    if(clip.netRecovery){
      await player.evaluate(async v => { v.pause(); await seekSwingFrame(v, 2.33); });
      assert.ok(await canvas.evaluate(el => el.getContext('2d').getImageData(0,0,el.width,el.height).data
        .some((value,index) => index % 4 === 3 && value > 90)), 'the trail appears before contact');
    }
    const finish=Math.max(clip.contact,trace.bridge?.endTime??0,trace.points.at(-1).t);
    await player.evaluate((video, time) => seekSwingFrame(video, time), finish + 0.03);
    const overlay = await canvas.evaluate(el => {
      const pixels = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
      return { image: el.toDataURL(), visible: pixels.some((value, i) => i % 4 === 3 && value > 90) };
    });
    assert.ok(overlay.visible, 'trail is visible in the browser');
    await player.evaluate((video, time) => seekSwingFrame(video, time), finish + 0.35);
    assert.equal(await canvas.evaluate(el => el.toDataURL()), overlay.image, 'trail holds after contact');
  } finally {
    await page.close();
  }
}

async function run() {
  const browser = await (mobile ? webkit : chromium).launch({
    executablePath: mobile ? process.env.HITIQ_WEBKIT : process.env.HITIQ_CHROMIUM,
  });
  try {
    const fallback=process.env.HITIQ_TEST_CAGE_NO_CONTACT;
    const tests=fallback?[{...clips[0],noContact:true,skipRecovery:fallback==='sequence'?3:1}]:clips;
    for (const clip of tests) await checkClip(browser, clip);
    console.log('Cage playback checks passed', browser.version());
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
