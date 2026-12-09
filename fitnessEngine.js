/**
 * server/fitnessEngine.js
 * Core fitness domain algorithms:
 *  1. Exercise Library (33 exercises across 8 muscle groups & 4 equipment tiers)
 *  2. Epley 1RM Estimator: 1RM = weight * (1 + reps / 30)
 *  3. Muscle Recovery & Readiness Calculator (hours since last hit vs. muscle recovery window)
 *  4. Adaptive Workout Generator (filters by equipment, avoids sore muscles, scales by energy/duration)
 *  5. Mifflin-St Jeor BMR / TDEE / Goal-Linked Macro Calculator
 *  6. BMI & Healthy Weight Range Calculator
 */

export const MUSCLE_GROUPS = [
  { id: 'chest', label: 'Chest', weeklyTargetSets: 12, recoveryHours: 48 },
  { id: 'back', label: 'Back', weeklyTargetSets: 14, recoveryHours: 48 },
  { id: 'shoulders', label: 'Shoulders', weeklyTargetSets: 10, recoveryHours: 42 },
  { id: 'quads', label: 'Quads', weeklyTargetSets: 12, recoveryHours: 60 },
  { id: 'hamstrings', label: 'Hamstrings', weeklyTargetSets: 10, recoveryHours: 60 },
  { id: 'glutes', label: 'Glutes', weeklyTargetSets: 10, recoveryHours: 54 },
  { id: 'arms', label: 'Arms', weeklyTargetSets: 10, recoveryHours: 36 },
  { id: 'core', label: 'Core', weeklyTargetSets: 8, recoveryHours: 24 },
];

export const EXERCISES = [
  // --- Chest ---
  {
    id: 'barbell_bench_press',
    name: 'Barbell Bench Press',
    primaryMuscle: 'chest',
    secondaryMuscles: ['shoulders', 'arms'],
    equipment: 'gym',
    movementType: 'compound',
    defaultReps: 8,
    defaultRestSec: 120,
    defaultWeightKg: 60,
    tempo: '2-1-1',
    cues: 'Retract shoulder blades, plant feet firmly, lower bar smoothly to mid-chest.',
  },
  {
    id: 'db_incline_press',
    name: 'Incline Dumbbell Press',
    primaryMuscle: 'chest',
    secondaryMuscles: ['shoulders', 'arms'],
    equipment: 'dumbbells',
    movementType: 'compound',
    defaultReps: 10,
    defaultRestSec: 90,
    defaultWeightKg: 22,
    tempo: '3-1-1',
    cues: '30-degree bench angle, keep elbows tucked ~45 degrees, press evenly.',
  },
  {
    id: 'cable_chest_fly',
    name: 'Cable Chest Fly',
    primaryMuscle: 'chest',
    secondaryMuscles: ['shoulders'],
    equipment: 'gym',
    movementType: 'isolation',
    defaultReps: 12,
    defaultRestSec: 60,
    defaultWeightKg: 15,
    tempo: '2-1-2',
    cues: 'Keep a soft bend in the elbows and squeeze pecs together for 1 second.',
  },
  {
    id: 'push_up_tempo',
    name: 'Tempo Push-Up',
    primaryMuscle: 'chest',
    secondaryMuscles: ['shoulders', 'arms', 'core'],
    equipment: 'bodyweight',
    movementType: 'compound',
    defaultReps: 14,
    defaultRestSec: 60,
    defaultWeightKg: 0,
    tempo: '3-1-1',
    cues: 'Brace core and glutes, lower for 3 seconds, drive cleanly up.',
  },
  {
    id: 'db_floor_press',
    name: 'Dumbbell Floor Press',
    primaryMuscle: 'chest',
    secondaryMuscles: ['arms', 'shoulders'],
    equipment: 'dumbbells',
    movementType: 'compound',
    defaultReps: 10,
    defaultRestSec: 75,
    defaultWeightKg: 20,
    tempo: '2-1-1',
    cues: 'Pause triceps gently on the floor without bouncing, then press strong.',
  },

  // --- Back ---
  {
    id: 'pull_up',
    name: 'Pull-Up / Assisted Pull-Up',
    primaryMuscle: 'back',
    secondaryMuscles: ['arms', 'core'],
    equipment: 'bodyweight',
    movementType: 'compound',
    defaultReps: 8,
    defaultRestSec: 90,
    defaultWeightKg: 0,
    tempo: '2-1-2',
    cues: 'Depress shoulder blades first, then pull upper chest toward the bar.',
  },
  {
    id: 'lat_pulldown',
    name: 'Wide-Grip Lat Pulldown',
    primaryMuscle: 'back',
    secondaryMuscles: ['arms'],
    equipment: 'gym',
    movementType: 'compound',
    defaultReps: 10,
    defaultRestSec: 90,
    defaultWeightKg: 50,
    tempo: '2-1-2',
    cues: 'Drive elbows straight down toward your hips without swinging torso.',
  },
  {
    id: 'db_single_arm_row',
    name: 'Single-Arm Dumbbell Row',
    primaryMuscle: 'back',
    secondaryMuscles: ['arms', 'core'],
    equipment: 'dumbbells',
    movementType: 'compound',
    defaultReps: 10,
    defaultRestSec: 75,
    defaultWeightKg: 24,
    tempo: '2-1-2',
    cues: 'Neutral spine, pull dumbbell back toward hip pocket and pause.',
  },
  {
    id: 'barbell_bent_row',
    name: 'Barbell Bent-Over Row',
    primaryMuscle: 'back',
    secondaryMuscles: ['hamstrings', 'arms', 'core'],
    equipment: 'gym',
    movementType: 'compound',
    defaultReps: 8,
    defaultRestSec: 120,
    defaultWeightKg: 60,
    tempo: '2-1-1',
    cues: 'Hinge ~45 degrees, brace abs, row bar toward lower ribs.',
  },
  {
    id: 'kb_gorilla_row',
    name: 'Kettlebell Alternating Row',
    primaryMuscle: 'back',
    secondaryMuscles: ['core', 'arms'],
    equipment: 'kettlebell',
    movementType: 'compound',
    defaultReps: 12,
    defaultRestSec: 75,
    defaultWeightKg: 16,
    tempo: '2-1-1',
    cues: 'Wide athletic stance, keep torso steady while alternating crisp rows.',
  },

  // --- Shoulders ---
  {
    id: 'db_overhead_press',
    name: 'Seated Dumbbell Overhead Press',
    primaryMuscle: 'shoulders',
    secondaryMuscles: ['arms', 'core'],
    equipment: 'dumbbells',
    movementType: 'compound',
    defaultReps: 10,
    defaultRestSec: 90,
    defaultWeightKg: 18,
    tempo: '2-1-1',
    cues: 'Keep ribs stacked over pelvis, press dumbbells overhead cleanly.',
  },
  {
    id: 'db_lateral_raise',
    name: 'Dumbbell Lateral Raise',
    primaryMuscle: 'shoulders',
    secondaryMuscles: [],
    equipment: 'dumbbells',
    movementType: 'isolation',
    defaultReps: 15,
    defaultRestSec: 60,
    defaultWeightKg: 9,
    tempo: '2-1-2',
    cues: 'Lead with elbows to shoulder height and lower slowly.',
  },
  {
    id: 'cable_face_pull',
    name: 'Rope Face Pull',
    primaryMuscle: 'shoulders',
    secondaryMuscles: ['back'],
    equipment: 'gym',
    movementType: 'isolation',
    defaultReps: 15,
    defaultRestSec: 60,
    defaultWeightKg: 20,
    tempo: '2-1-2',
    cues: 'Pull rope toward forehead while rotating thumbs backward.',
  },
  {
    id: 'pike_push_up',
    name: 'Pike Push-Up',
    primaryMuscle: 'shoulders',
    secondaryMuscles: ['arms', 'core'],
    equipment: 'bodyweight',
    movementType: 'compound',
    defaultReps: 10,
    defaultRestSec: 75,
    defaultWeightKg: 0,
    tempo: '2-1-1',
    cues: 'Hips high in an inverted V, lower head forward of hands, press up.',
  },

  // --- Quads ---
  {
    id: 'barbell_back_squat',
    name: 'Barbell Back Squat',
    primaryMuscle: 'quads',
    secondaryMuscles: ['glutes', 'core'],
    equipment: 'gym',
    movementType: 'compound',
    defaultReps: 6,
    defaultRestSec: 150,
    defaultWeightKg: 85,
    tempo: '3-1-1',
    cues: 'Brace core, knees track over toes, drive evenly through midfoot.',
  },
  {
    id: 'db_goblet_squat',
    name: 'Dumbbell Goblet Squat',
    primaryMuscle: 'quads',
    secondaryMuscles: ['glutes', 'core'],
    equipment: 'dumbbells',
    movementType: 'compound',
    defaultReps: 12,
    defaultRestSec: 90,
    defaultWeightKg: 24,
    tempo: '3-1-1',
    cues: 'Hold dumbbell close to chest, sit between knees with upright torso.',
  },
  {
    id: 'bulgarian_split_squat',
    name: 'Bulgarian Split Squat',
    primaryMuscle: 'quads',
    secondaryMuscles: ['glutes', 'hamstrings'],
    equipment: 'dumbbells',
    movementType: 'compound',
    defaultReps: 10,
    defaultRestSec: 90,
    defaultWeightKg: 16,
    tempo: '2-1-1',
    cues: 'Lower back knee under control, push through front heel and midfoot.',
  },
  {
    id: 'leg_press',
    name: '45-Degree Leg Press',
    primaryMuscle: 'quads',
    secondaryMuscles: ['glutes'],
    equipment: 'gym',
    movementType: 'compound',
    defaultReps: 12,
    defaultRestSec: 90,
    defaultWeightKg: 140,
    tempo: '2-1-1',
    cues: 'Keep lower back flat against the pad through full knee flexion.',
  },
  {
    id: 'bodyweight_split_squat',
    name: 'Tempo Split Squat',
    primaryMuscle: 'quads',
    secondaryMuscles: ['glutes', 'core'],
    equipment: 'bodyweight',
    movementType: 'compound',
    defaultReps: 14,
    defaultRestSec: 60,
    defaultWeightKg: 0,
    tempo: '3-1-1',
    cues: 'Stay tall, take 3 seconds down, and drive forcefully back up.',
  },

  // --- Hamstrings & Glutes ---
  {
    id: 'barbell_rdl',
    name: 'Barbell Romanian Deadlift',
    primaryMuscle: 'hamstrings',
    secondaryMuscles: ['glutes', 'back'],
    equipment: 'gym',
    movementType: 'compound',
    defaultReps: 8,
    defaultRestSec: 120,
    defaultWeightKg: 80,
    tempo: '3-1-1',
    cues: 'Push hips straight back while keeping the bar close to thighs.',
  },
  {
    id: 'db_rdl',
    name: 'Dumbbell Romanian Deadlift',
    primaryMuscle: 'hamstrings',
    secondaryMuscles: ['glutes', 'back'],
    equipment: 'dumbbells',
    movementType: 'compound',
    defaultReps: 10,
    defaultRestSec: 90,
    defaultWeightKg: 22,
    tempo: '3-1-1',
    cues: 'Soft knee bend, hinge hips backward until deep hamstring stretch.',
  },
  {
    id: 'kb_swing',
    name: 'Kettlebell Hip Swing',
    primaryMuscle: 'glutes',
    secondaryMuscles: ['hamstrings', 'core'],
    equipment: 'kettlebell',
    movementType: 'compound',
    defaultReps: 15,
    defaultRestSec: 75,
    defaultWeightKg: 20,
    tempo: '1-0-1',
    cues: 'Explosive hip snap; arms guide the bell without pulling upward.',
  },
  {
    id: 'hip_thrust',
    name: 'Barbell / Dumbbell Hip Thrust',
    primaryMuscle: 'glutes',
    secondaryMuscles: ['hamstrings'],
    equipment: 'gym',
    movementType: 'compound',
    defaultReps: 10,
    defaultRestSec: 90,
    defaultWeightKg: 90,
    tempo: '2-2-1',
    cues: 'Tuck chin slightly, vertical shins at top, 2-second glute squeeze.',
  },
  {
    id: 'single_leg_glute_bridge',
    name: 'Single-Leg Glute Bridge',
    primaryMuscle: 'glutes',
    secondaryMuscles: ['hamstrings', 'core'],
    equipment: 'bodyweight',
    movementType: 'isolation',
    defaultReps: 14,
    defaultRestSec: 60,
    defaultWeightKg: 0,
    tempo: '2-2-1',
    cues: 'Keep pelvis level, drive through planted heel, pause at peak.',
  },
  {
    id: 'lying_leg_curl',
    name: 'Seated / Lying Leg Curl',
    primaryMuscle: 'hamstrings',
    secondaryMuscles: [],
    equipment: 'gym',
    movementType: 'isolation',
    defaultReps: 12,
    defaultRestSec: 60,
    defaultWeightKg: 45,
    tempo: '2-1-2',
    cues: 'Keep hips anchored into pad, control weight back to full stretch.',
  },

  // --- Arms ---
  {
    id: 'db_bicep_curl',
    name: 'Incline / Standing Dumbbell Curl',
    primaryMuscle: 'arms',
    secondaryMuscles: [],
    equipment: 'dumbbells',
    movementType: 'isolation',
    defaultReps: 12,
    defaultRestSec: 60,
    defaultWeightKg: 12,
    tempo: '2-1-2',
    cues: 'Pin elbows by sides, rotate palms up smoothly, control the lowering.',
  },
  {
    id: 'cable_tricep_pushdown',
    name: 'Rope Tricep Pushdown',
    primaryMuscle: 'arms',
    secondaryMuscles: [],
    equipment: 'gym',
    movementType: 'isolation',
    defaultReps: 12,
    defaultRestSec: 60,
    defaultWeightKg: 25,
    tempo: '2-1-2',
    cues: 'Lock upper arms to ribs and spread rope handles at full lockout.',
  },
  {
    id: 'db_hammer_curl',
    name: 'Dumbbell Hammer Curl',
    primaryMuscle: 'arms',
    secondaryMuscles: [],
    equipment: 'dumbbells',
    movementType: 'isolation',
    defaultReps: 12,
    defaultRestSec: 60,
    defaultWeightKg: 14,
    tempo: '2-1-2',
    cues: 'Neutral palms facing each other, zero torso momentum.',
  },
  {
    id: 'bench_dip',
    name: 'Bench / Parallel Bar Dip',
    primaryMuscle: 'arms',
    secondaryMuscles: ['chest', 'shoulders'],
    equipment: 'bodyweight',
    movementType: 'compound',
    defaultReps: 12,
    defaultRestSec: 60,
    defaultWeightKg: 0,
    tempo: '2-1-1',
    cues: 'Keep shoulders packed down away from ears, smooth lockout.',
  },

  // --- Core & Conditioning ---
  {
    id: 'hanging_knee_raise',
    name: 'Hanging Leg / Knee Raise',
    primaryMuscle: 'core',
    secondaryMuscles: [],
    equipment: 'bodyweight',
    movementType: 'isolation',
    defaultReps: 12,
    defaultRestSec: 60,
    defaultWeightKg: 0,
    tempo: '2-1-2',
    cues: 'Curl pelvis upward toward ribs instead of swinging legs.',
  },
  {
    id: 'plank_shoulder_tap',
    name: 'Hollow / Plank Shoulder Tap',
    primaryMuscle: 'core',
    secondaryMuscles: ['shoulders'],
    equipment: 'bodyweight',
    movementType: 'isolation',
    defaultReps: 16,
    defaultRestSec: 45,
    defaultWeightKg: 0,
    tempo: '2-1-2',
    cues: 'Take a wide stance and resist hip rotation on every tap.',
  },
  {
    id: 'cable_woodchop',
    name: 'Dumbbell / Cable Rotational Twist',
    primaryMuscle: 'core',
    secondaryMuscles: ['shoulders'],
    equipment: 'dumbbells',
    movementType: 'isolation',
    defaultReps: 14,
    defaultRestSec: 45,
    defaultWeightKg: 12,
    tempo: '2-1-2',
    cues: 'Rotate through upper back while keeping hips braced square.',
  },
  {
    id: 'hiit_conditioning_interval',
    name: 'HIIT Conditioning Finisher',
    primaryMuscle: 'core',
    secondaryMuscles: ['glutes', 'quads'],
    equipment: 'bodyweight',
    movementType: 'conditioning',
    defaultReps: 12,
    defaultRestSec: 45,
    defaultWeightKg: 0,
    tempo: '30s work / 30s rest',
    cues: 'Crisp high output for 30s (burpees/mountain climbers), steady breathing 30s.',
  },
];

/** Epley formula for estimating 1-Rep Max from a multi-rep working set. */
export function estimate1RM(weightKg, reps) {
  const w = Number(weightKg) || 0;
  const r = Number(reps) || 0;
  if (w <= 0 || r <= 0) return 0;
  if (r === 1) return Number(w.toFixed(1));
  return Number((w * (1 + r / 30)).toFixed(1));
}

/**
 * Computes each muscle group's weekly working sets and recovery readiness % (25% - 100%).
 * Status: >=80% fresh, 55-79% recovering, <55% fatigued.
 */
export function computeMuscleRecovery(setsRows) {
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 86400 * 1000;

  const map = {};
  for (const m of MUSCLE_GROUPS) {
    map[m.id] = {
      id: m.id,
      label: m.label,
      weeklySets: 0,
      weeklyTargetSets: m.weeklyTargetSets,
      recoveryHours: m.recoveryHours,
      lastTrainedAt: null,
      hoursSinceLast: null,
      readinessPct: 100,
      status: 'fresh',
    };
  }

  for (const row of setsRows) {
    const m = map[row.muscle_group];
    if (!m) continue;
    const ts = new Date(row.performed_at).getTime();
    if (!Number.isFinite(ts)) continue;
    if (ts >= sevenDaysAgo) {
      m.weeklySets += 1;
    }
    if (!m.lastTrainedAt || ts > new Date(m.lastTrainedAt).getTime()) {
      m.lastTrainedAt = row.performed_at;
    }
  }

  let totalReadiness = 0;
  for (const m of Object.values(map)) {
    if (m.lastTrainedAt) {
      const hours = Math.max(0, (now - new Date(m.lastTrainedAt).getTime()) / 3600000);
      m.hoursSinceLast = Math.round(hours);
      const ratio = Math.min(1, hours / m.recoveryHours);
      const pct = Math.round(25 + ratio * 75);
      m.readinessPct = Math.min(100, pct);
      if (pct >= 80) m.status = 'fresh';
      else if (pct >= 55) m.status = 'recovering';
      else m.status = 'fatigued';
    }
    totalReadiness += m.readinessPct;
  }

  const overallReadiness = Math.round(totalReadiness / MUSCLE_GROUPS.length);
  return { muscles: Object.values(map), muscleMap: map, overallReadiness };
}

function equipmentMatches(exEquipment, selectedEquipment) {
  if (selectedEquipment === 'gym') return true;
  if (selectedEquipment === 'dumbbells') {
    return exEquipment === 'dumbbells' || exEquipment === 'bodyweight';
  }
  if (selectedEquipment === 'kettlebell') {
    return exEquipment === 'kettlebell' || exEquipment === 'bodyweight';
  }
  return exEquipment === 'bodyweight';
}

/**
 * Generates an adaptive workout plan tailored to current constraints & recovery map.
 */
export function generateAdaptiveWorkout({
  equipment = 'gym',
  durationMin = 45,
  energyLevel = 'moderate',
  soreMuscles = [],
  focus = 'smart',
  recoveryMap = {},
  extraExercises = [],
}) {
  const soreSet = new Set(soreMuscles.map((s) => s.toLowerCase()));
  const duration = Number(durationMin) || 45;

  const targetExerciseCount =
    duration <= 20 ? 3 : duration <= 35 ? 4 : duration <= 45 ? 5 : 6;

  const setMultiplier = energyLevel === 'low' ? 2 : energyLevel === 'high' ? 4 : 3;
  const rpeTarget = energyLevel === 'low' ? 7 : energyLevel === 'high' ? 9 : 8;
  const restScale = energyLevel === 'low' ? 1.15 : energyLevel === 'high' ? 0.9 : 1;

  const focusMuscles = {
    upper: new Set(['chest', 'back', 'shoulders', 'arms']),
    lower: new Set(['quads', 'hamstrings', 'glutes', 'core']),
    full_body: new Set(['chest', 'back', 'quads', 'hamstrings', 'shoulders', 'core']),
    conditioning: new Set(['core', 'glutes', 'quads', 'back']),
    smart: null,
  }[focus];

  const allExercises = [...EXERCISES, ...extraExercises];
  const candidates = allExercises.filter((ex) => equipmentMatches(ex.equipment, equipment))
    .map((ex) => {
      let score = 0;
      const primaryRecovery = recoveryMap[ex.primaryMuscle]?.readinessPct ?? 100;

      if (soreSet.has(ex.primaryMuscle)) score -= 120;
      if (ex.secondaryMuscles.some((m) => soreSet.has(m))) score -= 35;

      if (focusMuscles) {
        score += focusMuscles.has(ex.primaryMuscle) ? 45 : -25;
      }

      score += primaryRecovery * 0.55;
      const weeklySets = recoveryMap[ex.primaryMuscle]?.weeklySets ?? 0;
      const targetSets = recoveryMap[ex.primaryMuscle]?.weeklyTargetSets ?? 12;
      if (weeklySets < targetSets) score += 20;

      if (ex.movementType === 'compound') score += 18;
      if (focus === 'conditioning' && ex.movementType === 'conditioning') score += 50;

      score += Math.random() * 8;
      return { ex, score };
    })
    .sort((a, b) => b.score - a.score);

  const chosen = [];
  const usedMuscles = new Set();

  for (const item of candidates) {
    if (chosen.length >= targetExerciseCount) break;
    if (usedMuscles.has(item.ex.primaryMuscle) && chosen.length < targetExerciseCount - 1) {
      continue;
    }
    chosen.push(item.ex);
    usedMuscles.add(item.ex.primaryMuscle);
  }

  for (const item of candidates) {
    if (chosen.length >= targetExerciseCount) break;
    if (!chosen.some((c) => c.id === item.ex.id)) {
      chosen.push(item.ex);
    }
  }

  const typeOrder = { compound: 0, isolation: 1, conditioning: 2 };
  chosen.sort((a, b) => typeOrder[a.movementType] - typeOrder[b.movementType]);

  const exercises = chosen.map((ex) => {
    const setsCount =
      ex.movementType === 'conditioning'
        ? Math.max(2, setMultiplier - 1)
        : ex.movementType === 'isolation'
        ? Math.max(2, Math.min(3, setMultiplier))
        : setMultiplier;

    return {
      exerciseId: ex.id,
      name: ex.name,
      primaryMuscle: ex.primaryMuscle,
      equipment: ex.equipment,
      movementType: ex.movementType,
      tempo: ex.tempo,
      cues: ex.cues,
      restSec: Math.round((ex.defaultRestSec * restScale) / 5) * 5,
      targetRpe: rpeTarget,
      sets: Array.from({ length: setsCount }, (_, idx) => ({
        setNumber: idx + 1,
        weightKg: ex.defaultWeightKg,
        reps: ex.defaultReps,
        rpe: rpeTarget,
        completed: false,
      })),
    };
  });

  const focusLabel =
    {
      smart: 'Adaptive Readiness Session',
      upper: 'Adaptive Upper Body Power',
      lower: 'Adaptive Lower Body Strength',
      full_body: 'Full-Body FitBuddy Forge',
      conditioning: 'Metabolic Conditioning & Core',
    }[focus] || 'Adaptive Session';

  return {
    title: `${focusLabel} (${duration}m)`,
    equipment,
    durationMin: duration,
    energyLevel,
    soreMuscles,
    exercises,
    adaptationSummary: [
      soreMuscles.length > 0
        ? `Avoided sore areas (${soreMuscles.join(', ')})`
        : 'Prioritized your highest-readiness muscle groups',
      `Scaled volume to ${setMultiplier} working sets @ RPE ${rpeTarget} for ${energyLevel} energy`,
      `Filtered exclusively for ${equipment.replace('_', ' ')} equipment`,
    ],
  };
}

/**
 * Calculates daily BMR (Mifflin-St Jeor), TDEE, workout burn bonus, and macronutrients.
 */
export function calculateNutritionTargets(user, todayWorkoutCount = 0) {
  const weight = Number(user.weight_kg) || 72;
  const height = Number(user.height_cm) || 175;
  const age = Number(user.age) || 22;
  const sexOffset = user.sex === 'female' ? -161 : 5;

  const bmr = Math.round(10 * weight + 6.25 * height - 5 * age + sexOffset);

  const activityMultiplier =
    {
      sedentary: 1.2,
      light: 1.375,
      moderate: 1.55,
      active: 1.725,
      athlete: 1.9,
    }[user.activity_level] || 1.55;

  const tdee = Math.round(bmr * activityMultiplier);
  const trainingBonus = todayWorkoutCount > 0 ? 220 : 0;

  const goalAdjustment =
    {
      fat_loss: -420,
      muscle_gain: 300,
      recomposition: -120,
      endurance: 150,
    }[user.goal] ?? 0;

  const calorieTarget = Math.max(1350, tdee + goalAdjustment + trainingBonus);
  const proteinPerKg = user.goal === 'fat_loss' || user.goal === 'recomposition' ? 2.0 : 1.8;
  const proteinTarget = Math.round(weight * proteinPerKg);
  const fatTarget = Math.round((calorieTarget * 0.27) / 9);
  const carbsTarget = Math.max(
    60,
    Math.round((calorieTarget - proteinTarget * 4 - fatTarget * 9) / 4)
  );
  const hydrationTargetMl = Math.round(weight * 35 + (todayWorkoutCount > 0 ? 500 : 0));

  return {
    bmr,
    tdee,
    trainingBonus,
    calorieTarget,
    proteinTarget,
    carbsTarget,
    fatTarget,
    hydrationTargetMl,
  };
}

/** Calculates BMI = weight(kg) / height(m)^2 and WHO healthy weight bounds. */
export function calculateBmi(weightKg, heightCm) {
  const w = Number(weightKg);
  const hMeters = Number(heightCm) / 100;
  if (!w || !hMeters || hMeters <= 0) {
    return { bmi: 0, category: 'Unknown', healthyMinKg: 0, healthyMaxKg: 0 };
  }
  const bmi = Number((w / (hMeters * hMeters)).toFixed(1));
  let category = 'Healthy Weight';
  if (bmi < 18.5) category = 'Underweight';
  else if (bmi < 25) category = 'Healthy Weight';
  else if (bmi < 30) category = 'Overweight';
  else category = 'Obesity';

  const healthyMinKg = Number((18.5 * hMeters * hMeters).toFixed(1));
  const healthyMaxKg = Number((24.9 * hMeters * hMeters).toFixed(1));

  return { bmi, category, healthyMinKg, healthyMaxKg };
}

/**
 * Estimates body fat % using the US Navy circumference method.
 * Male:   495 / (1.0324 - 0.19077 * log10(waist - neck) + 0.15456 * log10(height)) - 450
 * Female: 495 / (1.29579 - 0.35004 * log10(waist + hip - neck) + 0.22100 * log10(height)) - 450
 */
export function calculateNavyBodyFat({
  sex = 'male',
  heightCm,
  neckCm,
  waistCm,
  hipCm = 0,
  weightKg = 0,
}) {
  const h = Number(heightCm);
  const n = Number(neckCm);
  const w = Number(waistCm);
  const hip = Number(hipCm);
  const weight = Number(weightKg) || 0;

  if (!h || !n || !w || h <= 0 || n <= 0) {
    return null;
  }

  let rawBf = 0;
  if (sex === 'female') {
    const circ = w + hip - n;
    if (!hip || circ <= 1) return null;
    rawBf = 495 / (1.29579 - 0.35004 * Math.log10(circ) + 0.221 * Math.log10(h)) - 450;
  } else {
    const diff = w - n;
    if (diff <= 1) return null;
    rawBf = 495 / (1.0324 - 0.19077 * Math.log10(diff) + 0.15456 * Math.log10(h)) - 450;
  }

  const bodyFatPct = Number(Math.max(3, Math.min(60, rawBf)).toFixed(1));
  const fatMassKg = weight > 0 ? Number(((weight * bodyFatPct) / 100).toFixed(1)) : 0;
  const leanMassKg = weight > 0 ? Number((weight - fatMassKg).toFixed(1)) : 0;

  let category = 'Fitness';
  if (sex === 'female') {
    if (bodyFatPct < 14) category = 'Essential Fat';
    else if (bodyFatPct < 21) category = 'Athlete';
    else if (bodyFatPct < 25) category = 'Fitness';
    else if (bodyFatPct < 32) category = 'Average';
    else category = 'Above Average';
  } else {
    if (bodyFatPct < 6) category = 'Essential Fat';
    else if (bodyFatPct < 14) category = 'Athlete';
    else if (bodyFatPct < 18) category = 'Fitness';
    else if (bodyFatPct < 25) category = 'Average';
    else category = 'Above Average';
  }

  return { bodyFatPct, fatMassKg, leanMassKg, category };
}

/**
 * Computes progress toward the user's target weight using logged checkpoints.
 */
export function calculateWeightGoalProgress({ currentWeightKg, targetWeightKg, entries = [] }) {
  const current = Number(currentWeightKg) || 0;
  const target = Number(targetWeightKg) || 0;
  if (!current || !target) return null;

  // Entries come ordered newest-first; oldest entry acts as starting weight.
  const oldest = entries.length > 0 ? Number(entries[entries.length - 1].weight_kg) : current;
  const totalDelta = Math.abs(oldest - target);
  const remainingKg = Number((current - target).toFixed(1));
  const absRemaining = Math.abs(remainingKg);

  let progressPct = 0;
  if (totalDelta > 0.05) {
    const covered = Math.abs(oldest - current);
    const movingRightWay =
      (target < oldest && current <= oldest) || (target > oldest && current >= oldest);
    progressPct = movingRightWay
      ? Math.min(100, Math.max(0, Math.round((covered / totalDelta) * 100)))
      : 0;
  } else if (absRemaining <= 0.2) {
    progressPct = 100;
  }

  // Estimate weekly pace from oldest to newest checkpoint (if >= 7 days apart)
  let estimatedWeeks = null;
  if (entries.length >= 2) {
    const newest = entries[0];
    const first = entries[entries.length - 1];
    const days = Math.max(
      1,
      (new Date(newest.recorded_at).getTime() - new Date(first.recorded_at).getTime()) / 86400000
    );
    const kgPerWeek = (Math.abs(first.weight_kg - newest.weight_kg) / days) * 7;
    if (days >= 6 && kgPerWeek >= 0.1 && absRemaining > 0.2) {
      estimatedWeeks = Math.max(1, Math.round(absRemaining / kgPerWeek));
    }
  }

  return {
    currentWeightKg: current,
    startWeightKg: oldest,
    targetWeightKg: target,
    remainingKg,
    absRemainingKg: Number(absRemaining.toFixed(1)),
    direction: remainingKg > 0 ? 'lose' : remainingKg < 0 ? 'gain' : 'achieved',
    progressPct,
    estimatedWeeks,
  };
}
