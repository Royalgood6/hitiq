const assert = require('node:assert/strict');
const { test } = require('node:test');
require('../contact-metrics.js');

const width = 360, height = 216;
const impact = { t: 1, x: 155, y: 103 };
const outgoing = { x: 920, y: -390 };
const incoming = { x: -670, y: 96 };
const normalized = (x, y) => ({ x: x / width, y: y / height });
const closer = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance,
  `expected ${actual} within ${tolerance} of ${expected}`);

function pixelsForBall(t, radius, hit) {
  const pixels = new Uint8Array(width * height * 4).fill(56);
  const elapsed = t - impact.t;
  const v = elapsed > 0 && hit ? outgoing : incoming;
  const x = impact.x + v.x * elapsed;
  const y = impact.y + v.y * elapsed;
  const halfExposure = 0.005;
  const dx = v.x * halfExposure, dy = v.y * halfExposure;
  const variance = dx * dx + dy * dy;
  for (let py = Math.floor(y - Math.abs(dy) - radius - 1); py <= y + Math.abs(dy) + radius + 1; py++){
    for (let px = Math.floor(x - Math.abs(dx) - radius - 1); px <= x + Math.abs(dx) + radius + 1; px++){
      if(px < 0 || px >= width || py < 0 || py >= height) continue;
      const u = Math.max(-1, Math.min(1, ((px - x) * dx + (py - y) * dy) / variance));
      const distance = Math.hypot(px - x - u * dx, py - y - u * dy);
      if (distance > radius + 0.55) continue;
      const value = Math.round(56 + 138 * Math.min(1, radius + 0.55 - distance));
      const i = (py * width + px) * 4;
      pixels.fill(value, i, i + 3);
    }
  }
  return pixels;
}

function fixture({ radius = 3.2, hit = true, gloves = false } = {}) {
  const original = global.document;
  global.document = { createElement() {
    return { getContext() {
      let frame;
      return { drawImage: source => { frame = source; }, getImageData: () => ({ data: frame }) };
    } };
  } };
  let observer;
  try {
    observer = HITIQContactMetrics.createBallObserver(width, height);
    for (let i = -6; i <= 5; i++) {
      const t = 1 + (i + 0.5) / 30;
      const frame = pixelsForBall(t, radius, hit);
      if (gloves) {
        const gx = impact.x - 38 + (t - 1) * 275, gy = impact.y + 7;
        for (let y = Math.floor(gy - 5); y <= gy + 5; y++) for (let x = Math.floor(gx - 5); x <= gx + 5; x++) {
          if (Math.hypot(x - gx, y - gy) > 4.7) continue;
          frame.set([215, 212, 181, 255], (y * width + x) * 4);
        }
      }
      observer.capture(frame, t, { shoulder: normalized(110, 97), scale: 34 / height });
    }
  } finally {
    global.document = original;
  }
  const bat = [], pose = [];
  for (let i = -4; i <= 3; i++) {
    const t = 1 + (i + 0.5) / 30;
    const elapsed = t - impact.t;
    const move = elapsed * 420;
    bat.push({ t, grip: normalized(impact.x - 46 + move, impact.y + 7),
      barrel: normalized(impact.x + move, impact.y) });
    pose.push({ t, wristL: normalized(impact.x - 46 + elapsed * 275, impact.y + 7) });
  }
  return { frames: observer.frames, bat, pose };
}
function analyze(input, sport = 'Baseball') {
  return HITIQContactMetrics.estimate(input.frames, input.bat, input.pose, width, height, sport);
}

test('estimates contact, exit velocity, launch angle and both swing speeds from a known trajectory', () => {
  const result = analyze(fixture());
  assert.ok(result);
  closer(result.contact, impact.t, 0.015);
  closer(result.launch, Math.atan2(390, 920) * 180 / Math.PI, 1.7);
  const unit = 2.90 / (3.2 * 2) / 17.6;
  closer(result.ev, Math.hypot(outgoing.x, outgoing.y) * unit, 4.5);
  closer(result.batSpeed, 420 * unit, 2.1);
  closer(result.handSpeed, 275 * unit, 1.6);
  assert.equal(result.batMethod, 'adjacent');
  assert.ok(result.distance > 25 && result.distance < 58);
});

test('does not turn an uninterrupted pitch or an unrelated bat into a hit', () => {
  assert.equal(analyze(fixture({ hit: false })), null);
  const input = fixture();
  input.bat = input.bat.map(frame => ({ ...frame, barrel: normalized(40, 180), grip: normalized(32, 190) }));
  assert.equal(analyze(input), null);
});

test('shows flight direction when image scale is unavailable', () => {
  const result = analyze(fixture(), 'Unspecified');
  assert.ok(Number.isFinite(result.launch));
  assert.equal(result.ev, null);
  assert.equal(result.distance, null);
  assert.equal(result.handSpeed, null);
  assert.equal(result.batSpeed, null);
});

test('withholds hand speed across a pose dropout without dropping valid ball measurements', () => {
  const input = fixture();
  input.pose = input.pose.filter(p => Math.abs(p.t - impact.t) > 0.070);
  const result = analyze(input);
  assert.ok(Number.isFinite(result.ev));
  assert.equal(result.handSpeed, null);
});

test('can measure bright gloves before impact even when the pose tracker loses the wrists', () => {
  const input = fixture({gloves: true});
  input.pose = [];
  const result = analyze(input);
  assert.ok(result);
  closer(result.handSpeed, 275 * 2.90 / (3.2 * 2) / 17.6, 2.1);
});

test('withholds bat speed when no two observed barrel positions bracket contact', () => {
  const input = fixture();
  input.bat = input.bat.filter(p => Math.abs(p.t - impact.t) > 0.034);
  const result = analyze(input);
  assert.ok(result);
  assert.equal(result.batSpeed, null);
  assert.ok(Number.isFinite(result.handSpeed));
});

test('recovers projected bat speed across a short contact gap using observed barrels and gloves', () => {
  const input = fixture({ gloves: true });
  input.pose = [];
  input.bat = [
    { t: 1 - 2.5 / 30, grip: normalized(99, 110), barrel: normalized(106, 74) },
    { t: 1 + 0.5 / 30, grip: normalized(124, 111), barrel: normalized(160, 107) },
  ];
  const result = analyze(input);
  assert.ok(result);
  assert.equal(result.batMethod, 'blur-approach');
  assert.equal(result.batBlurStart, input.bat[0].t);
  const approach = Math.hypot(impact.x - 106, impact.y - 74) / (impact.t - input.bat[0].t);
  const expected = approach * 2.90 / (3.2 * 2) / 17.6;
  closer(result.batSpeed, expected, 3);
  const detectedApproach = Math.hypot(result.contactPoint.x * width - 106, result.contactPoint.y * height - 74)
    / (result.contact - input.bat[0].t);
  // The speeds share the same ball scale. Compare their ratio to cancel it.
  const initialFlightSpeed = Math.hypot(outgoing.x, outgoing.y);
  closer(result.batSpeed / result.ev, detectedApproach / initialFlightSpeed, 0.035);
  for (const frame of input.frames) frame.gloves = [];
  assert.equal(analyze(input).batSpeed, null, 'withhold blur estimate when the grip cannot be confirmed');
});

test('recovers an otherwise missing track only with ball flight and grip-supported observations', () => {
  const input = fixture({ gloves: true });
  const observations = [
    { t: 1 - 2.5 / 30, grip: normalized(99, 110), barrel: normalized(106, 74), score: 64 },
    { t: 1 + 0.5 / 30, grip: normalized(124, 111), barrel: normalized(160, 107), score: 62 },
  ];
  const recover = frames => HITIQContactMetrics.estimate(frames, [], [], width, height, 'Baseball', observations);
  const result = recover(input.frames);
  assert.equal(result.batMethod, 'blur-approach');
  assert.deepEqual(result.batBlurObservation, observations[0]);
  assert.deepEqual(result.batBlurAfter, observations[1]);
  assert.ok(Number.isFinite(result.ev));
  assert.equal(recover(fixture({ gloves: true, hit: false }).frames), null);
  assert.equal(recover(input.frames.map(frame => ({ ...frame, gloves: [] }))), null);
});

test('changing the session sport recalculates automatic measurements from the same evidence', () => {
  const input = fixture();
  const baseball = { ...analyze(input), sport: 'Baseball' };
  const softball = HITIQContactMetrics.rescaleForSport(baseball, 'Fastpitch Softball');
  const direct = analyze(input, 'Fastpitch Softball');
  for (const metric of ['ev', 'launch', 'distance', 'batSpeed', 'handSpeed']) {
    closer(softball[metric], direct[metric], 1e-6);
    closer(HITIQContactMetrics.rescaleForSport(softball, 'Baseball')[metric], baseball[metric], 1e-6);
  }
  assert.deepEqual(softball.contactPoint, baseball.contactPoint);
  assert.equal(softball.contact, baseball.contact);
});
