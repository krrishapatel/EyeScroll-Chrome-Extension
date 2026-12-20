// Pure scrolling logic for the content script (no DOM, no chrome.* APIs), so it
// can be unit-tested in Node. Loaded as a classic content script before
// content.js, which reads it from globalThis.EyeScrollLogic.
(() => {
  // Face presence with a little hysteresis: pause once no face has been seen
  // for PAUSE_AFTER_MS, resume once a face has been back for RESUME_AFTER_MS.
  // Brief detector dropouts (a blink, a fast head turn) don't pause, and a
  // single stray detection while you look away doesn't resume scrolling.
  const PAUSE_AFTER_MS = 500;
  const RESUME_AFTER_MS = 300;

  class FacePresence {
    constructor({ pauseAfterMs = PAUSE_AFTER_MS, resumeAfterMs = RESUME_AFTER_MS } = {}) {
      this.pauseAfterMs = pauseAfterMs;
      this.resumeAfterMs = resumeAfterMs;
      this.reset();
    }

    reset() {
      this.paused = false;
      this.faceSince = null;
      this.noFaceSince = null;
    }

    /** Feed one detector result; returns true while scrolling should be paused. */
    update(hasFace, now) {
      if (hasFace) {
        this.noFaceSince = null;
        if (this.faceSince === null) this.faceSince = now;
        if (this.paused && now - this.faceSince >= this.resumeAfterMs) this.paused = false;
      } else {
        this.faceSince = null;
        if (this.noFaceSince === null) this.noFaceSince = now;
        if (!this.paused && now - this.noFaceSince >= this.pauseAfterMs) this.paused = true;
      }
      return this.paused;
    }
  }

  // Scroll smoothing. All distances are fractions of the viewport height.
  //   alpha:    EMA weight on each new gaze sample (lower = smoother, slower)
  //   deadBand: gaze moves smaller than this from the smoothed value are ignored
  //   ramp:     scroll speed grows from 0 at a zone edge to full speed this far
  //             past it, so hovering right at the edge barely scrolls
  //   minStepPx: steps smaller than this are dropped
  const SMOOTHING = { alpha: 0.35, deadBand: 0.03, ramp: 0.15, minStepPx: 2 };
  const ZONES = { up: 0.30, down: 0.70 };

  class GazeSmoother {
    constructor({ alpha = SMOOTHING.alpha, deadBand = SMOOTHING.deadBand } = {}) {
      this.alpha = alpha;
      this.deadBand = deadBand;
      this.value = null;
    }

    reset() { this.value = null; }

    /** Feed one gaze sample (viewport fraction); returns the smoothed value. */
    update(y) {
      if (this.value === null) this.value = y;
      else if (Math.abs(y - this.value) >= this.deadBand) this.value += this.alpha * (y - this.value);
      return this.value;
    }
  }

  /** Signed scroll step in px for a smoothed gaze y (0 = top, 1 = bottom). */
  function scrollStep(y, maxPx, { up = ZONES.up, down = ZONES.down, ramp = SMOOTHING.ramp, minStepPx = SMOOTHING.minStepPx } = {}) {
    let depth = 0;
    if (y < up) depth = -(up - y);
    else if (y > down) depth = y - down;
    const step = Math.round(maxPx * Math.max(-1, Math.min(1, depth / ramp)));
    return Math.abs(step) < minStepPx ? 0 : step;
  }

  globalThis.EyeScrollLogic = {
    FacePresence, PAUSE_AFTER_MS, RESUME_AFTER_MS,
    GazeSmoother, scrollStep, SMOOTHING, ZONES,
  };
})();
