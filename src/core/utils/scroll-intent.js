const FAST_WINDOW_MS = 250;
export const UPWARD_SCROLL_THRESHOLD = 96;

// 一次连续滚动只请求一次展开。停稳后保留目标，直到新的手势明确改变方向。
export function createScrollIntent() {
  const samples = [];
  let upward = 0;
  let slowReading = 0;
  let direction = null;
  let fastInProgress = false;

  function reset() {
    samples.length = 0;
    upward = 0;
    slowReading = 0;
    direction = null;
    fastInProgress = false;
  }

  function sample(from, to, time, viewport) {
    const delta = to - from;
    if (delta < 0) {
      samples.length = 0;
      upward -= delta;
      if (upward >= UPWARD_SCROLL_THRESHOLD) {
        reset();
        direction = "up";
      }
      return direction;
    }

    upward = 0;
    if (fastInProgress) return direction;

    // 以实际位移计算速度，避免滚轮刻度、触屏惯性和刷新率影响判断。
    samples.push({ time, position: from });
    while (time - samples[0].time > FAST_WINDOW_MS) samples.shift();
    if (to - samples[0].position >= viewport / 2) {
      direction = "down";
      fastInProgress = true;
      slowReading = 0;
      samples.length = 0;
    } else if (direction === "down") {
      slowReading += delta;
      if (slowReading >= viewport) reset();
    } else {
      direction = null;
    }
    return direction;
  }

  function settle() {
    const shouldWake = fastInProgress;
    fastInProgress = false;
    samples.length = 0;
    return shouldWake;
  }

  return { sample, settle, reset };
}
