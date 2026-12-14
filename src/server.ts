import { createHash } from "node:crypto";
import { hashPassword, verifyPassword } from "./auth";
import { createDefaultCategories, db, ensureSchema } from "./db";

const SESSION_COOKIE = "mt_session";
const SESSION_DAYS = 30;
const SECURE_COOKIES = process.env.COOKIE_SECURE === "1";

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extra,
    },
  });

const pad = (n: number) => String(n).padStart(2, "0");
const nowISO = () => new Date().toISOString();

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function shiftDate(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

function mondayOf(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return shiftDate(date, -((dt.getUTCDay() + 6) % 7));
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function str(v: unknown, max = 500): string {
  if (typeof v !== "string") return "";
  return v.replace(/\r\n/g, "\n").trim().slice(0, max);
}

function color(v: unknown): string {
  const c = str(v, 7);
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : "#7c9cff";
}

// Vorlauf in Minuten. 0 = keine Erinnerung. Maximal 60 Tage.
function reminderMinutes(v: unknown): number {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, 60 * 24 * 60);
}

async function catId(v: unknown, userId: number): Promise<number | null> {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) return null;
  const row = await db.query("SELECT id FROM categories WHERE id = ? AND user_id = ?").get(n, userId);
  return row ? n : null;
}

async function readBody(req: Request): Promise<Record<string, any>> {
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) throw new HttpError(415, "JSON erwartet");
  const text = await req.text();
  if (text.length > 6_000_000) throw new HttpError(413, "Daten sind zu groß");
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("bad");
    return parsed as Record<string, any>;
  } catch {
    throw new HttpError(400, "Ungültige Daten");
  }
}

/* ---------------- Auth ---------------- */

type SessionUser = {
  id: number;
  username: string;
  is_admin: number;
  is_approved: number;
};

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    const value = part.slice(i + 1).trim();
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(value);
    } catch {
      out[part.slice(0, i).trim()] = value;
    }
  }
  return out;
}

async function createSession(userId: number) {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000).toISOString();
  await db.query("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
    hashToken(token),
    userId,
    nowISO(),
    expires,
  );
  return token;
}

function sessionCookie(token: string, maxAge = SESSION_DAYS * 24 * 3600) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${
    SECURE_COOKIES ? "; Secure" : ""
  }`;
}

// Jeder Browser-Tab kann sein eigenes Sitzungs-Token im Authorization-Header senden.
// Dadurch überschreibt die Anmeldung in einem anderen Tab diese Sitzung nicht.
function bearerToken(req: Request): string {
  const auth = req.headers.get("authorization")?.trim() ?? "";
  const bearer = /^Bearer\s+([a-f0-9]{64})$/i.exec(auth);
  return bearer ? bearer[1].toLowerCase() : "";
}

function cookieToken(req: Request): string {
  return parseCookies(req.headers.get("cookie"))[SESSION_COOKIE] ?? "";
}

function requestToken(req: Request): string {
  return bearerToken(req) || cookieToken(req);
}

async function userForToken(token: string): Promise<SessionUser | null> {
  if (!token) return null;
  const row = await db
    .query(
      `SELECT u.id AS id, u.username AS username, u.is_admin AS is_admin,
              u.is_approved AS is_approved
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token = ? AND s.expires_at > ? AND u.is_approved = 1`,
    )
    .get(hashToken(token), nowISO()) as SessionUser | null;
  return row ?? null;
}

async function currentUser(req: Request): Promise<SessionUser | null> {
  return await userForToken(requestToken(req));
}

const userCount = async () =>
  (await db.query("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;

const loginAttempts = new Map<string, { count: number; reset: number }>();

function checkRateLimit(ip: string) {
  const entry = loginAttempts.get(ip);
  if (!entry || entry.reset < Date.now()) return;
  if (entry.count >= 8) {
    throw new HttpError(429, "Zu viele Fehlversuche. Bitte in 10 Minuten erneut versuchen.");
  }
}

function noteFailedLogin(ip: string) {
  const t = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.reset < t) loginAttempts.set(ip, { count: 1, reset: t + 10 * 60 * 1000 });
  else entry.count += 1;
}

const USERNAME_RE = /^[A-Za-z0-9._-]{3,40}$/;

function requireAdmin(user: SessionUser) {
  if (!user.is_admin) throw new HttpError(403, "Nur für Administratoren.");
}

function clientIp(req: Request) {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "local"
  );
}

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newInviteCode() {
  const part = () => {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join("");
  };
  return `ZEN-${part()}-${part()}`;
}

async function claimLegacyData(userId: number) {
  let categories = 0;
  for (const table of [
    "categories",
    "events",
    "tasks",
    "plan_blocks",
    "goals",
    "training_plans",
    "training_targets",
  ]) {
    const info = await db.query(`UPDATE ${table} SET user_id = ? WHERE user_id IS NULL`).run(userId);
    if (table === "categories") categories = info.changes;
  }
  return categories;
}

async function publicUser(id: number) {
  return await db
    .query("SELECT id, username, is_admin, is_approved, created_at FROM users WHERE id = ?")
    .get(id) as {
      id: number;
      username: string;
      is_admin: number;
      is_approved: number;
      created_at: string;
    } | null;
}

function validPassword(v: unknown): string {
  const pw = typeof v === "string" ? v : "";
  if (pw.length < 8) throw new HttpError(400, "Das Passwort braucht mindestens 8 Zeichen.");
  if (pw.length > 200) throw new HttpError(400, "Das Passwort ist zu lang.");
  return pw;
}

/* ---------------- Field parsing ---------------- */

async function eventFields(b: Record<string, any>, full = false, userId = 0) {
  const out: Record<string, any> = {};
  if (full || "title" in b) {
    const title = str(b.title, 160);
    if (!title) throw new HttpError(400, "Bitte einen Titel angeben.");
    out.title = title;
  }
  if (full || "date" in b) {
    if (!isDate(b.date)) throw new HttpError(400, "Bitte ein gültiges Datum angeben.");
    out.date = b.date;
  }
  if (full || "start_time" in b) {
    const v = str(b.start_time, 5);
    if (v && !TIME_RE.test(v)) throw new HttpError(400, "Ungültige Startzeit.");
    out.start_time = v;
  }
  if (full || "end_time" in b) {
    const v = str(b.end_time, 5);
    if (v && !TIME_RE.test(v)) throw new HttpError(400, "Ungültige Endzeit.");
    out.end_time = v;
  }
  if (full || "all_day" in b) out.all_day = b.all_day ? 1 : 0;
  if (full || "location" in b) out.location = str(b.location, 120);
  if (full || "notes" in b) out.notes = str(b.notes, 4000);
  if (full || "category_id" in b) out.category_id = await catId(b.category_id, userId);
  if (full || "reminder_minutes" in b) {
    out.reminder_minutes = reminderMinutes(b.reminder_minutes);
    out.reminder_sent_at = "";
  }
  if ("date" in b || "start_time" in b || "all_day" in b) out.reminder_sent_at = "";
  return out;
}

async function taskFields(b: Record<string, any>, full = false, userId = 0) {
  const out: Record<string, any> = {};
  if (full || "title" in b) {
    const title = str(b.title, 160);
    if (!title) throw new HttpError(400, "Bitte einen Titel angeben.");
    out.title = title;
  }
  if (full || "due_date" in b) {
    const v = str(b.due_date, 10);
    if (v && !isDate(v)) throw new HttpError(400, "Ungültiges Datum.");
    out.due_date = v;
  }
  if (full || "priority" in b) {
    const p = str(b.priority, 10);
    out.priority = ["low", "normal", "high"].includes(p) ? p : "normal";
  }
  if (full || "notes" in b) out.notes = str(b.notes, 4000);
  if (full || "category_id" in b) out.category_id = await catId(b.category_id, userId);
  if (full || "reminder_minutes" in b) {
    out.reminder_minutes = reminderMinutes(b.reminder_minutes);
    out.reminder_sent_at = "";
  }
  if ("due_date" in b) out.reminder_sent_at = "";
  if ("done" in b) {
    out.done = b.done ? 1 : 0;
    out.done_at = b.done ? nowISO() : null;
  }
  return out;
}

const KIND_VALUES = ["fokus", "arbeit", "privat", "pause", "sonstiges"];

async function planFields(b: Record<string, any>, full = false, userId = 0) {
  const out: Record<string, any> = {};
  if (full || "title" in b) {
    const title = str(b.title, 160);
    if (!title) throw new HttpError(400, "Bitte einen Titel angeben.");
    out.title = title;
  }
  if (full || "date" in b) {
    if (!isDate(b.date)) throw new HttpError(400, "Bitte ein gültiges Datum angeben.");
    out.date = b.date;
  }
  if (full || "start_time" in b) {
    const v = str(b.start_time, 5) || "09:00";
    if (!TIME_RE.test(v)) throw new HttpError(400, "Ungültige Startzeit.");
    out.start_time = v;
  }
  if (full || "end_time" in b) {
    const v = str(b.end_time, 5) || "10:00";
    if (!TIME_RE.test(v)) throw new HttpError(400, "Ungültige Endzeit.");
    out.end_time = v;
  }
  if (full || "kind" in b) {
    const k = str(b.kind, 12);
    out.kind = KIND_VALUES.includes(k) ? k : "fokus";
  }
  if (full || "notes" in b) out.notes = str(b.notes, 4000);
  if (full || "category_id" in b) out.category_id = await catId(b.category_id, userId);
  return out;
}

function goalFields(b: Record<string, any>, full = false) {
  const out: Record<string, any> = {};
  if (full || "title" in b) {
    const title = str(b.title, 140);
    if (!title) throw new HttpError(400, "Bitte ein Ziel angeben.");
    out.title = title;
  }
  if (full || "week_start" in b) {
    if (!isDate(b.week_start)) throw new HttpError(400, "Ungültige Woche.");
    out.week_start = mondayOf(b.week_start);
  }
  if ("done" in b) out.done = b.done ? 1 : 0;
  return out;
}

function categoryFields(b: Record<string, any>, full = false) {
  const out: Record<string, any> = {};
  if (full || "name" in b) {
    const name = str(b.name, 60);
    if (!name) throw new HttpError(400, "Bitte einen Namen angeben.");
    out.name = name;
  }
  if (full || "color" in b) out.color = color(b.color);
  return out;
}

const SPORTS = [
  "kraft",
  "laufen",
  "radfahren",
  "schwimmen",
  "wandern",
  "yoga",
  "rudern",
  "hiit",
  "sonstiges",
];

function trainingFields(b: Record<string, any>, full = false) {
  const out: Record<string, any> = {};
  if (full || "name" in b) {
    const name = str(b.name, 120);
    if (!name) throw new HttpError(400, "Bitte einen Namen angeben.");
    out.name = name;
  }
  if (full || "sport" in b) {
    const sport = str(b.sport, 20);
    out.sport = SPORTS.includes(sport) ? sport : "kraft";
  }
  if (full || "start_date" in b) {
    const v = str(b.start_date, 10);
    if (v && !isDate(v)) throw new HttpError(400, "Ungültiges Startdatum.");
    out.start_date = v ? mondayOf(v) : "";
  }
  if (full || "notes" in b) out.notes = str(b.notes, 2000);
  return out;
}

function exerciseFields(b: Record<string, any>, full = false) {
  const out: Record<string, any> = {};
  if (full || "name" in b) {
    const name = str(b.name, 120);
    if (!name) throw new HttpError(400, "Bitte eine Übung angeben.");
    out.name = name;
  }
  if (full || "sets" in b) out.sets = str(b.sets, 24);
  if (full || "reps" in b) out.reps = str(b.reps, 24);
  if (full || "duration" in b) out.duration = str(b.duration, 24);
  if (full || "weight" in b) out.weight = str(b.weight, 24);
  if (full || "notes" in b) out.notes = str(b.notes, 1000);
  return out;
}

async function sessionFields(b: Record<string, any>, full = false, userId = 0) {
  const out: Record<string, any> = {};
  if (full || "plan_id" in b) {
    const planId = Number(b.plan_id);
    if (!await db.query("SELECT id FROM training_plans WHERE id = ? AND user_id = ?").get(planId, userId)) {
      throw new HttpError(400, "Unbekannter Trainingsplan.");
    }
    out.plan_id = planId;
  }
  if (full || "date" in b) {
    if (!isDate(b.date)) throw new HttpError(400, "Bitte ein gültiges Datum angeben.");
    out.date = b.date;
  }
  if (full || "time" in b) {
    const t = str(b.time, 5);
    if (t && !TIME_RE.test(t)) throw new HttpError(400, "Ungültige Uhrzeit.");
    out.time = t;
  }
  if (full || "notes" in b) out.notes = str(b.notes, 1000);
  if (full || "reminder_minutes" in b) {
    out.reminder_minutes = reminderMinutes(b.reminder_minutes);
    out.reminder_sent_at = "";
  }
  if ("date" in b || "time" in b) out.reminder_sent_at = "";
  if ("done" in b) out.done = b.done ? 1 : 0;
  return out;
}

const PHASES = ["basis", "aufbau", "peak", "rennen", "taper"];

function weekFields(b: Record<string, any>, full = false) {
  const out: Record<string, any> = {};
  if (full || "phase" in b) {
    const p = str(b.phase, 12);
    out.phase = PHASES.includes(p) ? p : "basis";
  }
  if (full || "focus" in b) out.focus = str(b.focus, 160);
  return out;
}

function workoutFields(b: Record<string, any>, full = false) {
  const out: Record<string, any> = {};
  if (full || "day" in b) {
    const n = Number(b.day);
    out.day = Number.isInteger(n) && n >= 0 && n <= 6 ? n : 0;
  }
  if (full || "sport" in b) {
    const s = str(b.sport, 20);
    out.sport = SPORTS.includes(s) ? s : "kraft";
  }
  if (full || "title" in b) {
    const title = str(b.title, 120);
    if (!title) throw new HttpError(400, "Bitte einen Titel angeben.");
    out.title = title;
  }
  if (full || "duration" in b) {
    const n = Math.round(Number(b.duration));
    out.duration = Number.isFinite(n) ? Math.max(0, Math.min(1440, n)) : 0;
  }
  if (full || "distance" in b) {
    const n = Number(b.distance);
    out.distance = Number.isFinite(n) ? Math.round(Math.max(0, Math.min(2000, n)) * 100) / 100 : 0;
  }
  if (full || "intensity" in b) out.intensity = str(b.intensity, 80);
  if (full || "notes" in b) out.notes = str(b.notes, 1000);
  return out;
}

const SEGMENT_DURATIONS = ["time", "distance", "reps", "open"];
const SEGMENT_CATEGORIES = [
  "none",
  "aufwaermen",
  "sprint",
  "intervall",
  "pause",
  "erholung",
  "steigerung",
  "cooldown",
  "dauerlauf",
  "technik",
  "bergauf",
  "test",
];
const SEGMENT_GOALS = ["none", "herzfrequenz", "tempo", "leistung", "kadenz", "gewicht"];
const TARGET_TYPES = ["herzfrequenz", "tempo", "leistung", "kadenz", "gewicht"];

function targetFields(b: Record<string, any>, full = false) {
  const out: Record<string, any> = {};
  if (full || "name" in b) {
    const name = str(b.name, 60);
    if (!name) throw new HttpError(400, "Bitte einen Namen angeben.");
    out.name = name;
  }
  if (full || "type" in b) {
    const t = str(b.type, 20);
    out.type = TARGET_TYPES.includes(t) ? t : "herzfrequenz";
  }
  if (full || "value" in b) {
    const value = str(b.value, 80);
    if (!value) throw new HttpError(400, "Bitte einen Zielwert angeben.");
    out.value = value;
  }
  return out;
}

function segmentFields(b: Record<string, any>, full = false) {
  const out: Record<string, any> = {};
  if (full || "sport" in b) {
    const s = str(b.sport, 20);
    out.sport = SPORTS.includes(s) ? s : "kraft";
  }
  if (full || "category" in b) {
    const c = str(b.category, 20);
    out.category = SEGMENT_CATEGORIES.includes(c) ? c : "none";
  }
  if (full || "notes" in b) out.notes = str(b.notes, 200);
  if (full || "duration_type" in b) {
    const t = str(b.duration_type, 10);
    out.duration_type = SEGMENT_DURATIONS.includes(t) ? t : "time";
  }
  if (full || "duration_seconds" in b) {
    const n = Math.round(Number(b.duration_seconds));
    out.duration_seconds = Number.isFinite(n) ? Math.max(0, Math.min(86400, n)) : 0;
  }
  if (full || "distance" in b) {
    const n = Number(b.distance);
    out.distance = Number.isFinite(n) ? Math.round(Math.max(0, Math.min(2000, n)) * 100) / 100 : 0;
  }
  if (full || "reps" in b) {
    const n = Math.round(Number(b.reps));
    out.reps = Number.isFinite(n) ? Math.max(0, Math.min(1000, n)) : 0;
  }
  for (const n of [1, 2]) {
    if (full || `goal${n}_type` in b) {
      const t = str(b[`goal${n}_type`], 20);
      out[`goal${n}_type`] = SEGMENT_GOALS.includes(t) ? t : "none";
    }
    if (full || `goal${n}_value` in b) out[`goal${n}_value`] = str(b[`goal${n}_value`], 80);
  }
  return out;
}

/* ---------------- Queries ---------------- */

const EVENT_Q = `SELECT e.*, c.name AS category_name, c.color AS category_color
  FROM events e LEFT JOIN categories c ON c.id = e.category_id`;

const TASK_Q = `SELECT t.*, c.name AS category_name, c.color AS category_color
  FROM tasks t LEFT JOIN categories c ON c.id = t.category_id`;

const PLAN_Q = `SELECT p.*, c.name AS category_name, c.color AS category_color
  FROM plan_blocks p LEFT JOIN categories c ON c.id = p.category_id`;

const SESSION_Q = `SELECT s.*, p.name AS plan_name, p.sport AS plan_sport FROM training_sessions s
  JOIN training_plans p ON p.id = s.plan_id`;

const TASK_ORDER = `ORDER BY t.done ASC,
  CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
  CASE WHEN t.due_date = '' THEN 1 ELSE 0 END, t.due_date ASC, t.id DESC`;

async function getRow(table: string, id: number, userId: number) {
  if (table === "events")
    return await db.query(`${EVENT_Q} WHERE e.id = ? AND e.user_id = ?`).get(id, userId);
  if (table === "tasks")
    return await db.query(`${TASK_Q} WHERE t.id = ? AND t.user_id = ?`).get(id, userId);
  if (table === "plan_blocks")
    return await db.query(`${PLAN_Q} WHERE p.id = ? AND p.user_id = ?`).get(id, userId);
  return await db.query("SELECT * FROM goals WHERE id = ? AND user_id = ?").get(id, userId);
}

async function updateRow(table: string, id: number, fields: Record<string, any>) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sets = keys.map((k) => `${k} = ?`).join(", ");
  const values = keys.map((k) => fields[k]);
  if (table === "categories") {
    await db.query(`UPDATE categories SET ${sets} WHERE id = ?`).run(...values, id);
    return;
  }
  await db.query(`UPDATE ${table} SET ${sets}, updated_at = ? WHERE id = ?`).run(...values, nowISO(), id);
}

const OWNERSHIP_QUERIES: Record<string, string> = {
  categories: "SELECT 1 FROM categories WHERE id = ? AND user_id = ?",
  events: "SELECT 1 FROM events WHERE id = ? AND user_id = ?",
  tasks: "SELECT 1 FROM tasks WHERE id = ? AND user_id = ?",
  plan_blocks: "SELECT 1 FROM plan_blocks WHERE id = ? AND user_id = ?",
  goals: "SELECT 1 FROM goals WHERE id = ? AND user_id = ?",
  year_goals: "SELECT 1 FROM year_goals WHERE id = ? AND user_id = ?",
  training_plans: "SELECT 1 FROM training_plans WHERE id = ? AND user_id = ?",
  training_targets: "SELECT 1 FROM training_targets WHERE id = ? AND user_id = ?",
  training_weeks: "SELECT 1 FROM training_weeks WHERE id = ? AND user_id = ?",
  training_workouts:
    "SELECT 1 FROM training_workouts w JOIN training_weeks wk ON wk.id = w.week_id WHERE w.id = ? AND wk.user_id = ?",
  training_segments:
    "SELECT 1 FROM training_segments sg JOIN training_workouts w ON w.id = sg.workout_id JOIN training_weeks wk ON wk.id = w.week_id WHERE sg.id = ? AND wk.user_id = ?",
  exercises:
    "SELECT 1 FROM exercises e JOIN training_plans p ON p.id = e.plan_id WHERE e.id = ? AND p.user_id = ?",
  training_sessions:
    "SELECT 1 FROM training_sessions s JOIN training_plans p ON p.id = s.plan_id WHERE s.id = ? AND p.user_id = ?",
};

async function requireOwned(table: string, id: number, userId: number) {
  const sql = OWNERSHIP_QUERIES[table];
  const row = sql ? await db.query(sql).get(id, userId) : null;
  if (!row) throw new HttpError(404, "Eintrag nicht gefunden.");
}

/* ---------------- Import / Export ---------------- */

async function exportAll(userId: number) {
  const q = async (sql: string, ...params: any[]) => await db.query(sql).all(...params);
  return {
    app: "zentrale",
    version: 1,
    exportedAt: nowISO(),
    categories: await q(
      "SELECT id, name, color, sort FROM categories WHERE user_id = ? ORDER BY sort, id",
      userId,
    ),
    events: await q("SELECT * FROM events WHERE user_id = ? ORDER BY id", userId),
    tasks: await q("SELECT * FROM tasks WHERE user_id = ? ORDER BY id", userId),
    plans: await q("SELECT * FROM plan_blocks WHERE user_id = ? ORDER BY id", userId),
    goals: await q("SELECT * FROM goals WHERE user_id = ? ORDER BY id", userId),
    yearGoals: await q(
      "SELECT * FROM year_goals WHERE user_id = ? ORDER BY year, month, id",
      userId,
    ),
    training: await q("SELECT * FROM training_plans WHERE user_id = ? ORDER BY id", userId),
    weeks: await q(
      "SELECT * FROM training_weeks WHERE user_id = ? ORDER BY position, id",
      userId,
    ),
    workouts: await q(
      `SELECT w.* FROM training_workouts w
         JOIN training_weeks wk ON wk.id = w.week_id
        WHERE wk.user_id = ? ORDER BY w.week_id, w.day, w.position, w.id`,
      userId,
    ),
    segments: await q(
      `SELECT sg.* FROM training_segments sg
         JOIN training_workouts w ON w.id = sg.workout_id
         JOIN training_weeks wk ON wk.id = w.week_id
        WHERE wk.user_id = ? ORDER BY sg.workout_id, sg.position, sg.id`,
      userId,
    ),
    targets: await q(
      "SELECT * FROM training_targets WHERE user_id = ? ORDER BY sort, id",
      userId,
    ),
    exercises: await q(
      `SELECT e.* FROM exercises e JOIN training_plans p ON p.id = e.plan_id
        WHERE p.user_id = ? ORDER BY e.plan_id, e.position, e.id`,
      userId,
    ),
    sessions: await q(
      `SELECT s.* FROM training_sessions s JOIN training_plans p ON p.id = s.plan_id
        WHERE p.user_id = ? ORDER BY s.date, s.id`,
      userId,
    ),
  };
}

async function importAll(data: Record<string, any>, userId: number) {
  const cats = Array.isArray(data.categories) ? data.categories.slice(0, 500) : [];
  const events = Array.isArray(data.events) ? data.events.slice(0, 20000) : [];
  const tasks = Array.isArray(data.tasks) ? data.tasks.slice(0, 20000) : [];
  const plans = Array.isArray(data.plans) ? data.plans.slice(0, 20000) : [];
  const goals = Array.isArray(data.goals) ? data.goals.slice(0, 20000) : [];
  const yearGoals = Array.isArray(data.yearGoals) ? data.yearGoals.slice(0, 20000) : [];
  const training = Array.isArray(data.training) ? data.training.slice(0, 5000) : [];
  const weeks = Array.isArray(data.weeks) ? data.weeks.slice(0, 20000) : [];
  const workouts = Array.isArray(data.workouts) ? data.workouts.slice(0, 50000) : [];
  const segments = Array.isArray(data.segments) ? data.segments.slice(0, 50000) : [];
  const targets = Array.isArray(data.targets) ? data.targets.slice(0, 5000) : [];
  const exercises = Array.isArray(data.exercises) ? data.exercises.slice(0, 20000) : [];
  const sessions = Array.isArray(data.sessions) ? data.sessions.slice(0, 20000) : [];

  await db.transaction(async () => {
    await db.query("DELETE FROM training_plans WHERE user_id = ?").run(userId);
    await db.query("DELETE FROM events WHERE user_id = ?").run(userId);
    await db.query("DELETE FROM tasks WHERE user_id = ?").run(userId);
    await db.query("DELETE FROM plan_blocks WHERE user_id = ?").run(userId);
    await db.query("DELETE FROM goals WHERE user_id = ?").run(userId);
    await db.query("DELETE FROM year_goals WHERE user_id = ?").run(userId);
    await db.query("DELETE FROM training_targets WHERE user_id = ?").run(userId);
    await db.query("DELETE FROM categories WHERE user_id = ?").run(userId);

    const catMap = new Map<number, number>();
    const insCat = db.query(
      "INSERT INTO categories (user_id, name, color, sort, created_at) VALUES (?, ?, ?, ?, ?)",
    );
    for (const c of cats) {
      try {
        const name = str(c?.name, 60);
        if (!name) continue;
        const oldId = Number(c?.id);
        const info = await insCat.run(
          userId,
          name,
          color(c?.color),
          Number(c?.sort) || 0,
          nowISO(),
        );
        if (Number.isInteger(oldId) && oldId > 0) {
          catMap.set(oldId, Number(info.lastInsertRowid));
        }
      } catch {
        /* skip invalid row */
      }
    }
    const mapCategory = (value: unknown) => catMap.get(Number(value)) ?? null;

    const insEvent = db.query(
      `INSERT INTO events (title, notes, date, start_time, end_time, all_day, location, reminder_minutes, category_id, user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const e of events) {
      try {
        const f = await eventFields(e, true, userId);
        await insEvent.run(
          f.title,
          f.notes ?? "",
          f.date,
          f.start_time ?? "",
          f.end_time ?? "",
          f.all_day ?? 0,
          f.location ?? "",
          f.reminder_minutes ?? 0,
          mapCategory(e?.category_id),
          userId,
          nowISO(),
          nowISO(),
        );
      } catch {
        /* skip invalid row */
      }
    }

    const insTask = db.query(
      `INSERT INTO tasks (title, notes, due_date, priority, reminder_minutes, category_id, user_id, done, done_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const t of tasks) {
      try {
        const f = await taskFields(t, true, userId);
        await insTask.run(
          f.title,
          f.notes ?? "",
          f.due_date ?? "",
          f.priority ?? "normal",
          f.reminder_minutes ?? 0,
          mapCategory(t?.category_id),
          userId,
          t?.done ? 1 : 0,
          t?.done ? nowISO() : null,
          nowISO(),
          nowISO(),
        );
      } catch {
        /* skip invalid row */
      }
    }

    const insPlan = db.query(
      `INSERT INTO plan_blocks (date, start_time, end_time, title, notes, kind, category_id, user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const p of plans) {
      try {
        const f = await planFields(p, true, userId);
        await insPlan.run(
          f.date,
          f.start_time,
          f.end_time,
          f.title,
          f.notes ?? "",
          f.kind ?? "fokus",
          mapCategory(p?.category_id),
          userId,
          nowISO(),
          nowISO(),
        );
      } catch {
        /* skip invalid row */
      }
    }

    const insGoal = db.query(
      "INSERT INTO goals (week_start, title, user_id, done, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    );
    for (const g of goals) {
      try {
        const f = goalFields(g, true);
        await insGoal.run(f.week_start, f.title, userId, g?.done ? 1 : 0, nowISO(), nowISO());
      } catch {
        /* skip invalid row */
      }
    }

    const insYearGoal = db.query(
      "INSERT INTO year_goals (user_id, year, month, title, notes, done, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    for (const g of yearGoals) {
      try {
        const year = Number(g?.year);
        const month = Number(g?.month);
        const title = str(g?.title, 160);
        if (!title || !Number.isInteger(year) || year < 2000 || year > 2100) continue;
        if (!Number.isInteger(month) || month < 1 || month > 12) continue;
        await insYearGoal.run(
          userId,
          year,
          month,
          title,
          str(g?.notes, 2000),
          g?.done ? 1 : 0,
          nowISO(),
          nowISO(),
        );
      } catch {
        /* skip invalid row */
      }
    }

    const insTarget = db.query(
      "INSERT INTO training_targets (user_id, name, type, value, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    for (const t of targets) {
      try {
        const f = targetFields(t, true);
        await insTarget.run(
          userId,
          f.name,
          f.type,
          f.value,
          Number.isFinite(Number(t?.sort)) ? Number(t.sort) : 0,
          nowISO(),
          nowISO(),
        );
      } catch {
        /* skip invalid row */
      }
    }

    const planMap = new Map<number, number>();
    const insTraining = db.query(
      "INSERT INTO training_plans (user_id, name, sport, start_date, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    for (const t of training) {
      try {
        const f = trainingFields(t, true);
        const oldId = Number(t?.id);
        const info = await insTraining.run(
          userId,
          f.name,
          f.sport ?? "kraft",
          f.start_date ?? "",
          f.notes ?? "",
          nowISO(),
          nowISO(),
        );
        if (Number.isInteger(oldId) && oldId > 0) {
          planMap.set(oldId, Number(info.lastInsertRowid));
        }
      } catch {
        /* skip invalid row */
      }
    }

    const weekMap = new Map<number, number>();
    const insWeek = db.query(
      `INSERT INTO training_weeks (user_id, plan_id, phase, focus, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    let weekIndex = 0;
    for (const wk of weeks) {
      weekIndex += 1;
      try {
        const f = weekFields(wk, true);
        const oldId = Number(wk?.id);
        const info = await insWeek.run(
          userId,
          planMap.get(Number(wk?.plan_id)) ?? null,
          f.phase ?? "basis",
          f.focus ?? "",
          Number.isInteger(Number(wk?.position)) ? Number(wk.position) : weekIndex,
          nowISO(),
          nowISO(),
        );
        if (Number.isInteger(oldId) && oldId > 0) {
          weekMap.set(oldId, Number(info.lastInsertRowid));
        }
      } catch {
        /* skip invalid row */
      }
    }

    const workoutMap = new Map<number, number>();
    const insWorkout = db.query(
      `INSERT INTO training_workouts (week_id, plan_id, day, sport, title, duration, distance, intensity, notes, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    let workoutIndex = 0;
    for (const w of workouts) {
      try {
        const weekId = weekMap.get(Number(w?.week_id));
        if (!weekId) continue;
        const f = workoutFields(w, true);
        workoutIndex += 1;
        const oldId = Number(w?.id);
        const info = await insWorkout.run(
          weekId,
          planMap.get(Number(w?.plan_id)) ?? null,
          f.day ?? 0,
          f.sport ?? "kraft",
          f.title,
          f.duration ?? 0,
          f.distance ?? 0,
          f.intensity ?? "",
          f.notes ?? "",
          Number.isInteger(Number(w?.position)) ? Number(w.position) : workoutIndex,
          nowISO(),
          nowISO(),
        );
        if (Number.isInteger(oldId) && oldId > 0) {
          workoutMap.set(oldId, Number(info.lastInsertRowid));
        }
      } catch {
        /* skip invalid row */
      }
    }

    const insSegment = db.query(
      `INSERT INTO training_segments (workout_id, position, sport, category, notes, duration_type, duration_seconds, distance, reps, goal1_type, goal1_value, goal2_type, goal2_value, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    let segmentIndex = 0;
    for (const s of segments) {
      try {
        const workoutId = workoutMap.get(Number(s?.workout_id));
        if (!workoutId) continue;
        const f = segmentFields(s, true);
        segmentIndex += 1;
        await insSegment.run(
          workoutId,
          Number.isInteger(Number(s?.position)) ? Number(s.position) : segmentIndex,
          f.sport ?? "kraft",
          f.category ?? "none",
          f.notes ?? "",
          f.duration_type ?? "time",
          f.duration_seconds ?? 0,
          f.distance ?? 0,
          f.reps ?? 0,
          f.goal1_type ?? "none",
          f.goal1_value ?? "",
          f.goal2_type ?? "none",
          f.goal2_value ?? "",
          nowISO(),
          nowISO(),
        );
      } catch {
        /* skip invalid row */
      }
    }

    const insExercise = db.query(
      `INSERT INTO exercises (plan_id, name, sets, reps, duration, weight, notes, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    let exerciseIndex = 0;
    for (const ex of exercises) {
      exerciseIndex += 1;
      try {
        const planId = planMap.get(Number(ex?.plan_id));
        if (!planId) continue;
        const f = exerciseFields(ex, true);
        await insExercise.run(
          planId,
          f.name,
          f.sets ?? "",
          f.reps ?? "",
          f.duration ?? "",
          f.weight ?? "",
          f.notes ?? "",
          Number.isInteger(Number(ex?.position)) ? Number(ex.position) : exerciseIndex,
          nowISO(),
          nowISO(),
        );
      } catch {
        /* skip invalid row */
      }
    }

    const insSession = db.query(
      `INSERT INTO training_sessions (plan_id, date, time, reminder_minutes, done, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const s of sessions) {
      try {
        const planId = planMap.get(Number(s?.plan_id));
        if (!planId) continue;
        const f = await sessionFields({ ...s, plan_id: planId }, true, userId);
        await insSession.run(planId, f.date, f.time ?? "", f.reminder_minutes ?? 0, s?.done ? 1 : 0, f.notes ?? "", nowISO(), nowISO());
      } catch {
        /* skip invalid row */
      }
    }
  });

  return {
    categories: cats.length,
    events: events.length,
    tasks: tasks.length,
    plans: plans.length,
    goals: goals.length,
    yearGoals: yearGoals.length,
    training: training.length,
    weeks: weeks.length,
    workouts: workouts.length,
    segments: segments.length,
    targets: targets.length,
    exercises: exercises.length,
    sessions: sessions.length,
  };
}

/* ---------------- Routing ---------------- */

type Ctx = {
  req: Request;
  url: URL;
  user: SessionUser;
  params: string[];
  body: Record<string, any>;
};

type Handler = (ctx: Ctx) => Response | Promise<Response>;

const routes: { method: string; re: RegExp; body: boolean; fn: Handler }[] = [];

function define(method: string, path: string, fn: Handler, body = false) {
  const pattern = "^" + path.replace(/:id/g, "(\\d+)") + "$";
  routes.push({ method, re: new RegExp(pattern), body, fn });
}

define("GET", "/categories", async ({ user }) => json(await listCategories(user.id)));

async function listCategories(userId: number) {
  return await db
    .query(
      `SELECT c.*,
        (SELECT COUNT(*) FROM events e WHERE e.category_id = c.id AND e.user_id = ?) +
        (SELECT COUNT(*) FROM tasks t WHERE t.category_id = c.id AND t.user_id = ?) +
        (SELECT COUNT(*) FROM plan_blocks p WHERE p.category_id = c.id AND p.user_id = ?) AS usage_count
       FROM categories c WHERE c.user_id = ? ORDER BY c.sort, c.id`,
    )
    .all(userId, userId, userId, userId);
}

define(
  "POST",
  "/categories",
  async ({ body, user }) => {
    const f = categoryFields(body, true);
    const sort = (
      await db
        .query("SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM categories WHERE user_id = ?")
        .get(user.id) as { s: number }
    ).s;
    const info = await db
      .query("INSERT INTO categories (user_id, name, color, sort, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(user.id, f.name, f.color, sort, nowISO());
    return json(
      await db.query("SELECT * FROM categories WHERE id = ?").get(Number(info.lastInsertRowid)),
      201,
    );
  },
  true,
);

define(
  "PATCH",
  "/categories/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("categories", id, user.id);
    await updateRow("categories", id, categoryFields(body));
    return json(await db.query("SELECT * FROM categories WHERE id = ?").get(id));
  },
  true,
);

define("DELETE", "/categories/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("categories", id, user.id);
  await db.query("DELETE FROM categories WHERE id = ?").run(id);
  return json({ ok: true });
});

define("GET", "/events", async ({ url, user }) => {
  const from = url.searchParams.get("from") ?? todayISO();
  const to = url.searchParams.get("to") ?? from;
  if (!isDate(from) || !isDate(to)) throw new HttpError(400, "Ungültiger Zeitraum.");
  const rows = await db
    .query(
      `${EVENT_Q} WHERE e.date BETWEEN ? AND ? AND e.user_id = ?
       ORDER BY e.date, CASE WHEN e.all_day = 1 THEN '00:00' WHEN e.start_time = '' THEN '23:59' ELSE e.start_time END, e.id`,
    )
    .all(from, to, user.id);
  return json(rows);
});

define(
  "POST",
  "/events",
  async ({ body, user }) => {
    const f = await eventFields(body, true, user.id);
    const info = await db
      .query(
        `INSERT INTO events (title, notes, date, start_time, end_time, all_day, location, reminder_minutes, category_id, user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        f.title,
        f.notes,
        f.date,
        f.start_time,
        f.end_time,
        f.all_day,
        f.location,
        f.reminder_minutes ?? 0,
        f.category_id,
        user.id,
        nowISO(),
        nowISO(),
      );
    return json(await getRow("events", Number(info.lastInsertRowid), user.id), 201);
  },
  true,
);

define(
  "PATCH",
  "/events/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("events", id, user.id);
    await updateRow("events", id, await eventFields(body, false, user.id));
    return json(await getRow("events", id, user.id));
  },
  true,
);

define("DELETE", "/events/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("events", id, user.id);
  await db.query("DELETE FROM events WHERE id = ?").run(id);
  return json({ ok: true });
});

define("GET", "/tasks", async ({ user }) =>
  json(await db.query(`${TASK_Q} WHERE t.user_id = ? ${TASK_ORDER}`).all(user.id)),
);

define(
  "POST",
  "/tasks",
  async ({ body, user }) => {
    const f = await taskFields(body, true, user.id);
    const done = body.done ? 1 : 0;
    const info = await db
      .query(
        `INSERT INTO tasks (title, notes, due_date, priority, reminder_minutes, category_id, user_id, done, done_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        f.title,
        f.notes,
        f.due_date,
        f.priority,
        f.reminder_minutes ?? 0,
        f.category_id,
        user.id,
        done,
        done ? nowISO() : null,
        nowISO(),
        nowISO(),
      );
    return json(await getRow("tasks", Number(info.lastInsertRowid), user.id), 201);
  },
  true,
);

define(
  "PATCH",
  "/tasks/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("tasks", id, user.id);
    await updateRow("tasks", id, await taskFields(body, false, user.id));
    return json(await getRow("tasks", id, user.id));
  },
  true,
);

define("DELETE", "/tasks/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("tasks", id, user.id);
  await db.query("DELETE FROM tasks WHERE id = ?").run(id);
  return json({ ok: true });
});

define("POST", "/tasks/clear-done", async ({ user }) => {
  const info = await db.query("DELETE FROM tasks WHERE done = 1 AND user_id = ?").run(user.id);
  return json({ deleted: info.changes });
});

define("GET", "/plans", async ({ url, user }) => {
  const from = url.searchParams.get("from") ?? todayISO();
  const to = url.searchParams.get("to") ?? from;
  if (!isDate(from) || !isDate(to)) throw new HttpError(400, "Ungültiger Zeitraum.");
  const rows = await db
    .query(
      `${PLAN_Q} WHERE p.date BETWEEN ? AND ? AND p.user_id = ? ORDER BY p.date, p.start_time, p.id`,
    )
    .all(from, to, user.id);
  return json(rows);
});

define(
  "POST",
  "/plans",
  async ({ body, user }) => {
    const f = await planFields(body, true, user.id);
    const info = await db
      .query(
        `INSERT INTO plan_blocks (date, start_time, end_time, title, notes, kind, category_id, user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        f.date,
        f.start_time,
        f.end_time,
        f.title,
        f.notes,
        f.kind,
        f.category_id,
        user.id,
        nowISO(),
        nowISO(),
      );
    return json(await getRow("plan_blocks", Number(info.lastInsertRowid), user.id), 201);
  },
  true,
);

define(
  "PATCH",
  "/plans/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("plan_blocks", id, user.id);
    await updateRow("plan_blocks", id, await planFields(body, false, user.id));
    return json(await getRow("plan_blocks", id, user.id));
  },
  true,
);

define("DELETE", "/plans/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("plan_blocks", id, user.id);
  await db.query("DELETE FROM plan_blocks WHERE id = ?").run(id);
  return json({ ok: true });
});

define("GET", "/goals", async ({ url, user }) => {
  const week = url.searchParams.get("week") ?? mondayOf(todayISO());
  if (!isDate(week)) throw new HttpError(400, "Ungültige Woche.");
  return json(
    await db
      .query("SELECT * FROM goals WHERE week_start = ? AND user_id = ? ORDER BY done, id")
      .all(mondayOf(week), user.id),
  );
});

define(
  "POST",
  "/goals",
  async ({ body, user }) => {
    const f = goalFields(body, true);
    const info = await db
      .query(
        "INSERT INTO goals (week_start, title, user_id, done, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)",
      )
      .run(f.week_start, f.title, user.id, nowISO(), nowISO());
    return json(
      await db.query("SELECT * FROM goals WHERE id = ?").get(Number(info.lastInsertRowid)),
      201,
    );
  },
  true,
);

define(
  "PATCH",
  "/goals/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("goals", id, user.id);
    await updateRow("goals", id, goalFields(body));
    return json(await db.query("SELECT * FROM goals WHERE id = ?").get(id));
  },
  true,
);

define("DELETE", "/goals/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("goals", id, user.id);
  await db.query("DELETE FROM goals WHERE id = ?").run(id);
  return json({ ok: true });
});

/* Jahresziele */

const YEAR_GOAL_YEAR = 2027;

function monthStart(year: number, month: number) {
  return `${year}-${pad(month)}-01`;
}

// Ziele lassen sich nur bis zum Anfang des jeweiligen Monats ändern.
function monthIsOpen(year: number, month: number) {
  return todayISO() < monthStart(year, month);
}

function checkYearMonth(year: unknown, month: unknown) {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new HttpError(400, "Ungültiges Jahr.");
  if (!Number.isInteger(m) || m < 1 || m > 12) throw new HttpError(400, "Ungültiger Monat.");
  return { year: y, month: m };
}

define("GET", "/year-goals", async ({ url, user }) => {
  const { year } = checkYearMonth(url.searchParams.get("year") ?? YEAR_GOAL_YEAR, 1);
  return json(
    await db
      .query(
        "SELECT * FROM year_goals WHERE year = ? AND user_id = ? ORDER BY month, done, id",
      )
      .all(year, user.id),
  );
});

define(
  "POST",
  "/year-goals",
  async ({ body, user }) => {
    const title = str(body.title, 160);
    if (!title) throw new HttpError(400, "Bitte ein Ziel angeben.");
    const notes = str(body.notes, 2000);
    const { year, month } = checkYearMonth(body.year ?? YEAR_GOAL_YEAR, body.month);
    if (!monthIsOpen(year, month)) {
      throw new HttpError(403, "Dieser Monat hat begonnen. Ziele sind gesperrt.");
    }
    const info = await db
      .query(
        "INSERT INTO year_goals (user_id, year, month, title, notes, done, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
      )
      .run(user.id, year, month, title, notes, nowISO(), nowISO());
    return json(
      await db.query("SELECT * FROM year_goals WHERE id = ?").get(Number(info.lastInsertRowid)),
      201,
    );
  },
  true,
);

define(
  "PATCH",
  "/year-goals/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("year_goals", id, user.id);
    const row = (await db.query("SELECT * FROM year_goals WHERE id = ?").get(id)) as any;
    if (!monthIsOpen(row.year, row.month)) {
      throw new HttpError(403, "Dieser Monat hat begonnen. Ziele sind gesperrt.");
    }
    const fields: Record<string, any> = {};
    if ("title" in body) {
      const title = str(body.title, 160);
      if (!title) throw new HttpError(400, "Bitte ein Ziel angeben.");
      fields.title = title;
    }
    if ("notes" in body) fields.notes = str(body.notes, 2000);
    if ("done" in body) fields.done = body.done ? 1 : 0;
    if (!Object.keys(fields).length) throw new HttpError(400, "Keine Änderung.");
    await updateRow("year_goals", id, fields);
    return json(await db.query("SELECT * FROM year_goals WHERE id = ?").get(id));
  },
  true,
);

define("DELETE", "/year-goals/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("year_goals", id, user.id);
  const row = (await db.query("SELECT * FROM year_goals WHERE id = ?").get(id)) as any;
  if (!monthIsOpen(row.year, row.month)) {
    throw new HttpError(403, "Dieser Monat hat begonnen. Ziele sind gesperrt.");
  }
  await db.query("DELETE FROM year_goals WHERE id = ?").run(id);
  return json({ ok: true });
});

/* Erinnerungen */

// Die App rechnet in deutscher Ortszeit, damit "1 Std vorher" auch in Sommerzeit stimmt.
function localNow(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

function shiftMinute(stamp: string, minutes: number) {
  const dt = new Date(`${stamp.slice(0, 16)}:00Z`);
  dt.setUTCMinutes(dt.getUTCMinutes() + minutes);
  return dt.toISOString().slice(0, 16);
}

function itemTime(date: string, time: string) {
  const d = isDate(date) ? date : todayISO();
  const t = TIME_RE.test(time) ? time : "09:00";
  return `${d}T${t}`;
}

function deStamp(stamp: string) {
  const [date, time] = stamp.split("T");
  const [y, m, d] = date.split("-");
  return `${d}.${m}.${y}, ${time}`;
}

// Liefert fällige Erinnerungen und markiert sie danach als gesendet.
define("GET", "/reminders/due", async ({ user }) => {
  const now = localNow();
  const oldest = shiftMinute(now, -180);
  const items: {
    kind: string;
    id: number;
    title: string;
    body: string;
    at: string;
  }[] = [];
  const sent: Record<string, number[]> = { events: [], tasks: [], training_sessions: [] };

  const events = await db
    .query(
      "SELECT id, title, date, start_time, all_day, location, reminder_minutes FROM events WHERE user_id = ? AND reminder_minutes > 0 AND reminder_sent_at = ''",
    )
    .all(user.id);
  for (const e of events as any[]) {
    const at = itemTime(e.date, e.start_time);
    const remindAt = shiftMinute(at, -Number(e.reminder_minutes));
    if (remindAt > now || at < oldest) continue;
    items.push({
      kind: "event",
      id: Number(e.id),
      title: e.title,
      body: `${e.all_day ? "Ganztägig" : "Termin"} am ${deStamp(at)}${e.location ? ` · ${e.location}` : ""}`,
      at,
    });
    sent.events.push(Number(e.id));
  }

  const tasks = await db
    .query(
      "SELECT id, title, due_date, reminder_minutes FROM tasks WHERE user_id = ? AND done = 0 AND due_date <> '' AND reminder_minutes > 0 AND reminder_sent_at = ''",
    )
    .all(user.id);
  for (const t of tasks as any[]) {
    const at = itemTime(t.due_date, "09:00");
    const remindAt = shiftMinute(at, -Number(t.reminder_minutes));
    if (remindAt > now || at < oldest) continue;
    items.push({
      kind: "task",
      id: Number(t.id),
      title: t.title,
      body: `Aufgabe bis ${deStamp(at)}`,
      at,
    });
    sent.tasks.push(Number(t.id));
  }

  const sessions = await db
    .query(
      `SELECT s.id, s.date, s.time, s.reminder_minutes, p.name FROM training_sessions s
         JOIN training_plans p ON p.id = s.plan_id
        WHERE p.user_id = ? AND s.done = 0 AND s.reminder_minutes > 0 AND s.reminder_sent_at = ''`,
    )
    .all(user.id);
  for (const s of sessions as any[]) {
    const at = itemTime(s.date, s.time);
    const remindAt = shiftMinute(at, -Number(s.reminder_minutes));
    if (remindAt > now || at < oldest) continue;
    items.push({
      kind: "training",
      id: Number(s.id),
      title: s.name,
      body: `Training am ${deStamp(at)}`,
      at,
    });
    sent.training_sessions.push(Number(s.id));
  }

  items.sort((a, b) => a.at.localeCompare(b.at));
  const list = items.slice(0, 20);
  const taken = new Set(list.map((i) => `${i.kind}:${i.id}`));
  const stamp = nowISO();
  for (const [table, ids] of Object.entries(sent)) {
    for (const id of ids) {
      const kind = table === "training_sessions" ? "training" : table === "events" ? "event" : "task";
      if (!taken.has(`${kind}:${id}`)) continue;
      await db.query(`UPDATE ${table} SET reminder_sent_at = ? WHERE id = ?`).run(stamp, id);
    }
  }

  return json({ now, timezone: "Europe/Berlin", items: list });
});

/* Training */

define("GET", "/training", async ({ user }) => {
  const plans = await db
    .query("SELECT * FROM training_plans WHERE user_id = ? ORDER BY created_at, id")
    .all(user.id) as any[];
  const exercises = await db
    .query(
      `SELECT e.* FROM exercises e JOIN training_plans p ON p.id = e.plan_id
        WHERE p.user_id = ? ORDER BY e.position, e.id`,
    )
    .all(user.id) as any[];
  const weeks = await db
    .query("SELECT * FROM training_weeks WHERE user_id = ? ORDER BY position, id")
    .all(user.id) as any[];
  const workouts = await db
    .query(
      `SELECT w.* FROM training_workouts w
         JOIN training_weeks wk ON wk.id = w.week_id
        WHERE wk.user_id = ? ORDER BY w.day, w.position, w.id`,
    )
    .all(user.id) as any[];
  const segments = await db
    .query(
      `SELECT sg.* FROM training_segments sg
         JOIN training_workouts w ON w.id = sg.workout_id
         JOIN training_weeks wk ON wk.id = w.week_id
        WHERE wk.user_id = ? ORDER BY sg.position, sg.id`,
    )
    .all(user.id) as any[];
  const exercisesByPlan = new Map<number, any[]>();
  for (const ex of exercises) {
    if (!exercisesByPlan.has(ex.plan_id)) exercisesByPlan.set(ex.plan_id, []);
    exercisesByPlan.get(ex.plan_id)!.push(ex);
  }
  const segmentsByWorkout = new Map<number, any[]>();
  for (const s of segments) {
    if (!segmentsByWorkout.has(s.workout_id)) segmentsByWorkout.set(s.workout_id, []);
    segmentsByWorkout.get(s.workout_id)!.push(s);
  }
  const workoutsByWeek = new Map<number, any[]>();
  for (const w of workouts) {
    if (!workoutsByWeek.has(w.week_id)) workoutsByWeek.set(w.week_id, []);
    workoutsByWeek.get(w.week_id)!.push({ ...w, segments: segmentsByWorkout.get(w.id) ?? [] });
  }
  return json({
    plans: plans.map((p) => ({ ...p, exercises: exercisesByPlan.get(p.id) ?? [] })),
    weeks: weeks.map((w) => ({ ...w, workouts: workoutsByWeek.get(w.id) ?? [] })),
  });
});

define(
  "POST",
  "/training",
  async ({ body, user }) => {
    const f = trainingFields(body, true);
    const info = await db
      .query(
        "INSERT INTO training_plans (user_id, name, sport, start_date, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(user.id, f.name, f.sport, f.start_date, f.notes, nowISO(), nowISO());
    const plan = await db
      .query("SELECT * FROM training_plans WHERE id = ?")
      .get(Number(info.lastInsertRowid)) as any;
    return json({ ...plan, exercises: [], weeks: [] }, 201);
  },
  true,
);

define(
  "PATCH",
  "/training/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("training_plans", id, user.id);
    await updateRow("training_plans", id, trainingFields(body));
    return json(await db.query("SELECT * FROM training_plans WHERE id = ?").get(id));
  },
  true,
);

define("DELETE", "/training/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("training_plans", id, user.id);
  await db.query("DELETE FROM training_plans WHERE id = ?").run(id);
  return json({ ok: true });
});

/* Trainingswochen und Einheiten */

define(
  "POST",
  "/weeks",
  async ({ body, user }) => {
    const f = weekFields(body, true);
    const position = (
      await db
        .query("SELECT COALESCE(MAX(position), 0) + 1 AS p FROM training_weeks WHERE user_id = ?")
        .get(user.id) as { p: number }
    ).p;
    const info = await db
      .query(
        "INSERT INTO training_weeks (user_id, phase, focus, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(user.id, f.phase, f.focus, position, nowISO(), nowISO());
    return json(
      {
        ...await db.query("SELECT * FROM training_weeks WHERE id = ?").get(Number(info.lastInsertRowid)),
        workouts: [],
      },
      201,
    );
  },
  true,
);

define(
  "PATCH",
  "/weeks/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("training_weeks", id, user.id);
    await updateRow("training_weeks", id, weekFields(body));
    return json(await db.query("SELECT * FROM training_weeks WHERE id = ?").get(id));
  },
  true,
);

define("DELETE", "/weeks/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("training_weeks", id, user.id);
  const week = await db.query("SELECT * FROM training_weeks WHERE id = ?").get(id) as any;
  if (!week) throw new HttpError(404, "Woche nicht gefunden.");
  await db.transaction(async () => {
    await db.query("DELETE FROM training_weeks WHERE id = ?").run(id);
    const list = await db
      .query("SELECT id FROM training_weeks WHERE user_id = ? ORDER BY position, id")
      .all(week.user_id) as { id: number }[];
    const update = db.query("UPDATE training_weeks SET position = ? WHERE id = ?");
    for (const [i, row] of list.entries()) await update.run(i + 1, row.id);
  });
  return json({ ok: true });
});

define(
  "POST",
  "/weeks/:id/move",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("training_weeks", id, user.id);
    const week = await db.query("SELECT * FROM training_weeks WHERE id = ?").get(id) as any;
    if (!week) throw new HttpError(404, "Woche nicht gefunden.");
    const dir = body.dir === "up" ? "up" : "down";
    const list = await db
      .query("SELECT id FROM training_weeks WHERE user_id = ? ORDER BY position, id")
      .all(week.user_id) as { id: number }[];
    const index = list.findIndex((row) => row.id === id);
    const swapWith = dir === "up" ? index - 1 : index + 1;
    if (index === -1 || swapWith < 0 || swapWith >= list.length) return json({ ok: true });
    [list[index], list[swapWith]] = [list[swapWith], list[index]];
    const update = db.query("UPDATE training_weeks SET position = ? WHERE id = ?");
    await db.transaction(async () => {
      for (const [i, row] of list.entries()) await update.run(i + 1, row.id);
    });
    return json({ ok: true });
  },
  true,
);

define(
  "POST",
  "/weeks/:id/workouts",
  async ({ body, params, user }) => {
    const weekId = Number(params[0]);
    await requireOwned("training_weeks", weekId, user.id);
    const planId = Number(body.plan_id);
    if (!Number.isInteger(planId) || planId < 1) {
      throw new HttpError(400, "Bitte einen Trainingsplan für die Einheit wählen.");
    }
    const plan = await db
      .query("SELECT * FROM training_plans WHERE id = ? AND user_id = ?")
      .get(planId, user.id) as any;
    if (!plan) throw new HttpError(400, "Bitte einen Trainingsplan für die Einheit wählen.");
    const f = workoutFields(body, true);
    if (!("sport" in body)) f.sport = plan.sport;
    const position = (
      await db
        .query("SELECT COALESCE(MAX(position), 0) + 1 AS p FROM training_workouts WHERE week_id = ?")
        .get(weekId) as { p: number }
    ).p;
    const info = await db
      .query(
        `INSERT INTO training_workouts (week_id, plan_id, day, sport, title, duration, distance, intensity, notes, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        weekId,
        plan.id,
        f.day,
        f.sport,
        f.title,
        f.duration,
        f.distance,
        f.intensity,
        f.notes,
        position,
        nowISO(),
        nowISO(),
      );
    return json(
      await db.query("SELECT * FROM training_workouts WHERE id = ?").get(Number(info.lastInsertRowid)),
      201,
    );
  },
  true,
);

define(
  "PATCH",
  "/workouts/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("training_workouts", id, user.id);
    const f = workoutFields(body);
    if ("plan_id" in body) {
      const planId = Number(body.plan_id);
      if (!Number.isInteger(planId) || planId < 1) {
        throw new HttpError(400, "Unbekannter Trainingsplan.");
      }
      const plan = await db
        .query("SELECT id FROM training_plans WHERE id = ? AND user_id = ?")
        .get(planId, user.id);
      if (!plan) throw new HttpError(400, "Unbekannter Trainingsplan.");
      f.plan_id = planId;
    }
    await updateRow("training_workouts", id, f);
    return json(await db.query("SELECT * FROM training_workouts WHERE id = ?").get(id));
  },
  true,
);

define("DELETE", "/workouts/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("training_workouts", id, user.id);
  await db.query("DELETE FROM training_workouts WHERE id = ?").run(id);
  return json({ ok: true });
});

define(
  "POST",
  "/workouts/:id/segments",
  async ({ body, params, user }) => {
    const workoutId = Number(params[0]);
    await requireOwned("training_workouts", workoutId, user.id);
    const f = segmentFields(body, true);
    const position = (
      await db
        .query("SELECT COALESCE(MAX(position), 0) + 1 AS p FROM training_segments WHERE workout_id = ?")
        .get(workoutId) as { p: number }
    ).p;
    const info = await db
      .query(
        `INSERT INTO training_segments (workout_id, position, sport, category, notes, duration_type, duration_seconds, distance, reps, goal1_type, goal1_value, goal2_type, goal2_value, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        workoutId,
        position,
        f.sport,
        f.category,
        f.notes,
        f.duration_type,
        f.duration_seconds,
        f.distance,
        f.reps,
        f.goal1_type,
        f.goal1_value,
        f.goal2_type,
        f.goal2_value,
        nowISO(),
        nowISO(),
      );
    return json(
      await db.query("SELECT * FROM training_segments WHERE id = ?").get(Number(info.lastInsertRowid)),
      201,
    );
  },
  true,
);

define(
  "PATCH",
  "/segments/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("training_segments", id, user.id);
    await updateRow("training_segments", id, segmentFields(body));
    return json(await db.query("SELECT * FROM training_segments WHERE id = ?").get(id));
  },
  true,
);

define("DELETE", "/segments/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("training_segments", id, user.id);
  await db.query("DELETE FROM training_segments WHERE id = ?").run(id);
  return json({ ok: true });
});

define(
  "POST",
  "/workouts/:id/segments/reorder",
  async ({ body, params, user }) => {
    const workoutId = Number(params[0]);
    await requireOwned("training_workouts", workoutId, user.id);
    const raw = Array.isArray(body.ids) ? body.ids : [];
    const ids = raw.map(Number).filter((n: number) => Number.isInteger(n) && n > 0);
    const rows = await db
      .query("SELECT id FROM training_segments WHERE workout_id = ? ORDER BY position, id")
      .all(workoutId) as { id: number }[];
    const valid = new Set(rows.map((r) => r.id));
    if (
      ids.length !== rows.length ||
      new Set(ids).size !== ids.length ||
      !ids.every((id: number) => valid.has(id))
    ) {
      throw new HttpError(400, "Ungültige Reihenfolge.");
    }
    const update = db.query("UPDATE training_segments SET position = ? WHERE id = ?");
    await db.transaction(async () => {
      for (const [i, id] of ids.entries()) await update.run(i + 1, id);
    });
    return json({ ok: true });
  },
  true,
);

define(
  "POST",
  "/segments/:id/move",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("training_segments", id, user.id);
    const segment = await db.query("SELECT * FROM training_segments WHERE id = ?").get(id) as any;
    if (!segment) throw new HttpError(404, "Abschnitt nicht gefunden.");
    const dir = body.dir === "up" ? "up" : "down";
    const list = await db
      .query("SELECT id FROM training_segments WHERE workout_id = ? ORDER BY position, id")
      .all(segment.workout_id) as { id: number }[];
    const index = list.findIndex((row) => row.id === id);
    const swapWith = dir === "up" ? index - 1 : index + 1;
    if (index === -1 || swapWith < 0 || swapWith >= list.length) return json({ ok: true });
    [list[index], list[swapWith]] = [list[swapWith], list[index]];
    const update = db.query("UPDATE training_segments SET position = ? WHERE id = ?");
    await db.transaction(async () => {
      for (const [i, row] of list.entries()) await update.run(i + 1, row.id);
    });
    return json({ ok: true });
  },
  true,
);

/* Ziel-Bibliothek */

define("GET", "/targets", async ({ user }) =>
  json(
    await db
      .query("SELECT * FROM training_targets WHERE user_id = ? ORDER BY sort, id")
      .all(user.id),
  ),
);

define(
  "POST",
  "/targets",
  async ({ body, user }) => {
    const f = targetFields(body, true);
    const sort = (
      await db
        .query("SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM training_targets WHERE user_id = ?")
        .get(user.id) as { s: number }
    ).s;
    const info = await db
      .query(
        "INSERT INTO training_targets (user_id, name, type, value, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(user.id, f.name, f.type, f.value, sort, nowISO(), nowISO());
    return json(
      await db.query("SELECT * FROM training_targets WHERE id = ?").get(Number(info.lastInsertRowid)),
      201,
    );
  },
  true,
);

define(
  "PATCH",
  "/targets/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("training_targets", id, user.id);
    await updateRow("training_targets", id, targetFields(body));
    return json(await db.query("SELECT * FROM training_targets WHERE id = ?").get(id));
  },
  true,
);

define("DELETE", "/targets/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("training_targets", id, user.id);
  await db.query("DELETE FROM training_targets WHERE id = ?").run(id);
  return json({ ok: true });
});

define(
  "POST",
  "/weeks/:id/schedule",
  async ({ body, params, user }) => {
    const week = await db
      .query("SELECT * FROM training_weeks WHERE id = ? AND user_id = ?")
      .get(Number(params[0]), user.id) as any;
    if (!week) throw new HttpError(404, "Woche nicht gefunden.");
    const fallback = await db
      .query("SELECT id, start_date FROM training_plans WHERE user_id = ? ORDER BY created_at, id LIMIT 1")
      .get(user.id) as any;
    const chosen = isDate(body.start) ? body.start : fallback?.start_date || todayISO();
    const start = mondayOf(chosen);
    const workouts = await db
      .query("SELECT * FROM training_workouts WHERE week_id = ? ORDER BY day, position, id")
      .all(week.id) as any[];
    const insert = db.query(
      "INSERT INTO training_sessions (plan_id, date, time, done, notes, created_at, updated_at) VALUES (?, ?, '', 0, ?, ?, ?)",
    );
    let created = 0;
    let skipped = 0;
    for (const w of workouts) {
      const planId = w.plan_id || fallback?.id;
      if (!planId) continue;
      const date = shiftDate(start, (week.position - 1) * 7 + w.day);
      const totals = await db
        .query(
          `SELECT COALESCE(SUM(CASE WHEN duration_type = 'time' THEN duration_seconds ELSE 0 END), 0) AS secs,
                  COALESCE(SUM(CASE WHEN duration_type = 'distance' THEN distance ELSE 0 END), 0) AS km
             FROM training_segments WHERE workout_id = ?`,
        )
        .get(w.id) as { secs: number; km: number };
      const minutes = w.duration || Math.round((totals.secs ?? 0) / 60);
      const km = w.distance || totals.km || 0;
      const notes = [
        w.title,
        minutes ? `${minutes} min` : "",
        km ? `${km} km` : "",
        w.intensity,
      ]
        .filter(Boolean)
        .join(" · ");
      const exists = await db
        .query(
          "SELECT id FROM training_sessions WHERE plan_id = ? AND date = ? AND substr(notes, 1, ?) = ?",
        )
        .get(planId, date, w.title.length, w.title);
      if (exists) {
        skipped += 1;
        continue;
      }
      await insert.run(planId, date, notes, nowISO(), nowISO());
      created += 1;
    }
    return json({ ok: true, created, skipped, start });
  },
  true,
);

define(
  "POST",
  "/training/:id/exercises",
  async ({ body, params, user }) => {
    const planId = Number(params[0]);
    await requireOwned("training_plans", planId, user.id);
    const f = exerciseFields(body, true);
    const position = (
      await db
        .query("SELECT COALESCE(MAX(position), 0) + 1 AS p FROM exercises WHERE plan_id = ?")
        .get(planId) as { p: number }
    ).p;
    const info = await db
      .query(
        `INSERT INTO exercises (plan_id, name, sets, reps, duration, weight, notes, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(planId, f.name, f.sets, f.reps, f.duration, f.weight, f.notes, position, nowISO(), nowISO());
    return json(await db.query("SELECT * FROM exercises WHERE id = ?").get(Number(info.lastInsertRowid)), 201);
  },
  true,
);

define(
  "PATCH",
  "/exercises/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("exercises", id, user.id);
    const ex = await db.query("SELECT * FROM exercises WHERE id = ?").get(id) as any;
    if (!ex) throw new HttpError(404, "Übung nicht gefunden.");
    const f = exerciseFields(body);
    if ("plan_id" in body) {
      const target = Number(body.plan_id);
      const plan = await db
        .query("SELECT id FROM training_plans WHERE id = ? AND user_id = ?")
        .get(target, user.id);
      if (!plan) throw new HttpError(400, "Unbekannter Trainingsplan.");
      if (target !== ex.plan_id) {
        f.plan_id = target;
        f.position = (
          await db
            .query("SELECT COALESCE(MAX(position), 0) + 1 AS p FROM exercises WHERE plan_id = ?")
            .get(target) as { p: number }
        ).p;
      }
    }
    await updateRow("exercises", id, f);
    return json(await db.query("SELECT * FROM exercises WHERE id = ?").get(id));
  },
  true,
);

define("DELETE", "/exercises/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("exercises", id, user.id);
  await db.query("DELETE FROM exercises WHERE id = ?").run(id);
  return json({ ok: true });
});

define(
  "POST",
  "/exercises/:id/move",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("exercises", id, user.id);
    const ex = await db.query("SELECT * FROM exercises WHERE id = ?").get(id) as any;
    if (!ex) throw new HttpError(404, "Übung nicht gefunden.");
    const dir = body.dir === "up" ? "up" : "down";
    const list = await db
      .query("SELECT id FROM exercises WHERE plan_id = ? ORDER BY position, id")
      .all(ex.plan_id) as { id: number }[];
    const index = list.findIndex((row) => row.id === id);
    const swapWith = dir === "up" ? index - 1 : index + 1;
    if (index === -1 || swapWith < 0 || swapWith >= list.length) return json({ ok: true });
    [list[index], list[swapWith]] = [list[swapWith], list[index]];
    const update = db.query("UPDATE exercises SET position = ? WHERE id = ?");
    await db.transaction(async () => {
      for (const [i, row] of list.entries()) await update.run(i + 1, row.id);
    });
    return json({ ok: true });
  },
  true,
);

define("GET", "/training-sessions", async ({ url, user }) => {
  const from = url.searchParams.get("from") ?? "1900-01-01";
  const to = url.searchParams.get("to") ?? "2999-12-31";
  if (!isDate(from) || !isDate(to)) throw new HttpError(400, "Ungültiger Zeitraum.");
  return json(
    await db
      .query(
        `${SESSION_Q} WHERE s.date BETWEEN ? AND ? AND p.user_id = ? ORDER BY s.date, s.time, s.id`,
      )
      .all(from, to, user.id),
  );
});

define(
  "POST",
  "/training-sessions",
  async ({ body, user }) => {
    const f = await sessionFields(body, true, user.id);
    const info = await db
      .query(
        `INSERT INTO training_sessions (plan_id, date, time, reminder_minutes, done, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
      )
      .run(f.plan_id, f.date, f.time, f.reminder_minutes ?? 0, f.notes, nowISO(), nowISO());
    return json(
      await db.query(`${SESSION_Q} WHERE s.id = ?`).get(Number(info.lastInsertRowid)),
      201,
    );
  },
  true,
);

define(
  "PATCH",
  "/training-sessions/:id",
  async ({ body, params, user }) => {
    const id = Number(params[0]);
    await requireOwned("training_sessions", id, user.id);
    await updateRow("training_sessions", id, await sessionFields(body, false, user.id));
    return json(await db.query(`${SESSION_Q} WHERE s.id = ?`).get(id));
  },
  true,
);

define("DELETE", "/training-sessions/:id", async ({ params, user }) => {
  const id = Number(params[0]);
  await requireOwned("training_sessions", id, user.id);
  await db.query("DELETE FROM training_sessions WHERE id = ?").run(id);
  return json({ ok: true });
});

define("GET", "/entries", async ({ user }) => {
  const events = await db
    .query(`${EVENT_Q} WHERE e.user_id = ? ORDER BY e.date DESC, e.start_time DESC`)
    .all(user.id);
  const tasks = await db.query(`${TASK_Q} WHERE t.user_id = ? ${TASK_ORDER}`).all(user.id);
  const plans = await db
    .query(`${PLAN_Q} WHERE p.user_id = ? ORDER BY p.date DESC, p.start_time DESC`)
    .all(user.id);
  const goals = await db
    .query("SELECT * FROM goals WHERE user_id = ? ORDER BY week_start DESC, id DESC")
    .all(user.id);
  const training = await db
    .query(
      `SELECT p.*, (SELECT COUNT(*) FROM exercises e WHERE e.plan_id = p.id) AS exercise_count
         FROM training_plans p WHERE p.user_id = ? ORDER BY p.created_at DESC, p.id DESC`,
    )
    .all(user.id);
  const exercises = await db
    .query(
      `SELECT e.*, p.name AS plan_name FROM exercises e
         JOIN training_plans p ON p.id = e.plan_id
        WHERE p.user_id = ? ORDER BY e.position, e.id`,
    )
    .all(user.id);
  const weeks = await db
    .query("SELECT * FROM training_weeks WHERE user_id = ? ORDER BY position, id")
    .all(user.id);
  const workouts = await db
    .query(
      `SELECT w.*, wk.position AS week_position, wk.phase AS week_phase,
              p.name AS plan_name, p.sport AS plan_sport, p.start_date AS plan_start
         FROM training_workouts w
         JOIN training_weeks wk ON wk.id = w.week_id
         LEFT JOIN training_plans p ON p.id = w.plan_id
        WHERE wk.user_id = ? ORDER BY wk.position, w.day, w.position, w.id`,
    )
    .all(user.id);
  const segments = await db
    .query(
      `SELECT sg.*, w.title AS workout_title, w.plan_id AS plan_id, p.name AS plan_name
         FROM training_segments sg
         JOIN training_workouts w ON w.id = sg.workout_id
         JOIN training_weeks wk ON wk.id = w.week_id
         LEFT JOIN training_plans p ON p.id = w.plan_id
        WHERE wk.user_id = ? ORDER BY wk.position, w.day, sg.position, sg.id`,
    )
    .all(user.id);
  const targets = await db
    .query("SELECT * FROM training_targets WHERE user_id = ? ORDER BY sort, id")
    .all(user.id);
  const sessions = await db
    .query(`${SESSION_Q} WHERE p.user_id = ? ORDER BY s.date DESC, s.time DESC, s.id DESC`)
    .all(user.id);
  return json({ events, tasks, plans, goals, training, exercises, weeks, workouts, segments, targets, sessions });
});

define("GET", "/dashboard", async ({ url, user }) => {
  const dateParam = url.searchParams.get("date");
  const date = isDate(dateParam) ? dateParam : todayISO();
  const weekStart = mondayOf(date);

  const todayEvents = await db
    .query(
      `${EVENT_Q} WHERE e.date = ? AND e.user_id = ?
       ORDER BY CASE WHEN e.all_day = 1 THEN '00:00' WHEN e.start_time = '' THEN '23:59' ELSE e.start_time END, e.id`,
    )
    .all(date, user.id);
  const todayBlocks = await db
    .query(`${PLAN_Q} WHERE p.date = ? AND p.user_id = ? ORDER BY p.start_time, p.id`)
    .all(date, user.id);
  const todaySessions = await db
    .query(`${SESSION_Q} WHERE s.date = ? AND p.user_id = ? ORDER BY s.time, s.id`)
    .all(date, user.id);
  const upcoming = await db
    .query(
      `${EVENT_Q} WHERE e.date > ? AND e.date <= ? AND e.user_id = ?
       ORDER BY e.date, e.start_time, e.id LIMIT 8`,
    )
    .all(date, shiftDate(date, 7), user.id);
  const openTasks = await db
    .query(`${TASK_Q} WHERE t.done = 0 AND t.user_id = ? ${TASK_ORDER} LIMIT 25`)
    .all(user.id);
  const weekGoals = await db
    .query("SELECT * FROM goals WHERE week_start = ? AND user_id = ? ORDER BY done, id")
    .all(weekStart, user.id);
  const openCount = (
    await db.query("SELECT COUNT(*) AS n FROM tasks WHERE done = 0 AND user_id = ?").get(user.id) as {
      n: number;
    }
  ).n;
  const overdue = (
    await db
      .query(
        "SELECT COUNT(*) AS n FROM tasks WHERE done = 0 AND user_id = ? AND due_date <> '' AND due_date < ?",
      )
      .get(user.id, date) as { n: number }
  ).n;

  let focusMinutes = 0;
  for (const b of todayBlocks as any[]) {
    const [sh, sm] = String(b.start_time).split(":").map(Number);
    const [eh, em] = String(b.end_time).split(":").map(Number);
    const diff = eh * 60 + em - (sh * 60 + sm);
    if (diff > 0) focusMinutes += diff;
  }

  return json({
    date,
    weekStart,
    todayEvents,
    todayBlocks,
    todaySessions,
    upcoming,
    openTasks,
    weekGoals,
    stats: {
      openTasks: openCount,
      overdue,
      todayEvents: todayEvents.length,
      focusMinutes,
      goalsDone: weekGoals.filter((g: any) => g.done).length,
      goalsTotal: weekGoals.length,
    },
  });
});

define("GET", "/export", async ({ user }) =>
  json(await exportAll(user.id), 200, {
    "Content-Disposition": `attachment; filename="zentrale-export-${todayISO()}.json"`,
  }),
);

define(
  "POST",
  "/import",
  async ({ body, user }) => {
    const data = body.data && typeof body.data === "object" ? body.data : body;
    const counts = await importAll(data as Record<string, any>, user.id);
    return json({ ok: true, counts });
  },
  true,
);

define(
  "POST",
  "/account/password",
  async ({ body, user, req }) => {
    const current = typeof body.current === "string" ? body.current : "";
    const hash = (await db.query("SELECT password_hash FROM users WHERE id = ?").get(user.id) as any)
      ?.password_hash;
    if (!hash || !(await verifyPassword(current, hash))) {
      throw new HttpError(400, "Das aktuelle Passwort ist falsch.");
    }
    const pw = validPassword(body.password);
    const newHash = await hashPassword(pw);
    await db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(newHash, user.id);

    const keep = requestToken(req);
    if (keep) {
      await db.query("DELETE FROM sessions WHERE user_id = ? AND token <> ?").run(user.id, hashToken(keep));
    } else {
      await db.query("DELETE FROM sessions WHERE user_id = ?").run(user.id);
    }
    return json({ ok: true });
  },
  true,
);

define(
  "POST",
  "/account/username",
  async ({ body, user }) => {
    const password = typeof body.password === "string" ? body.password : "";
    const hash = (await db.query("SELECT password_hash FROM users WHERE id = ?").get(user.id) as any)
      ?.password_hash;
    if (!hash || !(await verifyPassword(password, hash))) {
      throw new HttpError(400, "Das Passwort ist falsch.");
    }
    const username = str(body.username, 40);
    if (!USERNAME_RE.test(username)) {
      throw new HttpError(400, "3–40 Zeichen: Buchstaben, Zahlen, Punkt, Bindestrich, Unterstrich.");
    }
    const taken = await db.query("SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id <> ?").get(username, user.id);
    if (taken) throw new HttpError(409, "Dieser Benutzername ist bereits vergeben.");
    await db.query("UPDATE users SET username = ? WHERE id = ?").run(username, user.id);
    return json({ user: await publicUser(user.id) });
  },
  true,
);

define("GET", "/admin/users", async ({ user }) => {
  requireAdmin(user);
  return json(
    await db
      .query(
        "SELECT id, username, is_admin, is_approved, created_at FROM users ORDER BY created_at, id",
      )
      .all(),
  );
});

define(
  "POST",
  "/admin/users",
  async ({ body, user }) => {
    requireAdmin(user);
    const username = str(body.username, 40);
    if (!USERNAME_RE.test(username)) {
      throw new HttpError(400, "3–40 Zeichen: Buchstaben, Zahlen, Punkt, Bindestrich, Unterstrich.");
    }
    if (await db.query("SELECT id FROM users WHERE LOWER(username) = LOWER(?)").get(username)) {
      throw new HttpError(409, "Dieser Benutzername ist bereits vergeben.");
    }
    const password = validPassword(body.password);
    const hash = await hashPassword(password);
    let newId = 0;
    await db.transaction(async () => {
      const info = await db
        .query(
          "INSERT INTO users (username, password_hash, is_approved, created_at) VALUES (?, ?, 1, ?)",
        )
        .run(username, hash, nowISO());
      newId = Number(info.lastInsertRowid);
      await createDefaultCategories(newId);
    });
    return json(await publicUser(newId), 201);
  },
  true,
);

define(
  "POST",
  "/admin/users/:id/password",
  async ({ body, params, user }) => {
    requireAdmin(user);
    const id = Number(params[0]);
    if (id === user.id) {
      throw new HttpError(400, "Das eigene Passwort änderst du unter Konto.");
    }
    const target = await db.query("SELECT id FROM users WHERE id = ?").get(id);
    if (!target) throw new HttpError(404, "Benutzer nicht gefunden.");
    const password = validPassword(body.password);
    const hash = await hashPassword(password);
    await db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, id);
    await db.query("DELETE FROM sessions WHERE user_id = ?").run(id);
    return json({ ok: true });
  },
  true,
);

define("POST", "/admin/users/:id/approve", async ({ params, user }) => {
  requireAdmin(user);
  const id = Number(params[0]);
  const target = await db.query("SELECT id FROM users WHERE id = ?").get(id);
  if (!target) throw new HttpError(404, "Benutzer nicht gefunden.");
  await db.query("UPDATE users SET is_approved = 1 WHERE id = ?").run(id);
  return json(await publicUser(id));
});

define("DELETE", "/admin/users/:id", async ({ params, user }) => {
  requireAdmin(user);
  const id = Number(params[0]);
  if (id === user.id) {
    throw new HttpError(400, "Du kannst dein eigenes Konto nicht löschen.");
  }
  const target = await db
    .query("SELECT id, username, is_admin FROM users WHERE id = ?")
    .get(id) as { id: number; username: string; is_admin: number } | null;
  if (!target) throw new HttpError(404, "Benutzer nicht gefunden.");
  if (target.is_admin) {
    const admins = (
      await db.query("SELECT COUNT(*) AS n FROM users WHERE is_admin = 1").get() as { n: number }
    ).n;
    if (admins <= 1) throw new HttpError(400, "Der letzte Administrator kann nicht gelöscht werden.");
  }
  await db.transaction(async () => {
    // Eingelöste Codes entfernen, damit sie durch das Löschen nicht wieder gültig werden.
    await db.query("DELETE FROM invite_codes WHERE used_by = ?").run(id);
    await db.query("DELETE FROM users WHERE id = ?").run(id);
  });
  return json({ ok: true });
});

define("GET", "/admin/invites", async ({ user }) => {
  requireAdmin(user);
  return json(
    await db
      .query(
        `SELECT i.id, i.code, i.used_by, i.created_at, i.used_at,
                c.username AS created_by_name, u.username AS used_by_name
           FROM invite_codes i
           LEFT JOIN users c ON c.id = i.created_by
           LEFT JOIN users u ON u.id = i.used_by
          ORDER BY i.created_at DESC, i.id DESC`,
      )
      .all(),
  );
});

define("POST", "/admin/invites", async ({ user }) => {
  requireAdmin(user);
  let code = newInviteCode();
  while (await db.query("SELECT id FROM invite_codes WHERE code = ?").get(code)) {
    code = newInviteCode();
  }
  const info = await db
    .query("INSERT INTO invite_codes (code, created_by, created_at) VALUES (?, ?, ?)")
    .run(code, user.id, nowISO());
  return json(
    await db.query("SELECT * FROM invite_codes WHERE id = ?").get(Number(info.lastInsertRowid)),
    201,
  );
});

define("POST", "/logout-all", async ({ user }) => {
  await db.query("DELETE FROM sessions WHERE user_id = ?").run(user.id);
  return json({ ok: true }, 200, {
    "Set-Cookie": sessionCookie("", 0),
  });
});

/* ---------------- API dispatch ---------------- */

async function handleApi(req: Request, url: URL) {
  const method = req.method;
  const path =
    url.pathname
      .replace(/^\/api/, "")
      .replace(/^\/\.netlify\/functions\/api/, "") || "/";

  if (method === "GET" && path === "/session") {
    const headerToken = bearerToken(req);
    const user = await userForToken(headerToken || cookieToken(req));
    if (user) {
      // Ein neuer Tab (nur Cookie, noch kein eigenes Token) bekommt eine eigene Sitzung.
      // So kann er sich abmelden oder ein anderes Konto anmelden, ohne andere Tabs zu beenden.
      return json({
        user,
        token: headerToken || await createSession(user.id),
        needsSetup: false,
      });
    }
    return json({ user: null, needsSetup: await userCount() === 0 });
  }

  if (method === "GET" && path === "/health") {
    return json({ ok: true, users: await userCount() });
  }

  if (method === "POST" && path === "/setup") {
    if (await userCount() > 0) throw new HttpError(403, "Es existiert bereits ein Konto.");
    const body = await readBody(req);
    const username = str(body.username, 40);
    if (!USERNAME_RE.test(username)) {
      throw new HttpError(400, "3–40 Zeichen: Buchstaben, Zahlen, Punkt, Bindestrich, Unterstrich.");
    }
    const password = validPassword(body.password);
    const hash = await hashPassword(password);
    let userId = 0;
    await db.transaction(async () => {
      if (await userCount() > 0) throw new HttpError(403, "Es existiert bereits ein Konto.");
      const info = await db
        .query(
          "INSERT INTO users (username, password_hash, is_admin, is_approved, created_at) VALUES (?, ?, 1, 1, ?)",
        )
        .run(username, hash, nowISO());
      userId = Number(info.lastInsertRowid);
      const claimedCategories = await claimLegacyData(userId);
      if (!claimedCategories) await createDefaultCategories(userId);
    });
    const token = await createSession(userId);
    return json({ user: await publicUser(userId), token }, 201, {
      "Set-Cookie": sessionCookie(token),
    });
  }

  if (method === "POST" && path === "/register") {
    const ip = clientIp(req);
    checkRateLimit(ip);
    const body = await readBody(req);
    const username = str(body.username, 40);
    if (!USERNAME_RE.test(username)) {
      throw new HttpError(400, "3–40 Zeichen: Buchstaben, Zahlen, Punkt, Bindestrich, Unterstrich.");
    }
    const password = validPassword(body.password);
    const code = str(body.code, 20).toUpperCase();
    const invite = await db
      .query("SELECT id FROM invite_codes WHERE code = ? AND used_by IS NULL")
      .get(code) as { id: number } | null;
    if (!invite) {
      noteFailedLogin(ip);
      throw new HttpError(400, "Der Einladungscode ist ungültig oder bereits verwendet.");
    }
    const hash = await hashPassword(password);
    let userId = 0;
    await db.transaction(async () => {
      const stillOpen = await db
        .query("SELECT id FROM invite_codes WHERE id = ? AND used_by IS NULL")
        .get(invite.id);
      if (!stillOpen) {
        throw new HttpError(400, "Der Einladungscode ist ungültig oder bereits verwendet.");
      }
      if (await db.query("SELECT id FROM users WHERE LOWER(username) = LOWER(?)").get(username)) {
        throw new HttpError(409, "Dieser Benutzername ist bereits vergeben.");
      }
      const info = await db
        .query(
          "INSERT INTO users (username, password_hash, is_approved, created_at) VALUES (?, ?, 0, ?)",
        )
        .run(username, hash, nowISO());
      userId = Number(info.lastInsertRowid);
      await db.query("UPDATE invite_codes SET used_by = ?, used_at = ? WHERE id = ?").run(
        userId,
        nowISO(),
        invite.id,
      );
      await createDefaultCategories(userId);
    });
    loginAttempts.delete(ip);
    return json({ user: await publicUser(userId), pending: true }, 201);
  }

  if (method === "POST" && path === "/login") {
    const ip = clientIp(req);
    checkRateLimit(ip);
    const body = await readBody(req);
    const username = str(body.username, 40);
    const password = typeof body.password === "string" ? body.password : "";
    const row = await db
      .query("SELECT id, username, password_hash, is_approved FROM users WHERE LOWER(username) = LOWER(?)")
      .get(username) as {
      id: number;
      username: string;
      password_hash: string;
      is_approved: number;
    } | null;
    const ok = row ? await verifyPassword(password, row.password_hash) : false;
    if (!row || !ok) {
      noteFailedLogin(ip);
      throw new HttpError(401, "Benutzername oder Passwort ist falsch.");
    }
    if (!row.is_approved) {
      throw new HttpError(403, "Dein Konto wartet noch auf die Freigabe durch einen Administrator.");
    }
    loginAttempts.delete(ip);
    const token = await createSession(row.id);
    return json({ user: await publicUser(row.id), token }, 200, {
      "Set-Cookie": sessionCookie(token),
    });
  }

  if (method === "POST" && path === "/logout") {
    const token = requestToken(req);
    if (token) await db.query("DELETE FROM sessions WHERE token = ?").run(hashToken(token));
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
  }

  const user = await currentUser(req);
  if (!user) return json({ error: "Nicht angemeldet." }, 401);

  for (const route of routes) {
    const match = route.re.exec(path);
    if (route.method !== method || !match) continue;
    const body = route.body ? await readBody(req) : {};
    return await route.fn({ req, url, user, params: match.slice(1), body });
  }

  return json({ error: "Nicht gefunden." }, 404);
}

export async function handleRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  let res: Response;
  try {
    await ensureSchema();
    const isApi =
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/.netlify/functions/api");
    res = isApi ? await handleApi(req, url) : json({ error: "Nicht gefunden." }, 404);
  } catch (err: any) {
    if (err instanceof HttpError) {
      res = json({ error: err.message }, err.status);
    } else if (err?.code === "25006" || err?.code === "42501") {
      console.error("[server] Datenbank schreibgeschützt:", err);
      res = json(
        {
          error:
            "Die Datenbank ist schreibgeschützt (Neon Read Replica?). Bitte in Netlify den Primary-Verbindungsstring als DATABASE_URL eintragen.",
        },
        503,
      );
    } else {
      console.error("[server]", err);
      res = json({ error: "Interner Serverfehler." }, 500);
    }
  }
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!res.headers.has(key)) res.headers.set(key, value);
  }
  return res;
}

export default handleRequest;
