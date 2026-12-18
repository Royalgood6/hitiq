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
      const recover = HITIQBatTrail.recoverCageApproach;
      HITIQBatTrail.recoverCageApproach = (...args) => ++glovePasses <= skip ? null : recover(...args);
    },clip.skipRecovery);
    if(clip.falseImpact)await page.evaluate(()=>{
      const estimate=HITIQContactMetrics.estimate;
      let attempted=false;
      HITIQContactMetrics.estimate=(...args)=>{
        if(attempted)return estimate(...args);
        attempted=true;
        return {contact:2.304,contactPoint:{x:0.739,y:0.314},launch:-12,ev:37,distance:11,batSpeed:null,handSpeed:null};
      };
    });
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
          if(version===1865)v.playbackRate=0.25;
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
    assert.equal(scan?.analysisVersion, 1865);
    if(clip.skipRecovery)assert.ok(await page.evaluate(() => glovePasses) > clip.skipRecovery,
      'try alternate frames during the first scan');
    if(clip.netRecovery){
      await page.waitForFunction(() => reviewStarts.some(start =>
        start.version === 1865 && start.time > 2.0 && start.time < 2.30));
      await page.waitForFunction(() => {
        const v=document.querySelector('.session-card video'),c=document.querySelector('.video-annotation-overlay');
        const bridge=data.sessions[0].swingTimingAI.barrelTrace?.bridge;
        return bridge&&!v.paused&&v.currentTime>=bridge.t&&v.currentTime<=bridge.endTime+0.09&&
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
    assert.ok(trace.points.length >= 1, 'observed barrel motion');
    if(clip.netRecovery){
      assert.ok(trace.partial&&trace.bridge,'display only the recovered section near impact');
      const [first]=trace.points;
      assert.ok(first.t>=2.35&&first.t<2.41,'start at the visible incoming shaft, near impact');
      // The pale, lowered shaft appears well below the bright grip through the net.
      assert.ok(first.barrel.x*568>=300&&first.barrel.x*568<=340&&first.barrel.y*320>=152&&first.barrel.y*320<=192,
        `lowered shaft position ${Math.round(first.barrel.x*568)},${Math.round(first.barrel.y*320)} at ${first.t.toFixed(3)} s`);
      const grip=scan.handTrail.findLast(p=>p.t<=first.t+0.002);
      assert.ok(grip&&Math.hypot((grip.point.x-first.barrel.x)*568,(grip.point.y-first.barrel.y)*320)>=24,
        'do not start the orange mark at the glove or wrist');
    }
    if(withoutContact)assert.equal(trace.contact,null);
    else assert.deepEqual(trace.bridge?.end, performance.contactPoint, 'the barrel trace reaches detected contact');
    const canvas = page.locator('.video-annotation-overlay');
    if(clip.netRecovery){
      await player.evaluate(async (v,time) => { v.pause(); await seekSwingFrame(v, time); },
        (trace.bridge.t+trace.bridge.endTime)/2);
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
    if(clip.netRecovery){
      await page.getByRole('button',{name:'Show hand path'}).click();
      const blue=await canvas.evaluate(el=>{
        const {data}=el.getContext('2d').getImageData(0,0,el.width,el.height);
        return data.some((red,i)=>i%4===0&&red<142&&data[i+2]>196&&data[i+3]>106);
      });
      assert.ok(blue,'render an independent blue grip trail through the net');
      await page.getByRole('button',{name:'Hide hand path'}).click();
    }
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
    const tests=fallback?[{...clips[0],noContact:true,skipRecovery:fallback==='sequence'?3:1}]
      :process.env.HITIQ_TEST_CAGE_WRONG_HIT?[{...clips[0],falseImpact:true}]:clips;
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
