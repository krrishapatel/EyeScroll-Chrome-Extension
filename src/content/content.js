// EyeScroll Content Script: turns gaze samples into scrolling
console.log('EyeScroll Content Script Loaded');

// Add visual indicator
const indicator = document.createElement('div');
indicator.id = 'eyescroll-indicator';
indicator.innerHTML = '<strong>EyeScroll Ready</strong>';
indicator.style.cssText = `
    position: fixed !important;
    top: 20px !important;
    right: 20px !important;
    background: linear-gradient(135deg, #667eea, #764ba2) !important;
    color: white !important;
    padding: 12px 16px !important;
    border-radius: 25px !important;
    font-size: 14px !important;
    font-weight: bold !important;
    z-index: 10000 !important;
    border: 2px solid rgba(255,255,255,0.3) !important;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif !important;
    box-shadow: 0 4px 15px rgba(0,0,0,0.2) !important;
    cursor: pointer !important;
`;
indicator.onclick = () => {
    if (window.eyeScrollInstance) {
        window.eyeScrollInstance.toggleTracking();
        updateIndicator();
    }
};
document.body.appendChild(indicator);

console.log('EyeScroll indicator added');

// EyeScroll main class
class EyeScroll {
    constructor() {
        this.isTracking = false;
        this.isCalibrated = false;
        this.settings = {
            scrollSpeed: 5,
            sensitivity: 7,
            smoothScroll: true,
            pauseWhenNoFace: true
        };
        this.facePresence = new EyeScrollLogic.FacePresence();
        this.smoother = new EyeScrollLogic.GazeSmoother();
        this.pausedNoFace = false;
        this.lastScrollTime = 0;
        this.scrollCooldown = 100;

        this.debug = false;

        console.log('EyeScroll instance created');
        this.loadSettings();
        this.listenForGaze();
    }

    loadSettings() {
        chrome.storage.sync.get('eyeScrollSettings').then(({ eyeScrollSettings }) => {
            this.applySettings(eyeScrollSettings);
        }).catch(() => {});
    }

    applySettings(settings) {
        if (settings && typeof settings.pauseWhenNoFace === 'boolean') {
            this.settings.pauseWhenNoFace = settings.pauseWhenNoFace;
        }
        if (!this.settings.pauseWhenNoFace) this.setPausedNoFace(false);
    }

    // Called for every sample from the tracker, with or without a face.
    // Returns true if this sample should not scroll.
    checkFace(hasFace, t) {
        if (!this.settings.pauseWhenNoFace) return !hasFace;
        const paused = this.facePresence.update(hasFace, t);
        this.setPausedNoFace(paused);
        return paused || !hasFace;
    }

    setPausedNoFace(paused) {
        if (paused === this.pausedNoFace) return;
        this.pausedNoFace = paused;
        if (!paused) this.facePresence.reset();
        this.smoother.reset();
        updateIndicator();
    }

    // Gaze comes from the extension's offscreen document (camera + MediaPipe +
    // gaze CNN), via the background service worker. Samples are screen
    // fractions from the calibration: (0,0) top-left, (1,1) bottom-right.
    listenForGaze() {
        chrome.runtime.onMessage.addListener((msg) => {
            if (!msg) return;
            if (msg.action === 'gazeTrackingState') {
                this.isTracking = !!msg.tracking;
                if (!this.isTracking) this.setPausedNoFace(false);
                this.smoother.reset();
                updateIndicator();
            } else if (msg.action === 'updateSettings') {
                this.applySettings(msg.settings);
            } else if (msg.action === 'gaze') {
                if (this.checkFace(!msg.noFace, msg.t || Date.now())) return;
                this.onGazeData(this.screenFractionToViewport(msg.screenX, msg.screenY), msg.t);
            }
        });
        chrome.runtime.sendMessage({ action: 'getGazeStatus' }).then((res) => {
            this.isTracking = !!(res && res.tracking);
            updateIndicator();
        }).catch(() => {});
    }

    screenFractionToViewport(fx, fy) {
        const chromeTop = window.outerHeight - window.innerHeight;
        return {
            x: fx * window.screen.width - (window.screenX || 0),
            y: fy * window.screen.height - (window.screenY || 0) - chromeTop
        };
    }

    onGazeData(data, timestamp) {
        if (!this.isTracking) {
            return;
        }

        if (!data) {
            console.log('📊 No gaze data received');
            return;
        }

        if (this.debug) console.log('Gaze data received:', data);

        // Accept {x, y}, [x, y] or [{x, y}] (viewport pixels)
        let gazeX, gazeY;

        if (Array.isArray(data) && data.length >= 2) {
            // Format: [x, y] prediction array
            gazeX = data[0];
            gazeY = data[1];
        } else if (typeof data === 'object' && data.x !== undefined) {
            // Format: {x, y} object
            gazeX = data.x;
            gazeY = data.y;
        } else if (typeof data === 'object' && data[0] !== undefined) {
            // Format: [{x, y}] array with object
            const prediction = data[0];
            if (prediction && typeof prediction === 'object') {
                gazeX = prediction.x;
                gazeY = prediction.y;
            }
        }

        if (typeof gazeX !== 'number' || typeof gazeY !== 'number') {
            console.log('❌ Invalid gaze coordinates:', gazeX, gazeY);
            return;
        }

        const viewportHeight = window.innerHeight;
        const viewportWidth = window.innerWidth;

        // Ensure coordinates are within screen bounds
        gazeX = Math.max(0, Math.min(viewportWidth, gazeX));
        gazeY = Math.max(0, Math.min(viewportHeight, gazeY));

        const gazeYPercent = (gazeY / viewportHeight) * 100;
        const gazeXPercent = (gazeX / viewportWidth) * 100;

        if (this.debug) console.log(`Gaze position: x=${gazeX.toFixed(0)} (${gazeXPercent.toFixed(1)}%), y=${gazeY.toFixed(0)} (${gazeYPercent.toFixed(1)}% down screen)`);

        // Smooth every sample, even ones that land inside the cooldown.
        const smoothedY = this.smoother.update(gazeY / viewportHeight);

        const now = Date.now();
        if (now - this.lastScrollTime < this.scrollCooldown) {
            return;
        }

        const maxScroll = this.settings.scrollSpeed * 15; // Moderate for tracking
        const step = EyeScrollLogic.scrollStep(smoothedY, maxScroll);

        if (step !== 0) {
            if (this.debug) console.log(`Gaze ${(smoothedY * 100).toFixed(1)}% - scrolling ${step}px`);
            window.scrollBy(0, step);
            this.lastScrollTime = now;
            this.showScrollFeedback(step < 0 ? 'UP' : 'DOWN', Math.abs(step));
        } else {
            if (this.debug) console.log('Gaze in center zone - no scrolling');
        }
    }

    showScrollFeedback(direction, amount) {
        // Create temporary visual feedback
        const feedback = document.createElement('div');
        feedback.textContent = `Scroll ${direction} ${amount}px`;
        feedback.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: ${direction === 'UP' ? '#e74c3c' : '#27ae60'};
            color: white;
            padding: 10px 20px;
            border-radius: 25px;
            font-size: 16px;
            font-weight: bold;
            z-index: 10000;
            pointer-events: none;
            opacity: 0.8;
        `;
        document.body.appendChild(feedback);

        // Remove after 1 second
        setTimeout(() => {
            if (feedback.parentNode) {
                feedback.remove();
            }
        }, 1000);
    }

    async toggleTracking() {
        // The camera is shared by all tabs, so the background owns on/off.
        const action = this.isTracking ? 'stopGazeTracking' : 'startGazeTracking';
        try {
            const res = await chrome.runtime.sendMessage({ action });
            if (action === 'startGazeTracking') {
                this.isTracking = !!(res && res.started);
                if (res && res.needsCalibration) {
                    console.log('EyeScroll: calibrate first (calibration tab opened)');
                } else if (res && res.error) {
                    console.error('EyeScroll: could not start tracking:', res.error);
                }
            } else {
                this.isTracking = false;
            }
            updateIndicator();
            return res;
        } catch (error) {
            console.error('EyeScroll: toggle failed:', error);
            return { started: false, error: error.message };
        }
    }
}

// Global instance
window.eyeScrollInstance = null;

// Initialize
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initEyeScroll);
} else {
    initEyeScroll();
}

function initEyeScroll() {
        console.log('Initializing EyeScroll...');
    try {
        window.eyeScrollInstance = new EyeScroll();
        console.log('EyeScroll initialized and available globally');
        console.log('EyeScroll instance methods:', Object.getOwnPropertyNames(window.eyeScrollInstance.__proto__));
        console.log('EyeScroll instance properties:', Object.keys(window.eyeScrollInstance));
    } catch (error) {
        console.error('Failed to initialize EyeScroll:', error);
        console.error('Error stack:', error.stack);
    }
}

function updateIndicator() {
    const indicator = document.getElementById('eyescroll-indicator');
    if (indicator && eyeScrollInstance) {
        if (eyeScrollInstance.isTracking && eyeScrollInstance.pausedNoFace) {
            indicator.innerHTML = '<strong>PAUSED: NO FACE</strong>';
            indicator.style.background = 'linear-gradient(135deg, #7f8c8d, #95a5a6) !important';
            indicator.title = 'No face in view - scrolling resumes when you look back';
        } else if (eyeScrollInstance.isTracking) {
            indicator.innerHTML = '<strong>TRACKING ACTIVE</strong>';
            indicator.style.background = 'linear-gradient(135deg, #e74c3c, #c0392b) !important';
            indicator.title = 'Eye tracking active - look up/down to scroll';
        } else {
            indicator.innerHTML = '<strong>Ready</strong>';
            indicator.style.background = 'linear-gradient(135deg, #667eea, #764ba2) !important';
            indicator.title = 'Ready for eye-controlled scrolling';
        }
    }
}

console.log('EyeScroll content script setup complete');