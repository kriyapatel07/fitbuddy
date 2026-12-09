/**
 * server/index.js
 * Zero-dependency REST API & Static File Server for FitBuddy using Node.js `node:http`.
 * Start with: `node server/index.js` -> opens at http://localhost:3001
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { db, sanitizeUser } from './db.js';
import {
  SESSION_COOKIE,
  createSession,
  deleteSession,
  getAuthenticatedUser,
  hashPassword,
  verifyPassword,
} from './auth.js';
import {
  EXERCISES,
  MUSCLE_GROUPS,
  calculateBmi,
  calculateNavyBodyFat,
  calculateNutritionTargets,
  calculateWeightGoalProgress,
  computeMuscleRecovery,
  estimate1RM,
  generateAdaptiveWorkout,
} from './fitnessEngine.js';
import { ensureDemoAthlete, seedDefaultHabits, seedDefaultSchedule } from './seedDemo.js';

const PORT = Number(process.env.PORT) || 3001;
const PUBLIC_DIR = path.resolve(process.cwd(), 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function sessionCookieHeader(token, maxAgeSeconds = 14 * 86400, req = null) {
  const isHttps = req?.headers?.['x-forwarded-proto'] === 'https';
  const secureFlag = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${secureFlag}`;
}

async function readJsonBody(req) {
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > 1024 * 1024) {
      throw new Error('Payload too large');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function serveStatic(reqPath, res) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let filePath = resolved;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // Fallback to SPA shell for client routes
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method;

  // Health check
  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, app: 'FitBuddy', timestamp: new Date().toISOString() });
  }

  // ---------------- AUTH ROUTES ----------------
  if (method === 'POST' && pathname === '/api/auth/register') {
    const body = await readJsonBody(req);
    const {
      email,
      password,
      name,
      age = 22,
      sex = 'male',
      height_cm = 175,
      weight_kg = 72,
      goal = 'recomposition',
      activity_level = 'moderate',
      preferred_equipment = 'gym',
    } = body;

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || '').trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return sendJson(res, 400, { error: 'Please enter a valid email address.' });
    }
    if (!password || String(password).length < 6) {
      return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });
    }
    if (!cleanName) {
      return sendJson(res, 400, { error: 'Please enter your name.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) {
      return sendJson(res, 409, { error: 'An account with this email already exists.' });
    }

    const passwordHash = hashPassword(String(password));
    const result = db
      .prepare(
        `INSERT INTO users (email, password_hash, name, age, sex, height_cm, weight_kg, goal, activity_level, preferred_equipment)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        cleanEmail,
        passwordHash,
        cleanName,
        Number(age) || 22,
        sex,
        Number(height_cm) || 175,
        Number(weight_kg) || 72,
        goal,
        activity_level,
        preferred_equipment
      );

    const userId = Number(result.lastInsertRowid);
    seedDefaultHabits(db, userId);
    seedDefaultSchedule(db, userId);

    const { bmi, category } = calculateBmi(weight_kg, height_cm);
    if (bmi > 0) {
      db.prepare(
        `INSERT INTO body_metrics (user_id, weight_kg, height_cm, bmi, bmi_category)
         VALUES (?, ?, ?, ?, ?)`
      ).run(userId, Number(weight_kg) || 72, Number(height_cm) || 175, bmi, category);
    }

    const user = sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId));
    const { token } = createSession(userId);
    return sendJson(res, 201, { user }, { 'Set-Cookie': sessionCookieHeader(token, 14 * 86400, req) });
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readJsonBody(req);
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);

    if (!userRow || !verifyPassword(String(body.password || ''), userRow.password_hash)) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }

    const { token } = createSession(userRow.id);
    return sendJson(
      res,
      200,
      { user: sanitizeUser(userRow) },
      { 'Set-Cookie': sessionCookieHeader(token, 14 * 86400, req) }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/demo') {
    const demoId = ensureDemoAthlete(db);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(demoId);
    const { token } = createSession(demoId);
    return sendJson(
      res,
      200,
      { user: sanitizeUser(userRow) },
      { 'Set-Cookie': sessionCookieHeader(token, 14 * 86400, req) }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const auth = getAuthenticatedUser(req);
    if (auth?.token) deleteSession(auth.token);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookieHeader('', 0, req) });
  }

  // Protected routes below require a valid session
  const auth = getAuthenticatedUser(req);
  if (!auth) {
    return sendJson(res, 401, { error: 'Authentication required.' });
  }
  const user = auth.user;

  if (method === 'GET' && pathname === '/api/auth/me') {
    return sendJson(res, 200, { user });
  }

  // ---------------- PROFILE ----------------
  if (method === 'PUT' && pathname === '/api/profile') {
    const body = await readJsonBody(req);
    db.prepare(
      `UPDATE users SET
        name = COALESCE(?, name),
        age = COALESCE(?, age),
        sex = COALESCE(?, sex),
        height_cm = COALESCE(?, height_cm),
        weight_kg = COALESCE(?, weight_kg),
        target_weight_kg = COALESCE(?, target_weight_kg),
        goal = COALESCE(?, goal),
        activity_level = COALESCE(?, activity_level),
        preferred_equipment = COALESCE(?, preferred_equipment)
       WHERE id = ?`
    ).run(
      body.name ? String(body.name).trim() : null,
      body.age ? Number(body.age) : null,
      body.sex || null,
      body.height_cm ? Number(body.height_cm) : null,
      body.weight_kg ? Number(body.weight_kg) : null,
      body.target_weight_kg ? Number(body.target_weight_kg) : null,
      body.goal || null,
      body.activity_level || null,
      body.preferred_equipment || null,
      user.id
    );
    const updated = sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id));
    return sendJson(res, 200, { user: updated });
  }

  // Helper to fetch user's custom exercises formatted like built-in exercises
  const loadCustomExercises = () =>
    db
      .prepare('SELECT * FROM custom_exercises WHERE user_id = ? ORDER BY id DESC')
      .all(user.id)
      .map((c) => ({
        id: `custom_${c.id}`,
        customId: c.id,
        isCustom: true,
        name: c.name,
        primaryMuscle: c.primary_muscle,
        secondaryMuscles: [],
        equipment: c.equipment,
        movementType: c.movement_type,
        defaultReps: c.default_reps,
        defaultRestSec: c.default_rest_sec,
        defaultWeightKg: c.default_weight_kg,
        tempo: c.tempo,
        cues: c.cues || 'Focus on controlled form and full range of motion.',
      }));

  // ---------------- EXERCISES & ADAPTIVE GENERATOR ----------------
  if (method === 'GET' && pathname === '/api/exercises') {
    const custom = loadCustomExercises();
    return sendJson(res, 200, {
      exercises: [...custom, ...EXERCISES],
      muscleGroups: MUSCLE_GROUPS,
    });
  }

  if (method === 'POST' && pathname === '/api/exercises') {
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    if (!name) {
      return sendJson(res, 400, { error: 'Exercise name is required.' });
    }
    const resInsert = db
      .prepare(
        `INSERT INTO custom_exercises
         (user_id, name, primary_muscle, equipment, movement_type, default_reps, default_rest_sec, default_weight_kg, tempo, cues)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        user.id,
        name,
        body.primaryMuscle || 'chest',
        body.equipment || 'dumbbells',
        body.movementType || 'compound',
        Math.max(1, Number(body.defaultReps) || 10),
        Math.max(15, Number(body.defaultRestSec) || 75),
        Math.max(0, Number(body.defaultWeightKg) || 0),
        String(body.tempo || '2-1-1').trim(),
        String(body.cues || '').trim()
      );
    const created = db
      .prepare('SELECT * FROM custom_exercises WHERE id = ?')
      .get(resInsert.lastInsertRowid);
    return sendJson(res, 201, { exercise: created });
  }

  const exerciseDeleteMatch = pathname.match(/^\/api\/exercises\/(\d+)$/);
  if (method === 'DELETE' && exerciseDeleteMatch) {
    db.prepare('DELETE FROM custom_exercises WHERE id = ? AND user_id = ?').run(
      Number(exerciseDeleteMatch[1]),
      user.id
    );
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/workouts/generate') {
    const body = await readJsonBody(req);
    const recentSets = db
      .prepare(
        `SELECT muscle_group, performed_at FROM workout_sets
         WHERE user_id = ? AND performed_at >= datetime('now', '-10 days')`
      )
      .all(user.id);

    const recovery = computeMuscleRecovery(recentSets);
    const workout = generateAdaptiveWorkout({
      equipment: body.equipment || user.preferred_equipment || 'gym',
      durationMin: body.durationMin || 45,
      energyLevel: body.energyLevel || 'moderate',
      soreMuscles: Array.isArray(body.soreMuscles) ? body.soreMuscles : [],
      focus: body.focus || 'smart',
      recoveryMap: recovery.muscleMap,
      extraExercises: loadCustomExercises(),
    });

    return sendJson(res, 200, { workout, overallReadiness: recovery.overallReadiness });
  }

  // ---------------- WORKOUT LOGS ----------------
  if (method === 'GET' && pathname === '/api/workouts') {
    const workouts = db
      .prepare(
        `SELECT * FROM workouts WHERE user_id = ?
         ORDER BY performed_at DESC, id DESC LIMIT 40`
      )
      .all(user.id);

    const setsStmt = db.prepare('SELECT * FROM workout_sets WHERE workout_id = ? ORDER BY id ASC');
    const enriched = workouts.map((w) => ({
      ...w,
      soreMuscles: JSON.parse(w.sore_muscles_json || '[]'),
      sets: setsStmt.all(w.id),
    }));
    return sendJson(res, 200, { workouts: enriched });
  }

  if (method === 'POST' && pathname === '/api/workouts') {
    const body = await readJsonBody(req);
    const {
      title = 'Training Session',
      equipment = 'gym',
      durationMin = 45,
      energyLevel = 'moderate',
      soreMuscles = [],
      notes = '',
      exercises = [],
    } = body;

    if (!Array.isArray(exercises) || exercises.length === 0) {
      return sendJson(res, 400, { error: 'Add at least one exercise before saving.' });
    }

    const performedAt = new Date().toISOString();
    const bestRows = db
      .prepare(
        `SELECT exercise_id, MAX(est_1rm) as max_1rm
         FROM workout_sets WHERE user_id = ? GROUP BY exercise_id`
      )
      .all(user.id);

    const bestMap = {};
    for (const r of bestRows) bestMap[r.exercise_id] = r.max_1rm || 0;

    let totalVolume = 0;
    let totalSets = 0;
    let prCount = 0;
    const flatSets = [];

    for (const ex of exercises) {
      const completedSets = (ex.sets || []).filter((s) => s.completed !== false);
      for (let i = 0; i < completedSets.length; i++) {
        const s = completedSets[i];
        const weightKg = Math.max(0, Number(s.weightKg) || 0);
        const reps = Math.max(0, Number(s.reps) || 0);
        if (reps === 0) continue;

        const rpe = Number(s.rpe) || 8;
        const e1rm = estimate1RM(weightKg, reps);
        const prevBest = bestMap[ex.exerciseId] || 0;
        const isPr = weightKg > 0 && e1rm > prevBest ? 1 : 0;
        if (isPr) {
          bestMap[ex.exerciseId] = e1rm;
          prCount += 1;
        }

        totalVolume += weightKg * reps;
        totalSets += 1;
        flatSets.push({
          exerciseId: ex.exerciseId,
          exerciseName: ex.name,
          muscleGroup: ex.primaryMuscle,
          setNumber: s.setNumber || i + 1,
          weightKg,
          reps,
          rpe,
          est1rm: e1rm,
          isPr,
        });
      }
    }

    if (flatSets.length === 0) {
      return sendJson(res, 400, { error: 'Complete at least one set with reps > 0.' });
    }

    const wRes = db
      .prepare(
        `INSERT INTO workouts (user_id, title, equipment, duration_min, energy_level, sore_muscles_json, total_volume_kg, total_sets, pr_count, notes, performed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        user.id,
        String(title).trim() || 'Training Session',
        equipment,
        Number(durationMin) || 45,
        energyLevel,
        JSON.stringify(Array.isArray(soreMuscles) ? soreMuscles : []),
        Math.round(totalVolume),
        totalSets,
        prCount,
        String(notes || ''),
        performedAt
      );

    const workoutId = Number(wRes.lastInsertRowid);
    const insertSet = db.prepare(
      `INSERT INTO workout_sets (workout_id, user_id, exercise_id, exercise_name, muscle_group, set_number, weight_kg, reps, rpe, est_1rm, is_pr, performed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const s of flatSets) {
      insertSet.run(
        workoutId,
        user.id,
        s.exerciseId,
        s.exerciseName,
        s.muscleGroup,
        s.setNumber,
        s.weightKg,
        s.reps,
        s.rpe,
        s.est1rm,
        s.isPr,
        performedAt
      );
    }

    const savedWorkout = db.prepare('SELECT * FROM workouts WHERE id = ?').get(workoutId);
    return sendJson(res, 201, {
      workout: { ...savedWorkout, sets: flatSets },
      prCount,
      newPrExercises: flatSets.filter((s) => s.isPr === 1),
    });
  }

  const workoutDeleteMatch = pathname.match(/^\/api\/workouts\/(\d+)$/);
  if (method === 'DELETE' && workoutDeleteMatch) {
    db.prepare('DELETE FROM workouts WHERE id = ? AND user_id = ?').run(
      Number(workoutDeleteMatch[1]),
      user.id
    );
    return sendJson(res, 200, { ok: true });
  }

  // ---------------- SAVED ROUTINES ----------------
  if (method === 'GET' && pathname === '/api/routines') {
    const rows = db
      .prepare('SELECT * FROM saved_routines WHERE user_id = ? ORDER BY id DESC')
      .all(user.id);
    return sendJson(res, 200, {
      routines: rows.map((r) => ({ ...r, exercises: JSON.parse(r.exercises_json || '[]') })),
    });
  }

  if (method === 'POST' && pathname === '/api/routines') {
    const body = await readJsonBody(req);
    if (!body.title || !Array.isArray(body.exercises) || body.exercises.length === 0) {
      return sendJson(res, 400, { error: 'Routine title and exercises are required.' });
    }
    const result = db
      .prepare(
        `INSERT INTO saved_routines (user_id, title, equipment, duration_min, exercises_json)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        user.id,
        String(body.title).trim(),
        body.equipment || 'gym',
        Number(body.durationMin) || 45,
        JSON.stringify(body.exercises)
      );
    const row = db.prepare('SELECT * FROM saved_routines WHERE id = ?').get(result.lastInsertRowid);
    return sendJson(res, 201, { routine: { ...row, exercises: body.exercises } });
  }

  const routineDeleteMatch = pathname.match(/^\/api\/routines\/(\d+)$/);
  if (method === 'DELETE' && routineDeleteMatch) {
    db.prepare('DELETE FROM saved_routines WHERE id = ? AND user_id = ?').run(
      Number(routineDeleteMatch[1]),
      user.id
    );
    return sendJson(res, 200, { ok: true });
  }

  // ---------------- RECOVERY & ANALYTICS ----------------
  if (method === 'GET' && pathname === '/api/recovery') {
    const recentSets = db
      .prepare(
        `SELECT muscle_group, performed_at FROM workout_sets
         WHERE user_id = ? AND performed_at >= datetime('now', '-14 days')`
      )
      .all(user.id);
    return sendJson(res, 200, computeMuscleRecovery(recentSets));
  }

  if (method === 'GET' && pathname === '/api/analytics') {
    const workouts = db
      .prepare(
        `SELECT id, title, total_volume_kg, total_sets, pr_count, duration_min, performed_at
         FROM workouts WHERE user_id = ? ORDER BY performed_at ASC`
      )
      .all(user.id);

    const allSets = db
      .prepare(
        `SELECT exercise_id, exercise_name, muscle_group, weight_kg, reps, est_1rm, is_pr, performed_at
         FROM workout_sets WHERE user_id = ? ORDER BY performed_at ASC`
      )
      .all(user.id);

    const prByExercise = {};
    const exerciseHistory = {};

    for (const s of allSets) {
      if (!exerciseHistory[s.exercise_id]) {
        exerciseHistory[s.exercise_id] = {
          exerciseId: s.exercise_id,
          exerciseName: s.exercise_name,
          muscleGroup: s.muscle_group,
          points: [],
        };
      }
      const dateStr = s.performed_at.slice(0, 10);
      const existingPt = exerciseHistory[s.exercise_id].points.find((p) => p.date === dateStr);
      if (!existingPt || s.est_1rm > existingPt.est1rm) {
        if (existingPt) {
          existingPt.est1rm = s.est_1rm;
          existingPt.weightKg = s.weight_kg;
          existingPt.reps = s.reps;
        } else {
          exerciseHistory[s.exercise_id].points.push({
            date: dateStr,
            est1rm: s.est_1rm,
            weightKg: s.weight_kg,
            reps: s.reps,
          });
        }
      }

      if (s.weight_kg > 0) {
        const curr = prByExercise[s.exercise_id];
        if (!curr || s.est_1rm > curr.est1rm) {
          prByExercise[s.exercise_id] = {
            exerciseId: s.exercise_id,
            exerciseName: s.exercise_name,
            muscleGroup: s.muscle_group,
            weightKg: s.weight_kg,
            reps: s.reps,
            est1rm: s.est_1rm,
            date: dateStr,
          };
        }
      }
    }

    const weeklyBuckets = [];
    const now = new Date();
    for (let w = 5; w >= 0; w--) {
      const start = new Date(now);
      start.setDate(now.getDate() - w * 7 - 6);
      start.setHours(0, 0, 0, 0);
      const end = new Date(now);
      end.setDate(now.getDate() - w * 7);
      end.setHours(23, 59, 59, 999);

      let volume = 0;
      let sessions = 0;
      for (const wk of workouts) {
        const d = new Date(wk.performed_at);
        if (d >= start && d <= end) {
          volume += wk.total_volume_kg || 0;
          sessions += 1;
        }
      }
      weeklyBuckets.push({
        label: w === 0 ? 'This Wk' : `${w}w ago`,
        volumeKg: Math.round(volume),
        sessions,
      });
    }

    const workoutDates = new Set(workouts.map((w) => w.performed_at.slice(0, 10)));
    const habitDatesRows = db
      .prepare(
        `SELECT log_date, COUNT(*) as cnt FROM habit_logs
         WHERE user_id = ? AND completed = 1 GROUP BY log_date`
      )
      .all(user.id);
    const habitDates = {};
    for (const r of habitDatesRows) habitDates[r.log_date] = r.cnt;

    const calendar = [];
    for (let d = 55; d >= 0; d--) {
      const dt = new Date(Date.now() - d * 86400 * 1000).toISOString().slice(0, 10);
      const hasWorkout = workoutDates.has(dt);
      const habitsDone = habitDates[dt] || 0;
      const score = (hasWorkout ? 2 : 0) + (habitsDone >= 2 ? 1 : 0);
      calendar.push({ date: dt, hasWorkout, habitsDone, score });
    }

    let streak = 0;
    for (let i = calendar.length - 1; i >= 0; i--) {
      if (i === calendar.length - 1 && calendar[i].score === 0) continue;
      if (calendar[i].score > 0) streak += 1;
      else break;
    }

    const totalVolumeKg = workouts.reduce((sum, w) => sum + (w.total_volume_kg || 0), 0);
    return sendJson(res, 200, {
      summary: {
        totalWorkouts: workouts.length,
        totalVolumeKg: Math.round(totalVolumeKg),
        totalPrs: Object.keys(prByExercise).length,
        activeStreakDays: streak,
      },
      weeklyBuckets,
      personalRecords: Object.values(prByExercise).sort((a, b) => b.est1rm - a.est1rm),
      exerciseTimelines: Object.values(exerciseHistory).filter((e) => e.points.length > 0),
      calendar,
    });
  }

  // ---------------- NUTRITION & HYDRATION ----------------
  if (method === 'GET' && pathname === '/api/nutrition') {
    const date = String(searchParams.get('date') || todayKey()).slice(0, 10);
    const todayWorkouts = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM workouts
         WHERE user_id = ? AND substr(performed_at, 1, 10) = ?`
      )
      .get(user.id, date);

    const targets = calculateNutritionTargets(user, todayWorkouts?.cnt || 0);
    const meals = db
      .prepare('SELECT * FROM nutrition_logs WHERE user_id = ? AND log_date = ? ORDER BY id DESC')
      .all(user.id, date);

    const hydrationRow = db
      .prepare(
        'SELECT COALESCE(SUM(amount_ml), 0) as total_ml FROM hydration_logs WHERE user_id = ? AND log_date = ?'
      )
      .get(user.id, date);

    const totals = meals.reduce(
      (acc, m) => ({
        calories: acc.calories + (m.calories || 0),
        protein_g: Number((acc.protein_g + (m.protein_g || 0)).toFixed(1)),
        carbs_g: Number((acc.carbs_g + (m.carbs_g || 0)).toFixed(1)),
        fat_g: Number((acc.fat_g + (m.fat_g || 0)).toFixed(1)),
      }),
      { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }
    );

    return sendJson(res, 200, {
      date,
      targets,
      totals,
      hydrationMl: Math.max(0, hydrationRow?.total_ml || 0),
      meals,
    });
  }

  if (method === 'POST' && pathname === '/api/nutrition/meals') {
    const body = await readJsonBody(req);
    if (!body.meal_name || !String(body.meal_name).trim()) {
      return sendJson(res, 400, { error: 'Meal name is required.' });
    }
    const resInsert = db
      .prepare(
        `INSERT INTO nutrition_logs (user_id, log_date, meal_name, meal_type, calories, protein_g, carbs_g, fat_g)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        user.id,
        String(body.log_date || todayKey()).slice(0, 10),
        String(body.meal_name).trim(),
        body.meal_type || 'meal',
        Math.max(0, Math.round(Number(body.calories) || 0)),
        Math.max(0, Number(body.protein_g) || 0),
        Math.max(0, Number(body.carbs_g) || 0),
        Math.max(0, Number(body.fat_g) || 0)
      );
    const meal = db.prepare('SELECT * FROM nutrition_logs WHERE id = ?').get(resInsert.lastInsertRowid);
    return sendJson(res, 201, { meal });
  }

  const mealDeleteMatch = pathname.match(/^\/api\/nutrition\/meals\/(\d+)$/);
  if (method === 'DELETE' && mealDeleteMatch) {
    db.prepare('DELETE FROM nutrition_logs WHERE id = ? AND user_id = ?').run(
      Number(mealDeleteMatch[1]),
      user.id
    );
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/nutrition/hydration') {
    const body = await readJsonBody(req);
    const logDate = String(body.log_date || todayKey()).slice(0, 10);
    db.prepare('INSERT INTO hydration_logs (user_id, log_date, amount_ml) VALUES (?, ?, ?)').run(
      user.id,
      logDate,
      Number(body.amount_ml) || 250
    );
    const row = db
      .prepare(
        'SELECT COALESCE(SUM(amount_ml), 0) as total_ml FROM hydration_logs WHERE user_id = ? AND log_date = ?'
      )
      .get(user.id, logDate);
    return sendJson(res, 200, { hydrationMl: Math.max(0, row?.total_ml || 0) });
  }

  // ---------------- HABITS ----------------
  if (method === 'GET' && pathname === '/api/habits') {
    const date = String(searchParams.get('date') || todayKey()).slice(0, 10);
    const habits = db.prepare('SELECT * FROM habits WHERE user_id = ? ORDER BY id ASC').all(user.id);
    const logsToday = db
      .prepare('SELECT habit_id FROM habit_logs WHERE user_id = ? AND log_date = ? AND completed = 1')
      .all(user.id, date);
    const doneSet = new Set(logsToday.map((l) => l.habit_id));
    const logsAllStmt = db.prepare(
      'SELECT log_date FROM habit_logs WHERE habit_id = ? AND completed = 1 ORDER BY log_date DESC LIMIT 30'
    );

    const enriched = habits.map((h) => {
      const recentDates = new Set(logsAllStmt.all(h.id).map((r) => r.log_date));
      let streak = 0;
      for (let d = 0; d < 30; d++) {
        const k = new Date(Date.now() - d * 86400 * 1000).toISOString().slice(0, 10);
        if (d === 0 && !recentDates.has(k)) continue;
        if (recentDates.has(k)) streak += 1;
        else break;
      }
      return { ...h, completedToday: doneSet.has(h.id), streak };
    });

    return sendJson(res, 200, { date, habits: enriched });
  }

  if (method === 'POST' && pathname === '/api/habits') {
    const body = await readJsonBody(req);
    if (!body.title || !String(body.title).trim()) {
      return sendJson(res, 400, { error: 'Habit title is required.' });
    }
    const result = db
      .prepare('INSERT INTO habits (user_id, title, target_label, category) VALUES (?, ?, ?, ?)')
      .run(
        user.id,
        String(body.title).trim(),
        String(body.target_label || 'Daily').trim(),
        body.category || 'recovery'
      );
    const habit = db.prepare('SELECT * FROM habits WHERE id = ?').get(result.lastInsertRowid);
    return sendJson(res, 201, { habit: { ...habit, completedToday: false, streak: 0 } });
  }

  const habitToggleMatch = pathname.match(/^\/api\/habits\/(\d+)\/toggle$/);
  if (method === 'POST' && habitToggleMatch) {
    const habitId = Number(habitToggleMatch[1]);
    const body = await readJsonBody(req);
    const date = String(body.log_date || todayKey()).slice(0, 10);
    const existing = db
      .prepare('SELECT id FROM habit_logs WHERE habit_id = ? AND user_id = ? AND log_date = ?')
      .get(habitId, user.id, date);

    if (existing) {
      db.prepare('DELETE FROM habit_logs WHERE id = ?').run(existing.id);
      return sendJson(res, 200, { completed: false });
    }
    db.prepare(
      'INSERT INTO habit_logs (habit_id, user_id, log_date, completed) VALUES (?, ?, ?, 1)'
    ).run(habitId, user.id, date);
    return sendJson(res, 200, { completed: true });
  }

  const habitDeleteMatch = pathname.match(/^\/api\/habits\/(\d+)$/);
  if (method === 'DELETE' && habitDeleteMatch) {
    db.prepare('DELETE FROM habits WHERE id = ? AND user_id = ?').run(
      Number(habitDeleteMatch[1]),
      user.id
    );
    return sendJson(res, 200, { ok: true });
  }

  // ---------------- WEEKLY SCHEDULE ----------------
  if (method === 'GET' && pathname === '/api/schedule') {
    seedDefaultSchedule(db, user.id);
    const days = db
      .prepare('SELECT * FROM weekly_schedule WHERE user_id = ? ORDER BY day_of_week ASC')
      .all(user.id);

    // Determine Monday of the current week (0=Mon .. 6=Sun)
    const now = new Date();
    const jsDay = now.getDay(); // 0=Sun..6=Sat
    const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
    const monday = new Date(now);
    monday.setDate(now.getDate() + mondayOffset);
    monday.setHours(0, 0, 0, 0);

    const weekDates = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      weekDates.push(d.toISOString().slice(0, 10));
    }

    const weekWorkouts = db
      .prepare('SELECT performed_at FROM workouts WHERE user_id = ? AND performed_at >= ?')
      .all(user.id, monday.toISOString());
    const workoutDateSet = new Set(weekWorkouts.map((w) => w.performed_at.slice(0, 10)));
    const todayIso = todayKey();

    const enriched = days.map((d) => {
      const dateStr = weekDates[d.day_of_week] || todayIso;
      return {
        ...d,
        dateStr,
        isToday: dateStr === todayIso,
        completedThisWeek: workoutDateSet.has(dateStr),
      };
    });

    return sendJson(res, 200, { schedule: enriched });
  }

  const scheduleDayMatch = pathname.match(/^\/api\/schedule\/([0-6])$/);
  if (method === 'PUT' && scheduleDayMatch) {
    const dayOfWeek = Number(scheduleDayMatch[1]);
    const body = await readJsonBody(req);
    const title = String(body.title || 'Training Day').trim();
    const focus = body.focus || 'smart';
    const durationMin = Math.max(10, Number(body.duration_min) || 45);
    const notes = String(body.notes || '').trim();

    db.prepare(
      `INSERT INTO weekly_schedule (user_id, day_of_week, title, focus, duration_min, notes)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, day_of_week) DO UPDATE SET
         title = excluded.title,
         focus = excluded.focus,
         duration_min = excluded.duration_min,
         notes = excluded.notes`
    ).run(user.id, dayOfWeek, title, focus, durationMin, notes);

    const row = db
      .prepare('SELECT * FROM weekly_schedule WHERE user_id = ? AND day_of_week = ?')
      .get(user.id, dayOfWeek);
    return sendJson(res, 200, { day: row });
  }

  // ---------------- DAILY READINESS CHECK-IN ----------------
  if (method === 'GET' && pathname === '/api/checkins') {
    const date = String(searchParams.get('date') || todayKey()).slice(0, 10);
    const todayCheckin = db
      .prepare('SELECT * FROM daily_checkins WHERE user_id = ? AND log_date = ?')
      .get(user.id, date);
    const recent = db
      .prepare('SELECT * FROM daily_checkins WHERE user_id = ? ORDER BY log_date DESC LIMIT 7')
      .all(user.id);

    const checkinScorePct = todayCheckin
      ? Math.round(
          ((todayCheckin.sleep_score + (6 - todayCheckin.stress_score) + todayCheckin.energy_score) /
            15) *
            100
        )
      : null;

    return sendJson(res, 200, {
      date,
      today: todayCheckin || null,
      checkinScorePct,
      recent,
    });
  }

  if (method === 'POST' && pathname === '/api/checkins') {
    const body = await readJsonBody(req);
    const logDate = String(body.log_date || todayKey()).slice(0, 10);
    const sleep = Math.min(5, Math.max(1, Number(body.sleep_score) || 4));
    const stress = Math.min(5, Math.max(1, Number(body.stress_score) || 2));
    const energy = Math.min(5, Math.max(1, Number(body.energy_score) || 4));
    const sorenessNote = String(body.soreness_note || '').trim();

    db.prepare(
      `INSERT INTO daily_checkins (user_id, log_date, sleep_score, stress_score, energy_score, soreness_note)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, log_date) DO UPDATE SET
         sleep_score = excluded.sleep_score,
         stress_score = excluded.stress_score,
         energy_score = excluded.energy_score,
         soreness_note = excluded.soreness_note`
    ).run(user.id, logDate, sleep, stress, energy, sorenessNote);

    const saved = db
      .prepare('SELECT * FROM daily_checkins WHERE user_id = ? AND log_date = ?')
      .get(user.id, logDate);
    const checkinScorePct = Math.round(((sleep + (6 - stress) + energy) / 15) * 100);
    return sendJson(res, 200, { checkin: saved, checkinScorePct });
  }

  // ---------------- BODY METRICS, BMI & NAVY BF% ----------------
  if (method === 'GET' && pathname === '/api/body-metrics') {
    const entries = db
      .prepare(
        'SELECT * FROM body_metrics WHERE user_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 40'
      )
      .all(user.id);
    const current = calculateBmi(user.weight_kg, user.height_cm);
    const goalProgress = calculateWeightGoalProgress({
      currentWeightKg: user.weight_kg,
      targetWeightKg: user.target_weight_kg,
      entries,
    });
    return sendJson(res, 200, { entries, current, goalProgress });
  }

  if (method === 'POST' && pathname === '/api/body-metrics') {
    const body = await readJsonBody(req);
    const weightKg = Number(body.weight_kg);
    const heightCm = Number(body.height_cm || user.height_cm);
    const neckCm = body.neck_cm ? Number(body.neck_cm) : null;
    const waistCm = body.waist_cm ? Number(body.waist_cm) : null;
    const hipCm = body.hip_cm ? Number(body.hip_cm) : null;

    let bodyFatPct = body.body_fat_pct ? Number(body.body_fat_pct) : null;
    let navyEstimate = null;
    if (neckCm && waistCm) {
      navyEstimate = calculateNavyBodyFat({
        sex: user.sex,
        heightCm,
        neckCm,
        waistCm,
        hipCm: hipCm || 0,
        weightKg,
      });
      if (!bodyFatPct && navyEstimate) {
        bodyFatPct = navyEstimate.bodyFatPct;
      }
    }

    if (!weightKg || weightKg < 25 || weightKg > 350 || !heightCm || heightCm < 90 || heightCm > 250) {
      return sendJson(res, 400, { error: 'Please provide valid weight (kg) and height (cm).' });
    }

    const { bmi, category, healthyMinKg, healthyMaxKg } = calculateBmi(weightKg, heightCm);
    const resInsert = db
      .prepare(
        `INSERT INTO body_metrics (user_id, weight_kg, height_cm, bmi, bmi_category, body_fat_pct, waist_cm, neck_cm, hip_cm)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(user.id, weightKg, heightCm, bmi, category, bodyFatPct, waistCm, neckCm, hipCm);

    if (body.syncProfile !== false) {
      db.prepare('UPDATE users SET weight_kg = ?, height_cm = ? WHERE id = ?').run(
        weightKg,
        heightCm,
        user.id
      );
    }

    const entry = db.prepare('SELECT * FROM body_metrics WHERE id = ?').get(resInsert.lastInsertRowid);
    const updatedUser = sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id));

    return sendJson(res, 201, {
      entry,
      user: updatedUser,
      bmiInfo: { bmi, category, healthyMinKg, healthyMaxKg },
      navyEstimate,
    });
  }

  const metricDeleteMatch = pathname.match(/^\/api\/body-metrics\/(\d+)$/);
  if (method === 'DELETE' && metricDeleteMatch) {
    db.prepare('DELETE FROM body_metrics WHERE id = ? AND user_id = ?').run(
      Number(metricDeleteMatch[1]),
      user.id
    );
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: `Route not found: ${method} ${pathname}` });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      serveStatic(url.pathname, res);
    }
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err.message || 'Internal server error' });
    }
  }
});

server.listen(PORT, () => {
  console.log(`FitBuddy server running at http://localhost:${PORT}`);
});
