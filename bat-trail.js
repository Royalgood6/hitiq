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

  function createDetector({ recovery = false } = {}) {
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
      if (recovery && hand) {
        // Wrist and glove centers can be offset from the handle after the hands roll.
        for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
          if (dx || dy) origins.push({ x: hand.x + dx * originStep * 0.75, y: hand.y + dy * originStep * 0.75 });
        }
      }
      const candidates = [];
      const luminance = (pixels, x, y) => {
        const i = (Math.round(y) * width + Math.round(x)) * 4;
        return (pixels[i] * 2 + pixels[i + 1] * 5 + pixels[i + 2]) / 8;
      };
      const inFrame = (x, y, margin) => x >= margin && x < width - margin &&
        y >= margin && y < height - margin;

      for (const origin of origins) {
        const handOffset = hand ? distance(origin, hand) / torso : distance(origin, body) / torso * 0.55;
        for (let d = 0; d < directions.length; d += recovery ? 1 : 2) {
          const direction = directions[d];
          const shoulderDistance = distance(body, origin);
          const shoulderAlignment = shoulderDistance > torso * 0.30
            ? ((body.x - origin.x) * direction.x + (body.y - origin.y) * direction.y) / shoulderDistance
            : 0;
          if (shoulderAlignment > 0.78 && !(recovery && hand && handOffset < 0.27)) continue;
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
            const ridge = recovery ? Math.max(high, low) : sign > 0 ? high : low;
            if (ridge >= (recovery ? 7 : 9)) {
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
            if (misses > (recovery ? 7 : 4)) break;
            const coverage = hits / (i - start + 1);
            if (length < shortest || coverage < (recovery ? 0.58 : 0.70) || tail < 2) continue;
            const insideTorso = Math.abs(x - body.x) < torso * 0.72 && y - body.y > torso * 0.24;
            const insideHead = Math.hypot((x-body.x)/(torso*0.45),(y-body.y+torso*0.57)/(torso*0.36)) < 1;
            const verticalBackground = direction.y < -0.93 && Math.abs(x-body.x) > torso*0.68 &&
              y < body.y-torso*1.24 && (!hand || handOffset>0.58);
            const reach = Math.hypot(x-body.x,y-body.y) / torso;
            const warm = saturation / hits;
            const brightness = light / hits;
            const motionScore = motion / hits;
            if (insideTorso || insideHead || verticalBackground || reach > (recovery ? 2.4 : 1.95) || motionScore < 7 || (warm > 65 && brightness < 110)) continue;
            const score = strength / (i - start + 1) * 0.50 + motionScore * 0.72 +
              Math.min(36, length / torso * 25) - handOffset * (recovery ? 38 : 16) -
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
  const projectedDistance = (a, b, aspect) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

  function withGrip(frame, candidate, aspect, originLimit = 0.072, tipLimit = 0.108) {
    return frame.grip && projectedDistance(frame.grip, candidate.grip, aspect) <= originLimit &&
      projectedDistance(frame.grip, candidate.barrel, aspect) >= tipLimit;
  }

  function recoverQuickSwing(frames, aspect, gripBurst) {
    const { time, grip, direction } = gripBurst;
    const along = (a, b) => (a.x - b.x) * aspect * direction.x + (a.y - b.y) * direction.y;
    const spread = (a, b) => projectedDistance(a.barrel, b.barrel, aspect);
    // Require a shaft projecting past the independently tracked hands at first extension.
    // A candidate on the hands or during the reset cannot define this endpoint.
    const finish = frames.filter(f => f.time >= time + 0.047 && f.time <= time + 0.165)
      .flatMap(f => f.candidates.filter(p => p.score >= 62 && p.length >= 0.145 &&
        withGrip(f, p, aspect, 0.082, 0.135) &&
        along(p.barrel, p.grip) > p.length * 0.80 && along(p.barrel, grip) >= 0.12)
        .map(p => ({ ...p, t: f.time })))[0];
    if (!finish) return null;

    const approach = frames.filter(f => f.time >= time - 0.15 &&
      f.time < finish.t - 0.045 && f.time <= time + 0.080).reverse();
    const points = [];
    for (const frame of approach) {
      const next = points[0];
      const candidates = frame.candidates.filter(p => {
        if (p.score < 48 || p.length < 0.116 || p.saturation > 55 ||
            !withGrip(frame, p, aspect, 0.098, 0.106)) return false;
        const hand = frame.grip;
        if (along(p.barrel, hand) > 0.099 || p.barrel.y > hand.y - 0.014) return false;
        if (!next) return along(p.barrel, hand) <= -0.12 &&
          p.direction.y < -0.09 && p.direction.y > -0.64 && finish.t - frame.time <= 0.128;
        const travel = spread(next, p);
        const turn = angleBetween(next.direction, p.direction);
        return next.t - frame.time <= 0.071 && travel <= 0.16 && turn <= 1.28 &&
          p.barrel.y <= next.barrel.y + 0.010 && along(p.barrel, next.barrel) >= -0.044 &&
          p.direction.y <= next.direction.y + 0.16;
      });
      const chosen = candidates.reduce((best, p) => {
        const rank = p.score + p.length * (next ? 65 : 138) - (next ? spread(next, p) * 64 + angleBetween(next.direction, p.direction) * 23 : 0);
        return !best || rank > best.rank ? { rank, p } : best;
      }, null)?.p;
      if (chosen) points.unshift({ ...chosen, t: frame.time });
    }
    if (points.length < 3 || points[0].direction.y > -0.65) return null;
    const last = points.at(-1), previous = points.at(-2);
    const start = last.barrel, end = finish.barrel;
    // Through the brief blur, limit both tangent handles to the observed stroke.
    // The incoming tip may turn back across the body before reaching extension.
    const lower = Math.max(start.y, end.y) + 0.046;
    const handle = {
      x: Math.max(0, start.x + within((start.x - previous.barrel.x) * 0.65, -0.026, 0.026)),
      y: Math.min(lower, start.y + Math.max(0, last.barrel.y - previous.barrel.y) * 1.15),
    };
    const exitHandle = {
      x: end.x - (end.x - start.x) * 0.36,
      y: within(end.y - finish.direction.y * 0.067, Math.min(start.y, end.y) - 0.016, lower),
    };
    return { points: [...points, finish].map(({ t, grip, barrel }) => ({ t, grip, barrel })),
      contact: null, interpolateApproach: true, bridge: {
        t: last.t, endTime: finish.t, start, end, control: handle, exitControl: exitHandle,
      } };
  }

  function recoverCageApproach(frames, aspect, impact, burstTime) {
    const distanceTo = (a, b) => projectedDistance(a, b, aspect);
    const focus = impact?.t ?? burstTime;
    if (!Number.isFinite(focus)) return null;
    const visible = frames.flatMap(f => f.candidates.filter(p => p.score >= 43 && p.saturation <= 55 &&
      withGrip(f, p, aspect, 0.065, 0.106)).map(p => ({ ...p, t: f.time, hand: f.grip })));
    const exits = visible.filter(p => p.score >= 64 && p.brightness >= 108 &&
      (impact ? Math.abs(p.t - focus) <= 0.042 && distanceTo(p.barrel, impact.position) <= 0.118
        : p.t >= focus + 0.034 && p.t <= focus + 0.14) &&
      visible.some(q => q.t > p.t && q.t - p.t <= 0.069 && q.score >= 56 &&
        distanceTo(q.barrel, p.barrel) <= 0.080 && angleBetween(q.direction, p.direction) <= 0.48));

    for (const exit of exits) {
      // A net or glove can score well. Find the preceding distal shaft from
      // its relationship to the observed handle and the corroborated extension.
      const landing = impact?.position ?? exit.barrel;
      const stop = impact?.t ?? exit.t;
      const earliest = impact ? exit.t - 0.080 : burstTime + 0.006;
      // Limit weak ridges that extend into the net based on the nearby clear shaft.
      const visibleTip = p => mix(p.grip, p.barrel, Math.min(1, exit.length * 1.10 / p.length));
      const candidates = visible.filter(p => {
        const elapsed = exit.t - p.t;
        const lift = (p.barrel.y - exit.barrel.y);
        const turn = angleBetween(p.direction, exit.direction);
        const handTravel = distanceTo(p.hand, exit.hand);
        const travel = distanceTo(p.barrel, landing);
        const forward = (landing.x - p.barrel.x) * aspect * exit.direction.x +
          (landing.y - p.barrel.y) * exit.direction.y;
        const towardExtension = (visibleTip(p).x - p.hand.x) * aspect * Math.sign(exit.direction.x);
        return (Math.abs(exit.direction.x) < 0.55 || towardExtension >= 0.013) && elapsed >= 0.015 && elapsed <= 0.080 && p.t >= earliest && p.t < stop - 0.012 &&
          handTravel <= 0.19 && travel >= 0.039 && travel <= 0.236 &&
          forward >= -0.014 && turn <= 1.65 && turn >= 0.16 && lift > -0.092;
      });
      const before = candidates.reduce((best, p) => {
        const rank = p.score + p.length * 37 - (exit.t - p.t) * 150 -
          distanceTo(p.grip, p.hand) * 128;
        return !best || best.rank < rank ? { rank, p } : best;
      }, null)?.p;
      if (!before) continue;
      const start = visibleTip(before);
      const motion = landing.y - start.y;
      const control = {
        x: mix(start, landing, 0.53).x,
        y: within(landing.y - exit.direction.y * distanceTo(start, landing) * 0.36,
          Math.min(start.y, landing.y) - 0.015, Math.max(start.y, landing.y) + Math.min(0.028, Math.abs(motion) + 0.01)),
      };
      return { points: [{ t: before.t, grip: before.grip, barrel: start }],
        contact: impact, partial: true, bridge: { t: before.t, endTime: stop, start, end: landing, control } };
    }
    return null;
  }

  function hasWristSupportedApproach(trace, pose, aspect) {
    if (!trace?.bridge || !trace.contact) return false;
    let supported = 0;
    for (const { t, grip, barrel } of trace.points) {
      if (!grip || projectedDistance(grip, barrel, aspect) < 0.092) continue;
      const wrist = pose.find(f => f.grip && Math.abs(f.t - t) <= 0.024)?.grip;
      if (!wrist || projectedDistance(wrist, barrel, aspect) < 0.135) continue;
      const dx = (barrel.x-grip.x)*aspect, dy = barrel.y-grip.y;
      const wx = (grip.x-wrist.x)*aspect, wy = grip.y-wrist.y;
      const length = Math.hypot(dx,dy);
      const along = (wx*dx+wy*dy)/length;
      const across = Math.abs(wx*dy-wy*dx)/length;
      // The net can hide the handle while a more distal piece of shaft is visible.
      if (along >= -0.035 && along <= 0.17 && across <= 0.067) supported++;
    }
    return supported >= 2;
  }

  function trackHands(pose, gloves, aspect, start, stop) {
    const bestRun = samples => {
      let run = [], best = [];
      for (const sample of samples) {
        if (!sample.point || sample.t < start || sample.t > stop) continue;
        const last = run.at(-1);
        if (last) {
          const elapsed = sample.t - last.t;
          const gapLimit = elapsed > 0.072 ? 0.095 : 0.22;
          if (elapsed > 0.105 || projectedDistance(sample.point, last.point, aspect) > gapLimit) run = [];
        }
        run.push(sample);
        if (run.length >= 3 && run.length > best.length &&
            projectedDistance(run[0].point, sample.point, aspect) >= 0.028) best = [...run];
      }
      return best;
    };
    const wrists = bestRun(pose.map(f => ({ t: f.t, point: f.w ?? f.grip })));
    return wrists.length ? wrists : bestRun(gloves.map(({ t, x, y }) => ({ t, point: { x, y } })));
  }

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

  function paint(ctx, trace, time, rect, handPath = false) {
    const { points, contact, bridge, interpolateApproach } = trace;
    const impact = contact && time >= contact.t ? contact.position : null;
    if ((!points.length || points[0].t > time) && !impact) return false;

    const toCanvas = point => ({ x: rect.x + point.x * rect.width, y: rect.y + point.y * rect.height });
    const width = Math.max(1.8, rect.width / 335);
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const paintRun = run => {
      const visible = run.filter(p => p.t <= time);
      const last = visible.at(-1), next = run[visible.length];
      // The recovery pass has already linked these observations to the same swing.
      // Reveal that segment between the sampled frames instead of jumping at its end.
      const maxGap = interpolateApproach ? 0.105 : 0.073;
      const maxTravel = interpolateApproach ? 0.17 : 0.095;
      if (last && next && next.t - last.t <= maxGap &&
          projectedDistance(next.barrel, last.barrel, rect.width / rect.height) <= maxTravel) {
        visible.push({ barrel: mix(last.barrel, next.barrel, (time - last.t) / (next.t - last.t)) });
      }
      if (visible.length < 2) return;
      const trail = visible.map(p => toCanvas(p.barrel));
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
      ctx.strokeStyle = handPath ? 'rgba(86,206,255,0.93)' : 'rgba(255,187,105,0.84)';
      ctx.lineWidth = width;
      ctx.stroke();
    };
    paintRun(bridge ? points.filter(p => p.t <= bridge.t) : points);
    if (bridge && time > bridge.t) {
      const progress = Math.min(1, (time - bridge.t) / (bridge.endTime - bridge.t));
      const start = toCanvas(bridge.start), control = toCanvas(bridge.control), end = toCanvas(bridge.end);
      const handle = mix(start, control, progress);
      const tip = mix(handle, mix(control, end, progress), progress);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      if (bridge.exitControl) {
        const exitControl = toCanvas(bridge.exitControl);
        const mid = mix(control, exitControl, progress);
        const edge = mix(exitControl, end, progress);
        const entry = mix(handle, mid, progress);
        const last = mix(entry, mix(mid, edge, progress), progress);
        ctx.bezierCurveTo(handle.x, handle.y, entry.x, entry.y, last.x, last.y);
      } else {
        ctx.quadraticCurveTo(handle.x, handle.y, tip.x, tip.y);
      }
      ctx.strokeStyle = 'rgba(33,19,11,0.28)';
      ctx.lineWidth = width + 1.2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,201,132,0.68)';
      ctx.lineWidth = width;
      ctx.stroke();
      paintRun(points.filter(p => p.t >= bridge.endTime));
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

  function paintHands(ctx, samples, time, rect) {
    return paint(ctx, {
      points: samples.map(({ t, point }) => ({ t, barrel: point })), interpolateApproach: true,
    }, time, rect, true);
  }

  global.HITIQBatTrail = { createDetector, findSwing, throughContact, recoverQuickSwing, recoverCageApproach,
    hasWristSupportedApproach, trackHands, paint, paintHands };
})(globalThis);
