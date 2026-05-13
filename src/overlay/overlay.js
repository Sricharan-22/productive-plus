const HOUR_MS = 60 * 60 * 1000;

const elements = {
  shell: document.querySelector(".shell"),
  toggleButton: document.getElementById("toggleButton"),
  toggleGlyph: document.getElementById("toggleGlyph"),
  heroTitle: document.getElementById("heroTitle"),
  heroCopy: document.getElementById("heroCopy"),
  startCard: document.getElementById("startCard"),
  timerCard: document.getElementById("timerCard"),
  timerTitle: document.getElementById("timerTitle"),
  timerStateLabel: document.getElementById("timerStateLabel"),
  timerDisplay: document.getElementById("timerDisplay"),
  meterFill: document.getElementById("meterFill"),
  statusMessage: document.getElementById("statusMessage"),
  pauseButton: document.getElementById("pauseButton"),
  resumeButton: document.getElementById("resumeButton"),
  dashboardButton: document.getElementById("dashboardButton"),
  endDayButton: document.getElementById("endDayButton"),
  pauseDrawer: document.getElementById("pauseDrawer"),
  pauseCloseButton: document.getElementById("pauseCloseButton"),
  pauseReason: document.getElementById("pauseReason"),
  pauseConfirmButton: document.getElementById("pauseConfirmButton"),
  updateDrawer: document.getElementById("updateDrawer"),
  hourlyEditor: document.getElementById("hourlyEditor"),
  submitUpdateButton: document.getElementById("submitUpdateButton"),
  summaryTitle: document.getElementById("summaryTitle"),
  summaryHours: document.getElementById("summaryHours"),
  summaryCompleted: document.getElementById("summaryCompleted"),
  summaryPauses: document.getElementById("summaryPauses"),
  timelinePreview: document.getElementById("timelinePreview"),
  pulseRing: document.getElementById("pulseRing"),
  endDayDrawer: document.getElementById("endDayDrawer"),
  endDayCloseButton: document.getElementById("endDayCloseButton"),
  endDayHeading: document.getElementById("endDayHeading"),
  endDayMetrics: document.getElementById("endDayMetrics"),
  endDayTimeline: document.getElementById("endDayTimeline"),
  startButton: document.getElementById("startButton")
};

const localUiState = {
  pauseOpen: false,
  daySummary: null
};

let currentState = null;

function pad(value) {
  return String(value).padStart(2, "0");
}

function formatClock(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

function formatShortDuration(ms) {
  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }

  return `${minutes}m`;
}

function formatTime(value) {
  if (!value) {
    return "";
  }

  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}

function renderTimelinePreview(summary) {
  const timeline = summary.timeline.slice(0, 4);
  if (!timeline.length) {
    elements.timelinePreview.innerHTML = '<div class="timeline-item"><p>Your hour-by-hour notes will appear here once you start logging updates.</p></div>';
    return;
  }

  elements.timelinePreview.innerHTML = timeline
    .map((item) => {
      const note = item.updateText || (item.status === "ended-early" ? "Day ended mid-cycle." : "Waiting for update.");
      return `
        <div class="timeline-item">
          <strong>${item.label}</strong>
          <p>${formatTime(item.startedAt)} to ${item.completedAt ? formatTime(item.completedAt) : formatTime(item.dueAt)}</p>
          <p>${note}</p>
        </div>
      `;
    })
    .join("");
}

function renderEndDay(summary) {
  if (!summary) {
    elements.endDayDrawer.classList.add("hidden");
    return;
  }

  elements.endDayHeading.textContent = `Whole summary for ${summary.date}`;
  elements.endDayMetrics.innerHTML = `
    <div class="metric-pill">
      <span class="summary-kicker">Total Work</span>
      <strong>${formatShortDuration(summary.totalWorkMs)}</strong>
    </div>
    <div class="metric-pill">
      <span class="summary-kicker">Pause Time</span>
      <strong>${formatShortDuration(summary.totalPauseMs)}</strong>
    </div>
    <div class="metric-pill">
      <span class="summary-kicker">Completed Hours</span>
      <strong>${summary.completedCycles}</strong>
    </div>
    <div class="metric-pill">
      <span class="summary-kicker">Hour-wise Entries</span>
      <strong>${summary.timeline.length}</strong>
    </div>
  `;

  elements.endDayTimeline.innerHTML = summary.timeline.length
    ? summary.timeline
        .map((item) => {
          const note = item.updateHtml || `<p>${item.status === "ended-early" ? "Ended before the hour closed." : "No note saved."}</p>`;
          return `
            <div class="timeline-block">
              <strong>${item.label}</strong>
              <p>${formatTime(item.startedAt)} to ${item.completedAt ? formatTime(item.completedAt) : formatTime(item.dueAt)}</p>
              <p>Status: ${item.status}</p>
              <div>${note}</div>
            </div>
          `;
        })
        .join("")
    : '<div class="timeline-block"><p>No work logs for this day.</p></div>';

  elements.endDayDrawer.classList.remove("hidden");
}

function render(state) {
  currentState = state;
  elements.shell.dataset.expanded = String(Boolean(state.expanded));
  elements.shell.dataset.edge = state.overlayEdge || "right";
  elements.toggleGlyph.textContent = state.overlayEdge === "left"
    ? state.expanded ? "<" : ">"
    : state.expanded ? ">" : "<";

  elements.heroTitle.textContent = state.dayActive
    ? `Hey ${state.userName}, keep this hour moving.`
    : `Hey ${state.userName}, let's start to work.`;
  elements.heroCopy.textContent = state.dayActive
    ? "Pause only when you need to, then come back and keep stacking proof."
    : "When you press start, a focused one-hour cycle begins and your edge tracker stays with you.";

  elements.startCard.classList.toggle("hidden", state.dayActive);
  elements.timerCard.classList.toggle("hidden", !state.dayActive);

  elements.timerTitle.textContent = state.isPaused ? "Focus hour paused" : "Focus hour in progress";
  elements.timerStateLabel.textContent = state.isPaused ? "Paused with time preserved" : "Time left";
  elements.timerDisplay.textContent = formatClock(state.remainingMs);
  elements.statusMessage.textContent = state.message || "Ready when you are.";
  elements.pulseRing.classList.toggle("paused", state.isPaused);

  const progress = Math.max(0, Math.min(100, ((HOUR_MS - state.remainingMs) / HOUR_MS) * 100));
  elements.meterFill.style.width = `${progress}%`;

  elements.pauseButton.classList.toggle("hidden", !state.dayActive || state.isPaused || state.promptVisible);
  elements.resumeButton.classList.toggle("hidden", !state.dayActive || !state.isPaused);

  elements.updateDrawer.classList.toggle("hidden", !state.promptVisible);
  elements.pauseDrawer.classList.toggle("hidden", !localUiState.pauseOpen);

  elements.summaryTitle.textContent = state.todaySummary.timeline.length
    ? `${state.todaySummary.timeline.length} hour slots tracked today`
    : "No hours logged yet";
  elements.summaryHours.textContent = formatShortDuration(state.todaySummary.totalWorkMs);
  elements.summaryCompleted.textContent = String(state.todaySummary.completedCycles);
  elements.summaryPauses.textContent = formatShortDuration(state.todaySummary.totalPauseMs);

  renderTimelinePreview(state.todaySummary);
  renderEndDay(localUiState.daySummary);
}

async function boot() {
  currentState = await window.focusBuddy.getState();
  render(currentState);

  window.focusBuddy.onStateChange((state) => {
    if (!state.promptVisible) {
      elements.hourlyEditor.innerHTML = "";
    }
    render(state);
  });
}

elements.startButton.addEventListener("click", async () => {
  const state = await window.focusBuddy.startDay();
  render(state);
});

elements.toggleButton.addEventListener("click", async () => {
  const state = await window.focusBuddy.toggleOverlay(!currentState.expanded);
  render(state);
});

elements.pauseButton.addEventListener("click", () => {
  (async () => {
    try {
      const state = await window.focusBuddy.pause("__PENDING_REASON__");
      localUiState.pauseOpen = true;
      elements.pauseReason.value = "";
      render(state);
      elements.pauseReason.focus();
    } catch (error) {
      alert(error.message);
    }
  })();
});

elements.pauseCloseButton.addEventListener("click", () => {
  localUiState.pauseOpen = false;
  elements.pauseReason.value = "";
  render(currentState);
});

elements.pauseConfirmButton.addEventListener("click", async () => {
  const reason = elements.pauseReason.value.trim();
  if (!reason) {
    elements.pauseReason.focus();
    return;
  }

  try {
    const state = await window.focusBuddy.updatePauseReason(reason);
    localUiState.pauseOpen = false;
    elements.pauseReason.value = "";
    render(state);
  } catch (error) {
    alert(error.message);
  }
});

elements.resumeButton.addEventListener("click", async () => {
  const state = await window.focusBuddy.resume();
  render(state);
});

elements.dashboardButton.addEventListener("click", async () => {
  await window.focusBuddy.openDashboard();
});

elements.endDayButton.addEventListener("click", async () => {
  localUiState.daySummary = await window.focusBuddy.endDay();
  const state = await window.focusBuddy.getState();
  render(state);
});

elements.endDayCloseButton.addEventListener("click", () => {
  localUiState.daySummary = null;
  render(currentState);
});

elements.submitUpdateButton.addEventListener("click", async () => {
  const html = elements.hourlyEditor.innerHTML.trim();
  const text = elements.hourlyEditor.innerText.trim();
  if (!text) {
    elements.hourlyEditor.focus();
    return;
  }

  try {
    const state = await window.focusBuddy.submitUpdate({ html, text });
    localUiState.daySummary = null;
    elements.hourlyEditor.innerHTML = "";
    render(state);
  } catch (error) {
    alert(error.message);
  }
});

document.querySelectorAll(".toolbar-btn").forEach((button) => {
  button.addEventListener("click", () => {
    document.execCommand(button.dataset.command, false);
    elements.hourlyEditor.focus();
  });
});

boot();
