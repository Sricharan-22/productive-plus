const crypto = require("crypto");
const { EventEmitter } = require("events");
const { HOUR_MS, BREAK_SUGGESTION_MS } = require("./storage");
const MIN_COUNTABLE_CYCLE_MS = 30 * 1000;

function pad(value) {
  return String(value).padStart(2, "0");
}

function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function createId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function stripHtml(html = "") {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function isPendingPauseReason(reason) {
  return reason === "__PENDING_REASON__";
}

class SessionManager extends EventEmitter {
  constructor(storage) {
    super();
    this.storage = storage;
    this.tickHandle = null;
  }

  start() {
    if (this.tickHandle) {
      return;
    }

    this.tickHandle = setInterval(() => {
      this.handleTick();
      this.emitState();
    }, 1000);
  }

  stop() {
    if (this.tickHandle) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
  }

  emitState() {
    this.emit("state-changed", this.getPublicState());
  }

  ensureDay(draft, dateKey, now) {
    if (!draft.days[dateKey]) {
      draft.days[dateKey] = {
        date: dateKey,
        startedAt: now.toISOString(),
        endedAt: null,
        status: "active",
        cycles: []
      };
    }

    return draft.days[dateKey];
  }

  findCurrentCycle(draft) {
    if (!draft.session.currentDate || !draft.session.currentCycleId) {
      return null;
    }

    const day = draft.days[draft.session.currentDate];
    if (!day) {
      return null;
    }

    return day.cycles.find((cycle) => cycle.id === draft.session.currentCycleId) || null;
  }

  createCycle(now) {
    return {
      id: createId("cycle"),
      startedAt: now.toISOString(),
      dueAt: new Date(now.getTime() + HOUR_MS).toISOString(),
      completedAt: null,
      effectiveMs: 0,
      status: "in-progress",
      updateHtml: "",
      updateText: "",
      pauses: []
    };
  }

  startDay() {
    const now = new Date();
    const today = localDateKey(now);

    this.storage.mutate((draft) => {
      const day = this.ensureDay(draft, today, now);

      if (draft.session.dayActive && draft.session.currentCycleId) {
        draft.session.expanded = true;
        return draft;
      }

      const cycle = this.createCycle(now);
      day.startedAt = day.startedAt || now.toISOString();
      day.endedAt = null;
      day.status = "active";
      day.cycles.push(cycle);

      draft.session.dayActive = true;
      draft.session.currentDate = today;
      draft.session.currentCycleId = cycle.id;
      draft.session.currentCycleDueAt = cycle.dueAt;
      draft.session.isPaused = false;
      draft.session.pausedAt = null;
      draft.session.pauseReason = "";
      draft.session.remainingMs = HOUR_MS;
      draft.session.promptVisible = false;
      draft.session.expanded = true;
      draft.session.message = `Let's go, ${draft.settings.userName}. Your first focus hour is live.`;

      return draft;
    });

    this.emitState();
    return this.getPublicState();
  }

  setExpanded(expanded) {
    this.storage.mutate((draft) => {
      draft.session.expanded = Boolean(expanded);
      return draft;
    });

    this.emitState();
    return this.getPublicState();
  }

  pause(reason) {
    const cleanReason = String(reason || "").trim();
    if (!cleanReason) {
      throw new Error("Please add a reason before pausing.");
    }

    const now = new Date();

    this.storage.mutate((draft) => {
      if (!draft.session.dayActive || draft.session.isPaused) {
        return draft;
      }

      const cycle = this.findCurrentCycle(draft);
      if (!cycle) {
        return draft;
      }

      const remainingMs = draft.session.currentCycleDueAt
        ? Math.max(0, new Date(draft.session.currentCycleDueAt).getTime() - now.getTime())
        : draft.session.remainingMs;

      draft.session.isPaused = true;
      draft.session.pausedAt = now.toISOString();
      draft.session.pauseReason = cleanReason;
      draft.session.remainingMs = remainingMs;
      draft.session.message = isPendingPauseReason(cleanReason)
        ? "Paused. Add a quick reason when you can."
        : `Paused: ${cleanReason}`;

      cycle.pauses.push({
        id: createId("pause"),
        reason: cleanReason,
        startedAt: now.toISOString(),
        endedAt: null,
        durationMs: 0
      });

      return draft;
    });

    this.emitState();
    return this.getPublicState();
  }

  updatePauseReason(reason) {
    const cleanReason = String(reason || "").trim();
    if (!cleanReason) {
      throw new Error("Please add a reason for this pause.");
    }

    this.storage.mutate((draft) => {
      const cycle = this.findCurrentCycle(draft);
      if (!cycle) {
        return draft;
      }

      const latestPause = [...cycle.pauses].reverse().find((pause) => !pause.endedAt) || [...cycle.pauses].reverse()[0];
      if (!latestPause) {
        return draft;
      }

      latestPause.reason = cleanReason;
      draft.session.pauseReason = cleanReason;
      draft.session.message = `Paused: ${cleanReason}`;

      return draft;
    });

    this.emitState();
    return this.getPublicState();
  }

  resume() {
    const now = new Date();

    this.storage.mutate((draft) => {
      if (!draft.session.dayActive || !draft.session.isPaused) {
        return draft;
      }

      const cycle = this.findCurrentCycle(draft);
      if (!cycle) {
        return draft;
      }

      const openPause = [...cycle.pauses].reverse().find((pause) => !pause.endedAt);
      if (openPause) {
        openPause.endedAt = now.toISOString();
        openPause.durationMs = Math.max(0, now.getTime() - new Date(openPause.startedAt).getTime());
      }

      draft.session.isPaused = false;
      draft.session.currentCycleDueAt = new Date(now.getTime() + draft.session.remainingMs).toISOString();
      draft.session.pausedAt = null;
      draft.session.pauseReason = "";
      draft.session.message = `Back in motion, ${draft.settings.userName}.`;

      return draft;
    });

    this.emitState();
    return this.getPublicState();
  }

  submitHourlyUpdate(payload = {}) {
    const updateHtml = String(payload.html || "").trim();
    const updateText = String(payload.text || stripHtml(updateHtml)).trim();

    if (!updateText) {
      throw new Error("Please write a short update for the last hour.");
    }

    const now = new Date();
    const nextDate = localDateKey(now);

    this.storage.mutate((draft) => {
      const currentCycle = this.findCurrentCycle(draft);
      if (!currentCycle) {
        return draft;
      }

      currentCycle.completedAt = now.toISOString();
      currentCycle.effectiveMs = HOUR_MS;
      currentCycle.status = "completed";
      currentCycle.updateHtml = updateHtml;
      currentCycle.updateText = updateText;

      const openPause = [...currentCycle.pauses].reverse().find((pause) => !pause.endedAt);
      if (openPause) {
        openPause.endedAt = now.toISOString();
        openPause.durationMs = Math.max(0, now.getTime() - new Date(openPause.startedAt).getTime());
      }

      const previousDay = draft.days[draft.session.currentDate];
      if (previousDay && draft.session.currentDate !== nextDate && !previousDay.endedAt) {
        previousDay.endedAt = now.toISOString();
        previousDay.status = "closed";
      }

      const day = this.ensureDay(draft, nextDate, now);
      day.endedAt = null;
      day.status = "active";

      const nextCycle = this.createCycle(now);
      day.cycles.push(nextCycle);

      draft.session.dayActive = true;
      draft.session.currentDate = nextDate;
      draft.session.currentCycleId = nextCycle.id;
      draft.session.currentCycleDueAt = nextCycle.dueAt;
      draft.session.isPaused = false;
      draft.session.pausedAt = null;
      draft.session.pauseReason = "";
      draft.session.remainingMs = HOUR_MS;
      draft.session.promptVisible = false;
      draft.session.expanded = true;
      draft.session.message = "Yeah buddy, thanks. Come on, let's speed up the next hour.";

      return draft;
    });

    this.emitState();
    return this.getPublicState();
  }

  endDay() {
    const now = new Date();
    let summary = null;

    this.storage.mutate((draft) => {
      if (!draft.session.currentDate) {
        draft.session.currentDate = localDateKey(now);
      }

      const day = this.ensureDay(draft, draft.session.currentDate, now);
      const cycle = this.findCurrentCycle(draft);

      if (cycle && cycle.status !== "completed") {
        const remainingMs = draft.session.isPaused
          ? draft.session.remainingMs
          : draft.session.currentCycleDueAt
            ? Math.max(0, new Date(draft.session.currentCycleDueAt).getTime() - now.getTime())
            : HOUR_MS;

        const workedMs = Math.max(0, HOUR_MS - remainingMs);

        const openPause = [...cycle.pauses].reverse().find((pause) => !pause.endedAt);
        if (openPause) {
          openPause.endedAt = now.toISOString();
          openPause.durationMs = Math.max(0, now.getTime() - new Date(openPause.startedAt).getTime());
        }

        cycle.completedAt = now.toISOString();
        cycle.effectiveMs = workedMs >= MIN_COUNTABLE_CYCLE_MS ? workedMs : 0;
        cycle.status = workedMs >= MIN_COUNTABLE_CYCLE_MS ? "ended-early" : "discarded";
      }

      day.endedAt = now.toISOString();
      day.status = "closed";

      draft.session.dayActive = false;
      draft.session.currentCycleId = null;
      draft.session.currentCycleDueAt = null;
      draft.session.isPaused = false;
      draft.session.pausedAt = null;
      draft.session.pauseReason = "";
      draft.session.remainingMs = HOUR_MS;
      draft.session.promptVisible = false;
      draft.session.expanded = true;
      draft.session.message = `Nice work today, ${draft.settings.userName}.`;

      summary = this.buildDaySummary(day, draft.session);
      return draft;
    });

    this.emitState();
    return summary;
  }

  handleTick() {
    const data = this.storage.getData();
    const session = data.session;

    if (!session.dayActive || session.isPaused || session.promptVisible || !session.currentCycleDueAt) {
      return;
    }

    const remainingMs = Math.max(0, new Date(session.currentCycleDueAt).getTime() - Date.now());
    if (remainingMs > 0) {
      return;
    }

    this.storage.mutate((draft) => {
      if (!draft.session.promptVisible) {
        draft.session.promptVisible = true;
        draft.session.expanded = true;
        draft.session.remainingMs = 0;
        draft.session.message = `Hey ${draft.settings.userName}, take a ${Math.round(BREAK_SUGGESTION_MS / 60000)} min breather and update your last hour.`;

        const cycle = this.findCurrentCycle(draft);
        if (cycle && cycle.status === "in-progress") {
          cycle.status = "awaiting-update";
        }
      }

      return draft;
    });
  }

  buildPauseSummary(pauses = [], session) {
    return pauses.map((pause) => {
      let durationMs = pause.durationMs || 0;

      if (!pause.endedAt && session && session.isPaused && session.pausedAt === pause.startedAt) {
        durationMs = Math.max(0, Date.now() - new Date(pause.startedAt).getTime());
      }

      return {
        ...pause,
        durationMs
      };
    });
  }

  buildDaySummary(day, sessionOverride = null) {
    const session = sessionOverride || this.storage.getData().session;
    if (!day) {
      return {
        date: localDateKey(),
        totalWorkMs: 0,
        totalPauseMs: 0,
        completedCycles: 0,
        timeline: []
      };
    }

    const timeline = day.cycles
      .map((cycle, index) => {
        const pauses = this.buildPauseSummary(cycle.pauses, session);
        const pauseMs = pauses.reduce((sum, pause) => sum + pause.durationMs, 0);

        let effectiveMs = cycle.effectiveMs || 0;

        if (
          session.dayActive &&
          session.currentDate === day.date &&
          session.currentCycleId === cycle.id &&
          cycle.status !== "completed"
        ) {
          const remainingMs = session.isPaused
            ? session.remainingMs
            : session.currentCycleDueAt
              ? Math.max(0, new Date(session.currentCycleDueAt).getTime() - Date.now())
              : HOUR_MS;
          effectiveMs = Math.max(0, HOUR_MS - remainingMs);
        }

        return {
          id: cycle.id,
          label: `Hour ${index + 1}`,
          startedAt: cycle.startedAt,
          dueAt: cycle.dueAt,
          completedAt: cycle.completedAt,
          status: cycle.status,
          effectiveMs,
          pauseMs,
          updateHtml: cycle.updateHtml,
          updateText: cycle.updateText,
          pauses
        };
      })
      .filter((cycle) => cycle.status !== "discarded" || cycle.effectiveMs > 0);

    const totalWorkMs = timeline.reduce((sum, cycle) => sum + cycle.effectiveMs, 0);
    const totalPauseMs = timeline.reduce((sum, cycle) => sum + cycle.pauseMs, 0);

    return {
      date: day.date,
      startedAt: day.startedAt,
      endedAt: day.endedAt,
      totalWorkMs,
      totalPauseMs,
      completedCycles: timeline.filter((cycle) => cycle.status === "completed").length,
      timeline
    };
  }

  getDaySummary(dateKey = localDateKey()) {
    const data = this.storage.getData();
    const day = data.days[dateKey];
    return this.buildDaySummary(day, data.session);
  }

  getRecentSummaries(limit = 7) {
    const data = this.storage.getData();
    return Object.values(data.days)
      .sort((left, right) => right.date.localeCompare(left.date))
      .slice(0, limit)
      .map((day) => this.buildDaySummary(day, data.session));
  }

  getPublicState() {
    const data = this.storage.getData();
    const session = data.session;
    const currentDay = session.currentDate ? data.days[session.currentDate] : null;
    const currentCycle = currentDay && session.currentCycleId
      ? currentDay.cycles.find((cycle) => cycle.id === session.currentCycleId) || null
      : null;

    let remainingMs = session.remainingMs;
    if (session.dayActive && !session.isPaused && session.currentCycleDueAt) {
      remainingMs = Math.max(0, new Date(session.currentCycleDueAt).getTime() - Date.now());
    }

    const todaySummary = this.getDaySummary(session.currentDate || localDateKey());

    return {
      userName: data.settings.userName,
      dayActive: session.dayActive,
      currentDate: session.currentDate || localDateKey(),
      currentCycleId: session.currentCycleId,
      isPaused: session.isPaused,
      pausedAt: session.pausedAt,
      pauseReason: session.pauseReason,
      promptVisible: session.promptVisible,
      expanded: session.expanded,
      remainingMs,
      message: session.message,
      breakSuggestionMs: BREAK_SUGGESTION_MS,
      dashboardUrl: `http://${data.settings.dashboardHost}:${data.settings.dashboardPort}`,
      todaySummary,
      currentCycle: currentCycle
        ? {
            id: currentCycle.id,
            status: currentCycle.status,
            startedAt: currentCycle.startedAt,
            dueAt: currentCycle.dueAt,
            updateText: currentCycle.updateText
          }
        : null
    };
  }
}

module.exports = {
  SessionManager,
  localDateKey
};
