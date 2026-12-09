/**
 * server/db.js
 * Initializes the local SQLite database using Node.js built-in `node:sqlite`.
 * No external database server or native C++ build tools are required.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'fitbuddy.db');
export const db = new DatabaseSync(DB_PATH);

// WAL mode improves concurrent read/write reliability; foreign keys enforce data integrity.
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  -- 1. Registered athlete accounts & profile parameters
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    age INTEGER NOT NULL DEFAULT 22,
    sex TEXT NOT NULL DEFAULT 'male',
    height_cm REAL NOT NULL DEFAULT 175,
    weight_kg REAL NOT NULL DEFAULT 72,
    goal TEXT NOT NULL DEFAULT 'recomposition',
    activity_level TEXT NOT NULL DEFAULT 'moderate',
    preferred_equipment TEXT NOT NULL DEFAULT 'gym',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- 2. Cookie-backed login sessions
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- 3. Completed workout sessions
  CREATE TABLE IF NOT EXISTS workouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    equipment TEXT NOT NULL DEFAULT 'gym',
    duration_min INTEGER NOT NULL DEFAULT 45,
    energy_level TEXT NOT NULL DEFAULT 'moderate',
    sore_muscles_json TEXT NOT NULL DEFAULT '[]',
    total_volume_kg REAL NOT NULL DEFAULT 0,
    total_sets INTEGER NOT NULL DEFAULT 0,
    pr_count INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    performed_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- 4. Individual exercise sets logged inside each workout (powers PR & muscle recovery math)
  CREATE TABLE IF NOT EXISTS workout_sets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    exercise_id TEXT NOT NULL,
    exercise_name TEXT NOT NULL,
    muscle_group TEXT NOT NULL,
    set_number INTEGER NOT NULL,
    weight_kg REAL NOT NULL DEFAULT 0,
    reps INTEGER NOT NULL DEFAULT 0,
    rpe REAL NOT NULL DEFAULT 8,
    est_1rm REAL NOT NULL DEFAULT 0,
    is_pr INTEGER NOT NULL DEFAULT 0,
    performed_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (workout_id) REFERENCES workouts(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- 5. User-saved reusable workout templates
  CREATE TABLE IF NOT EXISTS saved_routines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    equipment TEXT NOT NULL DEFAULT 'gym',
    duration_min INTEGER NOT NULL DEFAULT 45,
    exercises_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- 6. Daily meal & macronutrient logs
  CREATE TABLE IF NOT EXISTS nutrition_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    log_date TEXT NOT NULL,
    meal_name TEXT NOT NULL,
    meal_type TEXT NOT NULL DEFAULT 'meal',
    calories INTEGER NOT NULL DEFAULT 0,
    protein_g REAL NOT NULL DEFAULT 0,
    carbs_g REAL NOT NULL DEFAULT 0,
    fat_g REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- 7. Daily water intake logs (in milliliters)
  CREATE TABLE IF NOT EXISTS hydration_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    log_date TEXT NOT NULL,
    amount_ml INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- 8. Custom daily habits & completion history
  CREATE TABLE IF NOT EXISTS habits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    target_label TEXT NOT NULL DEFAULT 'Daily',
    category TEXT NOT NULL DEFAULT 'recovery',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS habit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    habit_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    log_date TEXT NOT NULL,
    completed INTEGER NOT NULL DEFAULT 1,
    UNIQUE(habit_id, log_date),
    FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- 9. Body weight & BMI history checkpoints
  CREATE TABLE IF NOT EXISTS body_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    weight_kg REAL NOT NULL,
    height_cm REAL NOT NULL,
    bmi REAL NOT NULL,
    bmi_category TEXT NOT NULL,
    body_fat_pct REAL,
    waist_cm REAL,
    neck_cm REAL,
    hip_cm REAL,
    recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- 10. User-created custom exercises
  CREATE TABLE IF NOT EXISTS custom_exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    primary_muscle TEXT NOT NULL,
    equipment TEXT NOT NULL DEFAULT 'dumbbells',
    movement_type TEXT NOT NULL DEFAULT 'compound',
    default_reps INTEGER NOT NULL DEFAULT 10,
    default_rest_sec INTEGER NOT NULL DEFAULT 75,
    default_weight_kg REAL NOT NULL DEFAULT 10,
    tempo TEXT NOT NULL DEFAULT '2-1-1',
    cues TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- 11. Weekly training planner (0 = Monday .. 6 = Sunday)
  CREATE TABLE IF NOT EXISTS weekly_schedule (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    day_of_week INTEGER NOT NULL,
    title TEXT NOT NULL,
    focus TEXT NOT NULL DEFAULT 'smart',
    duration_min INTEGER NOT NULL DEFAULT 45,
    notes TEXT NOT NULL DEFAULT '',
    UNIQUE(user_id, day_of_week),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- 12. Daily readiness check-ins (Sleep, Stress, Energy 1-5)
  CREATE TABLE IF NOT EXISTS daily_checkins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    log_date TEXT NOT NULL,
    sleep_score INTEGER NOT NULL DEFAULT 4,
    stress_score INTEGER NOT NULL DEFAULT 2,
    energy_score INTEGER NOT NULL DEFAULT 4,
    soreness_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, log_date),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_workouts_user_date ON workouts(user_id, performed_at);
  CREATE INDEX IF NOT EXISTS idx_sets_user_exercise ON workout_sets(user_id, exercise_id, performed_at);
  CREATE INDEX IF NOT EXISTS idx_nutrition_user_date ON nutrition_logs(user_id, log_date);
  CREATE INDEX IF NOT EXISTS idx_hydration_user_date ON hydration_logs(user_id, log_date);
  CREATE INDEX IF NOT EXISTS idx_habit_logs_user_date ON habit_logs(user_id, log_date);
  CREATE INDEX IF NOT EXISTS idx_body_metrics_user_date ON body_metrics(user_id, recorded_at);
  CREATE INDEX IF NOT EXISTS idx_checkins_user_date ON daily_checkins(user_id, log_date);
`);

function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('users', 'target_weight_kg', 'REAL');
ensureColumn('body_metrics', 'neck_cm', 'REAL');
ensureColumn('body_metrics', 'hip_cm', 'REAL');

/** Strip password_hash before sending a user object to the browser. */
export function sanitizeUser(row) {
  if (!row) return null;
  const { password_hash, ...safe } = row;
  return safe;
}
