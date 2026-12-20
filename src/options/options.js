// EyeScroll Options Page Script
class EyeScrollOptions {
    constructor() {
        this.defaultSettings = {
            // Scrolling settings
            scrollSpeed: 5,
            sensitivity: 7,
            scrollCooldown: 100,
            smoothScroll: true,
            pauseWhenNoFace: true,

            // Zone settings
            topZone: 20,      // % from top
            bottomZone: 80,   // % from top
            leftZone: 10,     // % from left
            rightZone: 90,    // % from left

            // Advanced settings
            trackerType: 'TFFacemesh',
            gazeSmoothing: 5,
            debugMode: false,

            // Privacy settings
            saveCalibration: true,
            analyticsOptIn: false
        };

        this.currentSettings = { ...this.defaultSettings };
        this.initializeElements();
        this.attachEventListeners();
        this.loadSettings();
    }

    initializeElements() {
        // Scrolling settings
        this.scrollSpeedInput = document.getElementById('scroll-speed');
        this.scrollSpeedValue = document.getElementById('scroll-speed-value');
        this.sensitivityInput = document.getElementById('sensitivity');
        this.sensitivityValue = document.getElementById('sensitivity-value');
        this.scrollCooldownInput = document.getElementById('scroll-cooldown');
        this.scrollCooldownValue = document.getElementById('scroll-cooldown-value');
        this.smoothScrollCheckbox = document.getElementById('smooth-scroll');
        this.pauseNoFaceCheckbox = document.getElementById('pause-no-face');

        // Zone settings
        this.topZoneInput = document.getElementById('top-zone');
        this.topZoneValue = document.getElementById('top-zone-value');
        this.bottomZoneInput = document.getElementById('bottom-zone');
        this.bottomZoneValue = document.getElementById('bottom-zone-value');
        this.leftZoneInput = document.getElementById('left-zone');
        this.leftZoneValue = document.getElementById('left-zone-value');
        this.rightZoneInput = document.getElementById('right-zone');
        this.rightZoneValue = document.getElementById('right-zone-value');

        // Advanced settings
        this.trackerTypeSelect = document.getElementById('tracker-type');
        this.gazeSmoothingInput = document.getElementById('gaze-smoothing');
        this.gazeSmoothingValue = document.getElementById('gaze-smoothing-value');
        this.debugModeCheckbox = document.getElementById('debug-mode');

        // Privacy settings
        this.saveCalibrationCheckbox = document.getElementById('save-calibration');
        this.analyticsOptInCheckbox = document.getElementById('analytics-opt-in');

        // Action buttons
        this.saveBtn = document.getElementById('save-btn');
        this.resetBtn = document.getElementById('reset-btn');
        this.exportBtn = document.getElementById('export-btn');
        this.importBtn = document.getElementById('import-btn');

        // Status and links
        this.statusMessage = document.getElementById('status-message');
        this.helpLink = document.getElementById('help-link');
        this.feedbackLink = document.getElementById('feedback-link');
    }

    attachEventListeners() {
        // Real-time value updates
        this.attachRangeListeners();

        // Action buttons
        this.saveBtn.addEventListener('click', () => this.saveSettings());
        this.resetBtn.addEventListener('click', () => this.resetToDefaults());
        this.exportBtn.addEventListener('click', () => this.exportSettings());
        this.importBtn.addEventListener('click', () => this.importSettings());

        // Links
        this.helpLink.addEventListener('click', (e) => {
            e.preventDefault();
            this.openHelpPage();
        });

        this.feedbackLink.addEventListener('click', (e) => {
            e.preventDefault();
            this.openFeedbackPage();
        });
    }

    attachRangeListeners() {
        const ranges = [
            { input: this.scrollSpeedInput, display: this.scrollSpeedValue },
            { input: this.sensitivityInput, display: this.sensitivityValue },
            { input: this.scrollCooldownInput, display: this.scrollCooldownValue },
            { input: this.topZoneInput, display: this.topZoneValue },
            { input: this.bottomZoneInput, display: this.bottomZoneValue },
            { input: this.leftZoneInput, display: this.leftZoneValue },
            { input: this.rightZoneInput, display: this.rightZoneValue },
            { input: this.gazeSmoothingInput, display: this.gazeSmoothingValue }
        ];

        ranges.forEach(({ input, display }) => {
            input.addEventListener('input', (e) => {
                display.textContent = e.target.value;
                this.updateSettingFromInput(e.target);
            });
        });
    }

    updateSettingFromInput(input) {
        const settingMap = {
            'scroll-speed': 'scrollSpeed',
            'sensitivity': 'sensitivity',
            'scroll-cooldown': 'scrollCooldown',
            'top-zone': 'topZone',
            'bottom-zone': 'bottomZone',
            'left-zone': 'leftZone',
            'right-zone': 'rightZone',
            'gaze-smoothing': 'gazeSmoothing'
        };

        const settingKey = settingMap[input.id];
        if (settingKey) {
            this.currentSettings[settingKey] = parseInt(input.value) || parseFloat(input.value);
        }
    }

    async loadSettings() {
        try {
            const result = await chrome.storage.sync.get(['eyeScrollSettings']);
            if (result.eyeScrollSettings) {
                this.currentSettings = { ...this.defaultSettings, ...result.eyeScrollSettings };
                this.updateUIFromSettings();
            }
        } catch (error) {
            console.error('Error loading settings:', error);
            this.showStatus('Error loading settings', 'error');
        }
    }

    updateUIFromSettings() {
        // Scrolling settings
        this.scrollSpeedInput.value = this.currentSettings.scrollSpeed;
        this.scrollSpeedValue.textContent = this.currentSettings.scrollSpeed;

        this.sensitivityInput.value = this.currentSettings.sensitivity;
        this.sensitivityValue.textContent = this.currentSettings.sensitivity;

        this.scrollCooldownInput.value = this.currentSettings.scrollCooldown;
        this.scrollCooldownValue.textContent = this.currentSettings.scrollCooldown;

        this.smoothScrollCheckbox.checked = this.currentSettings.smoothScroll;
        this.pauseNoFaceCheckbox.checked = this.currentSettings.pauseWhenNoFace;

        // Zone settings
        this.topZoneInput.value = this.currentSettings.topZone;
        this.topZoneValue.textContent = this.currentSettings.topZone;

        this.bottomZoneInput.value = this.currentSettings.bottomZone;
        this.bottomZoneValue.textContent = this.currentSettings.bottomZone;

        this.leftZoneInput.value = this.currentSettings.leftZone;
        this.leftZoneValue.textContent = this.currentSettings.leftZone;

        this.rightZoneInput.value = this.currentSettings.rightZone;
        this.rightZoneValue.textContent = this.currentSettings.rightZone;

        // Advanced settings
        this.trackerTypeSelect.value = this.currentSettings.trackerType;

        this.gazeSmoothingInput.value = this.currentSettings.gazeSmoothing;
        this.gazeSmoothingValue.textContent = this.currentSettings.gazeSmoothing;

        this.debugModeCheckbox.checked = this.currentSettings.debugMode;

        // Privacy settings
        this.saveCalibrationCheckbox.checked = this.currentSettings.saveCalibration;
        this.analyticsOptInCheckbox.checked = this.currentSettings.analyticsOptIn;
    }

    collectSettingsFromUI() {
        return {
            // Scrolling settings
            scrollSpeed: parseInt(this.scrollSpeedInput.value),
            sensitivity: parseInt(this.sensitivityInput.value),
            scrollCooldown: parseInt(this.scrollCooldownInput.value),
            smoothScroll: this.smoothScrollCheckbox.checked,
            pauseWhenNoFace: this.pauseNoFaceCheckbox.checked,

            // Zone settings
            topZone: parseInt(this.topZoneInput.value),
            bottomZone: parseInt(this.bottomZoneInput.value),
            leftZone: parseInt(this.leftZoneInput.value),
            rightZone: parseInt(this.rightZoneInput.value),

            // Advanced settings
            trackerType: this.trackerTypeSelect.value,
            gazeSmoothing: parseInt(this.gazeSmoothingInput.value),
            debugMode: this.debugModeCheckbox.checked,

            // Privacy settings
            saveCalibration: this.saveCalibrationCheckbox.checked,
            analyticsOptIn: this.analyticsOptInCheckbox.checked
        };
    }

    async saveSettings() {
        try {
            const settings = this.collectSettingsFromUI();
            await chrome.storage.sync.set({ eyeScrollSettings: settings });

            // Notify content scripts of settings change
            const tabs = await chrome.tabs.query({});
            tabs.forEach(tab => {
                chrome.tabs.sendMessage(tab.id, {
                    action: 'updateSettings',
                    settings: settings
                }).catch(() => {
                    // Ignore errors for tabs where content script isn't loaded
                });
            });

            this.showStatus('Settings saved successfully! 🎉', 'success');
        } catch (error) {
            console.error('Error saving settings:', error);
            this.showStatus('Error saving settings', 'error');
        }
    }

    async resetToDefaults() {
        if (confirm('Are you sure you want to reset all settings to defaults?')) {
            this.currentSettings = { ...this.defaultSettings };
            this.updateUIFromSettings();
            await this.saveSettings();
        }
    }

    exportSettings() {
        const settings = this.collectSettingsFromUI();
        const dataStr = JSON.stringify(settings, null, 2);
        const dataUri = 'data:application/json;charset=utf-8,'+ encodeURIComponent(dataStr);

        const exportFileDefaultName = 'eyescroll-settings.json';

        const linkElement = document.createElement('a');
        linkElement.setAttribute('href', dataUri);
        linkElement.setAttribute('download', exportFileDefaultName);
        linkElement.click();
    }

    importSettings() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';

        input.onchange = (e) => {
            const file = e.target.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = (e) => {
                    try {
                        const settings = JSON.parse(e.target.result);
                        this.currentSettings = { ...this.defaultSettings, ...settings };
                        this.updateUIFromSettings();
                        this.showStatus('Settings imported successfully!', 'success');
                    } catch (error) {
                        console.error('Error parsing settings file:', error);
                        this.showStatus('Error importing settings - invalid file format', 'error');
                    }
                };
                reader.readAsText(file);
            }
        };

        input.click();
    }

    showStatus(message, type = '') {
        this.statusMessage.textContent = message;
        this.statusMessage.className = `status-message ${type}`;

        // Clear status after 3 seconds
        setTimeout(() => {
            this.statusMessage.textContent = '';
            this.statusMessage.className = 'status-message';
        }, 3000);
    }

    openHelpPage() {
        // Open help documentation (could be a local page or external URL)
        window.open('https://github.com/your-repo/eyescroll/wiki', '_blank');
    }

    openFeedbackPage() {
        // Open feedback form
        window.open('mailto:feedback@eyescroll.com?subject=EyeScroll%20Feedback', '_blank');
    }
}

// Initialize options page when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new EyeScrollOptions();
});