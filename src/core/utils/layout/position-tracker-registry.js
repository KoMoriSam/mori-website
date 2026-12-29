const activePositionTrackers = new Set();

export function registerPositionTracker(tracker) {
  activePositionTrackers.add(tracker);
  return () => {
    activePositionTrackers.delete(tracker);
  };
}

export function captureTrackedPosition() {
  for (const tracker of activePositionTrackers) {
    const snapshot = tracker.capture();
    if (snapshot) return snapshot;
  }

  return null;
}

export function restoreTrackedPosition(options = {}) {
  let restored = false;

  activePositionTrackers.forEach((tracker) => {
    restored = tracker.restore(options) || restored;
  });

  return restored;
}
