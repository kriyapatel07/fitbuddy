/**
 * server/seedDemo.js
 * Seeds default habits for every new user and a rich Demo Athlete account
 * (`demo@fitbuddy.app` / `demo1234`) so charts, PRs, and recovery maps can be previewed instantly.
 */
import { hashPassword } from './auth.js';
import { calculateBmi, estimate1RM } from './fitnessEngine.js';

function isoDaysAgo(daysAgo, hour = 18) {
  const d = new Date(Date.now() - daysAgo * 86400 * 1000);
  d.setHours(hour, 15, 0, 0);
  return d.toISOString();
}

function dateKeyDaysAgo(daysAgo) {
  const d = new Date(Date.now() - daysAgo * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}

export function seedDefaultHabits(db, userId) {
  const defaults = [
    { title: '8,000+ Daily Steps', target_label: '8k steps', category: 'cardio' },
    { title: '7+ Hours Quality Sleep', target_label: '7h+', category: 'recovery' },
    { title: '10m Mobility & Stretch', target_label: '10 min', category: 'mobility' },
    { title: 'Hit Daily Protein Target', target_label: 'Protein', category: 'nutrition' },
  ];
  const stmt = db.prepare(
    'INSERT INTO habits (user_id, title, target_label, category) VALUES (?, ?, ?, ?)'
  );
  for (const h of defaults) {
    stmt.run(userId, h.title, h.target_label, h.category);
  }
}

export function seedDefaultSchedule(db, userId) {
  const existing = db
    .prepare('SELECT COUNT(*) as cnt FROM weekly_schedule WHERE user_id = ?')
    .get(userId);
  if (existing?.cnt > 0) return;

  const plan = [
    { day: 0, title: 'Upper Body Power', focus: 'upper', duration: 45, notes: 'Chest, Back & Shoulders' },
    { day: 1, title: 'Active Recovery & Steps', focus: 'rest', duration: 20, notes: '8k+ steps + light stretch' },
    { day: 2, title: 'Lower Body Strength', focus: 'lower', duration: 45, notes: 'Squats, Hinges & Core' },
    { day: 3, title: 'Conditioning & Core', focus: 'conditioning', duration: 35, notes: 'HIIT + abs finisher' },
    { day: 4, title: 'Full-Body Athletic Forge', focus: 'full_body', duration: 45, notes: 'Balanced compound lifts' },
    { day: 5, title: 'Smart Readiness Session', focus: 'smart', duration: 35, notes: 'Auto-targets fresh muscles' },
    { day: 6, title: 'Rest & Mobility', focus: 'rest', duration: 15, notes: 'Full recovery day' },
  ];

  const stmt = db.prepare(
    `INSERT OR IGNORE INTO weekly_schedule (user_id, day_of_week, title, focus, duration_min, notes)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const p of plan) {
    stmt.run(userId, p.day, p.title, p.focus, p.duration, p.notes);
  }
}

export function ensureDemoAthlete(db) {
  const existing = db.prepare('SELECT id, target_weight_kg FROM users WHERE email = ?').get('demo@fitbuddy.app');
  if (existing) {
    seedDefaultSchedule(db, existing.id);
    if (!existing.target_weight_kg) {
      db.prepare('UPDATE users SET target_weight_kg = 71.0 WHERE id = ?').run(existing.id);
    }
    return existing.id;
  }

  const passwordHash = hashPassword('demo1234');
  const res = db
    .prepare(
      `INSERT INTO users (email, password_hash, name, age, sex, height_cm, weight_kg, target_weight_kg, goal, activity_level, preferred_equipment)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      'demo@fitbuddy.app',
      passwordHash,
      'Aarav Mehta',
      22,
      'male',
      176,
      74.2,
      71.0,
      'recomposition',
      'moderate',
      'gym'
    );

  const userId = Number(res.lastInsertRowid);
  seedDefaultHabits(db, userId);
  seedDefaultSchedule(db, userId);

  db.prepare(
    `INSERT OR IGNORE INTO daily_checkins (user_id, log_date, sleep_score, stress_score, energy_score, soreness_note)
     VALUES (?, ?, 4, 2, 4, 'Slept well, legs slightly tight from squats')`
  ).run(userId, dateKeyDaysAgo(0));

  // Habit history over last 14 days
  const habits = db.prepare('SELECT id FROM habits WHERE user_id = ?').all(userId);
  const insertHabitLog = db.prepare(
    'INSERT OR IGNORE INTO habit_logs (habit_id, user_id, log_date, completed) VALUES (?, ?, ?, 1)'
  );
  for (let d = 13; d >= 0; d--) {
    for (let i = 0; i < habits.length; i++) {
      if ((d + i) % 4 !== 0 || d <= 2) {
        insertHabitLog.run(habits[i].id, userId, dateKeyDaysAgo(d));
      }
    }
  }

  // Progressive workout history over 20 days
  const sampleWorkouts = [
    {
      daysAgo: 19,
      title: 'Upper Power Foundation',
      equipment: 'gym',
      durationMin: 48,
      energyLevel: 'moderate',
      sets: [
        { id: 'barbell_bench_press', name: 'Barbell Bench Press', muscle: 'chest', weight: 62.5, reps: 8, rpe: 8 },
        { id: 'barbell_bench_press', name: 'Barbell Bench Press', muscle: 'chest', weight: 62.5, reps: 8, rpe: 8.5 },
        { id: 'barbell_bent_row', name: 'Barbell Bent-Over Row', muscle: 'back', weight: 60, reps: 8, rpe: 8 },
        { id: 'db_overhead_press', name: 'Seated Dumbbell Overhead Press', muscle: 'shoulders', weight: 18, reps: 10, rpe: 8 },
      ],
    },
    {
      daysAgo: 15,
      title: 'Lower Body Strength',
      equipment: 'gym',
      durationMin: 50,
      energyLevel: 'high',
      sets: [
        { id: 'barbell_back_squat', name: 'Barbell Back Squat', muscle: 'quads', weight: 85, reps: 6, rpe: 8 },
        { id: 'barbell_back_squat', name: 'Barbell Back Squat', muscle: 'quads', weight: 90, reps: 6, rpe: 8.5 },
        { id: 'barbell_rdl', name: 'Barbell Romanian Deadlift', muscle: 'hamstrings', weight: 80, reps: 8, rpe: 8 },
        { id: 'hip_thrust', name: 'Barbell / Dumbbell Hip Thrust', muscle: 'glutes', weight: 90, reps: 10, rpe: 8 },
      ],
    },
    {
      daysAgo: 11,
      title: 'Push & Core Hypertrophy',
      equipment: 'gym',
      durationMin: 45,
      energyLevel: 'moderate',
      sets: [
        { id: 'barbell_bench_press', name: 'Barbell Bench Press', muscle: 'chest', weight: 67.5, reps: 8, rpe: 8.5 },
        { id: 'db_lateral_raise', name: 'Dumbbell Lateral Raise', muscle: 'shoulders', weight: 10, reps: 14, rpe: 8 },
        { id: 'cable_tricep_pushdown', name: 'Rope Tricep Pushdown', muscle: 'arms', weight: 25, reps: 12, rpe: 8 },
        { id: 'hanging_knee_raise', name: 'Hanging Leg / Knee Raise', muscle: 'core', weight: 0, reps: 14, rpe: 8 },
      ],
    },
    {
      daysAgo: 8,
      title: 'Pull & Posterior Chain',
      equipment: 'gym',
      durationMin: 45,
      energyLevel: 'high',
      sets: [
        { id: 'lat_pulldown', name: 'Wide-Grip Lat Pulldown', muscle: 'back', weight: 55, reps: 10, rpe: 8 },
        { id: 'barbell_bent_row', name: 'Barbell Bent-Over Row', muscle: 'back', weight: 65, reps: 8, rpe: 8.5 },
        { id: 'barbell_rdl', name: 'Barbell Romanian Deadlift', muscle: 'hamstrings', weight: 85, reps: 8, rpe: 8.5 },
        { id: 'db_bicep_curl', name: 'Incline / Standing Dumbbell Curl', muscle: 'arms', weight: 14, reps: 12, rpe: 8.5 },
      ],
    },
    {
      daysAgo: 4,
      title: 'Adaptive Lower Forge',
      equipment: 'gym',
      durationMin: 45,
      energyLevel: 'high',
      sets: [
        { id: 'barbell_back_squat', name: 'Barbell Back Squat', muscle: 'quads', weight: 95, reps: 6, rpe: 8.5 },
        { id: 'bulgarian_split_squat', name: 'Bulgarian Split Squat', muscle: 'quads', weight: 18, reps: 10, rpe: 8 },
        { id: 'hip_thrust', name: 'Barbell / Dumbbell Hip Thrust', muscle: 'glutes', weight: 100, reps: 10, rpe: 8.5 },
      ],
    },
    {
      daysAgo: 2,
      title: 'Upper Athletic Push/Pull',
      equipment: 'gym',
      durationMin: 42,
      energyLevel: 'moderate',
      sets: [
        { id: 'barbell_bench_press', name: 'Barbell Bench Press', muscle: 'chest', weight: 72.5, reps: 8, rpe: 8.5 },
        { id: 'db_incline_press', name: 'Incline Dumbbell Press', muscle: 'chest', weight: 24, reps: 10, rpe: 8 },
        { id: 'db_single_arm_row', name: 'Single-Arm Dumbbell Row', muscle: 'back', weight: 26, reps: 10, rpe: 8 },
        { id: 'db_overhead_press', name: 'Seated Dumbbell Overhead Press', muscle: 'shoulders', weight: 20, reps: 10, rpe: 8.5 },
      ],
    },
    {
      daysAgo: 1,
      title: 'Posterior & Arms Express',
      equipment: 'dumbbells',
      durationMin: 35,
      energyLevel: 'moderate',
      sets: [
        { id: 'db_rdl', name: 'Dumbbell Romanian Deadlift', muscle: 'hamstrings', weight: 26, reps: 10, rpe: 8 },
        { id: 'db_bicep_curl', name: 'Incline / Standing Dumbbell Curl', muscle: 'arms', weight: 15, reps: 12, rpe: 8.5 },
        { id: 'plank_shoulder_tap', name: 'Hollow / Plank Shoulder Tap', muscle: 'core', weight: 0, reps: 16, rpe: 8 },
      ],
    },
  ];

  const best1RmByEx = {};
  const insertWorkout = db.prepare(
    `INSERT INTO workouts (user_id, title, equipment, duration_min, energy_level, sore_muscles_json, total_volume_kg, total_sets, pr_count, notes, performed_at)
     VALUES (?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?)`
  );
  const insertSet = db.prepare(
    `INSERT INTO workout_sets (workout_id, user_id, exercise_id, exercise_name, muscle_group, set_number, weight_kg, reps, rpe, est_1rm, is_pr, performed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const w of sampleWorkouts) {
    const performedAt = isoDaysAgo(w.daysAgo);
    let volume = 0;
    let prCount = 0;
    const computedSets = w.sets.map((s, idx) => {
      volume += (s.weight || 0) * s.reps;
      const e1rm = estimate1RM(s.weight, s.reps);
      const prev = best1RmByEx[s.id] || 0;
      const isPr = e1rm > prev && s.weight > 0 ? 1 : 0;
      if (isPr) {
        best1RmByEx[s.id] = e1rm;
        prCount += 1;
      }
      return { ...s, setNumber: idx + 1, e1rm, isPr };
    });

    const wRes = insertWorkout.run(
      userId,
      w.title,
      w.equipment,
      w.durationMin,
      w.energyLevel,
      Math.round(volume),
      computedSets.length,
      prCount,
      'Demo training block',
      performedAt
    );
    const workoutId = Number(wRes.lastInsertRowid);
    for (const s of computedSets) {
      insertSet.run(
        workoutId,
        userId,
        s.id,
        s.name,
        s.muscle,
        s.setNumber,
        s.weight,
        s.reps,
        s.rpe,
        s.e1rm,
        s.isPr,
        performedAt
      );
    }
  }

  // Seed today's nutrition & hydration
  const today = dateKeyDaysAgo(0);
  const insertMeal = db.prepare(
    `INSERT INTO nutrition_logs (user_id, log_date, meal_name, meal_type, calories, protein_g, carbs_g, fat_g)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertMeal.run(userId, today, 'Oats, Whey & Banana Shake', 'breakfast', 460, 38, 56, 9);
  insertMeal.run(userId, today, 'Paneer / Chicken Rice Power Bowl', 'lunch', 650, 48, 68, 19);

  db.prepare('INSERT INTO hydration_logs (user_id, log_date, amount_ml) VALUES (?, ?, ?)').run(
    userId,
    today,
    1500
  );

  // Seed body metrics / BMI progression
  const weightTimeline = [
    { daysAgo: 28, weight: 76.5, bf: 18.2, waist: 84.5 },
    { daysAgo: 21, weight: 75.8, bf: 17.8, waist: 83.9 },
    { daysAgo: 14, weight: 75.2, bf: 17.3, waist: 83.2 },
    { daysAgo: 7, weight: 74.7, bf: 16.9, waist: 82.6 },
    { daysAgo: 0, weight: 74.2, bf: 16.4, waist: 82.0 },
  ];
  const insertMetric = db.prepare(
    `INSERT INTO body_metrics (user_id, weight_kg, height_cm, bmi, bmi_category, body_fat_pct, waist_cm, recorded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const pt of weightTimeline) {
    const { bmi, category } = calculateBmi(pt.weight, 176);
    insertMetric.run(userId, pt.weight, 176, bmi, category, pt.bf, pt.waist, isoDaysAgo(pt.daysAgo, 8));
  }

  return userId;
}
