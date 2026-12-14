/* Zentrale – Frontend (Vanilla JS, kein Build-Schritt) */

const app = document.getElementById("app");
const dialogRoot = document.getElementById("dialog-root");

/* ---------------- Helpers ---------------- */

const pad2 = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const parseISO = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addDaysISO = (s, n) => iso(addDays(parseISO(s), n));
const todayISO = () => iso(new Date());
const mondayISO = (s) => {
  const d = parseISO(s);
  return iso(addDays(d, -((d.getDay() + 6) % 7)));
};
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const WD_LONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const MONTHS = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
];

const YEAR_GOAL_YEAR = 2027;

// Ziele lassen sich nur bis zum Anfang des jeweiligen Monats ändern.
function monthLocked(month, year = YEAR_GOAL_YEAR) {
  return todayISO() >= `${year}-${pad2(month)}-01`;
}

function fmtDate(s, style = "short") {
  if (!s) return "";
  const d = parseISO(s);
  const wd = (d.getDay() + 6) % 7;
  if (style === "long") return `${WD_LONG[wd]}, ${d.getDate()}. ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  if (style === "day") return `${d.getDate()}.${pad2(d.getMonth() + 1)}.`;
  return `${WD[wd]}, ${d.getDate()}.${pad2(d.getMonth() + 1)}.`;
}

function fmtRange(startISO, endISO) {
  const a = parseISO(startISO);
  const b = parseISO(endISO);
  return `${a.getDate()}.${pad2(a.getMonth() + 1)}. – ${b.getDate()}.${pad2(b.getMonth() + 1)}.${b.getFullYear()}`;
}

function isoWeek(dateISO) {
  const d = parseISO(dateISO);
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  target.setDate(target.getDate() - ((target.getDay() + 6) % 7) + 3);
  const firstThursday = new Date(target.getFullYear(), 0, 4);
  firstThursday.setDate(firstThursday.getDate() - ((firstThursday.getDay() + 6) % 7) + 3);
  return 1 + Math.round((target - firstThursday) / (7 * 86400000));
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function fmtMinutes(min) {
  if (!min) return "0 min";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

function toMin(t) {
  const [h, m] = String(t || "00:00").split(":").map(Number);
  return h * 60 + m;
}

/* Erinnerungen: freie Vorlaufzeit in Minuten, 0 = keine. */

function reminderHtml(minutes) {
  const m = Number(minutes) || 0;
  let value = m;
  let unit = "minutes";
  if (m && m % 1440 === 0) {
    value = m / 1440;
    unit = "days";
  } else if (m && m % 60 === 0) {
    value = m / 60;
    unit = "hours";
  }
  return `<label class="full">Erinnerung
    <span class="reminder-row">
      <input type="number" name="reminder_value" min="0" max="86400" step="1" value="${m ? value : ""}" placeholder="0 = keine">
      <select name="reminder_unit" aria-label="Einheit">
        <option value="minutes" ${unit === "minutes" ? "selected" : ""}>Minuten</option>
        <option value="hours" ${unit === "hours" ? "selected" : ""}>Stunden</option>
        <option value="days" ${unit === "days" ? "selected" : ""}>Tage</option>
      </select>
    </span>
    <span class="muted small">Meldung kommt über die Android-App. <a href="/zentrale.apk">App laden</a></span>
  </label>`;
}

function readReminder(fd) {
  const value = Math.max(0, Math.round(Number(fd.get("reminder_value")) || 0));
  const factor = { minutes: 1, hours: 60, days: 1440 }[String(fd.get("reminder_unit"))] || 1;
  return Math.min(value * factor, 86400);
}

function reminderLabel(minutes) {
  const m = Number(minutes) || 0;
  if (!m) return "";
  if (m % 1440 === 0) return `${m / 1440} ${m / 1440 === 1 ? "Tag" : "Tage"} vorher`;
  if (m % 60 === 0) return `${m / 60} ${m / 60 === 1 ? "Stunde" : "Stunden"} vorher`;
  return `${m} ${m === 1 ? "Minute" : "Minuten"} vorher`;
}

const KINDS = {
  fokus: { label: "Fokus", color: "#7c9cff" },
  arbeit: { label: "Arbeit", color: "#4ec9a8" },
  privat: { label: "Privat", color: "#f0a35e" },
  pause: { label: "Pause", color: "#c9a04e" },
  sonstiges: { label: "Sonstiges", color: "#8b93a7" },
};

const SPORTS = {
  kraft: { label: "Kraft", color: "#7c9cff" },
  laufen: { label: "Laufen", color: "#f0a35e" },
  radfahren: { label: "Radfahren", color: "#4ec9a8" },
  schwimmen: { label: "Schwimmen", color: "#78beff" },
  wandern: { label: "Wandern", color: "#c9a04e" },
  yoga: { label: "Yoga & Mobility", color: "#e86a8a" },
  rudern: { label: "Rudern", color: "#9b8cff" },
  hiit: { label: "HIIT", color: "#ef6b7f" },
  sonstiges: { label: "Sonstiges", color: "#8b93a7" },
};

const sportMeta = (key) => SPORTS[key] || SPORTS.kraft;

const PHASES = {
  basis: { label: "Basis", color: "#7c9cff" },
  aufbau: { label: "Aufbau", color: "#4ec9a8" },
  peak: { label: "Peak", color: "#f0a35e" },
  rennen: { label: "Rennen", color: "#e86a8a" },
  taper: { label: "Taper", color: "#9b8cff" },
};

const phaseMeta = (key) => PHASES[key] || PHASES.basis;

const SEGMENT_DURATIONS = {
  time: "Zeit",
  distance: "Distanz",
  reps: "Wiederholungen",
  open: "Offen",
};

const SEGMENT_GOALS = {
  none: "Kein Ziel definiert",
  herzfrequenz: "Herzfrequenz",
  tempo: "Tempo",
  leistung: "Leistung",
  kadenz: "Kadenz",
  gewicht: "Gewicht",
};

const SEGMENT_CATEGORIES = {
  none: { label: "Ohne Kategorie", color: "#5f6b80" },
  aufwaermen: { label: "Aufwärmen", color: "#f0a35e" },
  sprint: { label: "Sprint", color: "#ef6b7f" },
  intervall: { label: "Intervall", color: "#b28cff" },
  pause: { label: "Pause", color: "#9aa7bd" },
  erholung: { label: "Erholung", color: "#4ec9a8" },
  steigerung: { label: "Steigerung", color: "#e8c35a" },
  cooldown: { label: "Cooldown", color: "#5aa9e8" },
  dauerlauf: { label: "Dauerlauf", color: "#7c9cff" },
  technik: { label: "Technik", color: "#e07ad0" },
  bergauf: { label: "Bergauf", color: "#b0895a" },
  test: { label: "Test", color: "#9fd356" },
};

const segmentCategory = (key) => SEGMENT_CATEGORIES[key] || SEGMENT_CATEGORIES.none;

const GOAL_HINTS = {
  herzfrequenz: "z. B. Zone 2 oder 130–145 bpm",
  tempo: "z. B. 5:30 /km oder 28 km/h",
  leistung: "z. B. 200 W",
  kadenz: "z. B. 85–90 rpm",
  gewicht: "z. B. 60 kg",
};

function fmtSegTime(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(s / 3600)}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`;
}

function fmtHm(min) {
  const m = Math.max(0, Math.round(min || 0));
  return `${Math.floor(m / 60)}:${pad2(m % 60)}`;
}

function fmtNum(n, digits = 1) {
  return Number(n || 0).toLocaleString("de-DE", { maximumFractionDigits: digits });
}

function workoutPace(sport, duration, distance) {
  if (!duration || !distance) return "";
  const per = (unit) => {
    const sec = Math.round((duration / (distance * unit)) * 60);
    return `${Math.floor(sec / 60)}:${pad2(sec % 60)}`;
  };
  if (sport === "laufen" || sport === "wandern") return `${per(1)} /km`;
  if (sport === "schwimmen") return `${per(10)} /100 m`;
  if (sport === "rudern") return `${per(2)} /500 m`;
  if (sport === "radfahren") return `${fmtNum(distance / (duration / 60))} km/h`;
  return "";
}

const PRIORITIES = { high: "Hoch", normal: "Normal", low: "Niedrig" };

function kindColor(kind) {
  return (KINDS[kind] || KINDS.fokus).color;
}

function kindLabel(kind) {
  return (KINDS[kind] || KINDS.fokus).label;
}

/* ---------------- API ---------------- */

const SESSION_TOKEN_KEY = "zentrale_session_token";

function sessionToken() {
  try {
    return sessionStorage.getItem(SESSION_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

function rememberToken(token) {
  try {
    if (token) sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    else sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    /* sessionStorage kann in privaten Modi blockiert sein */
  }
}

function authHeaders(base = {}) {
  const token = sessionToken();
  return token ? { ...base, Authorization: `Bearer ${token}` } : base;
}

async function api(path, options = {}) {
  const res = await fetch("/api" + path, {
    ...options,
    headers: authHeaders(options.body ? { "Content-Type": "application/json" } : {}),
  });
  if (res.status === 401 && path !== "/login") {
    rememberToken("");
    renderLogin();
    throw new Error("Nicht angemeldet");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.error) || "Etwas ist schiefgelaufen");
  return data;
}

const send = (path, method, body) =>
  api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

let toastTimer;
function toast(msg, kind = "ok") {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.className = `toast ${kind}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2800);
}

/* ---------------- Icons ---------------- */

const ICONS = {
  dashboard:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>',
  calendar:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>',
  planner:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  todos:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12 4 4L19 5"/><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/></svg>',
  admin:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="currentColor" stroke="none"/><circle cx="16" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="10" cy="18" r="2" fill="currentColor" stroke="none"/></svg>',
  check:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 6"/></svg>',
  training:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 7v10M3.5 9.5v5M17.5 7v10M20.5 9.5v5M6.5 12h11"/></svg>',
  yearGoals:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg>',
  chevron:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
};

const NAV = [
  { id: "dashboard", label: "Übersicht" },
  { id: "calendar", label: "Kalender" },
  { id: "planner", label: "Planer" },
  { id: "training", label: "Training" },
  { id: "todos", label: "Todos" },
  { id: "yearGoals", label: "Ziele 2027" },
  { id: "admin", label: "Verwaltung" },
];

/* ---------------- State ---------------- */

const state = {
  user: null,
  categories: [],
  view: "dashboard",
  month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  selectedDate: todayISO(),
  weekStart: mondayISO(todayISO()),
  calWeekStart: mondayISO(todayISO()),
  taskFilter: "open",
  taskCategory: "all",
  taskQuery: "",
  tasksCache: [],
  adminTab: "entries",
  adminType: "all",
  adminQuery: "",
  entries: { events: [], tasks: [], plans: [], goals: [], training: [], exercises: [], weeks: [], workouts: [], segments: [], targets: [], sessions: [] },
  trainingPlanId: null,
  trainingPlans: [],
  trainingWeeks: [],
  trainingSessions: [],
  targets: [],
  adminUsers: [],
  adminInvites: [],
  openSegments: new Set(),
  trainingTab: "wochen",
  collapsedWeeks: new Set(),
  yearGoals: [],
  dashboardWidgets: null,
};

async function loadCategories() {
  state.categories = await api("/categories");
}

function categoryOptions(selected) {
  const sel = selected == null ? "" : String(selected);
  return (
    '<option value="">Ohne Kategorie</option>' +
    state.categories
      .map(
        (c) =>
          `<option value="${c.id}" ${String(c.id) === sel ? "selected" : ""}>${esc(c.name)}</option>`,
      )
      .join("")
  );
}

/* ---------------- Boot / Auth ---------------- */

async function boot() {
  try {
    const res = await fetch("/api/session", { headers: authHeaders() });
    const data = await res.json();
    if (data.user) {
      if (data.token) rememberToken(data.token);
      state.user = data.user;
      await loadCategories();
      renderShell();
      await renderView();
      return;
    }
    if (data.needsSetup) renderSetup();
    else renderLogin();
  } catch {
    app.innerHTML =
      '<div class="auth"><div class="auth-card"><h1>Keine Verbindung</h1><p class="auth-sub">Der Server ist nicht erreichbar. Bitte den Dienst neu starten.</p></div></div>';
  }
}

function authCard(inner) {
  return `<div class="auth"><div class="auth-card">
    <div class="brand big"><span class="brand-mark">Z</span><div><strong>Zentrale</strong><small>Kalender · Planer · Todos · Verwaltung</small></div></div>
    ${inner}
  </div></div>`;
}

function renderLogin(error = "") {
  app.innerHTML = authCard(`
    <h1>Anmelden</h1>
    <p class="auth-sub">Dieser Bereich ist privat.</p>
    <form id="login-form" class="stack-form">
      <label>Benutzername<input name="username" autocomplete="username" required autofocus></label>
      <label>Passwort<input name="password" type="password" autocomplete="current-password" required></label>
      <p class="form-error" id="auth-error">${esc(error)}</p>
      <button class="btn btn-primary wide" type="submit">Anmelden</button>
    </form>
    <p class="auth-note">Noch kein Konto? <button type="button" class="link" data-action="auth-register">Mit Einladungscode registrieren</button></p>
    <p class="auth-note">Neu registrierte Konten werden von einem Administrator freigegeben.</p>
  `);

  const form = document.getElementById("login-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const data = await send("/login", "POST", {
        username: fd.get("username"),
        password: fd.get("password"),
      });
      if (data.token) rememberToken(data.token);
      state.user = data.user;
      await loadCategories();
      renderShell();
      await renderView();
      toast(`Willkommen zurück, ${data.user.username}`);
    } catch (err) {
      document.getElementById("auth-error").textContent = err.message;
      btn.disabled = false;
    }
  });
}

function renderRegister(error = "") {
  app.innerHTML = authCard(`
    <h1>Konto erstellen</h1>
    <p class="auth-sub">Du brauchst einen Einladungscode von einem Administrator.</p>
    <form id="register-form" class="stack-form">
      <label>Benutzername<input name="username" minlength="3" maxlength="40" autocomplete="username" required autofocus placeholder="z. B. alex"></label>
      <label>Einladungscode<input name="code" maxlength="20" autocomplete="off" required placeholder="ZEN-XXXX-XXXX" style="text-transform:uppercase"></label>
      <label>Passwort<input name="password" type="password" minlength="8" autocomplete="new-password" required placeholder="mindestens 8 Zeichen"></label>
      <label>Passwort wiederholen<input name="password2" type="password" minlength="8" autocomplete="new-password" required></label>
      <p class="form-error" id="auth-error">${esc(error)}</p>
      <button class="btn btn-primary wide" type="submit">Konto erstellen</button>
    </form>
    <p class="auth-note">Schon registriert? <button type="button" class="link" data-action="auth-login">Zur Anmeldung</button></p>
  `);

  const form = document.getElementById("register-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const err = document.getElementById("auth-error");
    if (fd.get("password") !== fd.get("password2")) {
      err.textContent = "Die Passwörter stimmen nicht überein.";
      return;
    }
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      await send("/register", "POST", {
        username: fd.get("username"),
        password: fd.get("password"),
        code: fd.get("code"),
      });
      renderPending(String(fd.get("username") || ""));
    } catch (e2) {
      err.textContent = e2.message;
      btn.disabled = false;
    }
  });
}

function renderPending(username) {
  app.innerHTML = authCard(`
    <h1>Konto angelegt</h1>
    <p class="auth-sub">Willkommen, <strong>${esc(username)}</strong>. Dein Konto ist erstellt und wartet jetzt auf die Freigabe durch einen Administrator. Erst danach ist die Anmeldung möglich.</p>
    <button class="btn btn-primary wide" type="button" data-action="auth-login">Zur Anmeldung</button>
  `);
}

function renderSetup() {
  app.innerHTML = authCard(`
    <h1>Admin-Konto einrichten</h1>
    <p class="auth-sub">Erster Start: Dieses Konto wird Administrator und übernimmt alle vorhandenen Daten.</p>
    <form id="setup-form" class="stack-form">
      <label>Benutzername<input name="username" minlength="3" maxlength="40" autocomplete="username" required autofocus placeholder="z. B. tim"></label>
      <label>Passwort<input name="password" type="password" minlength="8" autocomplete="new-password" required placeholder="mindestens 8 Zeichen"></label>
      <label>Passwort wiederholen<input name="password2" type="password" minlength="8" autocomplete="new-password" required></label>
      <p class="form-error" id="auth-error"></p>
      <button class="btn btn-primary wide" type="submit">Admin-Konto anlegen</button>
    </form>
    <p class="auth-note">Danach kannst du unter Verwaltung Einladungscodes für Freunde erstellen.</p>
  `);

  const form = document.getElementById("setup-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const err = document.getElementById("auth-error");
    if (fd.get("password") !== fd.get("password2")) {
      err.textContent = "Die Passwörter stimmen nicht überein.";
      return;
    }
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const data = await send("/setup", "POST", {
        username: fd.get("username"),
        password: fd.get("password"),
      });
      if (data.token) rememberToken(data.token);
      state.user = data.user;
      await loadCategories();
      renderShell();
      await renderView();
      toast("Admin-Konto angelegt – willkommen!");
    } catch (e2) {
      err.textContent = e2.message;
      btn.disabled = false;
    }
  });
}

/* ---------------- Shell ---------------- */

function renderShell() {
  app.innerHTML = `
    <div class="shell">
      <header class="mobile-bar">
        <button class="nav-toggle" data-action="nav-toggle" aria-label="Menü öffnen" aria-expanded="false">☰</button>
        <img class="brand-logo" src="/favicon.svg" alt="Zentrale Logo">
        <strong>Zentrale</strong>
      </header>
      <div class="nav-backdrop" data-action="nav-close"></div>
      <aside class="sidebar">
        <button class="nav-close" data-action="nav-close" aria-label="Menü schließen">✕</button>
        <div class="brand"><span class="brand-mark">Z</span><div><strong>Zentrale</strong><small>Alles an einem Ort</small></div></div>
        <nav class="nav">
          ${NAV.map(
            (n) =>
              `<button class="nav-item" data-action="nav" data-view="${n.id}"><span class="nav-icon">${ICONS[n.id]}</span>${n.label}</button>`,
          ).join("")}
        </nav>
        <div class="sidebar-foot">
          <div class="user">
            <span class="avatar">${esc(state.user.username.slice(0, 1).toUpperCase())}</span>
            <div><strong>${esc(state.user.username)}</strong><small>Angemeldet</small></div>
          </div>
          <button class="btn btn-ghost small" data-action="logout">Abmelden</button>
        </div>
      </aside>
      <main class="main"><div id="view" class="view"></div></main>
    </div>`;
  setActiveNav();
}

function setActiveNav() {
  document.querySelectorAll(".nav-item").forEach((el) => {
    el.classList.toggle("active", el.dataset.view === state.view);
  });
}

function go(view) {
  state.view = view;
  closeNav();
  setActiveNav();
  renderView();
}

function closeNav() {
  const shell = document.querySelector(".shell");
  if (!shell) return;
  shell.classList.remove("nav-open");
  const toggle = document.querySelector(".nav-toggle");
  if (toggle) toggle.setAttribute("aria-expanded", "false");
}

async function renderView() {
  const view = document.getElementById("view");
  if (!view) return;
  view.innerHTML = '<div class="loading"><span class="spinner"></span> Lade …</div>';
  try {
    if (state.view === "dashboard") await renderDashboard();
    else if (state.view === "calendar") await renderCalendar();
    else if (state.view === "planner") await renderPlanner();
    else if (state.view === "training") await renderTraining();
    else if (state.view === "todos") await renderTodos();
    else if (state.view === "yearGoals") await renderYearGoals();
    else if (state.view === "admin") await renderAdmin();
  } catch (err) {
    if (err.message === "Nicht angemeldet") return;
    view.innerHTML = `<div class="empty">Fehler: ${esc(err.message)}</div>`;
  }
}

/* ---------------- Shared renderers ---------------- */

function empty(text) {
  return `<p class="empty">${esc(text)}</p>`;
}

function taskRow(t) {
  const overdue = t.due_date && !t.done && t.due_date < todayISO();
  return `<li class="task ${t.done ? "done" : ""}">
    <button class="check" data-action="task-toggle" data-id="${t.id}" data-done="${t.done}" aria-pressed="${!!t.done}" aria-label="Erledigt umschalten">${t.done ? ICONS.check : ""}</button>
    <div class="task-main">
      <span class="task-title">${esc(t.title)}</span>
      <div class="task-meta">
        ${t.due_date ? `<span class="meta ${overdue ? "danger" : ""}">${overdue ? "Überfällig · " : "bis "}${fmtDate(t.due_date, "day")}</span>` : ""}
        ${t.priority && t.priority !== "normal" ? `<span class="chip priority-${t.priority}">${PRIORITIES[t.priority]}</span>` : ""}
        ${t.reminder_minutes ? `<span class="chip bell">🔔 ${esc(reminderLabel(t.reminder_minutes))}</span>` : ""}
        ${t.category_name ? `<span class="chip"><i style="background:${esc(t.category_color)}"></i>${esc(t.category_name)}</span>` : ""}
        ${t.notes ? `<span class="meta">${esc(t.notes.slice(0, 90))}</span>` : ""}
      </div>
    </div>
    <div class="row-actions">
      <button class="icon-btn" data-action="task-edit" data-id="${t.id}" title="Bearbeiten">✎</button>
      <button class="icon-btn danger" data-action="task-delete" data-id="${t.id}" title="Löschen">✕</button>
    </div>
  </li>`;
}

function eventRow(e) {
  const time = e.all_day
    ? "Ganztägig"
    : [e.start_time, e.end_time].filter(Boolean).join(" – ") || "Ohne Uhrzeit";
  return `<li class="entry" style="--c:${esc(e.category_color || "#7c9cff")}">
    <span class="entry-dot"></span>
    <div class="entry-main">
      <div class="entry-top"><strong>${esc(e.title)}</strong><span class="muted small">${esc(time)}</span></div>
      ${e.location ? `<p class="muted small">${esc(e.location)}</p>` : ""}
      ${e.notes ? `<p class="entry-notes">${esc(e.notes)}</p>` : ""}
      ${
        e.category_name || e.reminder_minutes
          ? `<div class="task-meta">
              ${e.reminder_minutes ? `<span class="chip bell">🔔 ${esc(reminderLabel(e.reminder_minutes))}</span>` : ""}
              ${e.category_name ? `<span class="chip"><i style="background:${esc(e.category_color)}"></i>${esc(e.category_name)}</span>` : ""}
            </div>`
          : ""
      }
    </div>
    <div class="row-actions">
      <button class="icon-btn" data-action="event-edit" data-id="${e.id}" title="Bearbeiten">✎</button>
      <button class="icon-btn danger" data-action="event-delete" data-id="${e.id}" title="Löschen">✕</button>
    </div>
  </li>`;
}

function blockCard(b) {
  return `<div class="pblock" style="--c:${kindColor(b.kind)}">
    <span class="b-time">${esc(b.start_time)}–${esc(b.end_time)}</span>
    <span class="b-title">${esc(b.title)}</span>
    <span class="b-kind">${kindLabel(b.kind)}${b.category_name ? " · " + esc(b.category_name) : ""}</span>
    <div class="row-actions">
      <button class="icon-btn" data-action="block-edit" data-id="${b.id}" title="Bearbeiten">✎</button>
      <button class="icon-btn danger" data-action="block-delete" data-id="${b.id}" title="Löschen">✕</button>
    </div>
  </div>`;
}

function miniBlock(b) {
  return `<div class="pblock" style="--c:${kindColor(b.kind)}">
    <span class="b-time">${esc(b.start_time)}–${esc(b.end_time)} · ${kindLabel(b.kind)}</span>
    <span class="b-title">${esc(b.title)}</span>
    <div class="row-actions">
      <button class="icon-btn" data-action="block-edit" data-id="${b.id}" title="Bearbeiten">✎</button>
      <button class="icon-btn danger" data-action="block-delete" data-id="${b.id}" title="Löschen">✕</button>
    </div>
  </div>`;
}

function goalRow(g) {
  return `<li class="task ${g.done ? "done" : ""}">
    <button class="check" data-action="goal-toggle" data-id="${g.id}" data-done="${g.done}" aria-pressed="${!!g.done}" aria-label="Ziel umschalten">${g.done ? ICONS.check : ""}</button>
    <div class="task-main"><span class="task-title">${esc(g.title)}</span></div>
    <div class="row-actions">
      <button class="icon-btn danger" data-action="goal-delete" data-id="${g.id}" title="Löschen">✕</button>
    </div>
  </li>`;
}

/* ---------------- Dashboard ---------------- */

function greetingForHour(hour) {
  if (hour >= 5 && hour < 11) return "Guten Morgen";
  if (hour >= 11 && hour < 18) return "Guten Tag";
  if (hour >= 18 && hour < 22) return "Guten Abend";
  return "Gute Nacht";
}

function syncGreeting() {
  const el = document.getElementById("greeting");
  if (!el || !state.user) return;
  el.textContent = `${greetingForHour(new Date().getHours())}, ${state.user.username}`;
}

const DASH_WIDGET_KEY = "zentrale.dashboardWidgets";

const DASH_WIDGETS = [
  { id: "stats", label: "Kennzahlen", group: "Übersicht" },
  { id: "today", label: "Heute", group: "Kalender" },
  { id: "upcoming", label: "Demnächst", group: "Kalender" },
  { id: "tasks", label: "Aufgaben", group: "Todos" },
  { id: "weekGoals", label: "Wochenziele", group: "Planer" },
  { id: "training", label: "Nächste Trainingseinheiten", group: "Training" },
  { id: "yearGoals", label: `Monatsziele ${YEAR_GOAL_YEAR}`, group: `Ziele ${YEAR_GOAL_YEAR}` },
];

const DEFAULT_DASH_WIDGETS = ["stats", "today", "tasks", "upcoming", "weekGoals"];

function loadDashWidgets() {
  try {
    const raw = localStorage.getItem(`${DASH_WIDGET_KEY}.${state.user?.id ?? "anon"}`);
    if (!raw) return [...DEFAULT_DASH_WIDGETS];
    const ids = JSON.parse(raw);
    if (!Array.isArray(ids)) return [...DEFAULT_DASH_WIDGETS];
    return ids.filter((id) => DASH_WIDGETS.some((w) => w.id === id));
  } catch {
    return [...DEFAULT_DASH_WIDGETS];
  }
}

function saveDashWidgets(ids) {
  state.dashboardWidgets = ids;
  try {
    localStorage.setItem(
      `${DASH_WIDGET_KEY}.${state.user?.id ?? "anon"}`,
      JSON.stringify(ids),
    );
  } catch {
    /* Speichern ist optional */
  }
}

function openWidgetsDialog() {
  if (!state.dashboardWidgets) state.dashboardWidgets = loadDashWidgets();
  openDialog({
    title: "Widgets der Übersicht",
    body: `
      <p class="full muted small">Diese Bausteine kommen aus den Reitern. Wähle aus, was auf der Übersicht erscheint.</p>
      <div class="full widget-list">
        ${DASH_WIDGETS.map(
          (w) => `<label class="widget-row">
            <input type="checkbox" name="wg-${w.id}" ${state.dashboardWidgets.includes(w.id) ? "checked" : ""}>
            <span>${esc(w.label)}</span>
            <span class="chip">${esc(w.group)}</span>
          </label>`,
        ).join("")}
      </div>`,
    submit: async (fd, form) => {
      const ids = DASH_WIDGETS.filter(
        (w) => form.querySelector(`[name="wg-${w.id}"]`)?.checked,
      ).map((w) => w.id);
      saveDashWidgets(ids);
      await renderDashboard();
      toast(
        ids.length ? `${plural(ids.length, "Widget", "Widgets")} gespeichert` : "Alle Widgets entfernt",
      );
    },
  });
}

async function renderDashboard() {
  const date = todayISO();
  if (!state.dashboardWidgets) state.dashboardWidgets = loadDashWidgets();
  const has = (id) => state.dashboardWidgets.includes(id);

  const [d, sessions, yearGoals] = await Promise.all([
    api(`/dashboard?date=${date}`),
    has("training") ? api(`/training-sessions?from=${date}&to=${addDaysISO(date, 14)}`) : [],
    has("yearGoals") ? api(`/year-goals?year=${YEAR_GOAL_YEAR}`) : [],
  ]);
  const greet = greetingForHour(new Date().getHours());

  const timeOf = (item) => {
    if (item._type === "block") return item.start_time || "99:99";
    if (item._type === "training") return item.time || "99:99";
    return item.all_day ? "00:00" : item.start_time || "99:99";
  };
  const timeline = [
    ...d.todayEvents.map((e) => ({ ...e, _type: "event" })),
    ...d.todayBlocks.map((b) => ({ ...b, _type: "block" })),
    ...(d.todaySessions || []).map((s) => ({ ...s, _type: "training" })),
  ].sort((a, b) => timeOf(a).localeCompare(timeOf(b)));

  const cards = {
    stats: () => `
      <div class="stat-grid dw-wide">
        <div class="stat"><span class="stat-label">Offene Aufgaben</span><span class="stat-value">${d.stats.openTasks}${d.stats.overdue ? ` <em>${d.stats.overdue} überfällig</em>` : ""}</span></div>
        <div class="stat"><span class="stat-label">Termine heute</span><span class="stat-value">${d.stats.todayEvents}</span></div>
        <div class="stat"><span class="stat-label">Fokuszeit heute</span><span class="stat-value">${fmtMinutes(d.stats.focusMinutes)}</span></div>
        <div class="stat"><span class="stat-label">Wochenziele</span><span class="stat-value">${d.stats.goalsDone} <em>von ${d.stats.goalsTotal}</em></span></div>
      </div>`,

    today: () => `
      <section class="card">
        <div class="card-head"><h2>Heute</h2><button class="link" data-action="nav" data-view="calendar">Kalender</button></div>
        ${
          timeline.length
            ? `<ul class="timeline">${timeline
                .map((item) => {
                  const isBlock = item._type === "block";
                  const isTraining = item._type === "training";
                  const time = isBlock
                    ? `${item.start_time}–${item.end_time}`
                    : isTraining
                      ? item.time || "Training"
                      : item.all_day
                        ? "Ganztägig"
                        : item.start_time
                          ? `${item.start_time}${item.end_time ? "–" + item.end_time : ""}`
                          : "Offen";
                  const barColor = isBlock
                    ? kindColor(item.kind)
                    : isTraining
                      ? sportMeta(item.plan_sport).color
                      : item.category_color || "#7c9cff";
                  return `<li class="tl">
                    <span class="tl-time">${esc(time)}</span>
                    <span class="tl-bar" style="background:${esc(barColor)}"></span>
                    <span class="tl-body">
                      <span class="tl-title">${esc(item.plan_name || item.title)}</span>
                      ${isBlock ? `<span class="chip">${kindLabel(item.kind)}</span>` : ""}
                      ${isTraining ? `<span class="chip"><i style="background:${sportMeta(item.plan_sport).color}"></i>${sportMeta(item.plan_sport).label}</span>` : ""}
                      ${!isBlock && !isTraining && item.category_name ? `<span class="chip"><i style="background:${esc(item.category_color)}"></i>${esc(item.category_name)}</span>` : ""}
                      ${item.location ? `<span class="muted small">${esc(item.location)}</span>` : ""}
                    </span>
                  </li>`;
                })
                .join("")}</ul>`
            : empty("Heute ist nichts eingetragen.")
        }
      </section>`,

    tasks: () => `
      <section class="card">
        <div class="card-head"><h2>Aufgaben</h2><button class="link" data-action="nav" data-view="todos">Alle ansehen</button></div>
        ${d.openTasks.length ? `<ul class="list">${d.openTasks.map(taskRow).join("")}</ul>` : empty("Keine offenen Aufgaben. Sehr gut!")}
      </section>`,

    upcoming: () => `
      <section class="card">
        <div class="card-head"><h2>Demnächst</h2><span class="count">7 Tage</span></div>
        ${
          d.upcoming.length
            ? `<ul class="list">${d.upcoming
                .map(
                  (e) => `<li class="entry" style="--c:${esc(e.category_color || "#7c9cff")}">
                    <span class="entry-dot"></span>
                    <div class="entry-main">
                      <div class="entry-top"><strong>${esc(e.title)}</strong><span class="muted small">${fmtDate(e.date)}</span></div>
                      <div class="task-meta">${e.all_day ? "Ganztägig" : esc(e.start_time || "")}${e.location ? ` · ${esc(e.location)}` : ""}</div>
                    </div>
                  </li>`,
                )
                .join("")}</ul>`
            : empty("Keine Termine in den nächsten Tagen.")
        }
      </section>`,

    weekGoals: () => `
      <section class="card">
        <div class="card-head"><h2>Wochenziele</h2><button class="link" data-action="nav" data-view="planner">Planer</button></div>
        ${d.weekGoals.length ? `<ul class="list">${d.weekGoals.map(goalRow).join("")}</ul>` : empty("Noch keine Wochenziele.")}
      </section>`,

    training: () => `
      <section class="card">
        <div class="card-head"><h2>Training</h2><button class="link" data-action="nav" data-view="training">Alle ansehen</button></div>
        ${
          sessions.length
            ? `<ul class="list">${sessions
                .slice(0, 5)
                .map(
                  (s) => `<li class="task ${s.done ? "done" : ""}">
                    <span class="dot" style="background:${sportMeta(s.plan_sport).color};margin-top:7px"></span>
                    <div class="task-main">
                      <span class="task-title">${esc(s.plan_name)}</span>
                      <div class="task-meta">
                        <span class="meta">${fmtDate(s.date, "short")}${s.time ? ` · ${esc(String(s.time).slice(0, 5))}` : ""}</span>
                        <span class="chip"><i style="background:${sportMeta(s.plan_sport).color}"></i>${sportMeta(s.plan_sport).label}</span>
                      </div>
                    </div>
                  </li>`,
                )
                .join("")}</ul>`
            : empty("Keine Einheit in den nächsten 14 Tagen.")
        }
      </section>`,

    yearGoals: () => {
      const fromMonth =
        new Date().getFullYear() < YEAR_GOAL_YEAR ? 1 : new Date().getMonth() + 1;
      const list = yearGoals
        .filter((g) => Number(g.month) >= fromMonth)
        .sort((a, b) => a.month - b.month || Number(a.done) - Number(b.done))
        .slice(0, 6);
      const open = yearGoals.filter((g) => !g.done).length;
      return `<section class="card">
        <div class="card-head"><h2>Ziele ${YEAR_GOAL_YEAR}</h2><button class="link" data-action="nav" data-view="yearGoals">Alle ansehen</button></div>
        <p class="muted small" style="margin-bottom:10px">${open} von ${yearGoals.length} offen</p>
        ${
          list.length
            ? `<ul class="list">${list
                .map(
                  (g) => `<li class="task ${g.done ? "done" : ""}">
                    <span class="month-tag">${esc(MONTHS[g.month - 1].slice(0, 3))}</span>
                    <div class="task-main"><span class="task-title">${esc(g.title)}</span></div>
                    ${g.done ? '<span class="muted small">erreicht</span>' : ""}
                  </li>`,
                )
                .join("")}</ul>`
            : empty(`Noch keine Ziele für ${YEAR_GOAL_YEAR}.`)
        }
      </section>`;
    },
  };

  const view = document.getElementById("view");
  view.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">${fmtDate(date, "long")}</p>
        <h1 id="greeting">${greet}, ${esc(state.user.username)}</h1>
        <p class="sub">${plural(d.stats.openTasks, "offene Aufgabe", "offene Aufgaben")}${d.stats.overdue ? ` · ${d.stats.overdue} überfällig` : ""} · ${plural(d.stats.todayEvents, "Termin", "Termine")} heute</p>
      </div>
      <div class="head-actions">
        <button class="btn" data-action="widgets-open" title="Widgets hinzufügen oder entfernen">Widgets</button>
        <button class="btn" data-action="event-new" data-date="${date}">+ Termin</button>
        <button class="btn" data-action="block-new" data-date="${date}">+ Planblock</button>
        <button class="btn btn-primary" data-action="task-new">+ Aufgabe</button>
      </div>
    </div>

    ${
      state.dashboardWidgets.length
        ? `<div class="dash-grid">${state.dashboardWidgets
            .map((id) => (cards[id] ? cards[id]() : ""))
            .join("")}</div>`
        : `<section class="card dash-empty">${empty("Keine Widgets ausgewählt.")}<button class="btn" data-action="widgets-open">Widgets hinzufügen</button></section>`
    }`;
}

/* ---------------- Kalender ---------------- */

/* ---------------- Kalender (Wochenansicht) ---------------- */

const WK_HOUR_H = 48;
const WK_HOURS = Array.from({ length: 24 }, (_, h) => h);

function tzLabel() {
  try {
    const parts = new Intl.DateTimeFormat("de-DE", { timeZoneName: "short" }).formatToParts(new Date());
    const found = parts.find((p) => p.type === "timeZoneName");
    return found ? found.value : "MEZ";
  } catch {
    return "MEZ";
  }
}

function eventColor(e) {
  return e.category_color || "#7c9cff";
}

function timeRange(start, end) {
  if (!start) return "";
  const s = String(start).slice(0, 5);
  if (!end || String(end).slice(0, 5) === s) return s;
  return `${s} – ${String(end).slice(0, 5)}`;
}

function weekItems(day, events, sessions) {
  const items = [];
  for (const e of events) {
    if (e.date !== day || e.all_day || !e.start_time) continue;
    const startMin = toMin(e.start_time);
    const endMin = e.end_time ? Math.max(startMin + 20, toMin(e.end_time)) : startMin;
    items.push({
      id: e.id,
      kind: "event",
      action: "event-edit",
      title: e.title,
      sub: timeRange(e.start_time, e.end_time),
      color: eventColor(e),
      startMin,
      endMin,
    });
  }
  for (const s of sessions) {
    if (s.date !== day || !s.time) continue;
    const startMin = toMin(s.time);
    items.push({
      id: s.id,
      kind: "training",
      action: "session-edit",
      title: s.plan_name,
      sub: `Training · ab ${String(s.time).slice(0, 5)}`,
      color: sportMeta(s.plan_sport).color,
      startMin,
      endMin: startMin + 60,
    });
  }
  return items;
}

function layoutLanes(items) {
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const laneEnds = [];
  const placed = sorted.map((it) => {
    let lane = laneEnds.findIndex((end) => end <= it.startMin);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[lane] = it.endMin;
    return { ...it, lane };
  });
  const laneCount = Math.max(1, laneEnds.length);
  return placed.map((it) => ({ ...it, laneCount }));
}

function weekColumn(day, items, isToday) {
  const blocks = layoutLanes(items)
    .map((it) => {
      const top = Math.round((it.startMin / 60) * WK_HOUR_H);
      const tip = `${it.sub ? `${it.sub} · ` : ""}${it.title}`;
      if (it.endMin <= it.startMin) {
        return `<span class="wk-ev-dot" style="--c:${esc(it.color)};top:${top}px" title="${esc(tip)}"></span>`;
      }
      const height = Math.max(22, Math.round(((it.endMin - it.startMin) / 60) * WK_HOUR_H));
      const width = 100 / it.laneCount;
      return `<button class="wk-ev ${it.kind}" data-action="${it.action}" data-id="${it.id}" style="--c:${esc(it.color)};top:${top}px;height:${height}px;left:${it.lane * width}%;width:${width}%" title="${esc(tip)}">
        <strong>${esc(it.title)}</strong>
        ${height >= 36 ? `<span>${esc(it.sub)}</span>` : ""}
      </button>`;
    })
    .join("");
  return `<div class="wk-col ${isToday ? "today" : ""}" data-action="day-open" data-date="${day}">${blocks}</div>`;
}

async function renderCalendar() {
  const start = state.calWeekStart;
  const end = addDaysISO(start, 6);
  const [events, blocks, sessions] = await Promise.all([
    api(`/events?from=${start}&to=${end}`),
    api(`/plans?from=${start}&to=${end}`),
    api(`/training-sessions?from=${start}&to=${end}`),
  ]);
  state.calendarEvents = events;
  state.calendarBlocks = blocks;
  state.trainingSessions = sessions;

  const today = todayISO();
  const days = Array.from({ length: 7 }, (_, i) => addDaysISO(start, i));

  const heads = days
    .map((day) => {
      const d = parseISO(day);
      return `<button class="wk-day-head ${day === today ? "today" : ""}" data-action="day-open" data-date="${day}">
        <span class="wk-wd">${WD[(d.getDay() + 6) % 7]}</span>
        <span class="wk-date">${d.getDate()}</span>
      </button>`;
    })
    .join("");

  const allDayCells = days
    .map((day) => {
      const chips = [
        ...events
          .filter((e) => e.date === day && (e.all_day || !e.start_time))
          .map((e) => `<span class="wk-chip" style="--c:${esc(eventColor(e))}">${esc(e.title)}</span>`),
        ...sessions
          .filter((s) => s.date === day && !s.time)
          .map(
            (s) =>
              `<span class="wk-chip training" style="--c:${esc(sportMeta(s.plan_sport).color)}">${esc(s.plan_name)}</span>`,
          ),
      ].join("");
      return `<div class="wk-allday-cell" data-action="day-open" data-date="${day}">${chips}</div>`;
    })
    .join("");

  const columns = days
    .map((day) => weekColumn(day, weekItems(day, events, sessions), day === today))
    .join("");

  const hours = WK_HOURS.map((h) => `<div class="wk-hour">${h}:00</div>`).join("");

  const view = document.getElementById("view");
  view.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Kalender</p>
        <h1>KW ${isoWeek(start)} · ${fmtRange(start, end)}</h1>
        <p class="sub">${plural(events.length, "Termin", "Termine")} · ${plural(sessions.length, "Training", "Trainings")} diese Woche</p>
      </div>
      <div class="head-actions">
        <div class="seg">
          <button class="btn small" data-action="cal-prev" aria-label="Vorherige Woche">‹</button>
          <button class="btn small" data-action="cal-today">Heute</button>
          <button class="btn small" data-action="cal-next" aria-label="Nächste Woche">›</button>
        </div>
        <button class="btn btn-primary" data-action="event-new" data-date="${state.selectedDate}">+ Termin</button>
      </div>
    </div>

    <section class="card wk-card">
      <div class="wk">
        <div class="wk-head"><div class="wk-gutter"></div>${heads}</div>
        <div class="wk-allday"><div class="wk-gutter">${esc(tzLabel())}</div>${allDayCells}</div>
        <div class="wk-scroll" id="wk-scroll">
          <div class="wk-body">
            <div class="wk-hours">${hours}</div>
            <div class="wk-cols">${columns}</div>
          </div>
        </div>
      </div>
    </section>`;

  const scroller = document.getElementById("wk-scroll");
  if (scroller) {
    const sameWeek = today >= start && today <= end;
    const hour = sameWeek ? new Date().getHours() : 7;
    scroller.scrollTop = Math.max(0, hour * WK_HOUR_H - 48);
  }
}

/* ---------------- Tages-Popup ---------------- */

function openPanel({ title, html, actions = "", after }) {
  dialogRoot.innerHTML = `<dialog class="dlg" aria-labelledby="dlg-title">
    <div class="dlg-form">
      <div class="dlg-head">
        <h2 id="dlg-title">${esc(title)}</h2>
        <div class="dlg-head-tools">${actions}<button type="button" class="icon-btn" data-close aria-label="Schließen">✕</button></div>
      </div>
      <div class="dlg-body">${html}</div>
    </div>
  </dialog>`;

  const dlg = dialogRoot.querySelector("dialog");
  dialogRoot.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => dlg.close()));
  dlg.addEventListener("close", () => {
    // Nur aufräumen, wenn nicht direkt ein anderes Dialog-Fenster geöffnet wurde.
    if (dialogRoot.querySelector("dialog") === dlg) dialogRoot.innerHTML = "";
  });
  if (after) after(dialogRoot, dlg);
  dlg.showModal();
}

function openDayDialog(date) {
  state.selectedDate = date;
  const events = (state.calendarEvents || []).filter((e) => e.date === date);
  const sessions = (state.trainingSessions || []).filter((s) => s.date === date);
  const blocks = (state.calendarBlocks || []).filter((b) => b.date === date);

  const rows = [
    ...events.map(
      (e) => `<li class="day-row" style="--c:${esc(eventColor(e))}">
        <span class="day-time">${e.all_day ? "Ganztägig" : esc(timeRange(e.start_time, e.end_time))}</span>
        <div class="day-main">
          <strong>${esc(e.title)}</strong>
          ${e.location ? `<span class="muted small">${esc(e.location)}</span>` : ""}
          ${e.reminder_minutes ? `<span class="muted small">🔔 ${esc(reminderLabel(e.reminder_minutes))}</span>` : ""}
        </div>
        <div class="row-actions">
          <button class="icon-btn" data-panel-edit="${e.id}" title="Bearbeiten">✎</button>
          <button class="icon-btn danger" data-panel-del="${e.id}" title="Löschen">✕</button>
        </div>
      </li>`,
    ),
    ...sessions.map(
      (s) => `<li class="day-row" style="--c:${esc(sportMeta(s.plan_sport).color)}">
        <span class="day-time">${s.time ? esc(String(s.time).slice(0, 5)) : "Ganztägig"}</span>
        <div class="day-main">
          <strong>${esc(s.plan_name)}</strong>
          <span class="muted small">Training${s.notes ? ` · ${esc(s.notes.slice(0, 60))}` : ""}</span>
          ${s.reminder_minutes ? `<span class="muted small">🔔 ${esc(reminderLabel(s.reminder_minutes))}</span>` : ""}
        </div>
      </li>`,
    ),
    ...blocks.map(
      (b) => `<li class="day-row" style="--c:${esc(kindColor(b.kind))}">
        <span class="day-time">${esc(b.start_time)}–${esc(b.end_time)}</span>
        <div class="day-main">
          <strong>${esc(b.title)}</strong>
          <span class="muted small">${kindLabel(b.kind)}</span>
        </div>
      </li>`,
    ),
  ].join("");

  openPanel({
    title: fmtDate(date, "long"),
    actions: `<button type="button" class="icon-btn day-add" data-panel-add title="Termin hinzufügen" aria-label="Termin hinzufügen">+</button>`,
    html: rows ? `<ul class="list day-list">${rows}</ul>` : empty("Nichts an diesem Tag."),
    after: (root, dlg) => {
      root.querySelector("[data-panel-add]").addEventListener("click", () => {
        dlg.close();
        openEventDialog(null, date);
      });
      root.querySelectorAll("[data-panel-edit]").forEach((b) => {
        b.addEventListener("click", () => {
          const found = events.find((e) => e.id === Number(b.dataset.panelEdit));
          if (!found) return;
          dlg.close();
          openEventDialog(found);
        });
      });
      root.querySelectorAll("[data-panel-del]").forEach((b) => {
        b.addEventListener("click", async () => {
          if (!confirm("Diesen Termin wirklich löschen?")) return;
          try {
            await send(`/events/${Number(b.dataset.panelDel)}`, "DELETE");
            toast("Termin gelöscht");
            dlg.close();
            await renderView();
          } catch (err) {
            toast(err.message, "err");
          }
        });
      });
    },
  });
}

/* ---------------- Planer ---------------- */

async function renderPlanner() {
  const start = state.weekStart;
  const end = addDaysISO(start, 6);
  const [blocks, goals] = await Promise.all([
    api(`/plans?from=${start}&to=${end}`),
    api(`/goals?week=${start}`),
  ]);
  const today = todayISO();
  const days = Array.from({ length: 7 }, (_, i) => addDaysISO(start, i));
  const view = document.getElementById("view");

  view.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Planer</p>
        <h1>KW ${isoWeek(start)} · ${fmtRange(start, end)}</h1>
        <p class="sub">${plural(blocks.length, "Block", "Blöcke")} geplant · ${goals.filter((g) => g.done).length} von ${goals.length} Zielen erreicht</p>
      </div>
      <div class="head-actions">
        <div class="seg">
          <button class="btn small" data-action="week-prev" aria-label="Vorherige Woche">‹</button>
          <button class="btn small" data-action="week-today">Diese Woche</button>
          <button class="btn small" data-action="week-next" aria-label="Nächste Woche">›</button>
        </div>
        <button class="btn btn-primary" data-action="block-new" data-date="${today}">+ Planblock</button>
      </div>
    </div>

    <div class="planner">
      ${days
        .map((day) => {
          const list = blocks.filter((b) => b.date === day);
          const d = parseISO(day);
          return `<div class="plan-col ${day === today ? "today" : ""}">
            <header><span class="plan-wd">${WD[(d.getDay() + 6) % 7]}</span><span class="plan-date">${d.getDate()}.${pad2(d.getMonth() + 1)}.</span></header>
            <div class="plan-list">
              ${list.map(blockCard).join("")}
              <button class="add-inline" data-action="block-new" data-date="${day}">+ Block</button>
            </div>
          </div>`;
        })
        .join("")}
    </div>

    <section class="card goals">
      <div class="card-head"><h2>Ziele der Woche</h2><span class="count">${goals.filter((g) => g.done).length}/${goals.length}</span></div>
      ${goals.length ? `<ul class="list">${goals.map(goalRow).join("")}</ul>` : empty("Noch keine Ziele für diese Woche.")}
      <form class="inline-form" data-form="goal-add">
        <input name="title" maxlength="140" placeholder="Neues Wochenziel …" required aria-label="Neues Wochenziel">
        <button class="btn" type="submit">Hinzufügen</button>
      </form>
    </section>`;
}

/* ---------------- Ziele 2027 ---------------- */

function yearGoalRow(g, locked) {
  const done = !!g.done;
  const check = locked
    ? `<button class="check" disabled aria-pressed="${done}" aria-label="${done ? "Erreicht" : "Offen"}">${done ? ICONS.check : ""}</button>`
    : `<button class="check" data-action="year-goal-toggle" data-id="${g.id}" data-done="${done ? 1 : 0}" aria-pressed="${done}" aria-label="Erreicht umschalten">${done ? ICONS.check : ""}</button>`;
  return `<li class="task ${done ? "done" : ""}">
    ${check}
    <div class="task-main">
      <span class="task-title">${esc(g.title)}</span>
      ${g.notes ? `<span class="meta">${esc(g.notes.slice(0, 140))}</span>` : ""}
    </div>
    ${
      locked
        ? ""
        : `<div class="row-actions">
            <button class="icon-btn" data-action="year-goal-edit" data-id="${g.id}" title="Bearbeiten">✎</button>
            <button class="icon-btn danger" data-action="year-goal-delete" data-id="${g.id}" title="Löschen">✕</button>
          </div>`
    }
  </li>`;
}

function yearMonthCard(month) {
  const goals = state.yearGoals.filter((g) => Number(g.month) === month);
  const locked = monthLocked(month);
  const done = goals.filter((g) => g.done).length;
  return `<section class="card month-card ${locked ? "locked" : ""}">
    <div class="card-head">
      <h2>${MONTHS[month - 1]}<span class="count">${goals.length ? `${done}/${goals.length}` : "0"}</span></h2>
      ${
        locked
          ? '<span class="lock-tag" title="Der Monat hat begonnen">gesperrt</span>'
          : `<button class="icon-btn month-add" data-action="year-goal-new" data-month="${month}" title="Ziel für ${MONTHS[month - 1]} hinzufügen">+</button>`
      }
    </div>
    ${
      goals.length
        ? `<ul class="list">${goals.map((g) => yearGoalRow(g, locked)).join("")}</ul>`
        : `<p class="empty small-empty">${locked ? "Keine Ziele." : "Noch keine Ziele."}</p>`
    }
  </section>`;
}

async function renderYearGoals() {
  state.yearGoals = await api(`/year-goals?year=${YEAR_GOAL_YEAR}`);
  const goals = state.yearGoals;
  const done = goals.filter((g) => g.done).length;
  const firstOpen = Array.from({ length: 12 }, (_, i) => i + 1).find((m) => !monthLocked(m));
  const view = document.getElementById("view");

  view.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Ziele</p>
        <h1>Ziele ${YEAR_GOAL_YEAR}</h1>
        <p class="sub">${plural(goals.length, "Ziel", "Ziele")} · ${done} erreicht · ${goals.length - done} offen</p>
      </div>
      <div class="head-actions">
        ${firstOpen ? `<button class="btn btn-primary" data-action="year-goal-new" data-month="${firstOpen}">+ Ziel</button>` : ""}
      </div>
    </div>
    <p class="muted small">Nach Monaten sortiert. Hinzufügen, bearbeiten und löschen geht bis zum Anfang des jeweiligen Monats.</p>
    <div class="month-grid">${Array.from({ length: 12 }, (_, i) => yearMonthCard(i + 1)).join("")}</div>`;
}

function openYearGoalDialog(goal = null, month = null) {
  const g = goal || { title: "", notes: "", month: month || 1 };
  openDialog({
    title: goal ? "Ziel bearbeiten" : "Neues Ziel",
    body: `
      <label class="full">Ziel<input name="title" maxlength="160" value="${esc(g.title)}" required placeholder="z. B. 10 km unter 50 Minuten"></label>
      <label>Monat<select name="month" ${goal ? "disabled" : ""}>${MONTHS.map(
        (m, i) =>
          `<option value="${i + 1}" ${Number(g.month) === i + 1 ? "selected" : ""} ${!goal && monthLocked(i + 1) ? "disabled" : ""}>${m} ${YEAR_GOAL_YEAR}</option>`,
      ).join("")}</select></label>
      <label class="full">Notizen<textarea name="notes" rows="3" maxlength="2000" placeholder="Warum, wie, erster Schritt …">${esc(g.notes || "")}</textarea></label>`,
    submit: async (fd) => {
      const payload = { title: fd.get("title"), notes: fd.get("notes") };
      if (goal) await send(`/year-goals/${goal.id}`, "PATCH", payload);
      else await send("/year-goals", "POST", { ...payload, year: YEAR_GOAL_YEAR, month: Number(g.month) });
      toast(goal ? "Ziel aktualisiert" : "Ziel angelegt");
      await renderView();
    },
  });
}

/* ---------------- Training ---------------- */

function exerciseDetails(x) {
  return [
    x.sets ? `${x.sets} Sätze` : "",
    x.reps ? `${x.reps} Wdh.` : "",
    x.duration,
    x.weight,
  ]
    .filter(Boolean)
    .join(" × ");
}

function sessionRow(s) {
  return `<li class="task ${s.done ? "done" : ""}">
    <button class="check" data-action="session-toggle" data-id="${s.id}" data-done="${s.done}" aria-pressed="${!!s.done}" aria-label="Erledigt umschalten">${s.done ? ICONS.check : ""}</button>
    <div class="task-main">
      <span class="task-title">${esc(s.plan_name)}</span>
      <div class="task-meta">
        <span class="meta">${fmtDate(s.date, "short")}${s.time ? ` · ${esc(s.time)}` : ""}</span>
        <span class="chip"><i style="background:${sportMeta(s.plan_sport).color}"></i>${sportMeta(s.plan_sport).label}</span>
        ${s.reminder_minutes ? `<span class="chip bell">🔔 ${esc(reminderLabel(s.reminder_minutes))}</span>` : ""}
        ${s.notes ? `<span class="meta">${esc(s.notes.slice(0, 80))}</span>` : ""}
      </div>
    </div>
    <div class="row-actions">
      <button class="icon-btn" data-action="session-edit" data-id="${s.id}" title="Bearbeiten">✎</button>
      <button class="icon-btn danger" data-action="session-delete" data-id="${s.id}" title="Löschen">✕</button>
    </div>
  </li>`;
}

function workoutTotals(workout) {
  const segments = workout.segments || [];
  if (!segments.length) return { minutes: workout.duration || 0, km: workout.distance || 0 };
  let seconds = 0;
  let km = 0;
  for (const s of segments) {
    if (s.duration_type === "time") seconds += s.duration_seconds || 0;
    else if (s.duration_type === "distance") km += s.distance || 0;
  }
  return {
    minutes: workout.duration || Math.round(seconds / 60),
    km: workout.distance || km,
  };
}

function weekTotals(week) {
  let minutes = 0;
  let km = 0;
  for (const w of week.workouts || []) {
    const t = workoutTotals(w);
    minutes += t.minutes;
    km += t.km;
  }
  return { minutes, km };
}

function planTotals(plan) {
  const exercises = (plan.exercises || []).length;
  const workouts = state.trainingWeeks.reduce(
    (n, w) => n + (w.workouts || []).filter((x) => x.plan_id === plan.id).length,
    0,
  );
  return { exercises, workouts };
}

function weekStartDate(week) {
  const base = weekBaseStart();
  return base && week.position ? addDaysISO(base, (week.position - 1) * 7) : "";
}

function weekBaseStart() {
  const starts = state.trainingPlans.map((p) => p.start_date).filter(Boolean).sort();
  return starts[0] || state.weekStart || "";
}

function findWeek(id) {
  const week = state.trainingWeeks.find((w) => w.id === id);
  return week ? { week } : null;
}

function findWorkout(id) {
  for (const week of state.trainingWeeks) {
    const workout = (week.workouts || []).find((w) => w.id === id);
    if (workout) return { week, workout };
  }
  return null;
}

function findSegment(id) {
  for (const week of state.trainingWeeks) {
    for (const workout of week.workouts || []) {
      const segment = (workout.segments || []).find((s) => s.id === id);
      if (segment) return { week, workout, segment };
    }
  }
  return null;
}

function workoutSessionNotes(w) {
  const t = workoutTotals(w);
  return [
    w.title,
    t.minutes ? `${Math.round(t.minutes)} min` : "",
    t.km ? `${fmtNum(t.km)} km` : "",
    w.intensity,
  ]
    .filter(Boolean)
    .join(" · ");
}

function weeksVolumeChart(weeks) {
  if (!weeks.length) return "";
  const totals = weeks.map((w) => weekTotals(w));
  const maxMinutes = Math.max(...totals.map((t) => t.minutes), 1);
  const maxKm = Math.max(...totals.map((t) => t.km), 1);
  const minutes = totals.reduce((n, t) => n + t.minutes, 0);
  const km = totals.reduce((n, t) => n + t.km, 0);
  return `<div class="vol-chart">
    <div class="vol-head">
      <span class="vol-title">Wochenumfang</span>
      <span class="muted small vol-total">${minutes || km ? `${minutes ? `${fmtHm(minutes)} h` : "–"} · ${km ? `${fmtNum(km)} km` : "–"} gesamt` : "Noch keine Dauer oder Distanz erfasst"}</span>
      <span class="vol-legend">
        <span class="vol-key time"><i></i>Zeit</span>
        <span class="vol-key dist"><i></i>Distanz</span>
      </span>
    </div>
    <div class="vol-bars">
      ${weeks
        .map((w, i) => {
          const t = totals[i];
          const meta = phaseMeta(w.phase);
          const pctTime = t.minutes ? Math.max(8, Math.round((t.minutes / maxMinutes) * 100)) : 3;
          const pctKm = t.km ? Math.max(8, Math.round((t.km / maxKm) * 100)) : 3;
          const timeTip = `Zeit: ${t.minutes ? `${fmtHm(t.minutes)} h` : "nicht erfasst"}`;
          const kmTip = `Distanz: ${t.km ? `${fmtNum(t.km)} km` : "nicht erfasst"}`;
          const tip = `Woche ${i + 1} · ${meta.label} · ${timeTip} · ${kmTip}`;
          return `<div class="vol-col" title="${esc(tip)}">
            <span class="vol-val">${t.minutes ? fmtHm(t.minutes) : ""}</span>
            <span class="vol-pair">
              <span class="vol-track" title="${esc(timeTip)}"><span class="vol-bar vol-bar-time" style="height:${pctTime}%"></span></span>
              <span class="vol-track" title="${esc(kmTip)}"><span class="vol-bar vol-bar-dist" style="height:${pctKm}%"></span></span>
            </span>
            <span class="vol-label">W${i + 1}</span>
            <span class="vol-sub">${t.km ? `${fmtNum(t.km)} km` : ""}</span>
          </div>`;
        })
        .join("")}
    </div>
  </div>`;
}

function segmentDuration(seg) {
  if (seg.duration_type === "distance") return `${fmtNum(seg.distance, 2)} km`;
  if (seg.duration_type === "reps") return `${seg.reps || 0} Wdh.`;
  if (seg.duration_type === "open") return "offen";
  return fmtSegTime(seg.duration_seconds);
}

function segmentChart(segments) {
  const timed = segments.every((s) => s.duration_type === "time" && Number(s.duration_seconds) > 0);
  const weights = segments.map((s) => (timed ? Number(s.duration_seconds) : 1));
  const totalSeconds = segments.reduce(
    (sum, s) => sum + (s.duration_type === "time" ? Number(s.duration_seconds) || 0 : 0),
    0,
  );
  const groups = new Map();
  for (const s of segments) {
    const meta = segmentCategory(s.category);
    const group = groups.get(s.category) || { meta, seconds: 0 };
    if (s.duration_type === "time") group.seconds += Number(s.duration_seconds) || 0;
    groups.set(s.category, group);
  }
  const aria = segments
    .map((s, i) => `${i + 1}. ${segmentCategory(s.category).label}: ${segmentDuration(s)}`)
    .join(", ");
  return `<div class="seg-chart">
    <div class="seg-chart-head">
      <span>Ablauf</span>
      <span class="muted small">${plural(segments.length, "Abschnitt", "Abschnitte")}${totalSeconds ? ` · ${fmtSegTime(totalSeconds)}` : ""}</span>
    </div>
    <div class="seg-track" role="img" aria-label="${esc(`Abschnittsverlauf – ${aria}`)}">
      ${segments
        .map((s, i) => {
          const meta = segmentCategory(s.category);
          const tip = `${meta.label} · ${segmentDuration(s)} · ${sportMeta(s.sport).label}${s.notes ? ` · ${s.notes}` : ""}`;
          return `<span class="seg-block" style="flex:${weights[i]} 1 0;--c:${meta.color}" title="${esc(tip)}"></span>`;
        })
        .join("")}
    </div>
    <div class="seg-legend">
      ${[...groups.values()]
        .map(
          (g) =>
            `<span class="seg-legend-item" style="--c:${g.meta.color}"><i></i>${esc(g.meta.label)}${timed && g.seconds ? ` <span>${fmtSegTime(g.seconds)}</span>` : ""}</span>`,
        )
        .join("")}
    </div>
  </div>`;
}

function segmentRow(seg, index = 0, count = 1) {
  const cat = segmentCategory(seg.category);
  const meta = [segmentDuration(seg)];
  for (const [type, value] of [
    [seg.goal1_type, seg.goal1_value],
    [seg.goal2_type, seg.goal2_value],
  ]) {
    if (type && type !== "none") {
      meta.push(`${SEGMENT_GOALS[type] || "Ziel"}${value ? ` ${value}` : ""}`);
    }
  }
  return `<div class="seg" draggable="true" data-id="${seg.id}" style="--c:${cat.color}">
    <span class="seg-grip" aria-hidden="true">⠿</span>
    <span class="seg-dot"></span>
    <div class="seg-main">
      <span class="seg-title"><strong>${sportMeta(seg.sport).label}</strong><span class="seg-cat">${esc(cat.label)}</span></span>
      <span class="seg-meta">${meta.map(esc).join(" · ")}</span>
      ${seg.notes ? `<span class="seg-note">${esc(seg.notes)}</span>` : ""}
    </div>
    <div class="row-actions">
      <button class="icon-btn" data-action="segment-move" data-id="${seg.id}" data-dir="up" title="Nach oben" ${index === 0 ? "disabled" : ""}>▲</button>
      <button class="icon-btn" data-action="segment-move" data-id="${seg.id}" data-dir="down" title="Nach unten" ${index === count - 1 ? "disabled" : ""}>▼</button>
      <button class="icon-btn" data-action="segment-edit" data-id="${seg.id}" title="Bearbeiten">✎</button>
      <button class="icon-btn danger" data-action="segment-delete" data-id="${seg.id}" title="Löschen">✕</button>
    </div>
  </div>`;
}

function workoutRow(w) {
  const t = workoutTotals(w);
  const plan = state.trainingPlans.find((p) => p.id === w.plan_id) || null;
  const details = [
    plan ? plan.name : "",
    t.minutes ? fmtMinutes(t.minutes) : "",
    t.km ? `${fmtNum(t.km)} km` : "",
    workoutPace(w.sport, t.minutes, t.km),
  ].filter(Boolean);
  const segments = w.segments || [];
  return `<div class="wo-wrap">
    <div class="wo" style="--c:${sportMeta(w.sport).color}">
      <span class="wo-dot"></span>
      <div class="wo-main">
        <strong>${esc(w.title)}</strong>
        <span class="wo-meta">${details.length ? details.map(esc).join(" · ") : "Ohne Angaben"}</span>
        ${w.intensity ? `<span class="wo-intensity">${esc(w.intensity)}</span>` : ""}
        ${w.notes ? `<span class="wo-note">${esc(w.notes)}</span>` : ""}
      </div>
      <div class="row-actions">
        <button class="icon-btn" data-action="workout-schedule" data-id="${w.id}" title="Auf einen Kalendertag legen">${ICONS.calendar}</button>
        <button class="icon-btn" data-action="workout-edit" data-id="${w.id}" title="Bearbeiten">✎</button>
        <button class="icon-btn danger" data-action="workout-delete" data-id="${w.id}" title="Löschen">✕</button>
      </div>
    </div>
    ${segments.length ? segmentChart(segments) : ""}
    <details class="segs" data-workout="${w.id}" ${state.openSegments.has(w.id) ? "open" : ""}>
      <summary>${segments.length ? plural(segments.length, "Abschnitt", "Abschnitte") : "Abschnitte hinzufügen"}</summary>
      ${
        segments.length
          ? `<div class="seg-list">${segments.map((s, i) => segmentRow(s, i, segments.length)).join("")}</div>`
          : `<p class="muted small seg-empty">Noch keine Abschnitte – z. B. Aufwärmen, Intervalle, Abkühlen.</p>`
      }
      <button class="link seg-add" data-action="segment-new" data-workout="${w.id}" data-sport="${w.sport}">+ Abschnitt</button>
    </details>
  </div>`;
}

function weekDayRows(week) {
  const start = weekStartDate(week);
  return Array.from({ length: 7 }, (_, day) => {
    const list = (week.workouts || []).filter((w) => w.day === day);
    const date = start ? addDaysISO(start, day) : "";
    return `<div class="wd ${list.length ? "has" : ""}">
      <div class="wd-name">${WD[day]}${date ? `<span>${fmtDate(date, "day")}</span>` : ""}</div>
      <div class="wd-body">
        ${
          list.length
            ? list.map(workoutRow).join("")
            : `<button class="wd-add" data-action="workout-new" data-week="${week.id}" data-day="${day}">+ Einheit</button>`
        }
      </div>
    </div>`;
  }).join("");
}

function weekCard(week, i) {
  const t = weekTotals(week);
  const meta = phaseMeta(week.phase);
  const start = weekStartDate(week);
  const range = start ? `${fmtDate(start, "day")}–${fmtDate(addDaysISO(start, 6), "day")}` : "";
  const open = !state.collapsedWeeks.has(week.id);
  return `<article class="week ${open ? "open" : ""}">
    <header class="week-head">
      <button class="week-toggle" data-action="week-toggle" data-id="${week.id}" aria-expanded="${open}" title="${open ? "Einklappen" : "Aufklappen"}">
        <span class="plan-caret" aria-hidden="true">${ICONS.chevron}</span>
        <span class="week-title">
          <span class="week-no">W${i + 1}</span>
          <strong>Woche ${i + 1}</strong>
          <span class="phase-chip" style="--c:${meta.color}">${meta.label}</span>
          ${range ? `<span class="week-range">${range}</span>` : ""}
        </span>
      </button>
      <div class="week-side">
        <span class="week-sum">${t.minutes ? `${fmtHm(t.minutes)} h` : "–"}${t.km ? ` · ${fmtNum(t.km)} km` : ""}</span>
        <div class="row-actions">
          <button class="btn small" data-action="week-schedule" data-id="${week.id}" title="Einheiten dieser Woche in den Kalender legen">Einplanen</button>
          <button class="icon-btn" data-action="week-edit" data-id="${week.id}" title="Woche bearbeiten">✎</button>
          <button class="icon-btn" data-action="week-move" data-id="${week.id}" data-dir="up" title="Nach oben" ${i === 0 ? "disabled" : ""}>▲</button>
          <button class="icon-btn" data-action="week-move" data-id="${week.id}" data-dir="down" title="Nach unten" ${i === state.trainingWeeks.length - 1 ? "disabled" : ""}>▼</button>
          <button class="icon-btn danger" data-action="week-delete" data-id="${week.id}" title="Löschen">✕</button>
        </div>
      </div>
    </header>
    <div class="week-body">
      ${week.focus ? `<p class="week-focus">${esc(week.focus)}</p>` : ""}
      <div class="week-days">${weekDayRows(week)}</div>
    </div>
  </article>`;
}

function planItem(plan) {
  const open = plan.id === state.trainingPlanId;
  const exercises = (plan.exercises || []).length;
  return `<article class="plan-item ${open ? "active" : ""}">
    <div class="plan-head">
      <button class="plan-pick" data-action="training-select" data-id="${plan.id}" aria-expanded="${open}" title="${open ? "Einklappen" : "Aufklappen"}">
        <span class="plan-caret" aria-hidden="true">${ICONS.chevron}</span>
        <span class="plan-label">
          <strong>${esc(plan.name)}</strong>
          <span class="muted small"><i class="sport-dot" style="background:${sportMeta(plan.sport).color}"></i>${sportMeta(plan.sport).label} · ${plural(exercises, "Übung", "Übungen")}</span>
        </span>
      </button>
      <div class="row-actions">
        <button class="icon-btn" data-action="training-edit" data-id="${plan.id}" title="Bearbeiten">✎</button>
        <button class="icon-btn danger" data-action="training-delete" data-id="${plan.id}" title="Löschen">✕</button>
      </div>
    </div>
    ${open ? `<div class="plan-body">${planDetail(plan)}</div>` : ""}
  </article>`;
}

function planDetail(plan) {
  const totals = planTotals(plan);
  const exercises = plan.exercises || [];
  return `<div class="plan-tools">
      <button class="btn small" data-action="session-new" data-id="${plan.id}">Einzeltraining</button>
      <button class="btn btn-primary small" data-action="exercise-new" data-id="${plan.id}">+ Übung</button>
    </div>
    ${plan.notes ? `<p class="muted small plan-notes">${esc(plan.notes)}</p>` : ""}
    <div class="plan-facts">
      <span class="fact"><span class="fact-label">Übungen</span><strong>${totals.exercises}</strong></span>
      <span class="fact"><span class="fact-label">Geplante Einheiten</span><strong>${totals.workouts}</strong></span>
      <span class="fact"><span class="fact-label">Start</span><strong>${plan.start_date ? fmtDate(plan.start_date, "short") : "–"}</strong></span>
    </div>
    <div class="card-head ex-head">
      <h2>Übungen <span class="muted small">optional, z. B. für Kraft</span></h2>
    </div>
    ${
      exercises.length
        ? `<ul class="ex-list">${exercises
            .map(
              (x, i) => `<li class="ex">
                <span class="ex-index">${i + 1}</span>
                <div class="ex-main">
                  <strong>${esc(x.name)}</strong>
                  <span class="muted small">${esc(exerciseDetails(x)) || "Ohne Angaben"}</span>
                  ${x.notes ? `<p class="entry-notes">${esc(x.notes)}</p>` : ""}
                </div>
                <div class="row-actions">
                  <button class="icon-btn" data-action="exercise-move" data-id="${x.id}" data-dir="up" title="Nach oben" ${i === 0 ? "disabled" : ""}>▲</button>
                  <button class="icon-btn" data-action="exercise-move" data-id="${x.id}" data-dir="down" title="Nach unten" ${i === exercises.length - 1 ? "disabled" : ""}>▼</button>
                  <button class="icon-btn" data-action="exercise-edit" data-id="${x.id}" title="Bearbeiten">✎</button>
                  <button class="icon-btn danger" data-action="exercise-delete" data-id="${x.id}" title="Löschen">✕</button>
                </div>
              </li>`,
            )
            .join("")}</ul>`
        : `<p class="muted small">Keine Übungen hinterlegt.</p>`
    }`;
}

function targetRow(target) {
  return `<div class="target-row">
    <span class="target-type">${SEGMENT_GOALS[target.type] || target.type}</span>
    <strong>${esc(target.name)}</strong>
    <span class="target-value">${esc(target.value)}</span>
    <div class="row-actions">
      <button class="icon-btn" data-action="target-edit" data-id="${target.id}" title="Bearbeiten">✎</button>
      <button class="icon-btn danger" data-action="target-delete" data-id="${target.id}" title="Löschen">✕</button>
    </div>
  </div>`;
}

function openTargetDialog(target = null) {
  const t = target || { name: "", type: "herzfrequenz", value: "" };
  openDialog({
    title: target ? "Ziel bearbeiten" : "Neues Ziel",
    body: `
      <label class="full">Name<input name="name" maxlength="60" value="${esc(t.name)}" required placeholder="z. B. HF Zone 2"></label>
      <label>Typ<select name="type">${Object.entries(SEGMENT_GOALS)
        .filter(([value]) => value !== "none")
        .map(
          ([value, label]) =>
            `<option value="${value}" ${t.type === value ? "selected" : ""}>${label}</option>`,
        )
        .join("")}</select></label>
      <label>Zielwert<input name="value" maxlength="80" value="${esc(t.value)}" required placeholder="z. B. 130–145 bpm"></label>`,
    submit: async (fd) => {
      const payload = { name: fd.get("name"), type: fd.get("type"), value: fd.get("value") };
      if (target) await send(`/targets/${target.id}`, "PATCH", payload);
      else await send("/targets", "POST", payload);
      toast(target ? "Ziel aktualisiert" : "Ziel angelegt");
      await renderView();
    },
  });
}

async function loadTraining() {
  const data = await api("/training");
  state.trainingPlans = Array.isArray(data) ? data : data.plans || [];
  state.trainingWeeks = Array.isArray(data) ? [] : data.weeks || [];
  return data;
}

async function renderTraining() {
  await loadTraining();
  const plans = state.trainingPlans;
  const weeks = state.trainingWeeks;
  const sessions = await api(`/training-sessions?from=${todayISO()}&to=${addDaysISO(todayISO(), 90)}`);
  const targets = await api("/targets");
  state.trainingSessions = sessions;
  state.targets = targets;
  if (!plans.some((p) => p.id === state.trainingPlanId)) state.trainingPlanId = null;
  const view = document.getElementById("view");

  view.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Training</p>
        <h1>Training</h1>
        <p class="sub">${plural(weeks.length, "Woche", "Wochen")} · ${plural(plans.length, "Trainingsplan", "Trainingspläne")}</p>
      </div>
      <div class="head-actions">
        <button class="btn btn-primary" data-action="week-new">+ Woche</button>
        <button class="btn" data-action="training-new">+ Trainingsplan</button>
      </div>
    </div>
    <div class="tabs training-tabs" role="tablist">
      <button class="tab ${state.trainingTab === "wochen" ? "active" : ""}" role="tab" aria-selected="${state.trainingTab === "wochen"}" data-action="training-tab" data-tab="wochen">Wochen<span class="count">${weeks.length}</span></button>
      <button class="tab ${state.trainingTab === "plans" ? "active" : ""}" role="tab" aria-selected="${state.trainingTab === "plans"}" data-action="training-tab" data-tab="plans">Trainingsplan<span class="count">${plans.length}</span></button>
    </div>
    <div class="tab-panels" data-tab="${state.trainingTab}">
      <section class="card tab-panel" data-panel="wochen">
        <div class="card-head"><h2>Wochen</h2><span class="count">${weeks.length}</span></div>
        <p class="muted small plan-hint">Eine Wochenplanung für alle Trainingspläne – jede Einheit wählt ihren Plan selbst.</p>
        ${weeksVolumeChart(weeks)}
        ${weeks.length ? `<div class="weeks">${weeks.map((w, i) => weekCard(w, i)).join("")}</div>` : empty("Noch keine Woche. Lege mit „+ Woche“ den Rahmen fest.")}
      </section>
      <section class="card tab-panel" data-panel="plans">
        <div class="card-head"><h2>Deine Trainingspläne</h2><span class="count">${plans.length}</span></div>
        <p class="muted small plan-hint">Plan antippen für Übungen und Notizen.</p>
        ${plans.length ? `<div class="plan-strip">${plans.map(planItem).join("")}</div>` : empty("Noch kein Trainingsplan. Starte mit „+ Trainingsplan“.")}
      </section>
    </div>
    <section class="card">
      <div class="card-head">
        <h2>Ziel-Bibliothek</h2>
        <button class="btn small" data-action="target-new">+ Ziel</button>
      </div>
      <p class="muted small">Eigene Zonen und Zielwerte – erscheinen im Abschnitts-Dialog unter „Aus Bibliothek“.</p>
      ${
        targets.length
          ? `<div class="target-list">${targets.map(targetRow).join("")}</div>`
          : empty("Noch keine Ziele. Lege z. B. „HF Zone 2“ mit 130–145 bpm an.")
      }
    </section>
    <section class="card">
      <div class="card-head">
        <h2>Geplante Einheiten</h2>
        <div class="head-actions">
          <span class="count">${sessions.length}</span>
          <button class="btn small" data-action="session-new">+ Einplanen</button>
        </div>
      </div>
      ${sessions.length ? `<ul class="list">${sessions.map(sessionRow).join("")}</ul>` : empty("Noch keine Einheit geplant. Lege einen Plan auf einen Tag.")}
    </section>`;
}

function openTrainingDialog(plan = null) {
  const p = plan || { name: "", notes: "" };
  openDialog({
    title: plan ? "Trainingsplan bearbeiten" : "Neuer Trainingsplan",
    body: `
      <label class="full">Name<input name="name" maxlength="120" value="${esc(p.name)}" required placeholder="z. B. Push / Pull / Beine"></label>
      <label class="full">Sportart<select name="sport">${Object.entries(SPORTS)
        .map(
          ([value, meta]) =>
            `<option value="${value}" ${(p.sport || "kraft") === value ? "selected" : ""}>${meta.label}</option>`,
        )
        .join("")}</select></label>
      <label class="full">Startdatum (optional)<input type="date" name="start_date" value="${esc(p.start_date || "")}" title="Wochenstart für die Zuordnung zu Kalendertagen"></label>
      <label class="full">Notizen<textarea name="notes" rows="3" maxlength="2000" placeholder="Ziel, Rhythmus, Hinweise …">${esc(p.notes || "")}</textarea></label>`,
    submit: async (fd) => {
      const payload = {
        name: fd.get("name"),
        sport: fd.get("sport"),
        start_date: fd.get("start_date"),
        notes: fd.get("notes"),
      };
      if (plan) {
        await send(`/training/${plan.id}`, "PATCH", payload);
      } else {
        const created = await send("/training", "POST", payload);
        state.trainingPlanId = created.id;
      }
      toast(plan ? "Plan aktualisiert" : "Trainingsplan angelegt");
      await renderView();
    },
  });
}

async function openExerciseDialog(exercise = null, planId = null) {
  if (!state.trainingPlans.length) await loadTraining();
  const plans = state.trainingPlans;
  if (!plans.length) {
    toast("Lege zuerst einen Trainingsplan an.", "err");
    return;
  }
  const x = exercise || {
    name: "",
    sets: "",
    reps: "",
    weight: "",
    notes: "",
    plan_id: planId || state.trainingPlanId || plans[0].id,
  };

  openDialog({
    title: exercise ? "Übung bearbeiten" : "Neue Übung",
    body: `
      <label class="full">Übung<input name="name" maxlength="120" value="${esc(x.name)}" required placeholder="z. B. Bankdrücken"></label>
      <label>Sätze<input name="sets" maxlength="24" value="${esc(x.sets)}" placeholder="3"></label>
      <label>Wiederholungen<input name="reps" maxlength="24" value="${esc(x.reps)}" placeholder="8–10"></label>
      <label>Dauer<input name="duration" maxlength="24" value="${esc(x.duration || "")}" placeholder="z. B. 60 s"></label>
      <label>Gewicht / Widerstand<input name="weight" maxlength="24" value="${esc(x.weight)}" placeholder="60 kg"></label>
      <label>Trainingsplan<select name="plan_id">${plans
        .map(
          (p) =>
            `<option value="${p.id}" ${String(p.id) === String(x.plan_id) ? "selected" : ""}>${esc(p.name)}</option>`,
        )
        .join("")}</select></label>
      <label class="full">Notizen<textarea name="notes" rows="2" maxlength="1000">${esc(x.notes || "")}</textarea></label>`,
    submit: async (fd) => {
      const targetPlan = Number(fd.get("plan_id"));
      const payload = {
        name: fd.get("name"),
        sets: fd.get("sets"),
        reps: fd.get("reps"),
        duration: fd.get("duration"),
        weight: fd.get("weight"),
        notes: fd.get("notes"),
        plan_id: targetPlan,
      };
      if (exercise) await send(`/exercises/${exercise.id}`, "PATCH", payload);
      else await send(`/training/${targetPlan}/exercises`, "POST", payload);
      state.trainingPlanId = targetPlan;
      toast(exercise ? "Übung aktualisiert" : "Übung hinzugefügt");
      await renderView();
    },
  });
}

function openWeekDialog(week = null) {
  const w = week || { phase: "basis", focus: "" };
  openDialog({
    title: week ? "Woche bearbeiten" : "Neue Woche",
    body: `
      <label>Phase<select name="phase">${Object.entries(PHASES)
        .map(
          ([value, meta]) =>
            `<option value="${value}" ${w.phase === value ? "selected" : ""}>${meta.label}</option>`,
        )
        .join("")}</select></label>
      <label class="full">Schwerpunkt (optional)<input name="focus" maxlength="160" value="${esc(w.focus || "")}" placeholder="z. B. Umfang aufbauen, lange Läufe"></label>
      <p class="muted small full">Gilt für deine ganze Woche. Die Einheiten darin können zu jedem Trainingsplan gehören.</p>`,
    submit: async (fd) => {
      const payload = { phase: fd.get("phase"), focus: fd.get("focus") };
      if (week) await send(`/weeks/${week.id}`, "PATCH", payload);
      else await send("/weeks", "POST", payload);
      toast(week ? "Woche aktualisiert" : "Woche angelegt");
      await renderView();
    },
  });
}

async function openWorkoutDialog(workout = null, { weekId = null, day = 0 } = {}) {
  if (!state.trainingPlans.length) await loadTraining();
  const plans = state.trainingPlans;
  if (!plans.length) {
    toast("Lege zuerst einen Trainingsplan an.", "err");
    return;
  }
  const plan = plans.find((p) => p.id === Number(workout && workout.plan_id)) || plans[0];
  const w = workout || {
    day,
    sport: plan.sport,
    title: "",
    duration: "",
    distance: "",
    intensity: "",
    notes: "",
  };
  const targetWeek = workout ? workout.week_id : Number(weekId);

  openDialog({
    title: workout ? "Einheit bearbeiten" : "Neue Einheit",
    body: `
      <label class="full">Titel<input name="title" maxlength="120" value="${esc(w.title)}" required placeholder="z. B. Intervalltraining 6 × 800 m"></label>
      <label class="full">Trainingsplan<select name="plan_id">${plans
        .map(
          (p) =>
            `<option value="${p.id}" ${p.id === plan.id ? "selected" : ""}>${esc(p.name)} · ${sportMeta(p.sport).label}</option>`,
        )
        .join("")}</select></label>
      <label>Tag<select name="day">${WD_LONG.map(
        (label, i) => `<option value="${i}" ${Number(w.day) === i ? "selected" : ""}>${label}</option>`,
      ).join("")}</select></label>
      <label>Sportart<select name="sport">${Object.entries(SPORTS)
        .map(
          ([value, meta]) =>
            `<option value="${value}" ${(w.sport || "kraft") === value ? "selected" : ""}>${meta.label}</option>`,
        )
        .join("")}</select></label>
      <label>Dauer (min)<input type="number" name="duration" min="0" max="1440" step="5" value="${w.duration || ""}" placeholder="45"></label>
      <label>Distanz (km)<input type="number" name="distance" min="0" max="2000" step="0.1" value="${w.distance || ""}" placeholder="8"></label>
      <p class="muted small full">Dauer und Distanz sind optional – ohne Angabe zählen die Abschnitte.</p>
      <label class="full">Intensität / Zone<input name="intensity" maxlength="80" value="${esc(w.intensity || "")}" placeholder="z. B. Locker (Zone 2)"></label>
      <label class="full">Notizen<textarea name="notes" rows="2" maxlength="1000">${esc(w.notes || "")}</textarea></label>`,
    submit: async (fd) => {
      const payload = {
        plan_id: Number(fd.get("plan_id")),
        day: Number(fd.get("day")),
        sport: fd.get("sport"),
        title: fd.get("title"),
        duration: Number(fd.get("duration")) || 0,
        distance: Number(fd.get("distance")) || 0,
        intensity: fd.get("intensity"),
        notes: fd.get("notes"),
      };
      if (workout) await send(`/workouts/${workout.id}`, "PATCH", payload);
      else await send(`/weeks/${targetWeek}/workouts`, "POST", payload);
      toast(workout ? "Einheit aktualisiert" : "Einheit hinzugefügt");
      await renderView();
    },
  });
}

function openSegmentDialog(segment = null, { workoutId = null, sport = null } = {}) {
  const s = segment || {
    sport: sport || "kraft",
    category: "none",
    notes: "",
    duration_type: "time",
    duration_seconds: 1200,
    distance: "",
    reps: "",
    goal1_type: "none",
    goal1_value: "",
    goal2_type: "none",
    goal2_value: "",
  };
  const secs = Number(s.duration_seconds) || 0;
  const hh = Math.floor(secs / 3600);
  const mm = Math.floor((secs % 3600) / 60);
  const ss = secs % 60;
  const targetWorkout = Number(workoutId || segment?.workout_id);
  const goalOptions = (value) =>
    Object.entries(SEGMENT_GOALS)
      .map(
        ([v, label]) => `<option value="${v}" ${value === v ? "selected" : ""}>${label}</option>`,
      )
      .join("");
  const presetOptions = (type, value) => {
    const list = type && type !== "none" ? state.targets.filter((t) => t.type === type) : [];
    const matched = list.find((t) => t.value === value);
    return (
      `<option value="">Eigener Wert</option>` +
      list
        .map(
          (t) =>
            `<option value="${t.id}" ${matched && matched.id === t.id ? "selected" : ""}>${esc(t.name)} · ${esc(t.value)}</option>`,
        )
        .join("")
    );
  };

  openDialog({
    title: segment ? "Abschnitt bearbeiten" : "Abschnitt hinzufügen",
    body: `
      <div class="seg-form full">
        <h3 class="seg-section">Abschnittsinfo</h3>
        <label>Abschnittstyp<select name="seg_sport">${Object.entries(SPORTS)
          .map(
            ([v, meta]) =>
              `<option value="${v}" ${(s.sport || "kraft") === v ? "selected" : ""}>${meta.label}</option>`,
          )
          .join("")}</select></label>
        <label>Kategorie<span class="seg-cat-row"><span class="cat-swatch" data-cat-swatch style="background:${segmentCategory(s.category || "none").color}"></span><select name="category">${Object.entries(
          SEGMENT_CATEGORIES,
        )
          .map(
            ([v, meta]) =>
              `<option value="${v}" ${(s.category || "none") === v ? "selected" : ""}>${meta.label}</option>`,
          )
          .join("")}</select></span></label>
        <label>Notizen<textarea name="notes" maxlength="200" rows="2" placeholder="Abschnittsnotizen hinzufügen">${esc(s.notes || "")}</textarea><span class="seg-count">${(s.notes || "").length}/200</span></label>

        <h3 class="seg-section">Dauer</h3>
        <div class="seg-duration">
          <label>Typ<select name="duration_type">${Object.entries(SEGMENT_DURATIONS)
            .map(
              ([v, label]) =>
                `<option value="${v}" ${(s.duration_type || "time") === v ? "selected" : ""}>${label}</option>`,
            )
            .join("")}</select></label>
          <label data-dur="time">Zeit<span class="seg-time-parts">
            <input type="number" name="dur_h" min="0" max="23" value="${hh}" aria-label="Stunden"><span>:</span>
            <input type="number" name="dur_m" min="0" max="59" value="${mm}" aria-label="Minuten"><span>:</span>
            <input type="number" name="dur_s" min="0" max="59" value="${ss}" aria-label="Sekunden">
          </span></label>
          <label data-dur="distance">Distanz (km)<input type="number" name="seg_distance" min="0" max="2000" step="0.1" value="${s.distance || ""}" placeholder="0"></label>
          <label data-dur="reps">Wiederholungen<input type="number" name="seg_reps" min="0" max="1000" step="1" value="${s.reps || ""}" placeholder="12"></label>
        </div>

        <h3 class="seg-section">Primäres Ziel</h3>
        <div class="seg-goal">
          <label>Typ<select name="goal1_type">${goalOptions(s.goal1_type || "none")}</select></label>
          <label data-preset="1" ${(s.goal1_type || "none") === "none" ? "hidden" : ""}>Aus Bibliothek<select name="goal1_preset">${presetOptions(s.goal1_type, s.goal1_value)}</select></label>
          <label data-goal="1" ${(s.goal1_type || "none") === "none" ? "hidden" : ""}>Zielwert<input name="goal1_value" maxlength="80" value="${esc(s.goal1_value || "")}" placeholder="${esc(GOAL_HINTS[s.goal1_type] || "")}"></label>
        </div>

        <h3 class="seg-section">Sekundäres Ziel</h3>
        <div class="seg-goal">
          <label>Typ<select name="goal2_type">${goalOptions(s.goal2_type || "none")}</select></label>
          <label data-preset="2" ${(s.goal2_type || "none") === "none" ? "hidden" : ""}>Aus Bibliothek<select name="goal2_preset">${presetOptions(s.goal2_type, s.goal2_value)}</select></label>
          <label data-goal="2" ${(s.goal2_type || "none") === "none" ? "hidden" : ""}>Zielwert<input name="goal2_value" maxlength="80" value="${esc(s.goal2_value || "")}" placeholder="${esc(GOAL_HINTS[s.goal2_type] || "")}"></label>
        </div>
      </div>`,
    submit: async (fd) => {
      const durationType = fd.get("duration_type");
      const hours = Math.min(23, Math.max(0, Number(fd.get("dur_h")) || 0));
      const minutes = Math.min(59, Math.max(0, Number(fd.get("dur_m")) || 0));
      const seconds = Math.min(59, Math.max(0, Number(fd.get("dur_s")) || 0));
      const payload = {
        sport: fd.get("seg_sport"),
        category: fd.get("category"),
        notes: fd.get("notes"),
        duration_type: durationType,
        duration_seconds: durationType === "time" ? hours * 3600 + minutes * 60 + seconds : 0,
        distance: durationType === "distance" ? Number(fd.get("seg_distance")) || 0 : 0,
        reps: durationType === "reps" ? Number(fd.get("seg_reps")) || 0 : 0,
        goal1_type: fd.get("goal1_type"),
        goal1_value: fd.get("goal1_type") === "none" ? "" : fd.get("goal1_value"),
        goal2_type: fd.get("goal2_type"),
        goal2_value: fd.get("goal2_type") === "none" ? "" : fd.get("goal2_value"),
      };
      if (segment) await send(`/segments/${segment.id}`, "PATCH", payload);
      else await send(`/workouts/${targetWorkout}/segments`, "POST", payload);
      state.openSegments.add(targetWorkout);
      toast(segment ? "Abschnitt aktualisiert" : "Abschnitt hinzugefügt");
      await renderView();
    },
    after: (form) => {
      const duration = form.querySelector('[name="duration_type"]');
      const syncDuration = () => {
        form.querySelectorAll("[data-dur]").forEach((el) => {
          el.hidden = el.dataset.dur !== duration.value;
        });
      };
      duration.addEventListener("change", syncDuration);
      syncDuration();

      for (const n of ["1", "2"]) {
        const type = form.querySelector(`[name="goal${n}_type"]`);
        const presetRow = form.querySelector(`[data-preset="${n}"]`);
        const preset = form.querySelector(`[name="goal${n}_preset"]`);
        const row = form.querySelector(`[data-goal="${n}"]`);
        const value = row.querySelector("input");
        const rebuildPresets = () => {
          const list = state.targets.filter((t) => t.type === type.value);
          preset.innerHTML =
            `<option value="">Eigener Wert</option>` +
            list
              .map((t) => `<option value="${t.id}">${esc(t.name)} · ${esc(t.value)}</option>`)
              .join("");
        };
        const syncGoal = () => {
          const off = type.value === "none";
          row.hidden = off;
          presetRow.hidden = off;
          value.placeholder = GOAL_HINTS[type.value] || "z. B. Zone 2";
        };
        type.addEventListener("change", () => {
          rebuildPresets();
          syncGoal();
        });
        preset.addEventListener("change", () => {
          const target = state.targets.find((t) => String(t.id) === preset.value);
          if (target) value.value = target.value;
        });
        syncGoal();
      }

      const category = form.querySelector('[name="category"]');
      const catSwatch = form.querySelector("[data-cat-swatch]");
      category.addEventListener("change", () => {
        catSwatch.style.background = segmentCategory(category.value).color;
      });

      const notes = form.querySelector('[name="notes"]');
      const counter = form.querySelector(".seg-count");
      notes.addEventListener("input", () => {
        counter.textContent = `${notes.value.length}/200`;
      });
    },
  });
}

async function openSessionDialog({ date = null, session = null, planId = null, notes = "" } = {}) {
  if (!state.trainingPlans.length) await loadTraining();
  const plans = state.trainingPlans;
  if (!plans.length) {
    toast("Lege zuerst einen Trainingsplan an.", "err");
    return;
  }
  const s = session || {
    plan_id: planId || state.trainingPlanId || plans[0].id,
    date: date || (state.view === "calendar" ? state.selectedDate : todayISO()),
    time: "",
    notes,
  };

  openDialog({
    title: session ? "Trainingseinheit bearbeiten" : "Training einplanen",
    body: `
      <label class="full">Trainingsplan<select name="plan_id">${plans
        .map(
          (p) =>
            `<option value="${p.id}" ${String(p.id) === String(s.plan_id) ? "selected" : ""}>${esc(p.name)}</option>`,
        )
        .join("")}</select></label>
      <label>Datum<input type="date" name="date" value="${esc(s.date)}" required></label>
      <label>Uhrzeit<input type="time" name="time" value="${esc(s.time || "")}"></label>
      ${reminderHtml(s.reminder_minutes)}
      <label class="full">Notizen<textarea name="notes" rows="2" maxlength="1000">${esc(s.notes || "")}</textarea></label>`,
    submit: async (fd) => {
      const payload = {
        plan_id: Number(fd.get("plan_id")),
        date: fd.get("date"),
        time: fd.get("time"),
        notes: fd.get("notes"),
        reminder_minutes: readReminder(fd),
      };
      if (session) await send(`/training-sessions/${session.id}`, "PATCH", payload);
      else await send("/training-sessions", "POST", payload);
      toast(session ? "Einheit aktualisiert" : "Training eingeplant");
      await renderView();
    },
  });
}

/* ---------------- Todos ---------------- */

function filteredTasks() {
  const today = todayISO();
  let list = state.tasksCache;
  if (state.taskFilter === "open") list = list.filter((t) => !t.done);
  else if (state.taskFilter === "today")
    list = list.filter((t) => !t.done && t.due_date && t.due_date <= today);
  else if (state.taskFilter === "done") list = list.filter((t) => t.done);

  if (state.taskCategory !== "all")
    list = list.filter((t) => String(t.category_id) === state.taskCategory);

  if (state.taskQuery) {
    const q = state.taskQuery.toLowerCase();
    list = list.filter((t) => `${t.title} ${t.notes}`.toLowerCase().includes(q));
  }
  return list;
}

async function renderTodos() {
  state.tasksCache = await api("/tasks");
  const view = document.getElementById("view");
  const open = state.tasksCache.filter((t) => !t.done).length;
  const done = state.tasksCache.length - open;

  view.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">Todos</p><h1>Aufgaben</h1><p class="sub">${open} offen · ${done} erledigt</p></div>
      <div class="head-actions"><button class="btn" data-action="task-new">+ Aufgabe</button></div>
    </div>

    <section class="card">
      <form class="quick-add" data-form="task-add" style="margin-bottom:16px">
        <input name="title" maxlength="160" placeholder="Neue Aufgabe …" required aria-label="Neue Aufgabe">
        <input name="due_date" type="date" aria-label="Fällig am">
        <select name="priority" aria-label="Priorität">
          <option value="normal">Normal</option>
          <option value="high">Hoch</option>
          <option value="low">Niedrig</option>
        </select>
        <select name="category_id" aria-label="Kategorie">${categoryOptions("")}</select>
        <button class="btn btn-primary" type="submit">Hinzufügen</button>
      </form>

      <div class="filters" style="margin-bottom:14px">
        <div class="chips">
          ${[
            ["open", "Offen"],
            ["today", "Heute"],
            ["done", "Erledigt"],
            ["all", "Alle"],
          ]
            .map(
              ([v, label]) =>
                `<button class="filter-chip ${state.taskFilter === v ? "active" : ""}" data-action="task-filter" data-value="${v}">${label}</button>`,
            )
            .join("")}
        </div>
        <select data-role="task-cat" aria-label="Nach Kategorie filtern">
          <option value="all">Alle Kategorien</option>
          ${state.categories
            .map(
              (c) =>
                `<option value="${c.id}" ${String(c.id) === state.taskCategory ? "selected" : ""}>${esc(c.name)}</option>`,
            )
            .join("")}
        </select>
        <input type="search" data-role="task-search" value="${esc(state.taskQuery)}" placeholder="Suchen …" aria-label="Aufgaben durchsuchen">
      </div>

      <div id="task-list"></div>
    </section>`;

  renderTaskList();
}

function renderTaskList() {
  const el = document.getElementById("task-list");
  if (!el) return;
  const list = filteredTasks();
  el.innerHTML = list.length
    ? `<ul class="list">${list.map(taskRow).join("")}</ul>`
    : empty("Keine Aufgaben in dieser Ansicht.");
}

/* ---------------- Verwaltung ---------------- */

const TYPE_LABEL = {
  event: "Termin",
  plan: "Planblock",
  task: "Aufgabe",
  goal: "Ziel",
  training: "Trainingsplan",
  exercise: "Übung",
  workout: "Einheit im Plan",
  session: "Trainingseinheit",
};

function allRows() {
  const { events, tasks, plans, goals } = state.entries;
  const rows = [];
  for (const e of events)
    rows.push({
      type: "event",
      id: e.id,
      title: e.title,
      date: e.date,
      detail: e.all_day ? "ganztägig" : [e.start_time, e.end_time].filter(Boolean).join("–"),
      category: e.category_name,
      color: e.category_color,
      status: "Termin",
    });
  for (const p of plans)
    rows.push({
      type: "plan",
      id: p.id,
      title: p.title,
      date: p.date,
      detail: `${p.start_time}–${p.end_time} · ${kindLabel(p.kind)}`,
      category: p.category_name,
      color: p.category_color,
      status: kindLabel(p.kind),
    });
  for (const t of tasks)
    rows.push({
      type: "task",
      id: t.id,
      title: t.title,
      date: t.due_date || (t.created_at || "").slice(0, 10),
      detail: PRIORITIES[t.priority] || "Normal",
      category: t.category_name,
      color: t.category_color,
      status: t.done ? "erledigt" : "offen",
      done: !!t.done,
    });
  for (const g of goals)
    rows.push({
      type: "goal",
      id: g.id,
      title: g.title,
      date: g.week_start,
      detail: "Wochenziel",
      category: null,
      color: null,
      status: g.done ? "erreicht" : "offen",
      done: !!g.done,
    });
  for (const p of state.entries.training || [])
    rows.push({
      type: "training",
      id: p.id,
      title: p.name,
      date: (p.created_at || "").slice(0, 10),
      detail: `${sportMeta(p.sport).label} · ${plural(p.exercise_count || 0, "Übung", "Übungen")}`,
      category: null,
      color: null,
      status: "Plan",
    });
  for (const x of state.entries.exercises || [])
    rows.push({
      type: "exercise",
      id: x.id,
      title: x.name,
      date: (x.created_at || "").slice(0, 10),
      detail: exerciseDetails(x) || "–",
      category: x.plan_name,
      color: "#8b93a7",
      status: "Übung",
    });
  for (const w of state.entries.workouts || []) {
    const date =
      w.plan_start && w.week_position
        ? addDaysISO(w.plan_start, (w.week_position - 1) * 7 + w.day)
        : (w.created_at || "").slice(0, 10);
    rows.push({
      type: "workout",
      id: w.id,
      title: w.title,
      date,
      detail: `W${w.week_position} · ${WD_LONG[w.day]}${w.duration ? ` · ${fmtMinutes(w.duration)}` : ""}${w.distance ? ` · ${fmtNum(w.distance)} km` : ""}`,
      category: w.plan_name,
      color: sportMeta(w.sport).color,
      status: phaseMeta(w.week_phase).label,
    });
  }
  for (const s of state.entries.sessions || [])
    rows.push({
      type: "session",
      id: s.id,
      title: s.plan_name,
      date: s.date,
      detail: `${sportMeta(s.plan_sport).label}${s.time ? ` · ${s.time}` : ""}`,
      category: null,
      color: null,
      status: s.done ? "erledigt" : "geplant",
      done: !!s.done,
    });

  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.title.localeCompare(b.title));
  return rows;
}

function filteredRows() {
  let rows = allRows();
  if (state.adminType !== "all") rows = rows.filter((r) => r.type === state.adminType);
  if (state.adminQuery) {
    const q = state.adminQuery.toLowerCase();
    rows = rows.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        String(r.category || "").toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q),
    );
  }
  return rows;
}

async function renderAdmin() {
  state.entries = await api("/entries");
  const view = document.getElementById("view");
  const tabs = [
    ["entries", "Alle Einträge"],
    ["categories", "Kategorien"],
    ...(state.user.is_admin
      ? [
          ["users", "Benutzer"],
          ["invites", "Einladungen"],
        ]
      : []),
    ["account", "Konto"],
    ["data", "Daten"],
    ["app", "App"],
  ];
  if (!tabs.some(([id]) => id === state.adminTab)) state.adminTab = "entries";

  view.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Verwaltung</p>
        <h1>Alles verwalten</h1>
        <p class="sub">${plural(state.entries.events.length, "Termin", "Termine")} · ${plural(state.entries.tasks.length, "Aufgabe", "Aufgaben")} · ${plural(state.entries.plans.length, "Planblock", "Planblöcke")} · ${plural(state.entries.goals.length, "Ziel", "Ziele")} · ${plural(state.entries.training.length, "Trainingsplan", "Trainingspläne")}</p>
      </div>
    </div>
    <div class="tabs">
      ${tabs
        .map(
          ([id, label]) =>
            `<button class="tab ${state.adminTab === id ? "active" : ""}" data-action="admin-tab" data-value="${id}">${label}</button>`,
        )
        .join("")}
    </div>
    <div id="admin-body"></div>`;

  await renderAdminBody();
}

async function renderAdminBody() {
  const body = document.getElementById("admin-body");
  if (!body) return;
  if (state.adminTab === "entries") {
    body.innerHTML = `
      <div class="card">
        <div class="filters" style="margin-bottom:14px">
          <select data-role="entry-type" aria-label="Nach Typ filtern">
            ${[
              ["all", "Alle Typen"],
              ["event", "Termine"],
              ["plan", "Planblöcke"],
              ["task", "Aufgaben"],
              ["goal", "Ziele"],
              ["training", "Trainingspläne"],
              ["exercise", "Übungen"],
              ["workout", "Einheiten im Plan"],
              ["session", "Geplante Einheiten"],
            ]
              .map(
                ([v, label]) =>
                  `<option value="${v}" ${state.adminType === v ? "selected" : ""}>${label}</option>`,
              )
              .join("")}
          </select>
          <input type="search" data-role="entry-search" value="${esc(state.adminQuery)}" placeholder="Alles durchsuchen …" aria-label="Einträge durchsuchen">
        </div>
        <div id="entries-table"></div>
      </div>`;
    renderEntriesTable();
  } else if (state.adminTab === "categories") {
    body.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Kategorien</h2><button class="btn small" data-action="cat-new">+ Kategorie</button></div>
        <div id="cat-list"></div>
      </div>`;
    renderCategoryList();
  } else if (state.adminTab === "users") {
    state.adminUsers = await api("/admin/users");
    const pending = state.adminUsers.filter((u) => !u.is_approved && !u.is_admin).length;
    body.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Benutzerkonten</h2><button class="btn small" data-action="admin-user-new">+ Benutzer</button></div>
        <p class="hint">Jedes Konto hat eigene Daten. Neue Registrierungen werden erst nach deiner Freigabe nutzbar. Passwörter kann nur ein Administrator zurücksetzen.${pending ? ` <strong>${pending} ${pending === 1 ? "Konto wartet" : "Konten warten"} auf Freigabe.</strong>` : ""}</p>
        <div class="user-admin-list">
          ${state.adminUsers
            .map((u) => {
              const self = u.id === state.user.id;
              const status = u.is_admin
                ? '<span class="chip admin-chip">Administrator</span>'
                : u.is_approved
                  ? '<span class="chip">Benutzer</span>'
                  : '<span class="chip pending-chip">Wartet auf Freigabe</span>';
              const actions = self
                ? ""
                : `
                  ${u.is_approved ? "" : `<button class="btn btn-primary small" data-action="admin-user-approve" data-id="${u.id}">Freigeben</button>`}
                  <button class="btn btn-ghost small" data-action="admin-user-reset" data-id="${u.id}">Passwort zurücksetzen</button>
                  <button class="btn btn-danger small" data-action="admin-user-delete" data-id="${u.id}" data-username="${esc(u.username)}">Löschen</button>`;
              return `<div class="user-admin-row">
                <span class="avatar">${esc(u.username.slice(0, 1).toUpperCase())}</span>
                <div class="user-admin-main">
                  <strong>${esc(u.username)}</strong>
                  <span class="meta">${self ? "Das bist du" : `Seit ${fmtDate(String(u.created_at).slice(0, 10), "day")}`}</span>
                </div>
                ${status}
                <div class="row-actions">${actions}</div>
              </div>`;
            })
            .join("")}
        </div>
      </div>`;
  } else if (state.adminTab === "invites") {
    state.adminInvites = await api("/admin/invites");
    const open = state.adminInvites.filter((i) => !i.used_by).length;
    body.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Einladungscodes</h2><button class="btn small btn-primary" data-action="admin-invite-new">+ Code erzeugen</button></div>
        <p class="hint">Jeder Code kann genau einmal für die Registrierung verwendet werden. ${open ? `${open} ${open === 1 ? "Code ist" : "Codes sind"} noch offen.` : "Aktuell ist kein Code offen."}</p>
        <div class="user-admin-list">
          ${state.adminInvites
            .map(
              (i) => `<div class="user-admin-row invite-row">
                <code class="invite-code">${esc(i.code)}</code>
                <div class="user-admin-main">
                  <span class="meta">${i.used_by ? `Verwendet von ${esc(i.used_by_name || "Unbekannt")}` : "Noch nicht verwendet"} · ${fmtDate(String(i.created_at).slice(0, 10), "day")}</span>
                </div>
                ${i.used_by ? '<span class="chip">Verwendet</span>' : `<button class="btn btn-ghost small" data-action="admin-invite-copy" data-code="${esc(i.code)}">Kopieren</button>`}
              </div>`,
            )
            .join("") || '<p class="empty">Noch keine Einladungscodes erzeugt.</p>'}
        </div>
      </div>`;
  } else if (state.adminTab === "account") {
    body.innerHTML = `
      <div class="settings">
        <div class="card">
          <h2>Zugang</h2>
          <p class="hint">Dein persönliches Konto. Alle Daten sind nur für dich sichtbar.</p>
          <div class="kv">
            <div><span>Benutzername</span><span>${esc(state.user.username)}</span></div>
            <div><span>Rolle</span><span>${state.user.is_admin ? "Administrator" : "Benutzer"}</span></div>
            <div><span>Anmeldung</span><span>Passwortgeschützt</span></div>
            <div><span>Sitzung</span><span>30 Tage gültig</span></div>
          </div>
        </div>

        <div class="card">
          <h2>Benutzername ändern</h2>
          <p class="hint">Zur Bestätigung wird das aktuelle Passwort benötigt.</p>
          <form id="form-username">
            <label>Neuer Benutzername<input name="username" minlength="3" maxlength="40" required value="${esc(state.user.username)}"></label>
            <label>Aktuelles Passwort<input name="password" type="password" autocomplete="current-password" required></label>
            <button class="btn" type="submit">Benutzername speichern</button>
          </form>
        </div>

        <div class="card">
          <h2>Passwort ändern</h2>
          <p class="hint">Andere Sitzungen werden dabei abgemeldet.</p>
          <form id="form-password">
            <label>Aktuelles Passwort<input name="current" type="password" autocomplete="current-password" required></label>
            <label>Neues Passwort<input name="password" type="password" minlength="8" autocomplete="new-password" required></label>
            <label>Neues Passwort wiederholen<input name="password2" type="password" minlength="8" autocomplete="new-password" required></label>
            <button class="btn" type="submit">Passwort speichern</button>
          </form>
        </div>

        <div class="card">
          <h2>Sitzungen</h2>
          <p class="hint">Melde dich hier ab oder beende alle Sitzungen auf allen Geräten.</p>
          <div class="head-actions">
            <button class="btn" data-action="logout-all">Alle Sitzungen beenden</button>
            <button class="btn" data-action="logout">Abmelden</button>
          </div>
        </div>
      </div>`;
    bindAccountForms();
  } else if (state.adminTab === "app") {
    body.innerHTML = `
      <div class="settings">
        <div class="card">
          <h2>Zentrale als App</h2>
          <p class="hint">Die ganze Website als Android-App. Gleiche Daten, gleicher Login.</p>
          <div class="head-actions" style="margin-bottom:14px">
            <a class="btn btn-primary" href="/zentrale.apk" download>App herunterladen (APK)</a>
          </div>
          <ol class="app-steps">
            <li>Auf diesen Knopf tippen und die Datei herunterladen.</li>
            <li>Die Datei antippen. Android fragt nach der Erlaubnis für unbekannte Apps – für „Chrome“ oder „Dateien“ erlauben.</li>
            <li>„Trotzdem installieren“ wählen und die App öffnen.</li>
            <li>Mit Benutzername und Passwort anmelden. Fertig.</li>
          </ol>
          <div class="head-actions" style="margin-top:14px">
            <a class="btn btn-ghost" href="zentrale://reminders">Erinnerungen einrichten</a>
          </div>
          <p class="hint" style="margin-top:10px">Der Knopf „Erinnerungen einrichten“ öffnet nur in der App die Einstellungen für Meldungen und Akku. In der App melden sich die Erinnerungen automatisch mit deinem Login an.</p>
        </div>
        <div class="card">
          <h2>Erinnerungen</h2>
          <p class="hint">In der App oben rechts „Erinnerungen“ öffnen und einmal anmelden. Danach kommen Meldungen für Termine, Aufgaben und Training. Android darf die Benachrichtigungen nicht blockieren.</p>
          <p class="hint">Die App ist nicht im Play Store. Ein Update lädst du hier erneut herunter und installierst es über die alte Version.</p>
        </div>
      </div>`;
  } else {
    const c = state.entries;
    body.innerHTML = `
      <div class="settings">
        <div class="card">
          <h2>Datenbestand</h2>
          <p class="hint">Alle Einträge liegen lokal in einer SQLite-Datenbank auf diesem Rechner.</p>
          <div class="kv">
            <div><span>Termine</span><span>${c.events.length}</span></div>
            <div><span>Aufgaben</span><span>${c.tasks.length}</span></div>
            <div><span>Planblöcke</span><span>${c.plans.length}</span></div>
            <div><span>Wochenziele</span><span>${c.goals.length}</span></div>
            <div><span>Trainingspläne</span><span>${(c.training || []).length}</span></div>
            <div><span>Trainingswochen</span><span>${(c.weeks || []).length}</span></div>
            <div><span>Einheiten im Plan</span><span>${(c.workouts || []).length}</span></div>
            <div><span>Trainingsabschnitte</span><span>${(c.segments || []).length}</span></div>
            <div><span>Ziele in der Bibliothek</span><span>${(c.targets || []).length}</span></div>
            <div><span>Übungen</span><span>${(c.exercises || []).length}</span></div>
            <div><span>Geplante Einheiten</span><span>${(c.sessions || []).length}</span></div>
            <div><span>Kategorien</span><span>${state.categories.length}</span></div>
          </div>
        </div>

        <div class="card">
          <h2>Sicherung</h2>
          <p class="hint">Exportiere alles als JSON oder spiele eine Sicherung wieder ein.</p>
          <div class="head-actions">
            <button class="btn btn-primary" data-action="export">Export herunterladen</button>
            <label class="btn" style="display:inline-flex;cursor:pointer">
              Import wählen<input type="file" accept="application/json,.json" data-role="import" style="display:none">
            </label>
          </div>
        </div>

        <div class="card danger-zone">
          <h2>Aufräumen</h2>
          <p class="hint">Entfernt alle Aufgaben, die bereits erledigt sind. Einträge anderer Bereiche bleiben unberührt.</p>
          <button class="btn btn-danger" data-action="clear-done">Erledigte Aufgaben löschen</button>
        </div>
      </div>`;
  }
}

function renderEntriesTable() {
  const el = document.getElementById("entries-table");
  if (!el) return;
  const rows = filteredRows();
  if (!rows.length) {
    el.innerHTML = empty("Keine Einträge gefunden.");
    return;
  }
  el.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>Typ</th><th>Titel</th><th>Datum</th><th>Detail</th><th>Kategorie</th><th>Status</th><th></th></tr></thead>
    <tbody>
      ${rows
        .map(
          (r) => `<tr>
            <td data-label="Typ"><span class="type-badge">${TYPE_LABEL[r.type]}</span></td>
            <td class="title-cell" data-label="Titel" title="${esc(r.title)}">${esc(r.title)}</td>
            <td data-label="Datum">${r.date ? fmtDate(r.date, "day") : "–"}</td>
            <td class="muted small" data-label="Detail">${esc(r.detail || "")}</td>
            <td data-label="Kategorie">${r.category ? `<span class="chip"><i style="background:${esc(r.color)}"></i>${esc(r.category)}</span>` : "–"}</td>
            <td data-label="Status"><span class="${r.done ? "status-done" : "status-open"}">${esc(r.status)}</span></td>
            <td data-label="Aktionen">
              <div class="row-actions">
                <button class="icon-btn" data-action="entry-edit" data-type="${r.type}" data-id="${r.id}" title="Bearbeiten">✎</button>
                <button class="icon-btn danger" data-action="entry-delete" data-type="${r.type}" data-id="${r.id}" title="Löschen">✕</button>
              </div>
            </td>
          </tr>`,
        )
        .join("")}
    </tbody>
  </table></div>`;
}

function renderCategoryList() {
  const el = document.getElementById("cat-list");
  if (!el) return;
  el.innerHTML = state.categories.length
    ? `<div class="list">${state.categories
        .map(
          (c) => `<div class="cat-row">
            <span class="swatch" style="background:${esc(c.color)}"></span>
            <span class="cat-name">${esc(c.name)}</span>
            <span class="meta">${plural(c.usage_count || 0, "Eintrag", "Einträge")}</span>
            <div class="row-actions">
              <button class="icon-btn" data-action="cat-edit" data-id="${c.id}" title="Bearbeiten">✎</button>
              <button class="icon-btn danger" data-action="cat-delete" data-id="${c.id}" title="Löschen">✕</button>
            </div>
          </div>`,
        )
        .join("")}</div>`
    : empty("Noch keine Kategorien.");
}

function openAddUserDialog() {
  openDialog({
    title: "Benutzer hinzufügen",
    body: `
      <label class="full">Benutzername<input name="username" minlength="3" maxlength="40" required autocomplete="off" placeholder="z. B. alex"></label>
      <label>Passwort<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
      <label>Passwort wiederholen<input name="password2" type="password" minlength="8" required autocomplete="new-password"></label>
      <p class="hint full">Das Konto ist sofort freigegeben, erhält eigene Standard-Kategorien und sieht keine Daten anderer Benutzer.</p>`,
    submitLabel: "Konto anlegen",
    submit: async (fd) => {
      if (fd.get("password") !== fd.get("password2")) {
        throw new Error("Die Passwörter stimmen nicht überein.");
      }
      const created = await send("/admin/users", "POST", {
        username: fd.get("username"),
        password: fd.get("password"),
      });
      await renderAdminBody();
      toast(`Konto ${created.username} angelegt`);
    },
  });
}

function openResetPasswordDialog(target) {
  openDialog({
    title: "Passwort zurücksetzen",
    body: `
      <p class="hint full">Neues Passwort für <strong>${esc(target.username)}</strong>. Alle Sitzungen dieses Kontos werden abgemeldet.</p>
      <label>Neues Passwort<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
      <label>Passwort wiederholen<input name="password2" type="password" minlength="8" required autocomplete="new-password"></label>`,
    submitLabel: "Passwort setzen",
    submit: async (fd) => {
      if (fd.get("password") !== fd.get("password2")) {
        throw new Error("Die Passwörter stimmen nicht überein.");
      }
      await send(`/admin/users/${target.id}/password`, "POST", {
        password: fd.get("password"),
      });
      await renderAdminBody();
      toast(`Passwort für ${target.username} zurückgesetzt`);
    },
  });
}

function bindAccountForms() {
  const uf = document.getElementById("form-username");
  if (uf) {
    uf.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(uf);
      try {
        const data = await send("/account/username", "POST", {
          username: fd.get("username"),
          password: fd.get("password"),
        });
        state.user = data.user;
        toast("Benutzername aktualisiert");
        renderShell();
        renderView();
      } catch (err) {
        toast(err.message, "err");
      }
    });
  }

  const pf = document.getElementById("form-password");
  if (pf) {
    pf.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(pf);
      if (fd.get("password") !== fd.get("password2")) {
        toast("Die neuen Passwörter stimmen nicht überein.", "err");
        return;
      }
      try {
        await send("/account/password", "POST", {
          current: fd.get("current"),
          password: fd.get("password"),
        });
        pf.reset();
        toast("Passwort geändert");
      } catch (err) {
        toast(err.message, "err");
      }
    });
  }
}

/* ---------------- Dialoge ---------------- */

function openDialog({ title, body, submit, submitLabel = "Speichern", after }) {
  dialogRoot.innerHTML = `<dialog class="dlg" aria-labelledby="dlg-title">
    <form id="dlg-form" class="dlg-form" novalidate>
      <div class="dlg-head"><h2 id="dlg-title">${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Schließen">✕</button></div>
      <div class="dlg-body">${body}</div>
      <div class="dlg-foot">
        <button type="button" class="btn" data-close>Abbrechen</button>
        <button type="submit" class="btn btn-primary">${esc(submitLabel)}</button>
      </div>
    </form>
  </dialog>`;

  const dlg = dialogRoot.querySelector("dialog");
  const form = dialogRoot.querySelector("#dlg-form");
  dialogRoot.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => dlg.close()));
  dlg.addEventListener("close", () => {
    dialogRoot.innerHTML = "";
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await submit(new FormData(form), form);
      dlg.close();
    } catch (err) {
      toast(err.message, "err");
      btn.disabled = false;
    }
  });

  dlg.showModal();
  if (after) after(form, dlg);
  const first = form.querySelector("input:not([type=hidden]), select, textarea");
  if (first) first.focus();
}

function openEventDialog(event = null, date = null) {
  const e = event || {
    title: "",
    date: date || state.selectedDate || todayISO(),
    start_time: "",
    end_time: "",
    all_day: 0,
    location: "",
    notes: "",
    category_id: "",
  };

  openDialog({
    title: event ? "Termin bearbeiten" : "Neuer Termin",
    body: `
      <label class="full">Titel<input name="title" maxlength="160" value="${esc(e.title)}" required></label>
      <label>Datum<input type="date" name="date" value="${esc(e.date)}" required></label>
      <label class="check-row"><input type="checkbox" name="all_day" ${e.all_day ? "checked" : ""}> Ganztägig</label>
      <label class="time-field">Von<input type="time" name="start_time" value="${esc(e.start_time || "")}"></label>
      <label class="time-field">Bis<input type="time" name="end_time" value="${esc(e.end_time || "")}"></label>
      ${reminderHtml(e.reminder_minutes)}
      <label class="full">Kategorie<select name="category_id">${categoryOptions(e.category_id)}</select></label>
      <label class="full">Ort<input name="location" maxlength="120" value="${esc(e.location || "")}"></label>
      <label class="full">Notizen<textarea name="notes" rows="3" maxlength="4000">${esc(e.notes || "")}</textarea></label>`,
    submit: async (fd) => {
      const allDay = !!fd.get("all_day");
      const payload = {
        title: fd.get("title"),
        date: fd.get("date"),
        all_day: allDay ? 1 : 0,
        start_time: allDay ? "" : fd.get("start_time"),
        end_time: allDay ? "" : fd.get("end_time"),
        category_id: fd.get("category_id") || null,
        location: fd.get("location"),
        notes: fd.get("notes"),
        reminder_minutes: readReminder(fd),
      };
      if (event) await send(`/events/${event.id}`, "PATCH", payload);
      else await send("/events", "POST", payload);
      toast(event ? "Termin aktualisiert" : "Termin gespeichert");
      await renderView();
    },
    after: (form) => {
      const cb = form.querySelector('[name="all_day"]');
      const sync = () => form.classList.toggle("all-day", cb.checked);
      cb.addEventListener("change", sync);
      sync();
    },
  });
}

function openTaskDialog(task = null) {
  const t = task || {
    title: "",
    notes: "",
    due_date: "",
    priority: "normal",
    category_id: "",
  };

  openDialog({
    title: task ? "Aufgabe bearbeiten" : "Neue Aufgabe",
    body: `
      <label class="full">Titel<input name="title" maxlength="160" value="${esc(t.title)}" required></label>
      <label>Fällig am<input type="date" name="due_date" value="${esc(t.due_date || "")}"></label>
      ${reminderHtml(t.reminder_minutes)}
      <label>Priorität<select name="priority">
        ${Object.entries(PRIORITIES)
          .map(
            ([v, label]) =>
              `<option value="${v}" ${t.priority === v ? "selected" : ""}>${label}</option>`,
          )
          .join("")}
      </select></label>
      <label class="full">Kategorie<select name="category_id">${categoryOptions(t.category_id)}</select></label>
      <label class="full">Notizen<textarea name="notes" rows="3" maxlength="4000">${esc(t.notes || "")}</textarea></label>`,
    submit: async (fd) => {
      const payload = {
        title: fd.get("title"),
        due_date: fd.get("due_date"),
        priority: fd.get("priority"),
        category_id: fd.get("category_id") || null,
        notes: fd.get("notes"),
        reminder_minutes: readReminder(fd),
      };
      if (task) await send(`/tasks/${task.id}`, "PATCH", payload);
      else await send("/tasks", "POST", payload);
      toast(task ? "Aufgabe aktualisiert" : "Aufgabe angelegt");
      await renderView();
    },
  });
}

function openBlockDialog(block = null, date = null) {
  const b = block || {
    title: "",
    date: date || state.selectedDate || todayISO(),
    start_time: "09:00",
    end_time: "10:00",
    kind: "fokus",
    notes: "",
    category_id: "",
  };

  openDialog({
    title: block ? "Planblock bearbeiten" : "Neuer Planblock",
    body: `
      <label class="full">Titel<input name="title" maxlength="160" value="${esc(b.title)}" required></label>
      <label>Datum<input type="date" name="date" value="${esc(b.date)}" required></label>
      <label>Art<select name="kind">
        ${Object.entries(KINDS)
          .map(
            ([v, meta]) =>
              `<option value="${v}" ${b.kind === v ? "selected" : ""}>${meta.label}</option>`,
          )
          .join("")}
      </select></label>
      <label>Von<input type="time" name="start_time" value="${esc(b.start_time)}" required></label>
      <label>Bis<input type="time" name="end_time" value="${esc(b.end_time)}" required></label>
      <label class="full">Kategorie<select name="category_id">${categoryOptions(b.category_id)}</select></label>
      <label class="full">Notizen<textarea name="notes" rows="2" maxlength="4000">${esc(b.notes || "")}</textarea></label>`,
    submit: async (fd) => {
      const payload = {
        title: fd.get("title"),
        date: fd.get("date"),
        start_time: fd.get("start_time"),
        end_time: fd.get("end_time"),
        kind: fd.get("kind"),
        category_id: fd.get("category_id") || null,
        notes: fd.get("notes"),
      };
      if (block) await send(`/plans/${block.id}`, "PATCH", payload);
      else await send("/plans", "POST", payload);
      toast(block ? "Planblock aktualisiert" : "Planblock gespeichert");
      await renderView();
    },
  });
}

function openGoalDialog(goal) {
  openDialog({
    title: "Ziel bearbeiten",
    body: `<label class="full">Ziel<input name="title" maxlength="140" value="${esc(goal.title)}" required></label>`,
    submit: async (fd) => {
      await send(`/goals/${goal.id}`, "PATCH", { title: fd.get("title") });
      toast("Ziel aktualisiert");
      await renderView();
    },
  });
}

function openCategoryDialog(cat = null) {
  const c = cat || { name: "", color: "#7c9cff" };
  openDialog({
    title: cat ? "Kategorie bearbeiten" : "Neue Kategorie",
    body: `
      <label class="full">Name<input name="name" maxlength="60" value="${esc(c.name)}" required></label>
      <label>Farbe<input type="color" name="color" value="${esc(c.color)}"></label>`,
    submit: async (fd) => {
      const payload = { name: fd.get("name"), color: fd.get("color") };
      if (cat) await send(`/categories/${cat.id}`, "PATCH", payload);
      else await send("/categories", "POST", payload);
      await loadCategories();
      toast(cat ? "Kategorie aktualisiert" : "Kategorie angelegt");
      await renderView();
    },
  });
}

/* ---------------- Aktionen ---------------- */

async function confirmDelete(message, fn) {
  if (!confirm(message)) return;
  try {
    await fn();
    toast("Gelöscht");
    await renderView();
  } catch (err) {
    toast(err.message, "err");
  }
}

async function downloadExport() {
  const res = await fetch("/api/export", { headers: authHeaders() });
  if (!res.ok) throw new Error("Export fehlgeschlagen");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `zentrale-export-${todayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast("Export gestartet");
}

document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id ? Number(el.dataset.id) : null;

  try {
    switch (action) {
      case "nav":
        go(el.dataset.view);
        break;

      case "nav-toggle": {
        const shell = document.querySelector(".shell");
        if (!shell) break;
        const open = !shell.classList.contains("nav-open");
        shell.classList.toggle("nav-open", open);
        el.setAttribute("aria-expanded", String(open));
        break;
      }

      case "nav-close":
        closeNav();
        break;

      case "auth-register":
        renderRegister();
        break;

      case "auth-login":
        renderLogin();
        break;

      case "logout": {
        await send("/logout", "POST").catch(() => {});
        rememberToken("");
        location.reload();
        break;
      }

      case "logout-all": {
        if (!confirm("Alle Sitzungen beenden? Du wirst auf allen Geräten abgemeldet.")) break;
        await send("/logout-all", "POST");
        rememberToken("");
        location.reload();
        break;
      }

      case "month-prev":
      case "month-next": {
        const delta = action === "month-prev" ? -1 : 1;
        const m = new Date(state.month.getFullYear(), state.month.getMonth() + delta, 1);
        state.month = m;
        state.selectedDate = iso(m);
        await renderView();
        break;
      }

      case "month-today": {
        const now = new Date();
        state.month = new Date(now.getFullYear(), now.getMonth(), 1);
        state.selectedDate = todayISO();
        await renderView();
        break;
      }

      case "cal-prev":
      case "cal-next":
        state.calWeekStart = addDaysISO(state.calWeekStart, action === "cal-prev" ? -7 : 7);
        await renderView();
        break;

      case "cal-today":
        state.calWeekStart = mondayISO(todayISO());
        state.selectedDate = todayISO();
        await renderView();
        break;

      case "day-open": {
        const date = el.dataset.date;
        if (date) openDayDialog(date);
        break;
      }

      case "day-select": {
        const date = el.dataset.date;
        state.selectedDate = date;
        const d = parseISO(date);
        if (d.getMonth() !== state.month.getMonth() || d.getFullYear() !== state.month.getFullYear()) {
          state.month = new Date(d.getFullYear(), d.getMonth(), 1);
        }
        await renderView();
        break;
      }

      case "week-prev":
      case "week-next":
        state.weekStart = addDaysISO(state.weekStart, action === "week-prev" ? -7 : 7);
        await renderView();
        break;

      case "week-today":
        state.weekStart = mondayISO(todayISO());
        await renderView();
        break;

      case "event-new":
        openEventDialog(null, el.dataset.date || state.selectedDate);
        break;

      case "event-edit": {
        const found =
          (state.calendarEvents || []).find((x) => x.id === id) ||
          state.entries.events.find((x) => x.id === id) ||
          (await api(`/events?from=1900-01-01&to=2999-12-31`)).find((x) => x.id === id);
        if (found) openEventDialog(found);
        break;
      }

      case "event-delete":
        await confirmDelete("Diesen Termin wirklich löschen?", () => send(`/events/${id}`, "DELETE"));
        break;

      case "task-new":
        openTaskDialog();
        break;

      case "task-edit": {
        const found =
          state.tasksCache.find((t) => t.id === id) ||
          state.entries.tasks.find((t) => t.id === id) ||
          (await api("/tasks")).find((t) => t.id === id);
        if (found) openTaskDialog(found);
        break;
      }

      case "task-toggle": {
        const next = el.dataset.done !== "1";
        await send(`/tasks/${id}`, "PATCH", { done: next });
        if (state.view === "todos") {
          state.tasksCache = await api("/tasks");
          renderTodosFromCache();
        } else {
          await renderView();
        }
        break;
      }

      case "task-delete":
        await confirmDelete("Diese Aufgabe wirklich löschen?", () => send(`/tasks/${id}`, "DELETE"));
        break;

      case "task-filter":
        state.taskFilter = el.dataset.value;
        await renderView();
        break;

      case "block-new":
        openBlockDialog(null, el.dataset.date || state.selectedDate);
        break;

      case "block-edit": {
        let found =
          state.entries.plans.find((p) => p.id === id) ||
          (state.calendarBlocks || []).find((p) => p.id === id);
        if (!found) {
          found = (await api(`/plans?from=1900-01-01&to=2999-12-31`)).find((p) => p.id === id);
        }
        if (found) openBlockDialog(found);
        break;
      }

      case "block-delete":
        await confirmDelete("Diesen Planblock wirklich löschen?", () => send(`/plans/${id}`, "DELETE"));
        break;

      case "goal-toggle": {
        const next = el.dataset.done !== "1";
        await send(`/goals/${id}`, "PATCH", { done: next });
        await renderView();
        break;
      }

      case "goal-delete":
        await confirmDelete("Dieses Ziel wirklich löschen?", () => send(`/goals/${id}`, "DELETE"));
        break;

      case "year-goal-new":
        openYearGoalDialog(null, Number(el.dataset.month) || 1);
        break;

      case "year-goal-edit": {
        const found = state.yearGoals.find((g) => g.id === id);
        if (found) openYearGoalDialog(found);
        break;
      }

      case "year-goal-toggle":
        await send(`/year-goals/${id}`, "PATCH", { done: el.dataset.done !== "1" });
        await renderView();
        break;

      case "year-goal-delete":
        await confirmDelete("Dieses Ziel wirklich löschen?", () =>
          send(`/year-goals/${id}`, "DELETE"),
        );
        break;

      case "widgets-open":
        openWidgetsDialog();
        break;

      case "training-new":
        openTrainingDialog();
        break;

      case "training-select":
        state.trainingPlanId = state.trainingPlanId === id ? null : id;
        await renderView();
        break;

      case "training-tab": {
        const tab = el.dataset.tab;
        if (!tab) break;
        state.trainingTab = tab;
        document.querySelectorAll(".training-tabs .tab").forEach((t) => {
          const active = t.dataset.tab === tab;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        const panels = document.querySelector(".tab-panels");
        if (panels) panels.dataset.tab = tab;
        break;
      }

      case "training-edit": {
        const plan =
          state.trainingPlans.find((p) => p.id === id) ||
          state.entries.training.find((p) => p.id === id);
        if (plan) openTrainingDialog(plan);
        break;
      }

      case "training-delete":
        await confirmDelete("Diesen Trainingsplan mit allen Übungen löschen?", async () => {
          await send(`/training/${id}`, "DELETE");
          if (state.trainingPlanId === id) state.trainingPlanId = null;
        });
        break;

      case "week-new":
        openWeekDialog();
        break;

      case "week-toggle": {
        const card = el.closest(".week");
        if (!card) break;
        const open = !card.classList.contains("open");
        card.classList.toggle("open", open);
        el.setAttribute("aria-expanded", String(open));
        el.title = open ? "Einklappen" : "Aufklappen";
        if (open) state.collapsedWeeks.delete(id);
        else state.collapsedWeeks.add(id);
        break;
      }

      case "week-edit": {
        let found = findWeek(id);
        if (!found) {
          await loadTraining();
          found = findWeek(id);
        }
        if (found) openWeekDialog(found.week);
        break;
      }

      case "week-move":
        await send(`/weeks/${id}/move`, "POST", { dir: el.dataset.dir });
        await renderView();
        break;

      case "week-delete":
        await confirmDelete("Diese Woche mit allen Einheiten löschen?", () =>
          send(`/weeks/${id}`, "DELETE"),
        );
        break;

      case "week-schedule": {
        const found = findWeek(id);
        if (!found) break;
        const res = await send(`/weeks/${id}/schedule`, "POST", { start: weekBaseStart() });
        toast(
          `${res.created} ${res.created === 1 ? "Einheit" : "Einheiten"} eingeplant${res.skipped ? ` · ${res.skipped} bereits vorhanden` : ""}`,
        );
        await renderView();
        break;
      }

      case "workout-new":
        await openWorkoutDialog(null, {
          weekId: Number(el.dataset.week),
          day: Number(el.dataset.day || 0),
        });
        break;

      case "workout-edit": {
        let found = findWorkout(id);
        if (!found) {
          await loadTraining();
          found = findWorkout(id);
        }
        if (found) await openWorkoutDialog(found.workout, { weekId: found.week.id });
        break;
      }

      case "workout-schedule": {
        const found = findWorkout(id);
        if (!found) break;
        const base = weekStartDate(found.week) || state.weekStart;
        const date = addDaysISO(base, found.workout.day);
        await openSessionDialog({ date, planId: found.workout.plan_id, notes: workoutSessionNotes(found.workout) });
        break;
      }

      case "workout-delete":
        await confirmDelete("Diese Einheit wirklich löschen?", () => send(`/workouts/${id}`, "DELETE"));
        break;

      case "segment-new":
        await openSegmentDialog(null, {
          workoutId: Number(el.dataset.workout),
          sport: el.dataset.sport,
        });
        break;

      case "segment-edit": {
        let found = findSegment(id);
        if (!found) {
          await loadTraining();
          found = findSegment(id);
        }
        if (found) {
          await openSegmentDialog(found.segment, {
            workoutId: found.workout.id,
            sport: found.segment.sport,
          });
        }
        break;
      }

      case "segment-delete":
        await confirmDelete("Diesen Abschnitt löschen?", () => send(`/segments/${id}`, "DELETE"));
        break;

      case "segment-move": {
        const found = findSegment(id);
        if (found) state.openSegments.add(found.workout.id);
        await send(`/segments/${id}/move`, "POST", { dir: el.dataset.dir });
        await renderView();
        break;
      }

      case "target-new":
        openTargetDialog();
        break;

      case "target-edit": {
        const target = state.targets.find((t) => t.id === id);
        if (target) openTargetDialog(target);
        break;
      }

      case "target-delete":
        await confirmDelete(
          "Dieses Ziel löschen? Bereits verwendete Werte in Abschnitten bleiben erhalten.",
          () => send(`/targets/${id}`, "DELETE"),
        );
        break;

      case "exercise-new":
        await openExerciseDialog(null, id);
        break;

      case "exercise-edit": {
        const found =
          state.trainingPlans.flatMap((p) => p.exercises).find((x) => x.id === id) ||
          state.entries.exercises.find((x) => x.id === id);
        if (found) await openExerciseDialog(found);
        break;
      }

      case "exercise-move":
        await send(`/exercises/${id}/move`, "POST", { dir: el.dataset.dir });
        await renderView();
        break;

      case "exercise-delete":
        await confirmDelete("Diese Übung wirklich löschen?", () => send(`/exercises/${id}`, "DELETE"));
        break;

      case "session-new":
        await openSessionDialog({ date: el.dataset.date || state.selectedDate, planId: id || null });
        break;

      case "session-edit": {
        const found =
          state.trainingSessions.find((s) => s.id === id) ||
          state.entries.sessions.find((s) => s.id === id);
        if (found) await openSessionDialog({ date: found.date, session: found });
        break;
      }

      case "session-toggle": {
        const next = el.dataset.done !== "1";
        await send(`/training-sessions/${id}`, "PATCH", { done: next });
        await renderView();
        break;
      }

      case "session-delete":
        await confirmDelete("Diese Trainingseinheit wirklich löschen?", () =>
          send(`/training-sessions/${id}`, "DELETE"),
        );
        break;

      case "admin-user-new":
        openAddUserDialog();
        break;

      case "admin-user-reset": {
        const target = state.adminUsers.find((u) => u.id === id);
        if (target) openResetPasswordDialog(target);
        break;
      }

      case "admin-user-approve": {
        await send(`/admin/users/${id}/approve`, "POST");
        await renderAdminBody();
        toast("Konto freigegeben");
        break;
      }

      case "admin-user-delete": {
        const username = el.dataset.username || "dieses Konto";
        if (
          !confirm(
            `Konto "${username}" endgültig löschen? Alle Termine, Todos und Trainingsdaten dieses Kontos werden ebenfalls gelöscht.`,
          )
        )
          break;
        await send(`/admin/users/${id}`, "DELETE");
        await renderAdminBody();
        toast(`Konto ${username} gelöscht`);
        break;
      }

      case "admin-invite-new": {
        const invite = await send("/admin/invites", "POST");
        await renderAdminBody();
        toast(`Einladungscode ${invite.code} erzeugt`);
        break;
      }

      case "admin-invite-copy": {
        const code = el.dataset.code || "";
        try {
          await navigator.clipboard.writeText(code);
          toast(`Code ${code} kopiert`);
        } catch {
          toast("Kopieren nicht möglich – Code bitte manuell markieren.", "err");
        }
        break;
      }

      case "admin-tab":
        state.adminTab = el.dataset.value;
        document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.value === state.adminTab));
        await renderAdminBody();
        break;

      case "cat-new":
        openCategoryDialog();
        break;

      case "cat-edit": {
        const cat = state.categories.find((c) => c.id === id);
        if (cat) openCategoryDialog(cat);
        break;
      }

      case "cat-delete":
        await confirmDelete(
          "Kategorie löschen? Einträge bleiben erhalten, verlieren aber ihre Kategorie.",
          async () => {
            await send(`/categories/${id}`, "DELETE");
            await loadCategories();
          },
        );
        break;

      case "entry-edit": {
        const type = el.dataset.type;
        if (type === "event") {
          const row = state.entries.events.find((x) => x.id === id);
          if (row) openEventDialog(row);
        } else if (type === "task") {
          const row = state.entries.tasks.find((x) => x.id === id);
          if (row) openTaskDialog(row);
        } else if (type === "plan") {
          const row = state.entries.plans.find((x) => x.id === id);
          if (row) openBlockDialog(row);
        } else if (type === "goal") {
          const row = state.entries.goals.find((x) => x.id === id);
          if (row) openGoalDialog(row);
        } else if (type === "training") {
          const row = state.entries.training.find((x) => x.id === id);
          if (row) openTrainingDialog(row);
        } else if (type === "exercise") {
          const row = state.entries.exercises.find((x) => x.id === id);
          if (row) {
            state.trainingPlans = [];
            state.trainingWeeks = [];
            await openExerciseDialog(row);
          }
        } else if (type === "workout") {
          const row = state.entries.workouts.find((x) => x.id === id);
          if (row) {
            if (!state.trainingPlans.length) await loadTraining();
            await openWorkoutDialog(row, { weekId: row.week_id, planId: row.plan_id });
          }
        } else if (type === "session") {
          const row = state.entries.sessions.find((x) => x.id === id);
          if (row) {
            state.trainingPlans = [];
            state.trainingWeeks = [];
            await openSessionDialog({ date: row.date, session: row });
          }
        }
        break;
      }

      case "entry-delete": {
        const type = el.dataset.type;
        const map = {
          event: "/events",
          task: "/tasks",
          plan: "/plans",
          goal: "/goals",
          training: "/training",
          exercise: "/exercises",
          workout: "/workouts",
          session: "/training-sessions",
        };
        const base = map[type];
        if (!base) break;
        await confirmDelete("Diesen Eintrag wirklich löschen?", () => send(`${base}/${id}`, "DELETE"));
        break;
      }

      case "export":
        await downloadExport();
        break;

      case "clear-done": {
        if (!confirm("Alle erledigten Aufgaben löschen?")) break;
        const res = await send("/tasks/clear-done", "POST");
        toast(`${res.deleted} erledigte Aufgabe(n) gelöscht`);
        await renderView();
        break;
      }
    }
  } catch (err) {
    if (err.message !== "Nicht angemeldet") toast(err.message, "err");
  }
});

function renderTodosFromCache() {
  renderTodosPageChrome();
  renderTaskList();
}

function renderTodosPageChrome() {
  const open = state.tasksCache.filter((t) => !t.done).length;
  const sub = document.querySelector(".page-head .sub");
  if (sub) sub.textContent = `${open} offen · ${state.tasksCache.length - open} erledigt`;
}

document.addEventListener("submit", async (e) => {
  const form = e.target;
  const kind = form.dataset.form;
  if (!kind) return;
  e.preventDefault();

  try {
    if (kind === "task-add") {
      const fd = new FormData(form);
      await send("/tasks", "POST", {
        title: fd.get("title"),
        due_date: fd.get("due_date"),
        priority: fd.get("priority"),
        category_id: fd.get("category_id") || null,
      });
      form.reset();
      state.tasksCache = await api("/tasks");
      renderTodosPageChrome();
      renderTaskList();
      const first = form.querySelector('input[name="title"]');
      if (first) first.focus();
      toast("Aufgabe angelegt");
    } else if (kind === "goal-add") {
      const fd = new FormData(form);
      await send("/goals", "POST", { title: fd.get("title"), week_start: state.weekStart });
      form.reset();
      await renderView();
      toast("Ziel hinzugefügt");
    }
  } catch (err) {
    if (err.message !== "Nicht angemeldet") toast(err.message, "err");
  }
});

document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.dataset.role === "entry-search") {
    state.adminQuery = el.value;
    renderEntriesTable();
  } else if (el.dataset.role === "task-search") {
    state.taskQuery = el.value;
    renderTaskList();
  }
});

document.addEventListener("change", async (e) => {
  const el = e.target;
  if (el.dataset.role === "entry-type") {
    state.adminType = el.value;
    renderEntriesTable();
  } else if (el.dataset.role === "task-cat") {
    state.taskCategory = el.value;
    renderTaskList();
  } else if (el.dataset.role === "import") {
    const file = el.files && el.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        toast("Die Datei ist kein gültiges JSON.", "err");
        el.value = "";
        return;
      }
      if (!confirm("Beim Import werden ALLE vorhandenen Einträge ersetzt. Fortfahren?")) {
        el.value = "";
        return;
      }
      const res = await send("/import", "POST", { data });
      await loadCategories();
      await renderView();
      toast(
        `Importiert: ${res.counts.events} Termine, ${res.counts.tasks} Aufgaben, ${res.counts.plans} Planblöcke, ${res.counts.goals} Wochenziele, ${res.counts.training} Trainingspläne, ${res.counts.weeks} Wochen, ${res.counts.workouts} Einheiten im Plan, ${res.counts.segments} Abschnitte, ${res.counts.targets} Ziele, ${res.counts.sessions} geplante Einheiten`,
      );
    } catch (err) {
      toast(err.message, "err");
    } finally {
      el.value = "";
    }
  }
});

let draggedSegment = null;

function clearSegmentDropMarks() {
  document.querySelectorAll(".seg.drop-before, .seg.drop-after").forEach((el) => {
    el.classList.remove("drop-before", "drop-after");
  });
}

document.addEventListener("dragstart", (e) => {
  const row = e.target.closest(".seg");
  if (!row) return;
  const list = row.closest(".seg-list");
  const holder = row.closest(".segs");
  if (!list || !holder) return;
  draggedSegment = {
    id: Number(row.dataset.id),
    workout: Number(holder.dataset.workout),
    list,
  };
  row.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", String(row.dataset.id));
});

document.addEventListener("dragover", (e) => {
  if (!draggedSegment) return;
  const row = e.target.closest(".seg");
  if (!row || row.classList.contains("dragging") || row.closest(".seg-list") !== draggedSegment.list) {
    return;
  }
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  clearSegmentDropMarks();
  const rect = row.getBoundingClientRect();
  row.classList.add(e.clientY > rect.top + rect.height / 2 ? "drop-after" : "drop-before");
});

document.addEventListener("drop", async (e) => {
  if (!draggedSegment) return;
  const row = e.target.closest(".seg");
  if (!row || row.closest(".seg-list") !== draggedSegment.list) return;
  e.preventDefault();
  const { list, workout } = draggedSegment;
  const dragging = list.querySelector(".seg.dragging");
  if (!dragging || dragging === row) {
    clearSegmentDropMarks();
    draggedSegment = null;
    return;
  }
  const after = row.classList.contains("drop-after");
  clearSegmentDropMarks();
  dragging.classList.remove("dragging");
  list.insertBefore(dragging, after ? row.nextSibling : row);
  const ids = [...list.querySelectorAll(".seg")].map((el) => Number(el.dataset.id));
  draggedSegment = null;
  try {
    await send(`/workouts/${workout}/segments/reorder`, "POST", { ids });
    state.openSegments.add(workout);
  } catch (err) {
    if (err.message !== "Nicht angemeldet") toast(err.message, "err");
  }
  await renderView();
});

document.addEventListener("dragend", () => {
  clearSegmentDropMarks();
  document.querySelectorAll(".seg.dragging").forEach((el) => el.classList.remove("dragging"));
  draggedSegment = null;
});

setInterval(syncGreeting, 60_000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) syncGreeting();
});

document.addEventListener(
  "toggle",
  (e) => {
    const el = e.target;
    if (!(el instanceof HTMLDetailsElement) || !el.classList.contains("segs")) return;
    const id = Number(el.dataset.workout);
    if (!id) return;
    if (el.open) state.openSegments.add(id);
    else state.openSegments.delete(id);
  },
  true,
);

boot();
