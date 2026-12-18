(function (global) {
  'use strict';

  const inchesPerMphSecond = 17.6;
  const ballDiameter = { Baseball: 2.90, 'Fastpitch Softball': 12 / Math.PI };
  const ballMassKg = { Baseball: 0.145, 'Fastpitch Softball': 0.190 };
  const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const length = (x, y) => Math.hypot(x, y);
  const separation = (a, b) => length(a.x - b.x, a.y - b.y);
  const finitePoint = p => p && Number.isFinite(p.x) && Number.isFinite(p.y);
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const toPixels = (p, width, height) => ({ x: p.x * width, y: p.y * height });

  function movingObjects(before, current, after, width, height, mask, queue) {
    let moving = 0;
    for (let i = 0; i < mask.length; i++) {
      mask[i] = current[i] - Math.max(before[i], after[i]) >= 9 ? 1 : 0;
      moving += mask[i];
    }
    if (moving > mask.length * 0.23) return [];

    const objects = [];
    const maxSize = Math.max(40, height * height * 0.004);
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      mask[i] = 0;
      queue[0] = i;
      let size = 1, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0, peak = 0, edge = false;
      for (let q = 0; q < size; q++) {
        const position = queue[q];
        const x = position % width, y = (position / width) | 0;
        sx += x;
        sy += y;
        xx += x * x;
        yy += y * y;
        xy += x * y;
        peak = Math.max(peak, current[position] - Math.max(before[position], after[position]));
        edge ||= x === 0 || x === width - 1 || y === 0 || y === height - 1;
        for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
          for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++) {
            const next = row * width + col;
            if (!mask[next]) continue;
            mask[next] = 0;
            queue[size++] = next;
          }
        }
      }
      if (edge || size < 5 || size > maxSize || peak < 17) continue;
      const x = sx / size, y = sy / size;
      const vx = xx / size - x * x, vy = yy / size - y * y, cross = xy / size - x * y;
      const difference = length(vx - vy, 2 * cross);
      const major = Math.sqrt(1 + 6 * (vx + vy + difference));
      const minor = Math.sqrt(Math.max(1, 1 + 6 * (vx + vy - difference)));
      if (major > width * 0.115 || minor < 1.15 || minor > Math.max(9, height * 0.027) ||
          size / (major * minor) < 0.48) continue;
      const angle = Math.atan2(2 * cross, vx - vy) / 2;
      objects.push({ x, y, major, minor, angle, peak });
    }
    objects.sort((a, b) => objectQuality(b) - objectQuality(a));
    return objects.slice(0, 56);
  }

  function objectQuality(p) {
    return Math.min(2, (p.peak || 0) / 45) + Math.min(1.4, p.major / p.minor / 4);
  }

  function brightGloves(data, luma, previous, width, height, guide) {
    if (!finitePoint(guide?.shoulder) || !Number.isFinite(guide.scale) || !previous) return [];
    const shoulder = toPixels(guide.shoulder, width, height);
    const torso = guide.scale * height;
    if (torso < 13) return [];
    const left = Math.max(0, Math.floor(shoulder.x - torso * 1.65));
    const top = Math.max(0, Math.floor(shoulder.y - torso * 0.63));
    const w = Math.min(width, Math.ceil(shoulder.x + torso * 1.65)) - left;
    const h = Math.min(height, Math.ceil(shoulder.y + torso * 0.87)) - top;
    if (w < 6 || h < 6) return [];
    const mask = new Uint8Array(w * h);
    const queue = new Int32Array(mask.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = (y + top) * width + x + left, i = p * 4;
      if (luma[p] >= 171 && data[i + 2] >= 110 && data[i] - data[i + 1] < 38 &&
        data[i + 1] - data[i + 2] < 79 && data[i] >= 133) mask[y * w + x] = 1;
    }
    const gloves = [];
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      mask[i] = 0;
      queue[0] = i;
      let area = 1, sx = 0, sy = 0, lowX = w, highX = 0, lowY = h, highY = 0, brightness = 0, motion = 0;
      for (let j = 0; j < area; j++) {
        const k = queue[j], x = k % w, y = (k / w) | 0;
        lowX = Math.min(x, lowX);
        highX = Math.max(x, highX);
        lowY = Math.min(y, lowY);
        highY = Math.max(y, highY);
        sx += x;
        sy += y;
        const p = (y + top) * width + x + left;
        brightness += luma[p];
        motion += Math.abs(luma[p] - previous[p]);
        for (let row = Math.max(0, y - 1); row <= Math.min(h - 1, y + 1); row++) {
          for (let col = Math.max(0, x - 1); col <= Math.min(w - 1, x + 1); col++) {
            const next = row * w + col;
            if (!mask[next]) continue;
            mask[next] = 0;
            queue[area++] = next;
          }
        }
      }
      const dx = highX - lowX + 1, dy = highY - lowY + 1;
      if (area < Math.max(7, torso * torso * 0.01) || area > torso * torso * 0.22 ||
        Math.min(dx, dy) < 3 || Math.max(dx, dy) / Math.min(dx, dy) > 3.8 ||
        area / (dx * dy) < 0.35) continue;
      gloves.push({ x: sx / area + left, y: sy / area + top, area, brightness: brightness / area, motion: motion / area });
    }
    return gloves;
  }

  function createBallObserver(sourceWidth, sourceHeight) {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 960 / Math.max(sourceWidth, sourceHeight));
    const width = canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    const height = canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const planes = Array.from({ length: 3 }, () => new Uint8Array(width * height));
    const mask = new Uint8Array(width * height);
    const queue = new Int32Array(width * height);
    const times = [];
    const gloves = [];
    let index = 0;
    const frames = [];
    return {
      width, height, frames,
      capture(video, time, guide) {
        ctx.drawImage(video, 0, 0, width, height);
        const data = ctx.getImageData(0, 0, width, height).data;
        const slot = index++ % 3;
        const plane = planes[slot];
        for (let i = 0, j = 0; i < plane.length; i++, j += 4) {
          plane[i] = (54 * data[j] + 183 * data[j + 1] + 19 * data[j + 2]) >> 8;
        }
        times[slot] = time;
        gloves[slot] = brightGloves(data, plane, index > 1 ? planes[(slot + 2) % 3] : null,
          width, height, guide);
        if (index < 3) return;
        const middle = (slot + 2) % 3, first = (slot + 1) % 3;
        const points = time - times[first] <= 0.1
          ? movingObjects(planes[first], planes[middle], plane, width, height, mask, queue)
          : [];
        frames.push({ t: times[middle], points, gloves: gloves[middle] });
      },
    };
  }

  function aligned(point, vx, vy) {
    return point.major / point.minor < 1.85 ||
      Math.abs(Math.cos(point.angle) * vx + Math.sin(point.angle) * vy) >= length(vx, vy) * 0.83;
  }

  function trajectory(points) {
    const t = points.reduce((sum, p) => sum + p.t, 0) / points.length;
    const x = points.reduce((sum, p) => sum + p.x, 0) / points.length;
    const y = points.reduce((sum, p) => sum + p.y, 0) / points.length;
    const variance = points.reduce((sum, p) => sum + (p.t - t) ** 2, 0);
    if (!variance) return null;
    const vx = points.reduce((sum, p) => sum + (p.t - t) * (p.x - x), 0) / variance;
    const vy = points.reduce((sum, p) => sum + (p.t - t) * (p.y - y), 0) / variance;
    const error = Math.max(...points.map(p => separation(p, { x: x + vx * (p.t - t), y: y + vy * (p.t - t) })));
    return { t, x, y, vx, vy, error, points: points.slice(), start: points[0].t, end: points[points.length - 1].t };
  }

  function flightSegments(frames, width, height, nativeInterval) {
    const segments = [];
    const position = (from, vx, vy, delta) => ({ x: from.x + vx * delta, y: from.y + vy * delta });
    // Chains use independent decoded frames and a motion-aligned streak when one is visible.
    for (let i = 0; i < frames.length - 2; i++) {
      const first = frames[i], second = frames[i + 1];
      const dt = second.t - first.t;
      if (dt < (nativeInterval ? nativeInterval * 0.72 : 0.009) || dt > 0.051) continue;
      for (const a of first.points) for (const b of second.points) {
        const vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
        const speed = length(vx, vy);
        if (speed < height * 0.38 || speed > width * (nativeInterval ? 12 : 7) ||
            b.minor / a.minor < 0.45 || b.minor / a.minor > 2.2 ||
            !aligned(a, vx, vy) || !aligned(b, vx, vy)) continue;
        const points = [{ ...a, t: first.t }, { ...b, t: second.t }];
        for (let k = i + 2; k < Math.min(frames.length, i + 5); k++) {
          const frame = frames[k], last = points[points.length - 1];
          if (frame.t - last.t > 0.071) break;
          const line = trajectory(points);
          const expected = position(line, line.vx, line.vy, frame.t - line.t);
          const tolerance = Math.max(2.6, last.minor * 1.20, speed * (frame.t - last.t) * 0.24);
          let next = null, error = Infinity;
          for (const candidate of frame.points) {
            const ratio = candidate.minor / last.minor;
            if (ratio < 0.43 || ratio > 2.35 || !aligned(candidate, line.vx, line.vy)) continue;
            const miss = separation(candidate, expected);
            const cost = miss - Math.min(1, objectQuality(candidate) * 0.32);
            if (miss <= tolerance && cost < error) {
              next = candidate;
              error = cost;
            }
          }
          if (!next) break;
          points.push({ ...next, t: frame.t });
          if (points.length < 3) continue;
          const fit = trajectory(points);
          if (fit.error <= Math.max(2.5, median(points.map(p => p.minor)) * 1.2)) segments.push(fit);
        }
      }
    }
    return segments;
  }

  function flightAt(line, time) {
    return { x: line.x + line.vx * (time - line.t), y: line.y + line.vy * (time - line.t) };
  }

  function outerBatDistance(point, observation, width, height) {
    const grip = toPixels(observation.grip, width, height), tip = toPixels(observation.barrel, width, height);
    const dx = tip.x - grip.x, dy = tip.y - grip.y, squared = dx * dx + dy * dy;
    const fraction = squared ? clamp(((point.x - grip.x) * dx + (point.y - grip.y) * dy) / squared, 0.52, 1.16) : 1;
    return separation(point, { x: grip.x + fraction * dx, y: grip.y + fraction * dy });
  }

  function findImpact(frames, width, height, distanceFromHitter, cageView = false, nativeInterval) {
    const segments = flightSegments(frames, width, height, nativeInterval);
    const contrast = line => median(line.points.map(p => p.peak || 0)) / 255;
    const possible = [];
    for (const incoming of segments) {
      for (const outgoing of segments) {
        const gap = outgoing.start - incoming.end;
        if (gap < (nativeInterval ? nativeInterval * 0.72 : 0.01) || gap > (cageView ? 0.168 : 0.102)) continue;
        const depthView = incoming.vy >= height * 0.38 && outgoing.vy <= -height * 0.38 &&
          Math.abs(incoming.vx) <= incoming.vy * 0.95 && Math.abs(outgoing.vx) <= -outgoing.vy * 0.95 &&
          Math.min(contrast(incoming), contrast(outgoing)) >= 0.40;
        if (cageView && !depthView) continue;
        const inSpeed = length(incoming.vx, incoming.vy), outSpeed = length(outgoing.vx, outgoing.vy);
        const cosine = (incoming.vx * outgoing.vx + incoming.vy * outgoing.vy) / (inSpeed * outSpeed);
        if (cosine > 0.69 && outSpeed / inSpeed < 1.40) continue;
        const relation = { x: incoming.vx - outgoing.vx, y: incoming.vy - outgoing.vy };
        const squared = relation.x ** 2 + relation.y ** 2;
        if (squared < (height * 0.25) ** 2) continue;
        const left = flightAt(incoming, incoming.end), right = flightAt(outgoing, incoming.end);
        const offset = ((right.x - left.x) * relation.x + (right.y - left.y) * relation.y) / squared;
        if (offset < -0.012 || offset > gap + 0.012) continue;
        const contact = incoming.end + clamp(offset, 0, gap);
        const a = flightAt(incoming, contact), b = flightAt(outgoing, contact);
        const point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const miss = separation(a, b);
        const size = median(outgoing.points.map(p => p.minor));
        if (miss > Math.max(4, size * 2)) continue;
        const batMiss = distanceFromHitter(contact, point, outgoing, depthView);
        if (batMiss > Math.max(9, size * 3.6, height * 0.047)) continue;
        const score = (incoming.points.length + outgoing.points.length) * 0.9 +
          Math.min(2, outSpeed / (height * 1.75)) - miss * 0.35 - batMiss * 0.14 -
          (incoming.error + outgoing.error) * 0.29 - gap * 6 +
          (1 - cosine) * 0.9 + Math.min(contrast(incoming), contrast(outgoing)) * 2.4 +
          outgoing.points.reduce((sum, p) => sum + objectQuality(p), 0) * 0.12;
        possible.push({ contact, point, incoming, outgoing, score, cageView: depthView });
      }
    }
    possible.sort((a, b) => b.score - a.score);
    const best = possible[0];
    if (!best) return null;
    const conflict = possible.find(p => Math.abs(p.contact - best.contact) > 0.060 ||
      separation(p.point, best.point) > Math.max(10, height * 0.048));
    return conflict && best.score - conflict.score < 1.05 ? null : best;
  }

  function contactHint(frames, pose, width, height, seed) {
    const distanceFromHitter = (time, point) => {
      const nearby = pose.filter(p => p.sh && p.t <= time - 0.18 && p.t >= time - 0.75);
      if (nearby.length < 3 && !seed?.shoulder) return Infinity;
      const distance = nearby.length >= 3
        ? median(nearby.map(p => separation(point, toPixels(p.sh, width, height))))
        : separation(point, toPixels(seed.shoulder, width, height));
      const torsoSize = (nearby.length >= 3 ? median(nearby.map(p => p.torsoScale || 0)) : seed.scale) * height;
      return distance <= Math.max(height * 0.27, torsoSize * 1.85) ? distance * 0.12 : Infinity;
    };
    const candidate = findImpact(frames, width, height, distanceFromHitter, true) ??
      findImpact(frames, width, height, distanceFromHitter);
    return candidate ? { t: candidate.contact, point: candidate.point, cageView: candidate.cageView } : null;
  }

  function estimatedScale(outgoing, sport, incoming) {
    const diameter = ballDiameter[sport];
    const widths = (incoming ? incoming.points.slice(-3) : outgoing.points.slice(0, 3)).map(p => p.minor);
    if (!diameter || widths.length < 3) return null;
    const ballWidth = median(widths);
    if (ballWidth < 3.4 || Math.min(...widths) < 2.75) return null;
    if (Math.max(...widths) - Math.min(...widths) > ballWidth * 0.30) {
      // An approaching ball can expand across the last three frames from behind the plate.
      const growing = incoming && widths.every((w, i) => !i || w >= widths[i - 1] * 0.95 && w <= widths[i - 1] * 1.36);
      return growing ? diameter / widths.at(-1) : null;
    }
    // The narrow axis of a streak is much less affected by exposure time than its length.
    return diameter / ballWidth;
  }

  function speedAtContact(samples, contact, pixelScale, width, height, field, plausibleMax, ballPoint, minimumGap = 0.011) {
    const before = samples.filter(frame => frame.t <= contact && contact - frame.t <= 0.070 && finitePoint(frame[field]));
    const after = samples.find(frame => frame.t > contact && frame.t - contact <= 0.036 && finitePoint(frame[field]));
    const latest = before[before.length - 1];
    if (!latest || contact - latest.t > 0.038) return null;
    const previous = before[before.length - 2];
    const pair = after && after.t - latest.t <= 0.055 ? [latest, after] : [previous, latest];
    if (!pair[0] || pair[1].t - pair[0].t > 0.055 ||
      pair[1].t - pair[0].t < minimumGap || contact - pair[1].t > 0.028) return null;
    const start = toPixels(pair[0][field], width, height), end = toPixels(pair[1][field], width, height);
    if (ballPoint) {
      const position = clamp((contact - pair[0].t) / (pair[1].t - pair[0].t), 0, 1);
      const tip = { x: start.x + (end.x - start.x) * position, y: start.y + (end.y - start.y) * position };
      if (separation(tip, ballPoint) > Math.max(9, height * 0.038)) return null;
    }
    const speed = separation(start, end) / (pair[1].t - pair[0].t) * pixelScale / inchesPerMphSecond;
    return speed >= 1 && speed <= plausibleMax ? speed : null;
  }

  function nativeBarrelSpeed(samples, contact, pixelScale, width, height, ballPoint, interval) {
    const points = samples.filter(p => p.t >= contact - 0.042 && p.t <= contact + 0.025 && finitePoint(p.barrel))
      .map(p => ({ t: p.t, ...toPixels(p.barrel, width, height) }));
    const latestBefore = points.findLast(p => p.t <= contact);
    const firstAfter = points.find(p => p.t > contact);
    if (!latestBefore || contact - latestBefore.t > interval * 1.3) return null;
    const bracketSpeed = () => firstAfter && firstAfter.t - latestBefore.t <= interval * 2.1
      ? speedAtContact(samples, contact, pixelScale, width, height, 'barrel', 115, ballPoint, interval * 0.72) : null;
    if (interval > 0.013 && firstAfter) return bracketSpeed();
    // A short local fit reduces endpoint jitter. Use only the closest observed
    // positions so that the rest of the swing does not flatten the contact speed.
    const nearby = points.filter(p => Math.abs(p.t - contact) <= Math.max(0.020, interval * 1.28));
    if (nearby.length < 3 || nearby.some((p, i) => i > 0 && p.t - nearby[i - 1].t > interval * 2.1)) return bracketSpeed();
    const line = trajectory(nearby);
    if (line.error > Math.max(4, height * 0.03) ||
        separation(flightAt(line, contact), ballPoint) > Math.max(9, height * 0.038)) return bracketSpeed();
    const speed = length(line.vx, line.vy) * pixelScale / inchesPerMphSecond;
    return speed >= 1 && speed <= 115 ? speed : null;
  }

  function gloveSpeed(frames, batTrail, contact, point, pixelScale, width, height, lookBack = 0) {
    const before = frames.filter(frame => frame.t <= contact && contact - frame.t <= (lookBack ? 0.14 : 0.114));
    for (let end = before.length - 1; end >= 2; end--) {
      if (contact - before[end].t > (lookBack || 0.030)) break;
      const speed = gloveWindowSpeed(before.slice(end - 2,end + 1), batTrail, contact, point, pixelScale, width, height);
      if (speed !== null || !lookBack) return speed;
    }
    return null;
  }

  function gloveWindowSpeed(before, batTrail, contact, point, pixelScale, width, height) {
    const dt1 = before[1].t - before[0].t, dt2 = before[2].t - before[1].t;
    if (dt1 < 0.012 || dt2 < 0.012 || dt1 > 0.050 || dt2 > 0.050) return null;
    const nearbyBat = batTrail.filter(p => Math.abs(p.t - contact) <= 0.116);
    if (!nearbyBat.length) return null;
    const anchors = nearbyBat.map(p => toPixels(p.grip, width, height));
    const batLength = median(nearbyBat.map((p, i) => separation(anchors[i], toPixels(p.barrel, width, height))));
    const candidates = [];
    for (const end of before[2].gloves || []) {
      const ballDistance = separation(end, point);
      const gripMiss = Math.min(...anchors.map(anchor => separation(end, anchor)));
      if (ballDistance < height * 0.017 || ballDistance > Math.max(height * 0.145, batLength * 1.18) ||
        gripMiss > height * 0.075) continue;
      for (const middle of before[1].gloves || []) for (const start of before[0].gloves || []) {
        const segment = separation(end, middle), previous = separation(middle, start);
        if (Math.min(segment, previous) < 1.2 || Math.max(segment, previous) > height * 0.093 ||
          segment / previous < 0.29 || segment / previous > 3.0 ||
          (end.x-middle.x)*(middle.x-start.x)+(end.y-middle.y)*(middle.y-start.y) < segment*previous*0.55) continue;
        const areaRatio = Math.max(start.area, middle.area, end.area) / Math.min(start.area, middle.area, end.area);
        const brightnessRange = Math.max(start.brightness, middle.brightness, end.brightness) -
          Math.min(start.brightness, middle.brightness, end.brightness);
        if (areaRatio > 2.4 || brightnessRange > 36 ||
          [start,middle,end].filter(p => p.motion > 15).length < 2) continue;
        const speed = segment / dt2 * pixelScale / inchesPerMphSecond;
        if (speed < 1 || speed > 60) continue;
        const score = Math.log(start.area + middle.area + end.area) * 1.8 - areaRatio * 0.53 -
          brightnessRange * 0.045 - gripMiss / (height * 0.067);
        candidates.push({ end, speed, score });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    if (!best) return null;
    const conflict = candidates.find(p => separation(best.end, p.end) > height * 0.018 ||
      Math.abs(best.speed-p.speed) > best.speed * 0.35);
    return conflict && best.score - conflict.score < 0.48 ? null : best.speed;
  }

  function gripObservation(frame, frames, pose, width, height, recovery = false) {
    const grip = toPixels(frame.grip, width, height);
    const nearestBallFrame = frames.find(sample => Math.abs(sample.t - frame.t) <= 0.015);
    const nearbyPose = pose.filter(sample => Math.abs(sample.t - frame.t) <= 0.020);
    const wrists = nearbyPose.flatMap(sample => [sample.wristL, sample.wristR])
      .filter(finitePoint).map(p => toPixels(p, width, height));
    const gloves = (nearestBallFrame?.gloves || []).filter(p => p.motion >= 15);
    const vicinity = Math.max(5, height * (recovery ? 0.057 : 0.048));
    return [...wrists, ...gloves].some(point => separation(grip, point) <= vicinity);
  }

  function handApproachSpeed(pose, contact, impact, pixelScale, width, height) {
    const observations = pose.filter(p => contact - p.t >= 0.01 && contact - p.t <= 0.17 && finitePoint(p.grip));
    for (let i = observations.length - 1; i >= 2; i--) {
      const [first, middle, last] = observations.slice(i - 2, i + 1);
      if (contact - last.t > 0.09) break;
      if (middle.t - first.t > 0.055 || last.t - middle.t > 0.055) continue;
      const a = toPixels(first.grip, width, height), b = toPixels(middle.grip, width, height);
      const c = toPixels(last.grip, width, height);
      const firstLeg = separation(a, b), lastLeg = separation(b, c);
      const direction = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
      const ballGap = separation(c, impact);
      if (Math.min(firstLeg, lastLeg) < 1.5 || Math.max(firstLeg, lastLeg) > height * 0.14 ||
          direction < firstLeg * lastLeg * 0.45 || ballGap < height * 0.022 || ballGap > height * 0.29) continue;
      const speed = (firstLeg + lastLeg) / (last.t - first.t) * pixelScale / inchesPerMphSecond;
      if (speed >= 1 && speed <= 60) return speed;
    }
    return null;
  }

  function streakNearBarrel(frames, trail, contact, point, outgoing, width, height) {
    const near = trail.filter(o => o.t <= contact && contact - o.t <= 0.12);
    if (!near.length) return null;
    let best = null;
    for (const frame of frames) {
      if (Math.abs(frame.t - contact) > 0.086) continue;
      for (const streak of frame.points) {
        if (streak.major < height * 0.08 || streak.major / streak.minor < 4 ||
            streak.peak < 65 || aligned(streak, outgoing.vx, outgoing.vy)) continue;
        const dx = Math.cos(streak.angle), dy = Math.sin(streak.angle);
        const delta = { x: point.x - streak.x, y: point.y - streak.y };
        const axis = delta.x * dx + delta.y * dy;
        const miss = length(delta.x - dx * axis, delta.y - dy * axis);
        if (Math.abs(axis) > streak.major * 0.68 || miss > Math.max(8, height * 0.05)) continue;
        const inner = { x: streak.x - Math.sign(axis) * dx * streak.major * 0.48,
          y: streak.y - Math.sign(axis) * dy * streak.major * 0.48 };
        const corroborated = near.reduce((closest, o) => {
          const distance = separation(toPixels(o.barrel, width, height), inner);
          return distance <= height * 0.088 &&
            (!closest || distance < separation(toPixels(closest.barrel, width, height), inner)) ? o : closest;
        }, null);
        if (corroborated && (!best || miss < best.miss)) best = { miss, before: corroborated };
      }
    }
    return best;
  }

  function speedAcrossBlur(frames, batTrail, pose, contact, point, pixelScale, width, height, recovery = false) {
    const observed = batTrail.filter(p => Math.abs(p.t - contact) <= 0.104 &&
      gripObservation(p, frames, pose, width, height, recovery));
    const before = observed.filter(p => p.t < contact);
    const after = observed.filter(p => p.t > contact && p.t - contact <= 0.044);
    const candidates = [];
    for (const a of before) for (const b of after) {
      const dt = b.t - a.t;
      if (dt < 0.058 || dt > 0.122) continue;
      const start = toPixels(a.barrel, width, height), end = toPixels(b.barrel, width, height);
      const gripA = toPixels(a.grip, width, height), gripB = toPixels(b.grip, width, height);
      const travel = separation(start, end);
      if (travel < height * 0.074 || separation(gripA, gripB) > travel * 0.80) continue;
      const aShaft = { x: start.x - gripA.x, y: start.y - gripA.y };
      const bShaft = { x: end.x - gripB.x, y: end.y - gripB.y };
      const sizeA = length(aShaft.x, aShaft.y), sizeB = length(bShaft.x, bShaft.y);
      if (!sizeA || !sizeB || Math.min(sizeA, sizeB) < Math.max(sizeA, sizeB) * 0.42 ||
        (aShaft.x * bShaft.x + aShaft.y * bShaft.y) / (sizeA * sizeB) > 0.83) continue;
      const dx = end.x - start.x, dy = end.y - start.y;
      const fraction = ((point.x - start.x) * dx + (point.y - start.y) * dy) / (travel * travel);
      const miss = separation(point, { x: start.x + dx * fraction, y: start.y + dy * fraction });
      if (fraction < 0.35 || fraction > (recovery ? 1.38 : 1.26) || miss > height * 0.043 ||
        separation(end, point) > Math.max(8, height * (recovery ? 0.071 : 0.051))) continue;
      const intervalSpeed = travel / dt * pixelScale / inchesPerMphSecond;
      // The post-contact barrel corroborates the hit. End the camera-plane
      // approach at the ball impact, before follow-through can affect the speed.
      const speed = separation(start, point) / (contact - a.t) * pixelScale / inchesPerMphSecond;
      const quality = Math.min(a.score ?? 0, b.score ?? 0);
      if (speed >= 7 && speed <= 115 && intervalSpeed >= 7 && intervalSpeed <= 115 &&
          (!recovery || quality >= 36 && Math.max(a.score, b.score) >= 48)) {
        candidates.push({ speed, intervalSpeed, dt, miss, start: a.t, observation: a, after: b, quality });
      }
    }
    if (recovery) candidates.sort((a, b) => b.quality - a.quality || a.miss - b.miss || a.dt - b.dt);
    else candidates.sort((a, b) => a.dt - b.dt || a.miss - b.miss);
    const best = candidates[0];
    if (!best || candidates.some(p => best.quality - p.quality < 8 &&
      Math.abs(p.intervalSpeed - best.intervalSpeed) > best.intervalSpeed * 0.33)) return null;
    return best;
  }

  function modeledCarry(horizontal, vertical, sport) {
    const diameterMeters = ballDiameter[sport] * 0.0254, mass = ballMassKg[sport];
    if (!mass || !Number.isFinite(horizontal) || !Number.isFinite(vertical) || horizontal < 0.6) return null;
    // Still air, sea-level density, 3 ft contact height, constant drag and no spin.
    const area = Math.PI * (diameterMeters / 2) ** 2;
    const drag = 0.5 * 1.225 * 0.36 * area / mass;
    const step = 0.01;
    let x = 0, y = 0.9144;
    let vx = horizontal, vy = vertical;
    for (let frame = 0; frame < 1800; frame++) {
      const speed = length(vx, vy);
      const nextVX = vx - drag * speed * vx * step;
      const nextVY = vy - (9.80665 + drag * speed * vy) * step;
      const nextX = x + (vx + nextVX) * 0.5 * step;
      const nextY = y + (vy + nextVY) * 0.5 * step;
      if (nextY <= 0) return (x + (nextX - x) * y / (y - nextY)) / 0.3048;
      x = nextX;
      y = nextY;
      vx = nextVX;
      vy = nextVY;
    }
    return null;
  }

  function rescaleForSport(estimates, sport) {
    if (!estimates || !ballDiameter[estimates.sport] || !ballDiameter[sport]) return null;
    if (estimates.sport === sport) return estimates;
    const ratio = ballDiameter[sport] / ballDiameter[estimates.sport];
    const scaleSpeed = (value, min, max) => {
      const speed = value * ratio;
      return Number.isFinite(value) && speed >= min && speed <= max ? speed : null;
    };
    const ev = scaleSpeed(estimates.ev, 8, 145);
    const angle = estimates.launch * Math.PI / 180;
    const metersPerSecond = ev * inchesPerMphSecond * 0.0254;
    const distance = ev !== null && Number.isFinite(estimates.launch)
      ? modeledCarry(metersPerSecond * Math.cos(angle), metersPerSecond * Math.sin(angle), sport) : null;
    return {
      ...estimates, sport, ev, distance,
      batSpeed: scaleSpeed(estimates.batSpeed, estimates.batMethod?.startsWith('blur-') ? 7 : 1, 115),
      handSpeed: scaleSpeed(estimates.handSpeed, 1, 60),
    };
  }

  function estimate(frames, batTrail, pose, width, height, sport, extraObservations = [], hint, transient, cageRecovery = false, nativeInterval) {
    if ((!batTrail?.length && !extraObservations.length) || !frames?.length || width <= 0 || height <= 0) return null;
    const recovery = extraObservations.length > 0;
    const streakTrail = cageRecovery ? [...batTrail, ...extraObservations] : batTrail;
    const findBlur = (time, point, outgoing) => {
      const scale = estimatedScale(outgoing, sport);
      return scale ? speedAcrossBlur(frames, extraObservations, pose, time, point, scale, width, height, true) : null;
    };
    const distanceFromHitter = (time, point, outgoing, cageView) => {
      if (hint && (Math.abs(time - hint.t) > 0.035 || separation(point, hint.point) > height * 0.055)) return Infinity;
      const streak = cageView ? streakNearBarrel(frames, streakTrail, time, point, outgoing, width, height) : null;
      if (cageRecovery) {
        if (streak) return streak.miss + 3;
        if (!hint?.cageView || !Number.isFinite(transient) || Math.abs(transient - time) > 0.045) return Infinity;
        const ray = Math.min(...extraObservations.filter(p => Math.abs(p.t - transient) <= 0.07)
          .map(p => outerBatDistance(point, p, width, height)));
        return ray <= height * 0.08 ? ray * 0.5 + 3 : Infinity;
      }
      const near = batTrail.filter(p => Math.abs(p.t - time) <= 0.076);
      const distance = Math.min(...near.map(p => outerBatDistance(point, p, width, height)));
      const recovered = recovery ? findBlur(time, point, outgoing) : null;
      return Math.min(distance, recovered ? recovered.miss + 2 : Infinity, streak ? streak.miss + 3 : Infinity);
    };
    const impact = (cageRecovery ? null : findImpact(frames, width, height, distanceFromHitter, false, nativeInterval)) ??
      findImpact(frames, width, height, distanceFromHitter, true, nativeInterval);
    if (!impact) return null;
    const { outgoing } = impact;
    const soundMatches = impact.cageView && Number.isFinite(transient) &&
      transient >= impact.incoming.end && transient <= outgoing.start && Math.abs(transient - impact.contact) <= 0.055;
    const contact = soundMatches ? transient : impact.contact;
    const point = soundMatches ? flightAt(impact.incoming, contact) : impact.point;
    const pixelScale = estimatedScale(outgoing, sport, impact.cageView ? impact.incoming : undefined);
    const earlyFlight = nativeInterval ? outgoing.points.filter(p => p.t - outgoing.start < 0.043) : [];
    const initial = trajectory(earlyFlight.length >= 3 ? earlyFlight : outgoing.points.slice(0, 3));
    const launch = Math.atan2(-initial.vy, Math.abs(initial.vx)) * 180 / Math.PI;
    const speed = pixelScale ? length(initial.vx, initial.vy) * pixelScale / inchesPerMphSecond : null;
    const ev = !impact.cageView && speed >= 8 && speed <= 145 ? speed : null;
    const distance = ev === null ? null
      : modeledCarry(Math.abs(initial.vx) * pixelScale * 0.0254, -initial.vy * pixelScale * 0.0254, sport);
    const batAdjacent = pixelScale ? (nativeInterval
      ? nativeBarrelSpeed(batTrail, contact, pixelScale, width, height, point, nativeInterval)
      : speedAtContact(batTrail, contact, pixelScale, width, height, 'barrel', 115, point)) : null;
    const batAcrossBlur = batAdjacent === null && pixelScale
      ? speedAcrossBlur(frames, batTrail, pose, contact, point, pixelScale, width, height) ??
        (recovery ? findBlur(contact, point, outgoing) : null) : null;
    const hand = id => pixelScale
      ? speedAtContact(pose, contact, pixelScale, width, height, id, 60) ??
        (soundMatches ? speedAtContact(pose, impact.contact, pixelScale, width, height, id, 60) : null)
      : null;
    const left = hand('wristL'), right = hand('wristR');
    const handsAgree = left === null || right === null || Math.abs(left - right) <= Math.max(left, right) * 0.36;
    const wristSpeed = handsAgree ? (left !== null && right !== null ? (left + right) / 2 : left ?? right) : null;
    const handEvidence = recovery && batAcrossBlur?.observation
      ? [...batTrail, batAcrossBlur.observation, ...extraObservations.filter(p =>
        Math.abs(p.t - contact) <= 0.036 && gripObservation(p, frames, pose, width, height, true))] : batTrail;
    const approachHand = impact.cageView && pixelScale
      ? handApproachSpeed(pose, contact, point, pixelScale, width, height) : wristSpeed;
    const handSpeed = approachHand ?? (pixelScale
      ? gloveSpeed(frames, handEvidence, contact, point, pixelScale, width, height, recovery ? 0.064 : 0) : null);
    const streak = impact.cageView ? streakNearBarrel(frames, streakTrail, impact.contact, impact.point, outgoing, width, height) : null;
    const visibleAfter = impact.cageView && batTrail.some(p => p.t >= contact && p.t - contact <= 0.044 &&
      outerBatDistance(point, p, width, height) <= height * 0.065);
    const visibleBefore = streak?.before ?? (visibleAfter ? batTrail.findLast(p => p.t < contact && contact - p.t <= 0.14) : null);
    const strokeApproach = soundMatches && streak && pixelScale && contact - streak.before.t >= 0.018
      ? separation(toPixels(streak.before.barrel, width, height), point) /
        (contact - streak.before.t) * pixelScale / inchesPerMphSecond : null;
    const streakSpeed = strokeApproach >= 7 && strokeApproach <= 115 ? strokeApproach : null;
    return {
      contact,
      contactPoint: { x: point.x / width, y: point.y / height },
      launch,
      ev,
      distance,
      batSpeed: batAdjacent ?? batAcrossBlur?.speed ?? streakSpeed,
      batMethod: batAdjacent !== null ? 'adjacent' : batAcrossBlur !== null || streakSpeed !== null ? 'blur-approach' : null,
      ...(batAcrossBlur || visibleBefore ? { batBlurStart: batAcrossBlur?.start ?? visibleBefore.t } : {}),
      ...(recovery && batAcrossBlur
        ? { batBlurObservation: batAcrossBlur.observation, batBlurAfter: batAcrossBlur.after } : {}),
      ...(cageRecovery && streak ? { verifiedBarrel: streak.before } : {}),
      handSpeed,
      ballSamples: outgoing.points.length,
      ...(impact.cageView ? { cageView: true } : {}),
    };
  }

  global.HITIQContactMetrics = { createBallObserver, contactHint, estimate, rescaleForSport };
})(globalThis);
