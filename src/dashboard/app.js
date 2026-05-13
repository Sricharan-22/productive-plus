const state = {
  token: localStorage.getItem("productive_plus_token"),
  selectedDate: new Date().toISOString().slice(0, 10),
  overview: null,
  selectedDay: null
};

const elements = {
  loginPanel: document.getElementById("loginPanel"),
  appPanel: document.getElementById("appPanel"),
  loginForm: document.getElementById("loginForm"),
  usernameInput: document.getElementById("usernameInput"),
  passwordInput: document.getElementById("passwordInput"),
  loginError: document.getElementById("loginError"),
  welcomeHeading: document.getElementById("welcomeHeading"),
  activeStatus: document.getElementById("activeStatus"),
  dateInput: document.getElementById("dateInput"),
  refreshButton: document.getElementById("refreshButton"),
  todayWork: document.getElementById("todayWork"),
  todayCompleted: document.getElementById("todayCompleted"),
  todayPause: document.getElementById("todayPause"),
  dayTitle: document.getElementById("dayTitle"),
  dayTimeline: document.getElementById("dayTimeline"),
  historyList: document.getElementById("historyList")
};

function formatShortDuration(ms) {
  const totalMinutes = Math.round((ms || 0) / 60000);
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
    minute: "2-digit",
    day: "numeric",
    month: "short"
  }).format(new Date(value));
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {})
    }
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || "Request failed");
  }

  return payload;
}

function renderLoginMode(showLogin) {
  elements.loginPanel.classList.toggle("hidden", !showLogin);
  elements.appPanel.classList.toggle("hidden", showLogin);
}

function renderHistory(days) {
  elements.historyList.innerHTML = days.length
    ? days
        .map((day) => {
          return `
            <div class="history-card">
              <strong>${day.date}</strong>
              <div class="meta">${day.completedCycles} completed hour(s)</div>
              <div class="meta">Work: ${formatShortDuration(day.totalWorkMs)} | Pause: ${formatShortDuration(day.totalPauseMs)}</div>
            </div>
          `;
        })
        .join("")
    : '<div class="history-card"><strong>No days captured yet</strong><div class="meta">Start the desktop overlay to create your first work log.</div></div>';
}

function renderDay(day) {
  elements.dayTitle.textContent = `Hour-wise log for ${day.date}`;
  elements.todayWork.textContent = formatShortDuration(day.totalWorkMs);
  elements.todayCompleted.textContent = String(day.completedCycles);
  elements.todayPause.textContent = formatShortDuration(day.totalPauseMs);

  elements.dayTimeline.innerHTML = day.timeline.length
    ? day.timeline
        .map((item) => {
          const note = item.updateHtml || `<p>${item.status === "ended-early" ? "Day ended before this cycle completed." : "Awaiting an update."}</p>`;
          return `
            <div class="timeline-card">
              <strong>${item.label}</strong>
              <div class="meta">${formatTime(item.startedAt)} to ${item.completedAt ? formatTime(item.completedAt) : formatTime(item.dueAt)}</div>
              <div class="meta">Status: ${item.status} | Work: ${formatShortDuration(item.effectiveMs)} | Pause: ${formatShortDuration(item.pauseMs)}</div>
              <div class="note">${note}</div>
            </div>
          `;
        })
        .join("")
    : '<div class="timeline-card"><strong>No entries for this date</strong><div class="meta">Pick another date or start logging in the overlay.</div></div>';
}

function renderApp() {
  const overview = state.overview;
  if (!overview) {
    return;
  }

  elements.welcomeHeading.textContent = `${overview.user.displayName}'s Work Pulse`;
  const active = overview.activeSession;
  elements.activeStatus.textContent = active.dayActive
    ? active.isPaused
      ? `Currently paused with ${formatShortDuration(active.remainingMs)} left in this hour.`
      : `Current focus timer is live with ${formatShortDuration(active.remainingMs)} left.`
    : "No active work cycle right now.";

  renderHistory(overview.recentDays || []);
  renderDay(state.selectedDay || overview.today);
}

async function loadOverview() {
  state.overview = await api("/api/overview");
  state.selectedDate = state.selectedDate || state.overview.today.date;
  elements.dateInput.value = state.selectedDate;
  state.selectedDay = await api(`/api/day/${state.selectedDate}`);
  renderApp();
}

elements.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  elements.loginError.textContent = "";

  try {
    const payload = await api("/api/login", {
      method: "POST",
      headers: {},
      body: JSON.stringify({
        username: elements.usernameInput.value,
        password: elements.passwordInput.value
      })
    });

    state.token = payload.token;
    localStorage.setItem("productive_plus_token", payload.token);
    renderLoginMode(false);
    await loadOverview();
  } catch (error) {
    elements.loginError.textContent = error.message;
  }
});

elements.refreshButton.addEventListener("click", async () => {
  await loadOverview();
});

elements.dateInput.addEventListener("change", async () => {
  state.selectedDate = elements.dateInput.value;
  state.selectedDay = await api(`/api/day/${state.selectedDate}`);
  renderApp();
});

async function boot() {
  elements.dateInput.value = state.selectedDate;

  if (!state.token) {
    renderLoginMode(true);
    return;
  }

  try {
    renderLoginMode(false);
    await loadOverview();
    setInterval(loadOverview, 30000);
  } catch (error) {
    localStorage.removeItem("productive_plus_token");
    state.token = null;
    renderLoginMode(true);
  }
}

boot();
