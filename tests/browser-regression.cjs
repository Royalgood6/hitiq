const assert = require('node:assert/strict');
const { chromium, devices, webkit } = require('playwright');
const clip = process.env.HITIQ_TEST_VIDEO;
const baseURL = process.env.HITIQ_BASE_URL || 'http://127.0.0.1:8000/';
if (!clip) throw new Error('Set HITIQ_TEST_VIDEO to the 568×320 HITIQ benchmark swing clip.');

async function run(kind) {
  const mobile = kind === 'webkit';
  const browser = await (mobile ? webkit : chromium).launch({
    executablePath: mobile ? process.env.HITIQ_WEBKIT : process.env.HITIQ_CHROMIUM,
  });
  const start = Date.now();
  const page = await browser.newPage(mobile ? devices['iPhone 15'] : { viewport: { width: 1360, height: 900 } });
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => console.log(kind, 'PAGE ERROR', error.message));
  page.on('dialog', dialog => { console.log(kind, 'DIALOG', dialog.message()); return dialog.dismiss(); });
  page.on('console', m => { if(m.type() === 'error' && m.text().includes('HITIQ')) console.log(kind, m.text()); });
  try {
    await page.goto(baseURL);
    await page.locator('[data-page="lab"]').first().click();
    await page.locator('#sessionName').fill('Bat trail regression');
    await page.locator('#videoInput').setInputFiles(clip);
    if(mobile){
      // This preserves the shape of an older web session whose metric cards stayed blank.
      await page.evaluate(async()=>{
        const file=document.getElementById('videoInput').files[0];
        await storeVideo('legacy-video',file);
        data.sessions.unshift({id:'legacy-session',name:'Legacy swing',playerId:data.players[0].id,player:data.players[0].name,
          date:'2026-12-14',videoId:'legacy-video',videoSize:file.size,videoName:file.name,sport:'Baseball',angle:'Side',
          swingRangeStart:4.625,swingRangeEnd:5.77,
          swingTimingAI:{performance:null,analysisVersion:1855,message:'Previous scan did not confirm contact.',scannedAt:'2026-12-14T00:00:00Z'}});
        persistSwingAnnotationData();
      });
      await page.reload();
      await page.locator('[data-page="history"]').first().click();
    }else{
      await page.locator('#saveSession').click();
    }
    const video = page.locator('.session-card video').first();
    await video.waitFor();
    await page.waitForFunction(() => document.querySelector('.session-card video')?.readyState >= 1);
    console.log(kind, 'video ready', await video.evaluate(v => ({duration: v.duration, w: v.videoWidth, h: v.videoHeight})));
    await page.getByRole('button',{name:'Stop analysis',exact:true}).waitFor();
    await page.waitForFunction(() => /Tap the hitter|Scanning hitter|Could not complete|Scan complete/.test(document.querySelector('.swing-ai-status')?.textContent));
    if ((await page.locator('.swing-ai-status').textContent()).includes('Tap the hitter')) {
      const bounds = await video.boundingBox();
      const size = await video.evaluate(v => ({w: v.videoWidth, h: v.videoHeight}));
      const w = Math.min(bounds.width, bounds.height*size.w/size.h);
      const h = w*size.h/size.w;
      await video.click({position:{x:(bounds.width-w)/2+w*174/568,y:(bounds.height-h)/2+h*94/320}});
      console.log(kind, 'selected hitter');
    }
    await page.locator('.video-play-toggle').click();
    await page.waitForFunction(() => {
      const player=document.querySelector('.session-card video');
      return player && !player.paused && player.currentTime > 0.10;
    });
    await video.evaluate(v=>v.pause());
    if(!mobile){
      // Rebuilding the history controls must not discard the in-flight measurements.
      await page.locator('[data-page="history"]').first().click();
      await page.waitForFunction(()=>document.querySelector('.analysis-status')?.textContent);
    }
    await page.waitForFunction(() => /Could not complete|Scan complete/.test(document.querySelector('.swing-ai-status')?.textContent), null, {timeout: 180000});
    const results = await page.evaluate(() => ({
      result: JSON.parse(localStorage.getItem('hitiq_v1_data')).sessions[0].swingTimingAI,
      live: document.querySelector('.swing-ai-status')?.textContent
    }));
    console.log(kind, 'scan', {
      status: results.live, seconds: (Date.now()-start)/1000, poses:results.result?.frameCount,
      trail: results.result?.batTrail?.length,
      first:results.result?.batTrail?.[0],
      last:results.result?.batTrail?.at(-1)
    });
    const trail=results.result?.batTrail;
    assert.ok(trail?.length>=8,'the real scan should produce a track');
    assert.ok(trail[0].t>=4.2&&trail[0].t<5.13,'trail should start before contact in the supplied clip');
    assert.ok(trail.some(p=>p.t>=5.16&&p.t<=5.34&&p.barrel.x*568>=213),
      'track should follow the barrel out past the hitter on extension');
    assert.ok(trail.every((p,i)=>i===0||p.t-trail[i-1].t<=0.171),'no long unsupported segments');

    const row = page.locator('.session-metrics-top');
    const metric = key => row.locator(`[data-metric="${key}"]`).innerText();
    const estimates = results.result?.performance;
    assert.ok(estimates?.contact >= 5.15 && estimates.contact <= 5.25, 'detect contact without any time marks');
    assert.equal(results.result.analysisVersion,1865,'automatic scan replaced missing or outdated metrics');
    assert.equal(results.result.nativeScan,undefined,'the original low-frame-rate clip uses the existing analysis');
    assert.deepEqual(results.result.scanRange,{start:0,end:5.77},'a short video uses the full clip for the main analysis');
    assert.ok(estimates.ev >= 48 && estimates.ev <= 66, 'the original clip yields a video estimate with Baseball selected');
    assert.ok(estimates.launch >= 24 && estimates.launch <= 32, 'use the rising ball rather than the pitch direction');
    assert.ok(estimates.handSpeed >= 7 && estimates.handSpeed <= 16, 'measure the visible grip movement near contact');
    assert.ok(estimates.distance >= 125 && estimates.distance <= 175, 'model carry from the tracked launch');
    assert.ok(estimates.batSpeed >= 31 && estimates.batSpeed <= 41, 'recover the projected approach speed into contact');
    assert.equal(estimates.batMethod, 'blur-approach');
    for (const key of ['ev', 'launch', 'distance', 'handSpeed']) assert.match(await metric(key), /Est\./);
    assert.match(await metric('batSpeed'), /Approach est\./);
    await page.waitForFunction(()=>document.querySelector('.analysis-status')?.textContent.includes('ready'));
    const capturedMetrics = await row.innerText();

    const tally = ()=>page.locator('.video-annotation-overlay').evaluate(canvas => {
      const {data:p}=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
      let orange=0,green=0,contact=0;
      for(let i=0;i<p.length;i+=4){
        if(p[i]>175&&p[i+1]>60&&p[i+1]<185&&p[i+2]<130&&p[i+3]>100)orange++;
        if(p[i]<100&&p[i+1]>140&&p[i+2]<175&&p[i+3]>100)green++;
        if(p[i]>220&&p[i+1]>205&&p[i+2]>145&&p[i+3]>165)contact++;
      }
      return {orange,green,contact};
    });
    async function seek(time){
      await video.evaluate(async (v,t)=>{
        v.pause();
        if(Math.abs(v.currentTime-t)<0.005)return;
        await new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>reject(new Error('video seek timeout')),6500);
          v.addEventListener('seeked',()=>{clearTimeout(timeout);resolve();},{once:true});
          v.currentTime=t;
        });
      },time);
    }
    await seek(4);
    assert.equal((await tally()).orange,0,'future trail is hidden when scrubbing before swing');
    const aspect=await video.evaluate(v=>v.videoWidth/v.videoHeight);
    const visible=await page.evaluate(({trail,contact,aspect,point,blurStart})=>
      HITIQBatTrail.throughContact(trail,contact,aspect,point,blurStart),
      {trail,contact:estimates.contact,aspect,point:estimates.contactPoint,blurStart:estimates.batBlurStart});
    assert.ok(visible.points[0].t<estimates.contact-0.10,'visible trail includes the start of the tracked swing');
    assert.ok(visible.points[0].t>=4.85,'setup movement is trimmed from the visible trail');
    assert.ok(visible.points.at(-1).t<=estimates.contact-0.06,'observed measurements stop at the blur');
    assert.deepEqual(visible.contact,{t:estimates.contact,position:estimates.contactPoint});
    assert.deepEqual(visible.bridge?.end,estimates.contactPoint,'the supported estimate meets contact');
    assert.equal(visible.bridge?.t,estimates.batBlurStart);

    await seek(estimates.contact-0.025);
    assert.equal((await tally()).contact,0,'contact ring stays hidden before contact');

    await seek(estimates.contact+0.020);
    const contactMark=(await tally()).orange;
    assert.ok(contactMark>25,'trail canvas has a visible mark around contact');
    assert.ok((await tally()).contact>8,'the contact ring is visible at impact');
    const contactImage=await page.locator('.video-annotation-overlay').evaluate(c=>c.toDataURL());
    await seek(5.69);
    const finishMark=(await tally()).orange;
    assert.equal(finishMark,contactMark,'the trail is frozen during the follow-through');
    assert.equal(await page.locator('.video-annotation-overlay').evaluate(c=>c.toDataURL()),contactImage,
      'the frozen trail has identical pixels after contact');

    const utility = page.locator('.video-utility-row');
    assert.match(await utility.locator('.bat-trail-toggle').evaluate(button=>button.previousElementSibling?.querySelector('summary')?.textContent),/^View$/);
    await utility.getByRole('button',{name:'Hide bat trail'}).click();
    assert.equal((await tally()).orange,0,'hide removes the trail');
    await utility.getByRole('button',{name:'Show bat trail'}).click();
    assert.equal((await tally()).orange,contactMark,'show restores the saved trail');

    await seek(5.11);
    await page.evaluate(()=>showSwingMetricOnVideo(data.sessions[0].id,'headDrift'));
    assert.equal(await utility.locator('.bat-trail-toggle').getAttribute('aria-pressed'),'false');
    assert.equal((await tally()).orange,0,'selecting a pose overlay hides the barrel trace');
    assert.ok((await tally()).green>5,'pose marking still renders');
    await utility.getByRole('button',{name:'Show bat trail'}).click();
    assert.equal((await tally()).green,0,'showing the barrel trace dismisses the pose overlay');
    await seek(5.69);

    if(mobile)await page.getByText('Frame Step & Playback Speed',{exact:true}).click();
    await page.getByLabel('Playback speed',{exact:true}).selectOption('0.5');
    assert.equal(await video.evaluate(v=>v.playbackRate),0.5);
    const beforeStep=await video.evaluate(v=>v.currentTime);
    await page.getByTitle('Step back approximately one frame').click();
    await page.waitForFunction(t=>document.querySelector('.session-card video').currentTime<t,beforeStep);
    assert.ok((await tally()).orange>25,'frame stepping keeps the trail');

    await page.getByText('View',{exact:true}).click();
    await page.getByRole('button',{name:'Expand video',exact:true}).click();
    assert.ok(await page.locator('.session-video-expanded').count());
    await page.getByRole('button',{name:'Shrink video',exact:true}).click();
    await seek(4.97);
    await page.locator('.video-play-toggle').click();
    await page.waitForFunction(()=>document.querySelector('.session-card video')?.currentTime>=5.32);
    assert.ok((await tally()).orange>25,'playback paints the trail on video frames');
    await video.evaluate(v=>v.pause());

    await page.getByRole('button',{name:'Draw on Video',exact:true}).click();
    const canvas=page.locator('canvas.video-annotation-overlay');
    await canvas.scrollIntoViewIfNeeded();
    const bounds=await canvas.boundingBox();
    await page.mouse.move(bounds.x+bounds.width*0.54,bounds.y+bounds.height*0.67);
    await page.mouse.down();
    await page.mouse.move(bounds.x+bounds.width*0.77,bounds.y+bounds.height*0.67);
    await page.mouse.up();
    assert.ok((await tally()).green>35,'manual drawing still renders alongside the bat trail');
    await page.locator('.video-play-toggle').evaluate(el=>el.scrollIntoView());
    await page.getByRole('button',{name:'Capture comparison frame'}).click();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('hitiq_v1_data')).sessions[0].swingFrames?.length===1);

    await page.reload();
    await page.locator('[data-page="history"]').first().click();
    await page.waitForFunction(()=>document.querySelector('.session-card video')?.readyState>=2);
    await seek(5.69);
    assert.ok((await tally()).orange>25,'saved trail survives reload');
    assert.ok((await tally()).green>35,'manual annotation survives reload');
    assert.equal(await row.innerText(), capturedMetrics, 'video-derived measurements survive reload');
    if(!mobile){
      await seek(5.77);
      await page.evaluate(()=>{
        const s=data.sessions[0];
        s.swingRangeStart=4.625;
        s.swingRangeEnd=5.77;
        s.swingTimingAI.performance=null;
        persistSwingAnnotationData();
        refreshSessionMetrics(s.id);
      });
      assert.match(await metric('ev'),/—/);
      await page.getByRole('button',{name:'Analyze again'}).click();
      await page.waitForFunction(()=>document.querySelector('.analysis-status')?.textContent.includes('ready'),null,{timeout:180000});
      const rescan=await page.evaluate(()=>{
        const s=data.sessions[0];
        return {range:s.swingTimingAI.scanRange,trim:s.swingRangeStart,time:document.querySelector('.session-card video').currentTime,
          performance:s.swingTimingAI.performance};
      });
      assert.deepEqual(rescan.range,{start:0,end:5.77});
      assert.equal(rescan.trim,4.625,'full-video scan preserves the saved trim');
      assert.equal(rescan.time,5.77,'analysis leaves the playback position alone');
      for(const [key,tolerance] of Object.entries({ev:3,launch:1,distance:10,handSpeed:3,batSpeed:5})){
        assert.ok(Number.isFinite(rescan.performance?.[key]),'rescan recovers '+key);
        assert.ok(Math.abs(rescan.performance[key]-estimates[key])<=tolerance,'rescan stays within the tracking tolerance for '+key);
      }
      const rescannedMetrics=await row.innerText();
      const rescannedLaunch=await metric('launch');

      const editSport = async sport => {
        await page.getByRole('button',{name:'Edit session',exact:true}).click();
        await page.locator('.session-card').getByLabel('Sport',{exact:true}).selectOption(sport);
        await page.getByRole('button',{name:'Save changes',exact:true}).click();
        await page.waitForFunction(value=>document.querySelector('.analysis-status')?.textContent.includes(value),sport);
      };
      await editSport('Fastpitch Softball');
      const softball=await page.evaluate(()=>data.sessions[0].swingTimingAI.performance);
      const ballDiameterRatio=12/(Math.PI*2.9);
      assert.ok(Math.abs(softball.ev-rescan.performance.ev*ballDiameterRatio)<0.001);
      assert.ok(Math.abs(softball.batSpeed-rescan.performance.batSpeed*ballDiameterRatio)<0.001);
      const displayedSpeed=async key=>Number((await metric(key)).match(/(\d+(?:\.\d+)?) mph/)?.[1]);
      const batPrecision=softball.batMethod?.startsWith('blur-')?1:10;
      assert.equal(await displayedSpeed('ev'),Math.round(softball.ev*10)/10);
      assert.equal(await displayedSpeed('batSpeed'),Math.round(softball.batSpeed*batPrecision)/batPrecision);
      assert.equal(await metric('launch'),rescannedLaunch);
      assert.equal(softball.contact,rescan.performance.contact,'changing sport keeps the detected contact');
      assert.ok(softball.distance>rescan.performance.distance);
      await editSport('Baseball');
      assert.equal(await row.innerText(),rescannedMetrics,'restoring baseball reproduces the readings');
    }
    await page.evaluate(() => {
      const session = data.sessions[0];
      // Controlled values exercise display and precedence independently of this clip's evidence.
      session.ev = 77;
      session.swingTimingAI.performance.batSpeed = 62.4;
      session.swingTimingAI.performance.batMethod = 'adjacent';
      refreshSessionMetrics(session.id);
    });
    assert.match(await metric('ev'), /77 mph$/);
    assert.match(await metric('batSpeed'), /62\.4 mph · Est\./);
    await page.getByLabel('Replace saved video').setInputFiles(clip);
    await page.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('hitiq_v1_data')).sessions[0];
      const cards = document.querySelectorAll('.session-metrics-top [data-metric]:not([data-metric="ev"])');
      return s.ev === 77 && !s.swingTimingAI.performance && !s.swingTimingAI.handTrail && !s.swingTimingAI.barrelTrace &&
        cards.length === 4 &&
        Array.from(cards).every(card => card.textContent.includes('—'));
    });
    for (const key of ['launch', 'distance', 'handSpeed', 'batSpeed']) assert.match(await metric(key), /—/);
    assert.match(await metric('ev'), /77 mph$/);
    const version=browser.version();
    console.log(kind,'passed browser regression',{version,contactMark,finishMark});
    console.log(kind,'video estimates', {contact: estimates.contact, ev: estimates.ev, launch: estimates.launch,
      distance: estimates.distance, handSpeed: estimates.handSpeed, batSpeed: estimates.batSpeed, batMethod: estimates.batMethod});
  } finally {
    await browser.close();
  }
}

const requested=process.argv.length>2?process.argv.slice(2):['chromium','webkit'];
Promise.allSettled(requested.map(run)).then(results => {
  for(const r of results)if(r.status==='rejected'){console.error(r.reason);process.exitCode=1;}
});
