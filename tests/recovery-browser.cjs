const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const clip = process.env.HITIQ_TEST_COMPRESSED;
const baseURL = process.env.HITIQ_BASE_URL || 'http://127.0.0.1:8000/';
if (!clip) throw new Error('Set HITIQ_TEST_COMPRESSED to the re-encoded HITIQ benchmark clip.');

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.HITIQ_CHROMIUM });
  try {
    const page = await browser.newPage();
    page.on('dialog', dialog => dialog.dismiss());
    await page.goto(baseURL);
    await page.locator('[data-page="lab"]').first().click();
    await page.locator('#videoInput').setInputFiles(clip);
    await page.evaluate(async () => {
      const video = document.getElementById('videoInput').files[0];
      await storeVideo('recovery-video', video);
      data.sessions.push({
        id: 'recovery-session', name: 'Previously unsuccessful scan', date: '2026-12-15',
        player: data.players[0].name, playerId: data.players[0].id, sport: 'Baseball', angle: 'Side',
        videoId: 'recovery-video', videoName: video.name, videoSize: video.size,
        swingTimingAI: { analysisVersion: 1857, scannedAt: '2026-12-15T00:00:00Z', performance: null },
      });
      persistSwingAnnotationData();
    });
    await page.reload();
    await page.locator('[data-page="history"]').first().click();
    const player = page.locator('.session-card video').first();
    await page.waitForFunction(() => document.querySelector('.session-card video')?.readyState >= 2);
    await page.getByRole('button', { name: 'Stop analysis', exact: true }).waitFor();
    await page.waitForFunction(() => /Scan complete|Could not complete/.test(document.querySelector('.swing-ai-status')?.textContent),
      null, { timeout: 180000 });
    const { scan, timing, status } = await page.evaluate(() => ({
      scan: data.sessions[0].swingTimingAI,
      timing: data.sessions[0].swingTimingEvents,
      status: document.querySelector('.analysis-status')?.textContent,
    }));
    console.log('Saved session recovery', { status, recovered: scan.recoveredBarrel, estimates: scan.performance });
    assert.equal(scan.analysisVersion, 1865);
    assert.equal(scan.recoveredBarrel, true);
    assert.ok(scan.performance?.contact >= 5.14 && scan.performance.contact <= 5.27);
    assert.equal(timing.contact, Number(scan.performance.contact.toFixed(3)));
    const cards = page.locator('.session-metrics-top');
    for (const metric of ['ev', 'launch', 'distance', 'batSpeed', 'handSpeed']) {
      assert.ok(Number.isFinite(scan.performance[metric]), metric);
      assert.match(await cards.locator(`[data-metric="${metric}"]`).innerText(), /Est\./i);
    }
    const trace = await page.evaluate(() => {
      const { batTrail, performance } = data.sessions[0].swingTimingAI;
      return HITIQBatTrail.throughContact(batTrail, performance.contact, 568 / 320,
        performance.contactPoint, performance.batBlurStart);
    });
    assert.ok(trace.points.length >= 2, 'the recovered path has visible barrel observations');
    assert.deepEqual(trace.bridge?.end, scan.performance.contactPoint, 'the recovered trail reaches detected contact');
    await player.evaluate((video, time) => seekSwingFrame(video, time), scan.performance.contact + 0.025);
    const canvas = page.locator('.video-annotation-overlay');
    const contact = await canvas.evaluate(el => el.toDataURL());
    await player.evaluate(video => seekSwingFrame(video, 5.68));
    assert.equal(await canvas.evaluate(el => el.toDataURL()), contact, 'the recovered trail stops growing at contact');
    console.log('Re-encoded clip browser regression passed', browser.version());
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
