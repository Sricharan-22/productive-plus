const fs = require("fs");
const path = require("path");

const HOUR_MS = 60 * 60 * 1000;
const BREAK_SUGGESTION_MS = 2 * 60 * 1000;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function defaultData() {
  return {
    settings: {
      userName: "Sri",
      dashboardHost: "127.0.0.1",
      dashboardPort: 4587,
      hourDurationMs: HOUR_MS,
      suggestedBreakMs: BREAK_SUGGESTION_MS,
      startupEnabled: true,
      overlayAnchor: null,
      overlayDock: null
    },
    session: {
      dayActive: false,
      currentDate: null,
      currentCycleId: null,
      currentCycleDueAt: null,
      isPaused: false,
      pausedAt: null,
      pauseReason: "",
      remainingMs: HOUR_MS,
      promptVisible: false,
      expanded: false,
      message: "Ready when you are."
    },
    days: {}
  };
}

class JsonStorage {
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.filePath = path.join(baseDir, "focus-data.json");
    this.data = defaultData();
    this.ensureLoaded();
  }

  ensureLoaded() {
    fs.mkdirSync(this.baseDir, { recursive: true });

    if (!fs.existsSync(this.filePath)) {
      this.persist(this.data);
      return;
    }

    try {
      const raw = fs.readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw);
      this.data = {
        ...defaultData(),
        ...parsed,
        settings: {
          ...defaultData().settings,
          ...(parsed.settings || {})
        },
        session: {
          ...defaultData().session,
          ...(parsed.session || {})
        },
        days: parsed.days || {}
      };
      this.persist(this.data);
    } catch (error) {
      this.data = defaultData();
      this.persist(this.data);
    }
  }

  persist(nextData) {
    this.data = nextData;
    fs.writeFileSync(this.filePath, JSON.stringify(nextData, null, 2), "utf8");
  }

  getData() {
    return clone(this.data);
  }

  mutate(updater) {
    const draft = clone(this.data);
    const updated = updater(draft) || draft;
    this.persist(updated);
    return this.getData();
  }
}

module.exports = {
  JsonStorage,
  HOUR_MS,
  BREAK_SUGGESTION_MS
};
