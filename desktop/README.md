# Nexton Desktop Software (Electron)

This folder wraps your live Nexton web portal (`https://nexton-gules.vercel.app`) into a native desktop application for **Windows (`.exe`)**, **macOS (`.dmg`)**, and **Linux (`.AppImage`)**.

## Features Included
- **Full Nexton Portal** inside a dedicated desktop window with System Tray & Auto-Start on login.
- **OS-Level Active App & Browser Tab Tracking** (tracks every app/window used all day with Active vs. Idle time).
- **Silent Live Screen Streaming (WebRTC P2P)** — Admin can watch live screen from their MacBook browser with **zero screenshot storage** and **zero permission prompts**.

---

## Step-by-Step Guide to Run & Build `.exe`

### 1. Open Terminal in the `desktop` folder
```bash
cd d:\NEXTONE\desktop
```

### 2. Install Electron Dependencies (First Time Only)
```bash
npm install
```

### 3. Test the Desktop App Locally
```bash
npm start
```
*(Optional: To test against `http://localhost:3000` instead of Vercel, run `$env:NEXTON_URL="http://localhost:3000"; npm start` in PowerShell.)*

### 4. Build the Windows Installer (`.exe`)
```bash
npm run dist:win
```
Your installable `.exe` file will be generated in:
`d:\NEXTONE\desktop\dist\Nexton Setup 1.0.0.exe`

Send `Nexton Setup 1.0.0.exe` to your employees to install on their Windows PCs!
*(If Windows SmartScreen shows "Windows protected your PC" because the app is unsigned, click **More info -> Run anyway**.)*

### 5. Building for macOS (`.dmg`)
Run `npm run dist:mac` **on a Mac** to generate `Nexton-1.0.0.dmg` for macOS employees. (Note: The Admin on MacBook does **not** need the desktop app — Admin simply opens `https://nexton-gules.vercel.app` in Chrome/Safari!)
