# EyeScroll

A Chrome extension (Manifest V3) for scrolling a page by where you look: look at the top of the screen to scroll up, the bottom to scroll down.

Right now the gaze input is simulated. `src/webgazer/webgazer.js` is a mock of the WebGazer API, so the extension generates gaze positions itself and never turns on the camera. The scrolling, zones and settings all work against that simulated input.

## Install

1. Clone this repo.
2. Open `chrome://extensions/` and turn on Developer Mode.
3. Click **Load unpacked** and select the repo folder.

`test.html` is a long test page to try it on.

## Use

Click the EyeScroll icon in the toolbar, then **Start Eye Tracking**. The page scrolls up or down based on the simulated gaze position.

The popup has scroll speed (1-10), eye sensitivity (1-10), and smooth vs. instant scrolling. The options page adds:

- the size of the scroll zones, as a percentage of the screen
- a scroll cooldown in ms
- gaze smoothing to reduce jitter
- the eye tracker model (TensorFlow FaceMesh or CLMTrackr), for when real tracking is hooked up
- debug mode, which draws the scroll zones and logs the simulated gaze data to the console

Settings are saved with `chrome.storage`. Nothing is sent anywhere.

## Layout

```
manifest.json
src/
  popup/        # Toolbar popup
  options/      # Settings page
  content/      # Injected script that does the scrolling
  background/   # Service worker
  webgazer/     # Mock WebGazer
assets/         # Icons (SVG)
test.html
```

Permissions: `activeTab` to scroll the current tab, `storage` for settings, `scripting` to inject the content script.

## If it isn't working

Make sure the extension is enabled, reload it from `chrome://extensions/`, and check the page console for errors. If scrolling is too jumpy or too slow, adjust sensitivity and the zone sizes.

## Before publishing

The Chrome Web Store needs PNG icons (16, 32, 48, 128), and the manifest description should be updated, since it currently says the extension uses computer vision.
