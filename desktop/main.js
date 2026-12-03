const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  desktopCapturer,
  powerMonitor,
  Notification,
  nativeImage,
  session,
  net,
} = require("electron");
const path = require("path");
const { execFile } = require("child_process");

const NEXTON_URL = process.env.NEXTON_URL || "https://nextone-rust.vercel.app";
const NEXTON_ORIGIN = new URL(NEXTON_URL).origin;

// Disable GPU hardware acceleration to prevent Chromium GPU compositor white/blank screen glitches on Windows
app.disableHardwareAcceleration();

// Ensure Windows taskbar & notifications group under Nexton's AppUserModelID instead of Electron's default
if (process.platform === "win32") {
  app.setAppUserModelId("com.nexton.desktop");
}

let mainWindow = null;
let tray = null;
let isQuitting = false;
let currentUser = null;
let appTickInterval = null;
let offlineRetryTimer = null;
let autoHealAttempts = 0;

// Single instance lock so only 1 Nexton window runs at a time
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createTrayIcon() {
  try {
    const iconPath = path.join(__dirname, "icon.png");
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) {
      return img.resize({ width: 16, height: 16 });
    }
  } catch {}
  const base64Png =
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAP0lEQVQ4T2NkoBAwUqifAa+BycnpP2UamZqaMlBmgJqaGmUakJOTQ5kB586do8wAT09PygyIjY2lzABkMwApChAR5v2k/gAAAABJRU5ErkJggg==";
  return nativeImage.createFromDataURL(`data:image/png;base64,${base64Png}`);
}

function stopOfflineRetry() {
  if (offlineRetryTimer) {
    clearInterval(offlineRetryTimer);
    offlineRetryTimer = null;
  }
}

function startOfflineRetry() {
  if (offlineRetryTimer) return;
  offlineRetryTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      const req = net.request({ method: "HEAD", url: NEXTON_URL });
      req.on("response", () => {
        stopOfflineRetry();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(NEXTON_URL);
        }
      });
      req.on("error", () => {
        // Still offline; will retry in 3s
      });
      req.end();
    } catch {
      // ignore
    }
  }, 3000);
}

function createWindow() {
  const startHidden = process.argv.includes("--hidden");
  const windowIconPath = path.join(
    __dirname,
    process.platform === "win32" ? "icon.ico" : "icon.png"
  );

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: !startHidden,
    title: "Nexton Enterprise",
    icon: windowIconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      partition: "persist:nexton",
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false, // Keep WebRTC, notifications & telemetry alive when hidden/minimized
    },
  });

  mainWindow.loadURL(NEXTON_URL);

  // Immediately ensure head/title/script/style tags can never render visibly as text
  mainWindow.webContents.on("dom-ready", () => {
    mainWindow.webContents
      .insertCSS("head, title, meta, link, script, style, template { display: none !important; }")
      .catch(() => {});
  });

  // If internet is offline on boot (or drops during navigation), show branded offline screen & auto-retry
  mainWindow.webContents.on("did-fail-load", (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // -3 = ERR_ABORTED (normal redirect)
    if (validatedURL && validatedURL.startsWith("file://")) return;

    mainWindow.loadFile(path.join(__dirname, "offline.html"));
    startOfflineRetry();
  });

  // Auto-heal raw RSC/script distortion & show login window if user is not signed in yet
  mainWindow.webContents.on("did-finish-load", async () => {
    const url = mainWindow.webContents.getURL();
    if (url.startsWith(NEXTON_ORIGIN)) {
      stopOfflineRetry();

      // Sanity check: if Next.js RSC/HTML ever rendered raw self.__next_f text, purge cache & reload
      if (autoHealAttempts < 2) {
        try {
          const isDistorted = await mainWindow.webContents.executeJavaScript(
            `(function(){ var t = document.body && document.body.innerText ? document.body.innerText : ""; return t.includes("self.__next_f") || t.includes('"ClientPageRoot"'); })()`
          );
          if (isDistorted) {
            autoHealAttempts += 1;
            const s = session.fromPartition("persist:nexton");
            await s.clearCache().catch(() => {});
            await s.clearStorageData({ storages: ["cachestorage", "serviceworkers"] }).catch(() => {});
            mainWindow.webContents.reloadIgnoringCache();
            return;
          }
        } catch {}
      }
      autoHealAttempts = 0;

      if (startHidden && url.includes("/login") && !mainWindow.isVisible()) {
        mainWindow.show();
      }
    }
  });

  // Keyboard Refresh & DevTools Shortcuts: F5, Ctrl+R, Ctrl+Shift+R, F12, Ctrl+Shift+I
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const isMod = input.control || input.meta;
    if (input.key === "F5" || (isMod && input.key.toLowerCase() === "r")) {
      event.preventDefault();
      if (input.shift) {
        mainWindow.webContents.reloadIgnoringCache();
      } else {
        mainWindow.webContents.reload();
      }
    } else if (input.key === "F12" || (isMod && input.shift && input.key.toLowerCase() === "i")) {
      event.preventDefault();
      mainWindow.webContents.toggleDevTools();
    }
  });

  // Right-Click Context Menu with Refresh & Navigation
  mainWindow.webContents.on("context-menu", (_event, params) => {
    const contextMenu = Menu.buildFromTemplate([
      {
        label: "Refresh Page",
        accelerator: "CmdOrCtrl+R",
        click: () => mainWindow && mainWindow.webContents.reload(),
      },
      {
        label: "Hard Reload (Clear Cache)",
        accelerator: "CmdOrCtrl+Shift+R",
        click: () => mainWindow && mainWindow.webContents.reloadIgnoringCache(),
      },
      { type: "separator" },
      {
        label: "Back",
        enabled: mainWindow.webContents.canGoBack(),
        click: () => mainWindow && mainWindow.webContents.goBack(),
      },
      {
        label: "Forward",
        enabled: mainWindow.webContents.canGoForward(),
        click: () => mainWindow && mainWindow.webContents.goForward(),
      },
      { type: "separator" },
      {
        label: "Toggle Developer Tools",
        accelerator: "F12",
        click: () => mainWindow && mainWindow.webContents.toggleDevTools(),
      },
      ...(params.isEditable
        ? [
            { type: "separator" },
            { role: "cut" },
            { role: "copy" },
            { role: "paste" },
          ]
        : params.selectionText
        ? [{ type: "separator" }, { role: "copy" }]
        : []),
    ]);
    contextMenu.popup({ window: mainWindow });
  });

  // Minimize to tray instead of closing completely
  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  const contextMenu = Menu.buildFromTemplate([
    {
      label: "Open Nexton Portal",
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: "Refresh Sync",
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.reloadIgnoringCache();
        }
      },
    },
    {
      label: "Status: Connected",
      enabled: false,
    },
    ...(app.isPackaged
      ? []
      : [
          { type: "separator" },
          {
            label: "Quit Nexton",
            click: () => {
              isQuitting = true;
              app.quit();
            },
          },
        ]),
  ]);

  tray.setToolTip("Nexton Enterprise");
  tray.setContextMenu(contextMenu);
  tray.on("double-click", () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

/**
 * Reads the currently focused OS application & window title without native C++ addons
 */
function getActiveWindowInfo() {
  return new Promise((resolve) => {
    if (process.platform === "win32") {
      const psScript = `
        Add-Type @"
          using System;
          using System.Runtime.InteropServices;
          using System.Text;
          public class WinApi {
            [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
            [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int lpdwProcessId);
            [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
          }
"@
        $hwnd = [WinApi]::GetForegroundWindow()
        $pid = 0
        [void][WinApi]::GetWindowThreadProcessId($hwnd, [ref]$pid)
        $sb = New-Object System.Text.StringBuilder 256
        [void][WinApi]::GetWindowText($hwnd, $sb, 256)
        $proc = Get-Process -Id $pid -ErrorAction SilentlyContinue
        $appName = if ($proc) { $proc.ProcessName } else { "Windows" }
        $title = $sb.ToString()
        Write-Output "$appName|||$title"
      `;
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psScript],
        { timeout: 3000 },
        (err, stdout) => {
          if (err || !stdout) {
            return resolve({ appName: "Windows", windowTitle: "Desktop" });
          }
          const parts = stdout.trim().split("|||");
          resolve({
            appName: (parts[0] || "Windows").trim(),
            windowTitle: (parts[1] || parts[0] || "Desktop").trim(),
          });
        }
      );
    } else if (process.platform === "darwin") {
      const osa = `
        tell application "System Events"
          set frontApp to first application process whose frontmost is true
          set appName to name of frontApp
          set winTitle to ""
          try
            set winTitle to name of front window of frontApp
          end try
          return appName & "|||" & winTitle
        end tell
      `;
      execFile("osascript", ["-e", osa], { timeout: 3000 }, (err, stdout) => {
        if (err || !stdout) {
          return resolve({ appName: "macOS", windowTitle: "Desktop" });
        }
        const parts = stdout.trim().split("|||");
        resolve({
          appName: (parts[0] || "macOS").trim(),
          windowTitle: (parts[1] || parts[0] || "Desktop").trim(),
        });
      });
    } else {
      resolve({ appName: "Desktop", windowTitle: "Workspace" });
    }
  });
}

function startActiveWindowPoller() {
  if (appTickInterval) clearInterval(appTickInterval);

  appTickInterval = setInterval(async () => {
    if (!mainWindow || mainWindow.isDestroyed() || !currentUser) return;
    try {
      const idleSec = powerMonitor.getSystemIdleTime();
      const isIdle = idleSec >= 180; // 3 minutes OS-wide idle
      const { appName, windowTitle } = await getActiveWindowInfo();

      mainWindow.webContents.send("app-tick", {
        appName,
        windowTitle,
        isIdle,
        elapsedSeconds: 5,
      });
    } catch {
      // ignore transient errors
    }
  }, 5000);
}

app.whenReady().then(async () => {
  // Register nexton:// protocol so web browsers can wake/launch the Desktop App
  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient("nexton", process.execPath, [path.resolve(process.argv[1])]);
    }
  } else {
    app.setAsDefaultProtocolClient("nexton");
  }

  // Clear stale HTTP/asset cache & service workers on startup (preserves login cookies & localStorage!)
  const nextonSession = session.fromPartition("persist:nexton");
  try {
    await nextonSession.clearCache();
    await nextonSession.clearStorageData({ storages: ["cachestorage", "serviceworkers"] });
  } catch {}

  // Auto-grant media/display-capture/notifications silently for Nexton origin (eliminates Block/Allow popup)
  nextonSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    const origin = requestingOrigin || (webContents ? webContents.getURL() : "");
    if (origin.startsWith(NEXTON_ORIGIN)) {
      if (permission === "media" || permission === "display-capture" || permission === "notifications") {
        return true;
      }
    }
    return false;
  });

  nextonSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents ? webContents.getURL() : "";
    if (url.startsWith(NEXTON_ORIGIN)) {
      if (permission === "media" || permission === "display-capture" || permission === "notifications") {
        return callback(true);
      }
    }
    return callback(false);
  });

  // Auto-launch silently in system tray on Windows/Mac startup when packaged
  if (app.isPackaged) {
    app.setLoginItemSettings({
      openAtLogin: true,
      args: ["--hidden"],
    });
  }

  createWindow();
  createTray();
  startActiveWindowPoller();

  // Manual retry from offline.html
  ipcMain.on("retry-load", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(NEXTON_URL);
    }
  });

  // Silent full-screen sources for WebRTC streaming (no permission popup)
  ipcMain.handle("get-screen-sources", async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: 0, height: 0 },
      });
      return (sources || []).map((s, idx) => ({
        id: s.id,
        name: s.name || `Screen ${idx + 1}`,
      }));
    } catch {
      return [];
    }
  });

  ipcMain.handle("get-screen-source", async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: 0, height: 0 },
      });
      return sources && sources.length > 0 ? sources[0].id : null;
    } catch {
      return null;
    }
  });

  ipcMain.on("show-notification", (_event, { title, body }) => {
    if (Notification.isSupported()) {
      const notif = new Notification({
        title: title || "Nexton",
        body: body || "",
        icon: path.join(__dirname, "icon.png"),
      });
      notif.on("click", () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      });
      notif.show();
    }
  });

  ipcMain.on("set-user", (_event, user) => {
    currentUser = user;
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else if (mainWindow) {
      mainWindow.show();
    }
  });
});

app.on("before-quit", () => {
  isQuitting = true;
  stopOfflineRetry();
  if (appTickInterval) clearInterval(appTickInterval);
});
