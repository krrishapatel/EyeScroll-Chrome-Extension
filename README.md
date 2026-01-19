# EyeScroll - Eye-Controlled Web Scrolling

A Chrome extension that enables hands-free web browsing through simulated eye movement tracking. Scroll web pages naturally using an enhanced eye tracking simulation.

## Features

- **Eye-Controlled Scrolling**: Scroll up/down by simulated gaze at different screen areas
- **Customizable Zones**: Adjust scrolling trigger zones to match your preferences
- **Smooth Scrolling**: Configurable smooth or instant scrolling
- **Advanced Settings**: Fine-tune sensitivity, speed, and behavior
- **Privacy-Focused**: No data collection, works offline

## Installation

### Development Setup

1. **Clone or download** this repository
2. **Open Chrome** and navigate to `chrome://extensions/`
3. **Enable Developer Mode** (toggle in top right)
4. **Click "Load unpacked"** and select the `eye-scroll-extension` folder
5. **The extension should now appear** in your extensions list

### Production Build

For production deployment to Chrome Web Store:

1. Remove development files and comments
2. Generate proper extension icons (16x16, 32x32, 48x48, 128x128 PNG)
3. Update manifest.json with production details
4. Create ZIP package for Chrome Web Store upload

## How to Use

1. **Click the EyeScroll icon** in your Chrome toolbar
2. **Click "Start Eye Tracking"** to begin
3. **The extension automatically simulates eye movements**
4. **Page scrolls up/down** based on simulated gaze position
5. **Look at top** area to scroll up, **bottom** area to scroll down

## Configuration

### Basic Settings (Popup)
- **Scroll Speed**: How fast pages scroll (1-10)
- **Eye Sensitivity**: How responsive to eye movement (1-10)
- **Smooth Scrolling**: Enable/disable smooth animations

### Advanced Settings (Options Page)
- **Scrolling Zones**: Customize trigger areas (percentages)
- **Scroll Cooldown**: Prevent rapid scrolling (ms)
- **Eye Tracker Type**: Choose computer vision model
- **Gaze Smoothing**: Reduce eye movement jitter
- **Debug Mode**: Show visual scrolling zones

## Technical Details

### Architecture

```
eye-scroll-extension/
├── manifest.json          # Extension configuration
├── src/
│   ├── popup/            # Extension popup UI
│   │   ├── popup.html
│   │   ├── popup.css
│   │   └── popup.js
│   ├── options/          # Settings page
│   │   ├── options.html
│   │   ├── options.css
│   │   └── options.js
│   ├── content/          # Page injection scripts
│   │   ├── content.js
│   │   └── content.css
│   ├── background/       # Background service
│   │   └── background.js
│   └── webgazer/         # Eye tracking library
├── assets/               # Extension icons
└── README.md
```

### Technologies Used

- **Chrome Extension APIs**: Manifest V3, content scripts, storage
- **Vanilla JavaScript**: No external frameworks for lightweight performance
- **WebGazer Simulation**: Enhanced eye tracking simulation

### Browser Permissions

- `activeTab`: Access current tab for scrolling
- `storage`: Save user settings
- `scripting`: Inject content scripts for scrolling
- `host_permissions`: All websites for universal scrolling

## Privacy & Security

- **No Camera Access**: Uses simulation, no camera required
- **No Data Storage**: Settings stored locally only
- **Open Source**: Code available for security review

## Troubleshooting

### Common Issues

1. **"Extension not working"**
   - Check if extension is enabled
   - Reload the extension in chrome://extensions/
   - Check browser console for errors

2. **"Inaccurate scrolling"**
   - Adjust sensitivity settings
   - Check scrolling zone settings

### Debug Mode

Enable debug mode in settings to see:
- Visual scrolling zones
- Console logging of simulation data

## Contributing

We welcome contributions! Please:

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

### Development Guidelines

- Follow Chrome Extension best practices
- Test on multiple websites
- Consider accessibility and performance
- Update documentation for new features

## License

This project is licensed under the MIT License.

## Support

- **GitHub Issues**: Bug reports and feature requests
- **Documentation**: Setup and usage guides

---

**Made for accessible web browsing**

*Scroll with simulated eye movements*