(function (global) {
  'use strict';

  // Slow decode playback so every source frame has time to reach the compositor.
  // All measurements still use mediaTime on the original video timeline.
  const decodeRate = 0.125;
  const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

  async function collect(video, start, end, seek, cancelled, observe, minFrameRate = 49) {
    if (!video.requestVideoFrameCallback || !video.cancelVideoFrameCallback ||
        end - start < 0.14 || cancelled()) return null;
    const playbackRate = video.playbackRate;
    const muted = video.muted;
    try {
      await seek(video, Math.max(0, start - 0.12));
      if (cancelled()) return null;
      video.muted = true;
      video.playbackRate = decodeRate;
      return await new Promise((resolve, reject) => {
        const times = [], gaps = [], clockDifferences = [];
        let callback, previousTime, finished = false, interval;
        function finish(complete, error) {
          if (finished) return;
          finished = true;
          video.cancelVideoFrameCallback(callback);
          clearTimeout(watchdog);
          clearInterval(checkCancellation);
          video.removeEventListener('ended', onEnd);
          if (error) return reject(error);
          if (!complete || !interval) return resolve(null);
          // Some WebKit decoders include an encoded timestamp offset. Use the
          // playback clock over the full window to align its origin, while
          // keeping the native timestamp differences for all measurements.
          const offset = Math.round(median(clockDifferences) / interval) * interval;
          const agreeing = clockDifferences.filter(value => Math.abs(value - offset) < interval * 0.42).length;
          if (!Number.isFinite(offset) || Math.abs(offset) > 0.10 ||
              agreeing < Math.max(5, clockDifferences.length * 0.60)) return resolve(null);
          const expected = (end - start) / interval;
          const selected = times.map(t => t + offset).filter(t => t >= start - 0.0001 && t <= end + 0.0001);
          if (selected.length < Math.max(7, expected * 0.76) ||
              selected[0] - start > interval * 2 || end - selected.at(-1) > interval * 2) return resolve(null);
          resolve({ fps: Math.round(1 / interval), frameCount: selected.length, first: selected[0], last: selected.at(-1), offset });
        }
        const onEnd = () => finish(true);
        const watchdog = setTimeout(() => finish(false), 4500 + (end - start) / decodeRate * 1000);
        const checkCancellation = setInterval(() => { if (cancelled()) finish(false); }, 100);
        function onFrame(_now, { mediaTime, expectedDisplayTime }) {
          if (cancelled()) return finish(false);
          if (Number.isFinite(mediaTime) && (previousTime === undefined || mediaTime > previousTime + 0.001)) {
            if (!interval && previousTime !== undefined) {
              gaps.push(mediaTime - previousTime);
              if (gaps.length === 6) {
                interval = median(gaps);
                if (interval < 1 / 145 || interval > 1 / minFrameRate) return finish(false);
              }
            }
            previousTime = mediaTime;
            const playbackTime = video.currentTime;
            if (interval && playbackTime > end + interval * 2) return finish(true);
            if (playbackTime >= start - 0.04) {
              times.push(mediaTime);
              // A busy main thread can run the callback after presentation.
              // Compare both clocks at the intended display time of this frame.
              const elapsed = Number.isFinite(expectedDisplayTime) ? (performance.now() - expectedDisplayTime) / 1000 : 0;
              clockDifferences.push(playbackTime - mediaTime - elapsed * decodeRate);
              try { observe(video, mediaTime, playbackTime); } catch (error) { return finish(false, error); }
            }
          }
          callback = video.requestVideoFrameCallback(onFrame);
        }
        video.addEventListener('ended', onEnd);
        callback = video.requestVideoFrameCallback(onFrame);
        video.play().catch(() => finish(false));
      });
    } finally {
      video.pause();
      video.playbackRate = playbackRate;
      video.muted = muted;
    }
  }

  async function scan(video, { start, end, guide, pose, sport, seek, cancelled }) {
    const { videoWidth: width, videoHeight: height } = video;
    const ball = HITIQContactMetrics.createBallObserver(width, height);
    const observeBat = HITIQBatTrail.createDetector();
    const batFrames = [];
    const capture = await collect(video, start, end, seek, cancelled, (frame, time, playbackTime) => {
      const { shoulder, grip, scale } = guide(playbackTime);
      ball.capture(frame, time, shoulder ? { shoulder, scale } : undefined);
      if (shoulder) batFrames.push({ time, candidates: observeBat(frame, time, grip, scale, shoulder) });
    });
    if (!capture || cancelled()) return null;
    const { offset, ...timing } = capture;
    const inWindow = time => time >= start - 0.0001 && time <= end + 0.0001;
    const alignedBat = batFrames.map(frame => ({ ...frame, time: frame.time + offset })).filter(f => inWindow(f.time));
    const alignedBall = ball.frames.map(frame => ({ ...frame, t: frame.t + offset })).filter(f => inWindow(f.t));
    const trail = HITIQBatTrail.findSwing(alignedBat, width / height);
    const result = HITIQContactMetrics.estimate(alignedBall, trail, pose, ball.width, ball.height, sport,
      undefined, undefined, undefined, false, 1 / timing.fps);
    return { timing, result, trail };
  }

  global.HITIQNativeImpact = { scan, collect };
})(globalThis);
