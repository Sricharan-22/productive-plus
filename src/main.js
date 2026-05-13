const path = require("path");
const { app, BrowserWindow, ipcMain, screen, shell } = require("electron");
const { JsonStorage } = require("./storage");
const { SessionManager } = require("./session-manager");
const { startDashboardServer } = require("./dashboard-server");

const COLLAPSED_BOUNDS = {
  width: 40,
  height: 72
};

const EXPANDED_BOUNDS = {
  width: 392,
  height: 760
};

const EDGE_TOP_MARGIN = 18;

let overlayWindow = null;
let sessionManager = null;
let dashboardServer = null;
let appStorage = null;
let movePersistHandle = null;
let overlayDockState = null;
let isSyncingBounds = false;

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function getWorkAreaForPoint(point) {
  if (!point) {
    return screen.getPrimaryDisplay().workArea;
  }

  return screen.getDisplayNearestPoint(point).workArea;
}

function getDefaultDock() {
  const area = screen.getPrimaryDisplay().workArea;
  return {
    side: "right",
    y: area.y + EDGE_TOP_MARGIN
  };
}

function normalizeDock(dock, expanded, boundsHint = null) {
  const candidate = dock && typeof dock === "object"
    ? dock
    : getDefaultDock();
  const area = boundsHint
    ? screen.getDisplayMatching(boundsHint).workArea
    : screen.getPrimaryDisplay().workArea;
  const target = expanded ? EXPANDED_BOUNDS : COLLAPSED_BOUNDS;
  const minY = area.y;
  const maxY = area.y + Math.max(0, area.height - target.height);

  return {
    side: candidate.side === "left" ? "left" : "right",
    y: clamp(Number.isFinite(candidate.y) ? candidate.y : getDefaultDock().y, minY, Math.max(minY, maxY))
  };
}

function deriveDockFromLegacyAnchor(anchor) {
  if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) {
    return getDefaultDock();
  }

  const area = getWorkAreaForPoint(anchor);
  return normalizeDock({
    side: anchor.x <= area.x + area.width / 2 ? "left" : "right",
    y: anchor.y
  }, false);
}

function resolveBounds(expanded, dock, boundsHint = null) {
  const target = expanded ? EXPANDED_BOUNDS : COLLAPSED_BOUNDS;
  const normalizedDock = normalizeDock(dock, expanded, boundsHint);
  const area = boundsHint
    ? screen.getDisplayMatching(boundsHint).workArea
    : screen.getPrimaryDisplay().workArea;

  return {
    width: target.width,
    height: target.height,
    x: normalizedDock.side === "left" ? area.x : area.x + area.width - target.width,
    y: normalizedDock.y
  };
}

function getStoredDock() {
  const settings = appStorage?.getData().settings || {};
  if (settings.overlayDock) {
    return normalizeDock(settings.overlayDock, false);
  }

  if (settings.overlayAnchor) {
    return deriveDockFromLegacyAnchor(settings.overlayAnchor);
  }

  return getDefaultDock();
}

function getCurrentDock() {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    return overlayDockState || getStoredDock();
  }

  const expanded = sessionManager ? sessionManager.getPublicState().expanded : false;
  const bounds = overlayWindow.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const centerX = bounds.x + Math.round(bounds.width / 2);

  return normalizeDock({
    side: centerX <= area.x + area.width / 2 ? "left" : "right",
    y: bounds.y
  }, expanded, bounds);
}

function persistDock(dock, expanded = sessionManager ? sessionManager.getPublicState().expanded : false, boundsHint = null) {
  if (!appStorage) {
    return;
  }

  const normalizedDock = normalizeDock(dock, expanded, boundsHint);
  overlayDockState = normalizedDock;
  appStorage.mutate((draft) => {
    draft.settings.overlayDock = normalizedDock;
    draft.settings.overlayAnchor = null;
    return draft;
  });
}

function scheduleDockPersist(dock, expanded, boundsHint = null) {
  if (movePersistHandle) {
    clearTimeout(movePersistHandle);
  }

  movePersistHandle = setTimeout(() => {
    persistDock(dock, expanded, boundsHint);
  }, 120);
}

function boundsMatch(left, right) {
  return left.x === right.x && left.y === right.y && left.width === right.width && left.height === right.height;
}

function syncOverlayDock() {
  if (isSyncingBounds || !overlayWindow || overlayWindow.isDestroyed()) {
    return;
  }

  const expanded = sessionManager ? sessionManager.getPublicState().expanded : false;
  const currentBounds = overlayWindow.getBounds();
  const dock = getCurrentDock();
  const desiredBounds = resolveBounds(expanded, dock, currentBounds);

  if (!boundsMatch(currentBounds, desiredBounds)) {
    isSyncingBounds = true;
    overlayWindow.setBounds(desiredBounds, false);
    isSyncingBounds = false;
  }

  scheduleDockPersist(dock, expanded, currentBounds);

  if (overlayWindow.webContents && !overlayWindow.webContents.isDestroyed()) {
    overlayWindow.webContents.send("session:state", getOverlayState());
  }
}

function applyOverlayBounds(expanded) {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    return;
  }

  const dock = getCurrentDock();
  overlayWindow.setBounds(resolveBounds(expanded, dock), true);
  persistDock(dock, expanded);
}

async function createOverlayWindow() {
  const initialState = sessionManager.getPublicState();
  const dock = getStoredDock();
  overlayDockState = dock;

  overlayWindow = new BrowserWindow({
    ...resolveBounds(initialState.expanded, dock),
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    show: false,
    resizable: false,
    movable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  overlayWindow.setAlwaysOnTop(true, "screen-saver", 1);
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setFullScreenable(false);
  overlayWindow.on("move", syncOverlayDock);

  overlayWindow.once("ready-to-show", () => {
    overlayWindow.showInactive();
  });
  await overlayWindow.loadFile(path.join(__dirname, "overlay", "overlay.html"));
}

function getOverlayState() {
  return {
    ...sessionManager.getPublicState(),
    overlayEdge: (overlayDockState || getCurrentDock()).side
  };
}

function registerIpc() {
  ipcMain.handle("session:get-state", () => getOverlayState());
  ipcMain.handle("session:start-day", () => {
    sessionManager.startDay();
    return getOverlayState();
  });
  ipcMain.handle("session:toggle-overlay", (_event, expanded) => {
    const state = sessionManager.setExpanded(expanded);
    applyOverlayBounds(state.expanded);
    return getOverlayState();
  });
  ipcMain.handle("session:pause", (_event, reason) => {
    sessionManager.pause(reason);
    return getOverlayState();
  });
  ipcMain.handle("session:update-pause-reason", (_event, reason) => {
    sessionManager.updatePauseReason(reason);
    return getOverlayState();
  });
  ipcMain.handle("session:resume", () => {
    sessionManager.resume();
    return getOverlayState();
  });
  ipcMain.handle("session:submit-update", (_event, payload) => {
    sessionManager.submitHourlyUpdate(payload);
    return getOverlayState();
  });
  ipcMain.handle("session:end-day", () => sessionManager.endDay());
  ipcMain.handle("session:open-dashboard", async () => {
    if (dashboardServer) {
      await shell.openExternal(dashboardServer.publicUrl);
    }
    return dashboardServer ? dashboardServer.publicUrl : null;
  });
}

async function bootstrap() {
  const dataDir = path.join(app.getPath("userData"), "productive-plus");
  appStorage = new JsonStorage(dataDir);
  sessionManager = new SessionManager(appStorage);

  dashboardServer = await startDashboardServer({
    storage: appStorage,
    sessionManager
  });

  sessionManager.start();
  registerIpc();
  await createOverlayWindow();

  let lastExpanded = sessionManager.getPublicState().expanded;
  let lastPromptVisible = sessionManager.getPublicState().promptVisible;

  sessionManager.on("state-changed", () => {
    const state = getOverlayState();
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send("session:state", state);
    }

    if (state.expanded !== lastExpanded) {
      applyOverlayBounds(state.expanded);
      lastExpanded = state.expanded;
    }

    if (state.promptVisible && !lastPromptVisible && overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.show();
      overlayWindow.focus();
    }

    lastPromptVisible = state.promptVisible;
  });

  app.setLoginItemSettings({
    openAtLogin: true,
    openAsHidden: true
  });
}

app.whenReady().then(bootstrap);

app.on("activate", async () => {
  if (!BrowserWindow.getAllWindows().length) {
    await createOverlayWindow();
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", async () => {
  if (sessionManager) {
    sessionManager.stop();
  }

  if (dashboardServer) {
    try {
      await dashboardServer.stop();
    } catch (error) {
      // Best effort shutdown.
    }
  }
});
