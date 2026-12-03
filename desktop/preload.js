const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("nextonDesktop", {
  isElectron: true,
  getScreenSourceId: () => ipcRenderer.invoke("get-screen-source"),
  getScreenSources: () => ipcRenderer.invoke("get-screen-sources"),
  retryConnection: () => ipcRenderer.send("retry-load"),
  notify: (title, body) => ipcRenderer.send("show-notification", { title, body }),
  setUser: (user) => ipcRenderer.send("set-user", user),
  onAppTick: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("app-tick", handler);
    return () => ipcRenderer.removeListener("app-tick", handler);
  },
});
