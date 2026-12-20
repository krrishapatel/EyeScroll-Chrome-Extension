// EyeScroll Background Script
// Handles extension lifecycle and cross-tab communication

class EyeScrollBackground {
    constructor() {
        this.activeTabs = new Set();
        this.contentScriptTabs = new Map(); // tabId -> content script status
        this.initializeEventListeners();
        console.log('EyeScroll background script loaded');
    }

    initializeEventListeners() {
        console.log('🎯 Background script initializing...');

        // Handle extension installation
        chrome.runtime.onInstalled.addListener((details) => {
            console.log('📦 Extension installed/updated:', details.reason);
            if (details.reason === 'install') {
                this.handleFirstInstall();
            } else if (details.reason === 'update') {
                this.handleUpdate(details.previousVersion);
            }
        });

        // Handle tab updates
        chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
            if (changeInfo.status === 'complete' && tab.url) {
                console.log('📄 Tab updated:', tabId, tab.url);
                this.activeTabs.add(tabId);
            }
        });

        // Handle tab removal
        chrome.tabs.onRemoved.addListener((tabId) => {
            console.log('❌ Tab removed:', tabId);
            this.activeTabs.delete(tabId);
            this.contentScriptTabs.delete(tabId);
        });

        // Handle messages from content scripts or popup
        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
            // Messages for the offscreen document are not ours to answer.
            if (request && request.target === 'offscreen') return false;
            // Gaze samples arrive ~30 times a second: relay without logging.
            if (request && request.action === 'gaze') {
                gazeRelay.forward(request);
                return false;
            }
            console.log('📨 Background received message:', request, 'from:', sender);
            this.handleMessage(request, sender, sendResponse);
            return true; // Keep message channel open for async responses
        });

        console.log('✅ Background script initialized');
    }

    handleFirstInstall() {
        console.log('EyeScroll: First install detected');

        // Set default settings
        const defaultSettings = {
            scrollSpeed: 5,
            sensitivity: 7,
            scrollCooldown: 100,
            smoothScroll: true,
            pauseWhenNoFace: true,
            topZone: 20,
            bottomZone: 80,
            leftZone: 10,
            rightZone: 90,
            trackerType: 'TFFacemesh',
            gazeSmoothing: 5,
            debugMode: false,
            saveCalibration: true,
            analyticsOptIn: false
        };

        chrome.storage.sync.set({ eyeScrollSettings: defaultSettings });

        // Open welcome page or options
        chrome.tabs.create({
            url: chrome.runtime.getURL('src/options/options.html')
        });
    }

    handleUpdate(previousVersion) {
        console.log(`EyeScroll: Updated from ${previousVersion} to ${chrome.runtime.getManifest().version}`);

        // Handle any migration logic here if needed
        // For now, just log the update
    }

    async handleMessage(request, sender, sendResponse) {
        console.log('🎯 Background handling message:', request.action, 'from tab:', sender.tab?.id);

        switch (request.action) {
            case 'startGazeTracking':
                sendResponse(await gazeRelay.start());
                break;

            case 'stopGazeTracking':
                sendResponse(await gazeRelay.stop());
                break;

            case 'getGazeStatus':
                sendResponse({ tracking: await gazeRelay.hasOffscreen(), backend: gazeRelay.backend });
                break;

            case 'ping':
                console.log('🏓 BACKGROUND: Received ping from', sender.tab ? 'tab ' + sender.tab.id : 'popup/extension');
                sendResponse({
                    pong: true,
                    backgroundReady: true,
                    timestamp: Date.now(),
                    registeredTabs: this.contentScriptTabs.size
                });
                break;

            case 'getExtensionInfo':
                sendResponse({
                    version: chrome.runtime.getManifest().version,
                    activeTabs: this.activeTabs.size
                });
                break;

            case 'getContentScriptStatus':
                // Check if a specific tab has a content script registered
                const checkTabId = request.tabId;
                console.log('📋 STATUS CHECK: Checking registration for tab', checkTabId);
                console.log('📋 STATUS CHECK: Current registrations:', Array.from(this.contentScriptTabs.entries()));

                const isRegistered = this.contentScriptTabs.has(checkTabId);
                const status = this.contentScriptTabs.get(checkTabId);

                console.log('📋 STATUS CHECK: Tab', checkTabId, 'registered?', isRegistered);
                console.log('📋 STATUS CHECK: Status details:', status);
                console.log('📋 STATUS CHECK: Total registered tabs:', this.contentScriptTabs.size);

                const responseData = {
                    registered: isRegistered,
                    status: status || null,
                    totalRegistered: this.contentScriptTabs.size,
                    checkedAt: Date.now()
                };

                console.log('📋 STATUS CHECK: Sending response:', responseData);
                sendResponse(responseData);
                break;

            case 'relayToContentScript':
                // Relay a message to a content script
                const targetTabId = request.targetTabId;
                const messageToRelay = request.message;

                console.log('🔄 BACKGROUND: Relaying message to content script tab', targetTabId, ':', messageToRelay);

                if (!targetTabId || !messageToRelay) {
                    sendResponse({ error: 'Missing targetTabId or message' });
                    break;
                }

                try {
                    // Check if we have a registered content script for this tab
                    if (!this.contentScriptTabs.has(targetTabId)) {
                        console.log('⚠️ BACKGROUND: Tab', targetTabId, 'not registered, attempting direct message anyway');
                    }

                    // Try to send the message to the content script
                    const relayResponse = await chrome.tabs.sendMessage(targetTabId, messageToRelay);
                    console.log('✅ BACKGROUND: Relay successful, response:', relayResponse);

                    sendResponse({
                        success: true,
                        contentResponse: relayResponse,
                        tabId: targetTabId
                    });

                } catch (relayError) {
                    console.error('❌ BACKGROUND: Relay failed:', relayError);
                    sendResponse({
                        success: false,
                        error: 'Relay failed: ' + relayError.message,
                        tabId: targetTabId
                    });
                }
                break;

            case 'broadcastSettings':
                // Broadcast settings update to all tabs
                this.broadcastToAllTabs({
                    action: 'updateSettings',
                    settings: request.settings
                });
                sendResponse({ success: true });
                break;

            case 'getAllTabs':
                const tabs = await chrome.tabs.query({});
                sendResponse({ tabs: tabs.length });
                break;

            case 'contentScriptReady':
                // Content script has registered itself
                console.log('🎯 BACKGROUND: Received contentScriptReady message!');
                console.log('🎯 Sender details:', sender);
                console.log('🎯 Tab info:', sender.tab);
                console.log('🎯 Request details:', request);

                const tabId = sender.tab?.id;
                console.log('🎯 Extracted tabId:', tabId);

                if (tabId) {
                    const registrationData = {
                        ready: true,
                        url: request.url,
                        registeredAt: request.timestamp,
                        userAgent: request.userAgent
                    };

                    this.contentScriptTabs.set(tabId, registrationData);
                    console.log('✅ Content script registered for tab:', tabId, request.url);
                    console.log('📊 Current registrations:', Array.from(this.contentScriptTabs.entries()));

                    sendResponse({
                        acknowledged: true,
                        tabId: tabId,
                        totalRegistered: this.contentScriptTabs.size
                    });
                } else {
                    console.log('❌ Content script registration failed - no tab ID from sender:', sender);
                    sendResponse({ error: 'No tab ID available' });
                }
                break;

            case 'testContentScript':
                // Test communication with content script
                console.log('🧪 Testing content script communication from sender:', sender);
                try {
                    // If message comes from popup, we need to find the active tab
                    let targetTabId = sender.tab?.id;

                    if (!targetTabId) {
                        // Message likely from popup, get active tab
                        console.log('📤 Message from popup, finding active tab...');
                        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
                        if (tabs.length > 0) {
                            targetTabId = tabs[0].id;
                            console.log('🎯 Found active tab:', targetTabId);
                        }
                    }

                    // Check if we know this tab has a content script
                    if (this.contentScriptTabs.has(targetTabId)) {
                        console.log('📋 Tab has registered content script:', this.contentScriptTabs.get(targetTabId));

                        // Try direct message
                        console.log('📨 Sending ping to tab:', targetTabId);
                        const response = await chrome.tabs.sendMessage(targetTabId, { action: 'ping' });
                        console.log('✅ Background-to-content test successful:', response);
                        sendResponse({ success: true, contentResponse: response, tabId: targetTabId });
                    } else {
                        console.log('❌ Tab not registered with content script');
                        sendResponse({ error: 'Content script not registered for this tab' });
                    }
                } catch (error) {
                    console.error('❌ Background-to-content test failed:', error);
                    sendResponse({ error: 'Content script test failed: ' + error.message });
                }
                break;

            default:
                console.log('❓ Unknown action:', request.action);
                sendResponse({ error: 'Unknown action' });
        }
    }

    async broadcastToAllTabs(message) {
        const tabs = await chrome.tabs.query({});
        const promises = tabs.map(tab =>
            chrome.tabs.sendMessage(tab.id, message).catch(() => {
                // Ignore errors for tabs where content script isn't loaded
            })
        );
        await Promise.all(promises);
    }

    // Utility method to check if a URL is supported
    isSupportedUrl(url) {
        try {
            const urlObj = new URL(url);
            // Exclude chrome://, chrome-extension://, and other internal URLs
            return !url.startsWith('chrome://') &&
                   !url.startsWith('chrome-extension://') &&
                   !url.startsWith('about:') &&
                   !url.startsWith('file://');
        } catch {
            return false;
        }
    }
}

// ---------------------------------------------------------------------------
// Real gaze tracking. The camera runs in an offscreen document (MV3 service
// workers cannot use getUserMedia). It sends screen-space gaze here and we
// forward it to the content script of the active tab.
const OFFSCREEN_URL = 'src/offscreen/offscreen.html';

const gazeRelay = {
    tracking: false,
    backend: null,

    async hasOffscreen() {
        const contexts = await chrome.runtime.getContexts({
            contextTypes: ['OFFSCREEN_DOCUMENT'],
            documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)]
        });
        return contexts.length > 0;
    },

    async start() {
        const { gazeCalibration } = await chrome.storage.local.get('gazeCalibration');
        if (!gazeCalibration) {
            chrome.tabs.create({ url: chrome.runtime.getURL('src/calibrate/calibrate.html') });
            return { started: false, needsCalibration: true };
        }
        if (!(await this.hasOffscreen())) {
            await chrome.offscreen.createDocument({
                url: OFFSCREEN_URL,
                reasons: ['USER_MEDIA'],
                justification: 'Reads the webcam on-device to estimate where the user is looking.'
            });
        }
        const { eyeScrollSettings } = await chrome.storage.sync.get('eyeScrollSettings');
        const res = await chrome.runtime.sendMessage({
            target: 'offscreen',
            action: 'start',
            gazeCalibration,
            gazeSmoothing: eyeScrollSettings ? eyeScrollSettings.gazeSmoothing : undefined
        });
        if (!res || !res.ok) {
            await this.stop();
            if (res && /Permission|NotAllowed/i.test(res.error || '')) {
                // Camera permission is granted to the extension from a visible page.
                chrome.tabs.create({ url: chrome.runtime.getURL('src/calibrate/calibrate.html') });
            }
            return { started: false, error: res ? res.error : 'offscreen_no_response' };
        }
        this.tracking = true;
        this.backend = res.backend;
        this.broadcastState();
        return { started: true, backend: res.backend };
    },

    async stop() {
        this.tracking = false;
        if (await this.hasOffscreen()) {
            // Closing the document releases the camera.
            await chrome.offscreen.closeDocument();
        }
        this.broadcastState();
        return { stopped: true };
    },

    async broadcastState() {
        const tabs = await chrome.tabs.query({});
        tabs.forEach((tab) => chrome.tabs.sendMessage(tab.id, {
            action: 'gazeTrackingState', tracking: this.tracking
        }).catch(() => {}));
    },

    async forward(sample) {
        // No `tracking` check: the service worker can restart while the
        // offscreen document keeps running, and samples only come from there.
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (tab && tab.id !== undefined) {
            chrome.tabs.sendMessage(tab.id, sample).catch(() => {});
        }
    }
};

// Initialize background script
new EyeScrollBackground();