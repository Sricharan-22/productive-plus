const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("focusBuddy", {
  getState: () => ipcRenderer.invoke("session:get-state"),
  startDay: () => ipcRenderer.invoke("session:start-day"),
  toggleOverlay: (expanded) => ipcRenderer.invoke("session:toggle-overlay", expanded),
  pause: (reason) => ipcRenderer.invoke("session:pause", reason),
  updatePauseReason: (reason) => ipcRenderer.invoke("session:update-pause-reason", reason),
  resume: () => ipcRenderer.invoke("session:resume"),
  submitUpdate: (payload) => ipcRenderer.invoke("session:submit-update", payload),
  endDay: () => ipcRenderer.invoke("session:end-day"),
  openDashboard: () => ipcRenderer.invoke("session:open-dashboard"),
  onStateChange: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("session:state", handler);
    return () => ipcRenderer.removeListener("session:state", handler);
  }
});
