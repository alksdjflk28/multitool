import { AsyncLocalStorage } from "node:async_hooks";
import { Pool, types, type PoolClient } from "pg";

// COUNT(*) und andere int8-Werte als number statt als String liefern.
types.setTypeParser(20, (value) => Number(value));

let pool: Pool | null = null;
const transactionStorage = new AsyncLocalStorage<PoolClient>();

function getPool(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL fehlt. Bitte die Neon-Verbindungszeichenfolge setzen.");
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      idleTimeoutMillis: 10_000,
      allowExitOnIdle: true,
    });
  }
  return pool;
}

function runner(): Pick<PoolClient, "query"> {
  return transactionStorage.getStore() ?? getPool();
}

const INSERT_ID_TABLES = new Set([
  "users",
  "invite_codes",
  "categories",
  "events",
  "tasks",
  "plan_blocks",
  "goals",
  "year_goals",
  "training_plans",
  "exercises",
  "training_sessions",
  "training_weeks",
  "training_workouts",
  "training_segments",
  "training_targets",
]);

function prepareSql(sql: string, addReturning: boolean): string {
  let index = 0;
  let text = sql.replace(/\?/g, () => `$${++index}`);
  const insert = /^\s*insert\s+into\s+([a-z_]+)/i.exec(text);
  if (
    addReturning &&
    insert &&
    INSERT_ID_TABLES.has(insert[1].toLowerCase()) &&
    !/\breturning\b/i.test(text)
  ) {
    text += " RETURNING id";
  }
  return text;
}

async function execute(sql: string, params: any[], addReturning = false) {
  return runner().query(prepareSql(sql, addReturning), params);
}

export const db = {
  query(sql: string) {
    return {
      async get(...params: any[]) {
        const result = await execute(sql, params, false);
        return result.rows[0] ?? null;
      },
      async all(...params: any[]) {
        const result = await execute(sql, params, false);
        return result.rows;
      },
      async run(...params: any[]) {
        const result = await execute(sql, params, true);
        return {
          changes: result.rowCount ?? 0,
          lastInsertRowid: Number(result.rows[0]?.id ?? 0),
        };
      },
    };
  },

  async exec(sql: string) {
    await runner().query(sql);
  },

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    if (transactionStorage.getStore()) return fn();
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const result = await transactionStorage.run(client, fn);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  },
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  is_approved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS invite_codes (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  used_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  used_at TEXT
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#7c9cff',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  start_time TEXT NOT NULL DEFAULT '',
  end_time TEXT NOT NULL DEFAULT '',
  all_day INTEGER NOT NULL DEFAULT 0,
  location TEXT NOT NULL DEFAULT '',
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);

CREATE TABLE IF NOT EXISTS tasks (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'normal',
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  done INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_done ON tasks(done);

CREATE TABLE IF NOT EXISTS plan_blocks (
  id SERIAL PRIMARY KEY,
  date TEXT NOT NULL,
  start_time TEXT NOT NULL DEFAULT '09:00',
  end_time TEXT NOT NULL DEFAULT '10:00',
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'fokus',
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plans_date ON plan_blocks(date);

CREATE TABLE IF NOT EXISTS goals (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,
  title TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_goals_week ON goals(week_start);

CREATE TABLE IF NOT EXISTS year_goals (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_year_goals_user ON year_goals(user_id, year, month);

CREATE TABLE IF NOT EXISTS training_plans (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sport TEXT NOT NULL DEFAULT 'kraft',
  start_date TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exercises (
  id SERIAL PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES training_plans(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sets TEXT NOT NULL DEFAULT '',
  reps TEXT NOT NULL DEFAULT '',
  duration TEXT NOT NULL DEFAULT '',
  weight TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_exercises_plan ON exercises(plan_id);

CREATE TABLE IF NOT EXISTS training_sessions (
  id SERIAL PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES training_plans(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  time TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_date ON training_sessions(date);

CREATE TABLE IF NOT EXISTS training_weeks (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  plan_id INTEGER REFERENCES training_plans(id) ON DELETE SET NULL,
  phase TEXT NOT NULL DEFAULT 'basis',
  focus TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_training_weeks_plan ON training_weeks(plan_id);

CREATE TABLE IF NOT EXISTS training_workouts (
  id SERIAL PRIMARY KEY,
  week_id INTEGER NOT NULL REFERENCES training_weeks(id) ON DELETE CASCADE,
  plan_id INTEGER REFERENCES training_plans(id) ON DELETE SET NULL,
  day INTEGER NOT NULL DEFAULT 0,
  sport TEXT NOT NULL DEFAULT 'kraft',
  title TEXT NOT NULL,
  duration INTEGER NOT NULL DEFAULT 0,
  distance DOUBLE PRECISION NOT NULL DEFAULT 0,
  intensity TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_training_workouts_week ON training_workouts(week_id);

CREATE TABLE IF NOT EXISTS training_segments (
  id SERIAL PRIMARY KEY,
  workout_id INTEGER NOT NULL REFERENCES training_workouts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  sport TEXT NOT NULL DEFAULT 'kraft',
  category TEXT NOT NULL DEFAULT 'none',
  notes TEXT NOT NULL DEFAULT '',
  duration_type TEXT NOT NULL DEFAULT 'time',
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  distance DOUBLE PRECISION NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  goal1_type TEXT NOT NULL DEFAULT 'none',
  goal1_value TEXT NOT NULL DEFAULT '',
  goal2_type TEXT NOT NULL DEFAULT 'none',
  goal2_value TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_training_segments_workout ON training_segments(workout_id);

CREATE TABLE IF NOT EXISTS training_targets (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'herzfrequenz',
  value TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

/**
 * Idempotente Nachrüstung für bestehende Datenbanken: Wochen gehören jetzt dem
 * Nutzer (planübergreifend), Einheiten tragen ihren Trainingsplan selbst.
 */
const MIGRATIONS = `
ALTER TABLE training_weeks ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE training_weeks ALTER COLUMN plan_id DROP NOT NULL;
UPDATE training_weeks w SET user_id = p.user_id FROM training_plans p
  WHERE p.id = w.plan_id AND w.user_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_training_weeks_user ON training_weeks(user_id);
ALTER TABLE training_workouts ADD COLUMN IF NOT EXISTS plan_id INTEGER REFERENCES training_plans(id) ON DELETE SET NULL;
UPDATE training_workouts w SET plan_id = wk.plan_id FROM training_weeks wk
  WHERE wk.id = w.week_id AND w.plan_id IS NULL;

-- Erinnerungen: Minuten vor dem Termin, 0 = keine. reminder_sent_at verhindert Doppel-Meldungen.
ALTER TABLE events ADD COLUMN IF NOT EXISTS reminder_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN IF NOT EXISTS reminder_sent_at TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reminder_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reminder_sent_at TEXT NOT NULL DEFAULT '';
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS reminder_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS reminder_sent_at TEXT NOT NULL DEFAULT '';
`;

let schemaReady: Promise<void> | null = null;

async function initSchema() {
  await db.transaction(async () => {
    // Nur eine Instanz darf das Schema gleichzeitig anlegen.
    await db.exec("SELECT pg_advisory_xact_lock(727274)");
    await db.exec(SCHEMA);
    await db.exec(MIGRATIONS);
    await db
      .query(
        "INSERT INTO app_meta (key, value) VALUES ('schema_version', '1') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
      )
      .run();
    await db.query("DELETE FROM sessions WHERE expires_at <= ?").run(new Date().toISOString());
  });
}

export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = initSchema().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

const DEFAULT_CATEGORIES = [
  ["Privat", "#7c9cff"],
  ["Arbeit", "#4ec9a8"],
  ["Familie", "#f0a35e"],
  ["Gesundheit", "#e86a8a"],
  ["Finanzen", "#c9a04e"],
  ["Sonstiges", "#8b93a7"],
];

export async function createDefaultCategories(userId: number) {
  const count = (await db
    .query("SELECT COUNT(*) AS n FROM categories WHERE user_id = ?")
    .get(userId)) as { n: number };
  if (count.n > 0) return;
  const insert = db.query(
    "INSERT INTO categories (user_id, name, color, sort, created_at) VALUES (?, ?, ?, ?, ?)",
  );
  const now = new Date().toISOString();
  for (const [index, [name, color]] of DEFAULT_CATEGORIES.entries()) {
    await insert.run(userId, name, color, index, now);
  }
}
