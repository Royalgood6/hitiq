const assert = require('node:assert/strict');
const { test } = require('node:test');
require('../bat-trail.js');

const { findSwing, throughContact, paint } = globalThis.HITIQBatTrail;

function recordCanvas() {
  const calls = [];
  const ctx = Object.fromEntries(
    ['arc', 'beginPath', 'clip', 'lineTo', 'moveTo', 'quadraticCurveTo', 'rect', 'restore', 'save', 'stroke']
      .map(name => [name, (...args) => calls.push({ name, args })])
  );
  return { calls, ctx };
}

function trajectory(angles, missingFrames = []) {
  return angles.map((angle, i) => {
    const direction = { x: Math.cos(angle), y: Math.sin(angle) };
    const grip = { x: 0.5, y: 0.5 };
    const barrel = { x: grip.x + direction.x * 0.13, y: grip.y + direction.y * 0.20 };
    return {
      time: 1 + i / 30,
      candidates: missingFrames.includes(i)
        ? []
        : [{ direction, grip, barrel, length: 0.2, score: 58, brightness: 170, saturation: 18 }],
    };
  });
}

test('links a moving barrel across short gaps', () => {
  const frames = trajectory(Array.from({ length: 18 }, (_, i) => -1.4 + 0.17 * i), [7, 8]);
  const trail = findSwing(frames, 16 / 9);
  assert.ok(trail.length >= 10);
  assert.ok(trail[0].t < frames[7].time);
  assert.ok(trail.at(-1).t > frames[8].time);
  assert.ok(trail.every((point, i) => !i || point.t - trail[i - 1].t <= 0.17));
});

test('rejects static and isolated bat candidates', () => {
  assert.deepEqual(findSwing(trajectory(Array(17).fill(0.5)), 16 / 9), []);
  assert.deepEqual(findSwing(trajectory([0.3, 0.4, 0.5]), 16 / 9), []);
});

test('draws a connected path and retains it after the tracked swing', () => {
  const trail = findSwing(trajectory(Array.from({ length: 18 }, (_, i) => -1.4 + 0.17 * i)), 16 / 9);
  const trace = { points: trail, contact: null };
  const { calls, ctx } = recordCanvas();
  const rect = { x: 0, y: 15, width: 480, height: 270 };
  assert.equal(paint(ctx, trace, 0.5, rect), false);
  assert.equal(calls.length, 0);
  assert.equal(paint(ctx, trace, 2, rect), true);
  assert.ok(calls.filter(call => call.name === 'quadraticCurveTo').length > 5);
  assert.equal(calls.filter(call => call.name === 'stroke').length, 2);
});

test('keeps the swing start and terminates the displayed trail at observed contact', () => {
  const source = findSwing(trajectory(Array.from({length: 18}, (_, i) => -1.4 + 0.17 * i)), 16 / 9);
  const contact = (source[7].t + source[8].t) / 2;
  const ball = {x: (source[7].barrel.x + source[8].barrel.x) / 2,
    y: (source[7].barrel.y + source[8].barrel.y) / 2};
  const trace = throughContact(source, contact, 16 / 9, ball);
  assert.deepEqual(trace.points[0], source[0]);
  assert.equal(trace.points.at(-1).t, contact);
  assert.ok(Math.hypot(trace.points.at(-1).barrel.x - ball.x, trace.points.at(-1).barrel.y - ball.y) < 1e-9);
  assert.deepEqual(trace.contact, { t: contact, position: ball });
  assert.ok(trace.points.length < source.length);
  assert.ok(source.at(-1).t > contact,'original tracking remains available to the analysis');
});

test('does not add paths or bat positions while playing the finish', () => {
  const source = findSwing(trajectory(Array.from({length: 18}, (_, i) => -1.4 + 0.17 * i)), 16 / 9);
  const cutoff = (source[8].t + source[9].t) / 2;
  const trace = throughContact(source, cutoff, 16 / 9);
  const rect = { x: 0, y: 0, width: 480, height: 270 };
  const render = time => {
    const { calls, ctx } = recordCanvas();
    assert.equal(paint(ctx, trace, time, rect), true);
    return calls;
  };
  assert.deepEqual(render(cutoff),render(cutoff+0.5));
});

test('drops setup wiggles and shows contact separately across a gap in barrel observations', () => {
  const source = [
    [0, .310, .190], [.033, .306, .189], [.066, .313, .191],
    [.100, .305, .199], [.133, .298, .214], [.166, .280, .250],
    [.233, .360, .255], [.300, .465, .280],
  ].map(([t, x, y]) => ({ t, barrel: { x, y } }));
  const time = .25;
  const ball = { x: .41, y: .32 };
  const trace = throughContact(source, time, 16 / 9, ball);
  assert.ok(trace.points[0].t > 0);
  assert.deepEqual(trace.points.at(-1), source[5]);
  const rect = { x: 0, y: 0, width: 480, height: 270 };
  const before = recordCanvas();
  paint(before.ctx, trace, .22, rect);
  assert.equal(before.calls.filter(call => call.name === 'arc').length, 0);
  const after = recordCanvas();
  paint(after.ctx, trace, .30, rect);
  assert.equal(after.calls.filter(call => call.name === 'moveTo').length, 1);
  assert.deepEqual(after.calls.find(call => call.name === 'lineTo').args, [source[5].barrel.x * 480, .25 * 270]);
  assert.deepEqual(after.calls.filter(call => call.name === 'arc').map(call => call.args.slice(0, 2)),
    [[ball.x * 480, ball.y * 270]]);
});

test('reveals a short supported blur estimate progressively and ends it at the contact ring', () => {
  const source = [
    [.10, .312, .177], [.133, .304, .197], [.166, .280, .250],
    [.233, .352, .257], [.266, .430, .320],
  ].map(([t, x, y]) => ({ t, barrel: { x, y } }));
  const impact = { x: .417, y: .335 };
  const trace = throughContact(source, .25, 16 / 9, impact, .166);
  assert.ok(trace.bridge);
  assert.equal(trace.points.at(-1).t, .166);
  const rect = { x: 0, y: 0, width: 480, height: 270 };
  const partial = recordCanvas();
  paint(partial.ctx, trace, .20, rect);
  assert.ok(partial.calls.filter(c => c.name === 'quadraticCurveTo').at(-1).args[2] < impact.x * rect.width);
  assert.ok(partial.calls.every(c => c.name !== 'arc'));
  const complete = recordCanvas();
  paint(complete.ctx, trace, .25, rect);
  assert.deepEqual(complete.calls.filter(c => c.name === 'quadraticCurveTo').at(-1).args.slice(2),
    [impact.x * rect.width, impact.y * rect.height]);
  const finish = recordCanvas();
  paint(finish.ctx, trace, .50, rect);
  assert.deepEqual(complete.calls, finish.calls);
});

test('withholds an isolated short mark when contact is unknown', () => {
  const source = [
    { t: 0, barrel: { x: .315, y: .185 } },
    { t: .033, barrel: { x: .303, y: .191 } },
    { t: .066, barrel: { x: .296, y: .204 } },
  ];
  assert.deepEqual(throughContact(source, undefined, 16 / 9), { points: [], contact: null });
});

test('cage recovery omits false tips next to the glove and stops at independent contact', () => {
  const { recoverCageApproach } = HITIQBatTrail;
  const aspect = 16 / 9;
  const hand = { x: 0.60, y: 0.41 };
  const ray = (grip, barrel, score) => {
    const x = (barrel.x - grip.x) * aspect, y = barrel.y - grip.y;
    const length = Math.hypot(x, y);
    return { grip, barrel, score, length, direction: { x: x / length, y: y / length },
      brightness: 160, saturation: 16 };
  };
  const wrist = ray({ x: 0.62, y: 0.37 }, { x: 0.61, y: 0.43 }, 125);
  const wrongSide = ray(hand, { x: 0.603, y: 0.543 }, 75);
  const lowered = ray(hand, { x: 0.565, y: 0.55 }, 53);
  const extension = ray(hand, { x: 0.512, y: 0.47 }, 86);
  const frames = [
    { time: 2.35, grip: hand, candidates: [wrist] },
    { time: 2.383, grip: hand, candidates: [wrist, wrongSide, lowered] },
    { time: 2.417, grip: hand, candidates: [extension] },
    { time: 2.45, grip: hand, candidates: [extension] },
  ];
  const impact = { t: 2.42, position: { x: 0.49, y: 0.45 } };
  const trace = recoverCageApproach(frames, aspect, impact);
  assert.ok(trace?.partial);
  assert.deepEqual(trace.points.map(p => p.barrel), [lowered.barrel]);
  assert.deepEqual(trace.bridge.end, impact.position);
  assert.equal(trace.bridge.endTime, impact.t);
  assert.equal(recoverCageApproach(frames.filter(f => !f.candidates.includes(lowered)), aspect, impact), null);
  const withoutImpact = recoverCageApproach(frames, aspect, null, 2.35);
  assert.equal(withoutImpact.points[0].t, 2.383);
  assert.equal(withoutImpact.bridge.endTime, 2.417);
  assert.equal(withoutImpact.contact, null);
});

test('tracks an independent hand run after a brief wrist dropout and leaves a larger gap unjoined', () => {
  const { trackHands, paintHands } = HITIQBatTrail;
  const wrist = (t, x) => ({ t, w: { x, y: 0.51 } });
  const pose = [wrist(0.10, 0.35), wrist(0.133, 0.37), wrist(0.166, 0.40), wrist(0.266, 0.44), wrist(0.40, 0.65)];
  const path = trackHands(pose, [], 16 / 9, 0.10, 0.41);
  assert.deepEqual(path.map(p => p.t), [0.10, 0.133, 0.166, 0.266]);
  const canvas = recordCanvas();
  assert.ok(paintHands(canvas.ctx, path, 0.27, { x: 0, y: 0, width: 480, height: 270 }));
  assert.ok(canvas.calls.some(call => call.name === 'quadraticCurveTo'));
  assert.match(canvas.ctx.strokeStyle, /86,206,255/);
});
