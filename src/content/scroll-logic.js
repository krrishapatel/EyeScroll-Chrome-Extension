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

  globalThis.EyeScrollLogic = { FacePresence, PAUSE_AFTER_MS, RESUME_AFTER_MS };
})();
