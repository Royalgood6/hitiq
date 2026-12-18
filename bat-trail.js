(function (global) {
  'use strict';

  const angleStep = Math.PI / 36;
  const directions = Array.from({ length: 72 }, (_, i) => ({
    x: Math.cos(i * angleStep),
    y: Math.sin(i * angleStep),
  }));
  const maxGap = 0.17;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y)));
  const within = (value, min, max) => Math.max(min, Math.min(max, value));

  function createDetector() {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let recent = [];

    return function observe(video, time, grip, torsoScale, shoulder) {
      const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
      const width = Math.max(1, Math.round(video.videoWidth * scale));
      const height = Math.max(1, Math.round(video.videoHeight * scale));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        recent = [];
      }
      ctx.drawImage(video, 0, 0, width, height);
      const rgba = ctx.getImageData(0, 0, width, height).data;
      const before = recent[0]?.pixels;
      recent.push({ time, pixels: rgba });
      while (recent.length > 1 && time - recent[0].time > 0.14) recent.shift();
      if (!shoulder || !Number.isFinite(torsoScale)) return [];

      const hand = grip && { x: grip.x * width, y: grip.y * height };
      const body = { x: shoulder.x * width, y: shoulder.y * height };
      const torso = within(torsoScale * height, 12, height * 0.42);
      const step = Math.max(1.5, torso * 0.052);
      const shortest = Math.max(14, torso * 0.64);
      const longest = Math.min(Math.hypot(width, height) * 0.35, torso * 2.05);
      const minRadius = Math.max(1.2, torso * 0.040);
      const originStep = Math.max(3, torso * 0.17);
      const origins = [];
      for (let y = -0.53 * torso; y <= 0.46 * torso; y += originStep) {
        for (let x = -1.04 * torso; x <= 1.4 * torso; x += originStep) {
          if (hand && Math.hypot(x + body.x - hand.x, y + body.y - hand.y) > torso * 1.15) continue;
          origins.push({ x: body.x + x, y: body.y + y });
        }
      }
      if (hand) origins.unshift(hand);
      const candidates = [];
      const luminance = (pixels, x, y) => {
        const i = (Math.round(y) * width + Math.round(x)) * 4;
        return (pixels[i] * 2 + pixels[i + 1] * 5 + pixels[i + 2]) / 8;
      };
      const inFrame = (x, y, margin) => x >= margin && x < width - margin &&
        y >= margin && y < height - margin;

      for (const origin of origins) {
        const handOffset = hand ? distance(origin, hand) / torso : distance(origin, body) / torso * 0.55;
        for (let d = 0; d < directions.length; d += 2) {
          const direction = directions[d];
          const shoulderDistance = distance(body, origin);
          const shoulderAlignment = shoulderDistance > torso * 0.30
            ? ((body.x - origin.x) * direction.x + (body.y - origin.y) * direction.y) / shoulderDistance
            : 0;
          if (shoulderAlignment > 0.78) continue;
          let strength = 0, motion = 0, hits = 0, tail = 0, misses = 0, sign = 0;
          let light = 0, saturation = 0;
          let best = null;
          const start = 3;
          for (let i = start; (i + 1) * step <= longest; i++) {
            const length = (i + 1) * step;
            const x = origin.x + direction.x * length;
            const y = origin.y + direction.y * length;
            if (!inFrame(x, y, minRadius * 3 + 1)) break;
            const center = luminance(rgba, x, y);
            const a = luminance(rgba, x - direction.y * minRadius * 2.4, y + direction.x * minRadius * 2.4);
            const b = luminance(rgba, x + direction.y * minRadius * 2.4, y - direction.x * minRadius * 2.4);
            const high = Math.min(center - a, center - b);
            const low = Math.min(a - center, b - center);
            if (!sign && Math.max(high,low) >= 10) sign = high >= low ? 1 : -1;
            const ridge = sign > 0 ? high : low;
            if (ridge >= 9) {
              strength += Math.min(68, ridge);
              motion += before ? Math.min(68, Math.abs(center - luminance(before, x, y))) : 0;
              const pixel = (Math.round(y) * width + Math.round(x)) * 4;
              const red = rgba[pixel], green = rgba[pixel + 1], blue = rgba[pixel + 2];
              light += center;
              saturation += Math.max(red, green, blue) - Math.min(red, green, blue);
              hits++;
              misses = 0;
              tail++;
            } else {
              misses++;
              tail = 0;
            }
            if (misses > 4) break;
            const coverage = hits / (i - start + 1);
            if (length < shortest || coverage < 0.70 || tail < 2) continue;
            const insideTorso = Math.abs(x - body.x) < torso * 0.72 && y - body.y > torso * 0.24;
            const insideHead = Math.hypot((x-body.x)/(torso*0.45),(y-body.y+torso*0.57)/(torso*0.36)) < 1;
            const verticalBackground = direction.y < -0.93 && Math.abs(x-body.x) > torso*0.68 &&
              y < body.y-torso*1.24 && (!hand || handOffset>0.58);
            const reach = Math.hypot(x-body.x,y-body.y) / torso;
            const warm = saturation / hits;
            const brightness = light / hits;
            const motionScore = motion / hits;
            if (insideTorso || insideHead || verticalBackground || reach > 1.95 || motionScore < 7 || (warm > 65 && brightness < 110)) continue;
            const score = strength / (i - start + 1) * 0.50 + motionScore * 0.72 +
              Math.min(36, length / torso * 25) - handOffset * 16 -
              Math.max(0, shoulderAlignment) * 11 -
              Math.max(0, warm - 23) * 0.83 - Math.max(0, 100 - brightness) * 0.64;
            if (!best || score > best.score) best = { length, score, brightness, warm };
          }
          if (best?.score >= 30) candidates.push({
            grip: { x: origin.x / width, y: origin.y / height },
            barrel: {
              x: (origin.x + direction.x * best.length) / width,
              y: (origin.y + direction.y * best.length) / height,
            },
            direction, length: best.length / height, score: best.score, brightness: best.brightness, saturation: best.warm,
          });
        }
      }
      candidates.sort((a, b) => b.score - a.score);
      const distinct = [];
      for (const candidate of candidates) {
        if (distinct.every(other => angleBetween(other.direction, candidate.direction) >= 0.28 ||
            Math.hypot((other.barrel.x-candidate.barrel.x)*width,(other.barrel.y-candidate.barrel.y)*height)>torso*0.38)) {
          distinct.push(candidate);
        }
        if (distinct.length === 12) break;
      }
      return distinct;
    };
  }

  function findSwing(frames, aspect) {
    const recent = [];
    const tracks = [];
    const frameCandidates = new Map();
    for (const frame of frames) {
      frameCandidates.set(frame.time, frame.candidates);
      while (recent[0] && frame.time - recent[0].time > maxGap) recent.shift();
      const previous = recent.flatMap(item => item.choices);
      const choices = frame.candidates.map(candidate => {
        const score = Math.min(1.6, candidate.score / 48) - 0.58;
        let best = { ...candidate, t: frame.time, value: score, count: 1, turn: 0, previous: null };
        for (const prior of previous) {
          const dt = frame.time - prior.t;
          const turn = angleBetween(prior.direction, candidate.direction);
          const lengthChange = Math.abs(Math.log(candidate.length / prior.length));
          const maxTurn = dt >= 0.061 ? Math.PI : 0.16 + dt * 34;
          if (dt <= 0 || turn > maxTurn || lengthChange > 0.28 + dt * 6 ||
            distance(prior.grip, candidate.grip) > 0.013 + dt * 1.2) continue;
          const appearanceChange = Math.abs(candidate.brightness - prior.brightness) * 0.011 +
            Math.abs(candidate.saturation - prior.saturation) * 0.017;
          const sweep = Math.hypot((prior.barrel.x-candidate.barrel.x)*aspect,prior.barrel.y-candidate.barrel.y);
          const settled = prior.previous?.previous &&
            angleBetween(prior.direction, prior.previous.direction) < 0.35 &&
            angleBetween(prior.previous.direction, prior.previous.previous.direction) < 0.35;
          const abruptTurn = settled ? Math.max(0,turn-0.73)*1.6 : 0;
          const value = prior.value + score + Math.min(sweep, dt * 2.8) * 4.9 -
            turn * 0.18 - abruptTurn - lengthChange * 1.3 - Math.max(0, dt - 0.039) * 3.3 -
            distance(prior.grip, candidate.grip) * 7 - appearanceChange;
          if (value > best.value) best = {
            ...candidate, t: frame.time, value, count: prior.count + 1,
            turn: prior.turn + turn, previous: prior,
          };
        }
        return best;
      });
      recent.push({ time: frame.time, choices });
      tracks.push(...choices.filter(choice => choice.count >= 5 && choice.turn > 0.40));
    }

    tracks.sort((a, b) => b.value - a.value);
    for (const track of tracks) {
      const points = [];
      for (let item = track; item; item = item.previous) {
        const better = frameCandidates.get(item.t).find(candidate => candidate.score >= item.score + 5 &&
          angleBetween(item.direction, candidate.direction) < 0.36 &&
          distance(item.grip, candidate.grip) < 0.056 && distance(item.barrel, candidate.barrel) < 0.085 &&
          Math.abs(Math.log(candidate.length / item.length)) < 0.4);
        const observed = better || item;
        points.push({ t: item.t, grip: observed.grip, barrel: observed.barrel, direction: observed.direction });
      }
      points.reverse();
      const motion = points.slice(1).map((point, i) => {
        const old = points[i];
        const dx = (point.barrel.x - old.barrel.x) * aspect;
        const dy = point.barrel.y - old.barrel.y;
        return Math.hypot(dx, dy) / (point.t - old.t);
      });
      const peak = Math.max(...motion);
      if (peak < 0.52) continue;
      const moving = motion.map(speed => speed >= Math.max(0.36, peak * 0.16));
      const start = moving.findIndex(Boolean);
      const finish = moving.lastIndexOf(true);
      if (finish - start < 3) continue;
      const swing = points.slice(Math.max(0, start - 2), finish + 4);
      const first = swing[0].barrel;
      const spread = Math.max(...swing.map(p => Math.hypot((p.barrel.x - first.x) * aspect, p.barrel.y - first.y)));
      if (spread >= 0.095) {
        // Keep nearby follow-through observations even when the moving portion has ended.
        for (const frame of frames) {
          const last = swing[swing.length - 1];
          const elapsed = frame.time - last.t;
          if (elapsed <= 0) continue;
          if (elapsed > maxGap) break;
          const next = frame.candidates.find(candidate => candidate.score >= 46 &&
            angleBetween(last.direction, candidate.direction) < 0.60 &&
            distance(last.grip, candidate.grip) < 0.047 &&
            distance(last.barrel, candidate.barrel) < 0.078);
          if (next) swing.push({ t: frame.time, grip: next.grip, barrel: next.barrel, direction: next.direction });
        }
        return swing.map(({ t, grip, barrel }) => ({ t, grip, barrel }));
      }
    }
    return [];
  }

  const mix = (a, b, fraction) => ({ x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction });

  function throughContact(samples, contact, aspect, ballPoint, blurStart, maxBlurTime = 0.104) {
    if (!samples?.length) return { points: [], contact: null };
    const tipDistance = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
    const hasContactTime = Number.isFinite(contact);
    // A bat-only scan ends its trail at the strongest observed tip movement.
    if (!hasContactTime) {
      let largest = 0;
      for (let i = 1; i < samples.length; i++) {
        const duration = samples[i].t - samples[i - 1].t;
        if (duration <= 0 || duration > maxGap) continue;
        const speed = tipDistance(samples[i].barrel, samples[i - 1].barrel) / duration;
        if (speed > largest) {
          largest = speed;
          contact = samples[i].t;
        }
      }
    }
    const observed = samples.filter(p => p.t <= contact);
    if (!observed.length) return { points: [], contact: null };

    // A lone out-and-back point can come from a reflection or equipment near the hitter.
    const points = observed.filter((p, i) => {
      if (!i || i === observed.length - 1) return true;
      const before = observed[i - 1], after = observed[i + 1];
      if (after.t - before.t > 0.10) return true;
      const jump = Math.min(tipDistance(p.barrel, before.barrel), tipDistance(p.barrel, after.barrel));
      const chord = tipDistance(before.barrel, after.barrel);
      return jump <= 0.035 || chord >= jump * 0.65;
    });
    // Start at sustained barrel travel rather than the small movements in the stance.
    const onset = points.findIndex((p, i) => {
      let traveled = 0;
      for (let j = i + 1; j < points.length && points[j].t - p.t <= 0.14; j++) {
        traveled += tipDistance(points[j - 1].barrel, points[j].barrel);
        const progress = tipDistance(p.barrel, points[j].barrel);
        if (j >= i + 2 && progress >= 0.026 && progress >= traveled * 0.76) return true;
      }
      return false;
    });
    // Keep one supported run when blur or a false detection separates observations.
    let start = Math.max(0, onset);
    let visible = [];
    let reachesVerifiedPoint = false;
    for (let i = start + 1; i <= points.length; i++) {
      const prior = points[i - 1], next = points[i];
      const gap = next ? next.t - prior.t : Infinity;
      if (gap <= 0.055 || (gap <= 0.10 && tipDistance(prior.barrel, next.barrel) <= 0.105)) continue;
      const run = points.slice(start, i);
      const reachesBlur = Number.isFinite(blurStart) && run.some((p, j) => (j > 0 || maxBlurTime > 0.104) && p.t === blurStart);
      if (reachesBlur || !reachesVerifiedPoint && run.length >= visible.length) {
        visible = run;
        reachesVerifiedPoint = reachesBlur;
      }
      start = i;
    }
    const last = visible.at(-1), next = last === points.at(-1) ? samples[observed.length] : undefined;
    if (!hasContactTime && visible.every(p => tipDistance(p.barrel, visible[0].barrel) < 0.075)) {
      return { points: [], contact: null };
    }
    const patch = next && last.t < contact && next.t - last.t <= 0.073 &&
      tipDistance(last.barrel, next.barrel) <= 0.095;
    const impact = hasContactTime && ballPoint && ballPoint.x >= 0 && ballPoint.x <= 1 &&
      ballPoint.y >= 0 && ballPoint.y <= 1 ? { t: contact, position: ballPoint } : null;
    const blurIndex = impact && Number.isFinite(blurStart) ? visible.findIndex(p => p.t === blurStart) : -1;
    if (blurIndex >= (maxBlurTime > 0.104 ? 0 : 1) && contact - blurStart > 0 && contact - blurStart <= maxBlurTime) {
      const start = visible[blurIndex].barrel, prior = visible[blurIndex - 1]?.barrel ?? start;
      const end = impact.position;
      // Aim from the observed approach without overshooting or drawing a hook inside the gap.
      const handle = (value, previous, finish) => {
        const delta = finish - value;
        const direction = Math.sign(delta);
        const step = Math.max(0, Math.min(Math.abs(delta) * 0.85, (value - previous) * direction * 2.4));
        return value + delta * 0.14 + direction * step;
      };
      const control = { x: handle(start.x, prior.x, end.x), y: handle(start.y, prior.y, end.y) };
      return { points: visible.slice(0, blurIndex + 1), contact: impact, bridge: { t: blurStart, endTime: contact, start, control, end } };
    }
    if (patch) {
      const barrel = mix(last.barrel, next.barrel, (contact - last.t) / (next.t - last.t));
      visible.push({ t: contact, barrel });
    }
    return { points: visible, contact: impact };
  }

  function paint(ctx, trace, time, rect) {
    const { points, contact, bridge } = trace;
    const visible = points.filter(p => p.t <= time);
    const impact = contact && time >= contact.t ? contact.position : null;
    if (!visible.length && !impact) return false;
    const last = visible.at(-1), next = points[visible.length];
    const aspect = rect.width / rect.height;
    if (last && next && next.t - last.t <= 0.073 &&
        Math.hypot((next.barrel.x - last.barrel.x) * aspect, next.barrel.y - last.barrel.y) <= 0.095) {
      visible.push({ barrel: mix(last.barrel, next.barrel, (time - last.t) / (next.t - last.t)) });
    }

    const toCanvas = point => ({ x: rect.x + point.x * rect.width, y: rect.y + point.y * rect.height });
    const width = Math.max(1.8, rect.width / 335);
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const trail = visible.map(p => toCanvas(p.barrel));
    if (trail.length > 1) {
      ctx.beginPath();
      ctx.moveTo(trail[0].x, trail[0].y);
      for (let i = 1; i < trail.length - 1; i++) {
        const p = trail[i];
        const mid = mix(p, trail[i + 1], 0.5);
        ctx.quadraticCurveTo(p.x, p.y, mid.x, mid.y);
      }
      const end = trail.at(-1);
      ctx.lineTo(end.x, end.y);
      ctx.strokeStyle = 'rgba(33,19,11,0.30)';
      ctx.lineWidth = width + 1.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,187,105,0.84)';
      ctx.lineWidth = width;
      ctx.stroke();
    }
    if (bridge && time > bridge.t) {
      const progress = Math.min(1, (time - bridge.t) / (bridge.endTime - bridge.t));
      const start = toCanvas(bridge.start), control = toCanvas(bridge.control), end = toCanvas(bridge.end);
      const handle = mix(start, control, progress);
      const tip = mix(handle, mix(control, end, progress), progress);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.quadraticCurveTo(handle.x, handle.y, tip.x, tip.y);
      ctx.strokeStyle = 'rgba(33,19,11,0.28)';
      ctx.lineWidth = width + 1.2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,201,132,0.68)';
      ctx.lineWidth = width;
      ctx.stroke();
    }
    if (impact) {
      const position = toCanvas(impact);
      ctx.beginPath();
      ctx.arc(position.x, position.y, Math.max(3, width * 1.35), 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(33,19,11,0.36)';
      ctx.lineWidth = width + 0.9;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,240,180,0.83)';
      ctx.lineWidth = Math.max(1.25, width * 0.65);
      ctx.stroke();
    }
    ctx.restore();
    return true;
  }

  global.HITIQBatTrail = { createDetector, findSwing, throughContact, paint };
})(globalThis);
