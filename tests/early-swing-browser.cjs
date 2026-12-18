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
    await page.waitForFunction(() => data.sessions[0]?.swingTimingAI?.analysisVersion === 1862, null, { timeout: 120000 });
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
    console.log('Early-swing regression passed', browser.version(), result.windows);
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
