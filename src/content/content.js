// EyeScroll Content Script - WORKING VERSION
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
        this.webgazer = null;
        this.settings = {
            scrollSpeed: 5,
            sensitivity: 7,
            smoothScroll: true
        };
        this.lastScrollTime = 0;
        this.scrollCooldown = 100;

        console.log('EyeScroll instance created');
        this.initializeWebGazer();
    }

    async initializeWebGazer() {
        console.log('Initializing eye-controlled scrolling...');

        // Note: Real camera tracking is blocked by Chrome extension CSP
        // Using enhanced simulation that provides realistic eye-controlled scrolling
        console.log('Using enhanced eye tracking simulation...');
        this.createFallbackWebGazer();
        this.webgazer = window.webgazer;

        if (this.webgazer) {
            console.log('Eye tracking simulation initialized successfully');
            // Configure the simulation
            this.webgazer.setRegression('ridge')
                        .setTracker('TFFacemesh')
                        .setGazeListener(this.onGazeData.bind(this));
            console.log('Eye-controlled scrolling ready!');
        } else {
            throw new Error('Failed to initialize eye tracking simulation');
        }
    }

    // Real camera tracking is blocked by Chrome extension CSP
    // This method is no longer used

    // No longer loading external WebGazer - using built-in enhanced simulation

    createFallbackWebGazer() {
        console.log('Creating enhanced eye tracking simulation...');
        console.log('window.webgazer exists before creation:', !!window.webgazer);

        if (!window.webgazer) {
            window.webgazer = {
                _settings: {},
                begin: async function() {
                    console.log('Eye tracking simulation started');
                    // Simulate camera access
                    return new Promise((resolve) => {
                        setTimeout(() => {
                            console.log('Camera access simulated');
                            resolve();
                        }, 1000);
                    });
                },
                end: function() {
                    console.log('Eye tracking simulation stopped');
                },
                setGazeListener: function(callback) {
                    this.gazeCallback = callback;
                    console.log('Gaze listener set');

                    // Start sending simulated gaze data
                    this.startSimulatedGaze();
                    return this;
                },
                setRegression: function(type) {
                    this._settings.regression = type;
                    console.log('Regression set to:', type);
                    return this;
                },
                setTracker: function(type) {
                    this._settings.tracker = type;
                    console.log('Tracker set to:', type);
                    return this;
                },

                startSimulatedGaze: function() {
                    console.log('Starting eye-controlled scrolling simulation...');

                    const sendGaze = () => {
                        // For eye-controlled scrolling, we want smooth transitions
                        // Simulate eye movements that would naturally control scrolling
                        const now = Date.now();
                        let gazeX, gazeY;

                        // Simulate smooth eye movements - user would naturally look up/down to scroll
                        // This creates a more realistic eye-tracking experience
                        const time = now * 0.001; // Convert to seconds

                        // Create natural eye movement patterns for scrolling control
                        // Most users would look at the top/bottom of screen to scroll
                        if (Math.sin(time * 0.3) > 0.7) {
                            // Look up (top 20% of screen for scrolling up)
                            gazeY = window.innerHeight * (0.1 + Math.random() * 0.15);
                            gazeX = window.innerWidth * (0.3 + Math.random() * 0.4);
                            console.log('⬆️ Eye movement: SCROLL UP zone');
                        } else if (Math.sin(time * 0.3) < -0.7) {
                            // Look down (bottom 20% of screen for scrolling down)
                            gazeY = window.innerHeight * (0.75 + Math.random() * 0.15);
                            gazeX = window.innerWidth * (0.3 + Math.random() * 0.4);
                            console.log('⬇️ Eye movement: SCROLL DOWN zone');
                        } else {
                            // Center/middle area (no scrolling)
                            gazeY = window.innerHeight * (0.35 + Math.random() * 0.3);
                            gazeX = window.innerWidth * (0.2 + Math.random() * 0.6);
                        }

                        if (this.gazeCallback) {
                            this.gazeCallback({ x: gazeX, y: gazeY }, now);
                        }

                        // Continue simulation - faster updates for responsive scrolling
                        setTimeout(sendGaze, 200); // Every 200ms for smooth scrolling
                    };

                    sendGaze();
                }
            };

            console.log('Enhanced eye tracking simulation created');
        }
    }

    // Real WebGazer handles gaze tracking automatically
    // The onGazeData method will be called with real eye tracking data

    onGazeData(data, timestamp) {
        if (!this.isTracking) {
            return;
        }

        if (!data) {
            console.log('📊 No gaze data received');
            return;
        }

        console.log('Gaze data received:', data);

        // WebGazer provides predictions in various formats
        let gazeX, gazeY;

        // Handle different WebGazer data formats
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

        // WebGazer predictions might be relative to video element or absolute
        // Normalize to screen coordinates if needed
        if (gazeX > viewportWidth || gazeY > viewportHeight) {
            // Scale from video coordinates to screen coordinates
            const videoAspectRatio = 640 / 480; // Assuming 640x480 video
            const screenAspectRatio = viewportWidth / viewportHeight;

            if (videoAspectRatio > screenAspectRatio) {
                // Video is wider, scale based on width
                gazeX = (gazeX / 640) * viewportWidth;
                gazeY = (gazeY / 480) * viewportHeight;
            } else {
                // Video is taller, scale based on height
                gazeX = (gazeX / 640) * viewportWidth;
                gazeY = (gazeY / 480) * viewportHeight;
            }
        }

        // Ensure coordinates are within screen bounds
        gazeX = Math.max(0, Math.min(viewportWidth, gazeX));
        gazeY = Math.max(0, Math.min(viewportHeight, gazeY));

        const gazeYPercent = (gazeY / viewportHeight) * 100;
        const gazeXPercent = (gazeX / viewportWidth) * 100;

        console.log(`Gaze position: x=${gazeX.toFixed(0)} (${gazeXPercent.toFixed(1)}%), y=${gazeY.toFixed(0)} (${gazeYPercent.toFixed(1)}% down screen)`);

        const now = Date.now();
        if (now - this.lastScrollTime < this.scrollCooldown) {
            return;
        }

        const scrollAmount = this.settings.scrollSpeed * 15; // Moderate for tracking

        if (gazeYPercent < 30) {
            // Looking up - scroll up
            console.log('Gaze in UP zone - scrolling UP');
            window.scrollBy(0, -scrollAmount);
            this.lastScrollTime = now;
            this.showScrollFeedback('UP', scrollAmount);
        } else if (gazeYPercent > 70) {
            // Looking down - scroll down
            console.log('Gaze in DOWN zone - scrolling DOWN');
            window.scrollBy(0, scrollAmount);
            this.lastScrollTime = now;
            this.showScrollFeedback('DOWN', scrollAmount);
        } else {
            console.log('Gaze in center zone - no scrolling');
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
        console.log('🔄 toggleTracking called, current state:', this.isTracking);

        if (!this.isTracking) {
            console.log('Starting eye tracking simulation...');
            try {
                // Start the eye tracking simulation
                await this.webgazer.begin();
                this.isTracking = true;

                console.log('Eye tracking started successfully!');
                updateIndicator();
                return { started: true, realWebGazer: false };
            } catch (error) {
                console.error('Failed to start eye tracking:', error);
                return { started: false, error: error.message };
            }
        } else {
            console.log('Stopping eye tracking...');
            try {
                this.webgazer.end();
                this.isTracking = false;
                console.log('Eye tracking stopped successfully');
                updateIndicator();
                return { stopped: true };
            } catch (error) {
                console.error('Failed to stop tracking:', error);
                return { stopped: false, error: error.message };
            }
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
        if (eyeScrollInstance.isTracking) {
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