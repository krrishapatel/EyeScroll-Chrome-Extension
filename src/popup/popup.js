// EyeScroll Popup Controls
let statusDiv = document.getElementById('status');
let toggleBtn = document.getElementById('toggle-btn');

function updateStatus(message, type = 'info') {
    statusDiv.textContent = message;
    statusDiv.className = 'status ' + type;
    console.log('EyeScroll Status:', message);
}

async function toggleEyeTracking() {
    try {
        updateStatus('Toggling eye tracking...', 'info');

        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

        // Use direct script execution to toggle tracking
        const result = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            function: async () => {
                console.log('🔍 Checking for EyeScroll instance...');
                console.log('window.eyeScrollInstance exists:', !!window.eyeScrollInstance);

                if (window.eyeScrollInstance) {
                    console.log('✅ Found EyeScroll instance, calling toggleTracking...');
                    const result = await window.eyeScrollInstance.toggleTracking();
                    console.log('✅ Tracking toggled via direct execution, result:', result);
                    return {
                        success: !(result && result.error),
                        wasTracking: window.eyeScrollInstance.isTracking,
                        needsCalibration: !!(result && result.needsCalibration),
                        error: result && result.error
                    };
                } else {
                    console.log('❌ EyeScroll instance not found');
                    console.log('Available global variables:', Object.keys(window).filter(key => key.includes('eyeScroll') || key.includes('EyeScroll')));
                    return { success: false, error: 'no_instance' };
                }
            }
        });

        console.log('Popup received toggle result:', result);

        if (result && result[0] && result[0].result) {
            const toggleResult = result[0].result;
            if (toggleResult.needsCalibration) {
                updateStatus('Calibrate first: a calibration tab just opened.', 'info');
            } else if (toggleResult.success) {
                const action = toggleResult.wasTracking ? 'STARTED' : 'STOPPED';
                updateStatus(`Eye tracking ${action.toLowerCase()} successfully!`, 'success');
                updateToggleButton();
            } else {
                updateStatus('Failed to start eye tracking.', 'error');
                console.error('Toggle result error:', toggleResult.error);
            }
        } else {
            updateStatus('❌ Could not communicate with page. Reload and try again.', 'error');
        }

    } catch (error) {
        updateStatus('❌ Failed to toggle eye tracking', 'error');
        console.error('Toggle failed:', error);
    }
}

function updateToggleButton() {
    // Update button text based on tracking status
    setTimeout(async () => {
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

            // Check current tracking status
            const result = await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                function: () => {
                    if (window.eyeScrollInstance) {
                        return {
                            isTracking: window.eyeScrollInstance.isTracking,
                        };
                    }
                    return null;
                }
            });

            const status = result[0]?.result;
            if (status && status.isTracking === true) {
                toggleBtn.textContent = 'Stop Eye Tracking';
                toggleBtn.className = 'stop-btn';
                updateStatus('Eye tracking active!', 'success');
            } else if (status && status.isTracking === false) {
                toggleBtn.textContent = 'Start Eye Tracking';
                toggleBtn.className = 'start-btn';
                updateStatus('Ready for eye-controlled scrolling.', 'info');
            } else {
                updateStatus('EyeScroll ready. Click to start eye tracking.', 'info');
            }
        } catch (error) {
            console.error('Status check failed:', error);
            updateStatus('Ready to start real eye tracking.', 'info');
        }
    }, 500);
}

function openSettings() {
    chrome.runtime.openOptionsPage();
    window.close();
}

// Initialize
function openExtensionPage(path) {
    chrome.tabs.create({ url: chrome.runtime.getURL(path) });
    window.close();
}

document.addEventListener('DOMContentLoaded', () => {
    toggleBtn.addEventListener('click', toggleEyeTracking);
    // Inline onclick handlers are blocked by the extension CSP, so wire them here.
    document.getElementById('settings-btn').addEventListener('click', openSettings);
    document.getElementById('calibrate-btn').addEventListener('click', () => openExtensionPage('src/calibrate/calibrate.html'));
    document.getElementById('bench-btn').addEventListener('click', () => openExtensionPage('src/bench/bench.html'));
    updateStatus('EyeScroll ready! Click "Start Eye Tracking" to begin eye-controlled scrolling.', 'info');
    updateToggleButton();
});