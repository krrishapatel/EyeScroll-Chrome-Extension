// Mock WebGazer for testing EyeScroll extension
// This simulates the WebGazer API for development/testing purposes

(function() {
    'use strict';

    console.log('Mock WebGazer loaded for EyeScroll testing');
    console.log('Mock WebGazer: Setting window.webgazer...');

    // Mock WebGazer object
    window.webgazer = {
        _isInitialized: false,
        _isTracking: false,
        _settings: {
            regression: 'ridge',
            tracker: 'mock'
        },
        _gazeListener: null,
        _videoElement: null,

        // Mock methods
        setRegression: function(type) {
            this._settings.regression = type;
            console.log('Mock WebGazer: Regression set to', type);
            return this;
        },

        setTracker: function(type) {
            this._settings.tracker = type;
            console.log('Mock WebGazer: Tracker set to', type);
            return this;
        },

        setGazeListener: function(callback) {
            this._gazeListener = callback;
            console.log('Mock WebGazer: Gaze listener set');
            return this;
        },

        begin: function() {
            return new Promise((resolve) => {
                console.log('Mock WebGazer: Beginning eye tracking simulation');

                // Create a mock video element
                this._videoElement = document.createElement('video');
                this._videoElement.style.position = 'absolute';
                this._videoElement.style.top = '-9999px';
                this._videoElement.style.left = '-9999px';
                this._videoElement.width = 320;
                this._videoElement.height = 240;

                // Mock camera access (doesn't actually access camera)
                setTimeout(() => {
                    this._isInitialized = true;
                    this._isTracking = true;
                    console.log('Mock WebGazer: Eye tracking simulation started');

                    // Start sending mock gaze data
                    this._startMockGazeData();

                    resolve();
                }, 1000);
            });
        },

        end: function() {
            console.log('Mock WebGazer: Stopping eye tracking simulation');
            this._isTracking = false;
            this._isInitialized = false;

            if (this._videoElement) {
                this._videoElement.remove();
                this._videoElement = null;
            }
        },

        _startMockGazeData: function() {
            if (!this._gazeListener || !this._isTracking) return;

            const sendMockData = () => {
                if (!this._isTracking) return;

                // Generate mock gaze coordinates (center of screen with some variation)
                const mockX = window.innerWidth / 2 + (Math.random() - 0.5) * 200;
                const mockY = window.innerHeight / 2 + (Math.random() - 0.5) * 200;

                // Call the gaze listener with mock data
                this._gazeListener({
                    x: mockX,
                    y: mockY
                }, Date.now());

                // Send data every 100ms
                setTimeout(sendMockData, 100);
            };

            sendMockData();
        },

        // Mock calibration methods
        showPredictionPoints: function(show) {
            console.log('Mock WebGazer: Show prediction points', show);
        },

        clearGazeListener: function() {
            this._gazeListener = null;
            console.log('Mock WebGazer: Gaze listener cleared');
        }
    };

    console.log('Mock WebGazer initialized - ready for EyeScroll testing');
    console.log('Mock WebGazer: window.webgazer is set:', !!window.webgazer);
    console.log('Mock WebGazer: window.webgazer has begin method:', !!(window.webgazer && window.webgazer.begin));
})();