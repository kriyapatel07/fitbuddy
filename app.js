/**
 * public/js/app.js
 * Main client-side controller for FitBuddy.
 * Manages authentication, navigation across 6 views, SQLite-backed state, and live UI updates.
 */

import { api } from './api.js';
import { renderBodyMapHtml } from './bodymap.js';
import {
  renderConsistencyHeatmap,
  renderLineChart,
  renderWeeklyVolumeChart,
} from './charts.js';
import { LiveWorkoutPlayer } from './player.js';

const todayStr = () => new Date().toISOString().slice(0, 10);

const VIEW_META = {
  dashboard: ['Command Center', 'Readiness, weekly schedule, daily fuel, and habits synced in real time.'],
  workouts: ['Adaptive Workout Builder', 'Tailors exercises to your equipment, time, energy, and soreness.'],
  exercises: ['Exercise Library & Custom Moves', 'Search 33+ exercises, study form cues, or add your own custom movements.'],
  recovery: ['Muscle Recovery & Volume Map', 'Interactive front/back readiness map powered by your logged sets.'],
  analytics: ['Strength & Consistency Analytics', 'Estimated 1RM trends, weekly volume, streaks, and PR trophies.'],
  nutrition: ['Nutrition, Hydration & Habits', 'Mifflin-St Jeor macro targets linked to your workouts and goals.'],
  bmi: ['Body Metrics, BMI & Navy BF%', 'BMI calculator, US Navy Body Fat %, target weight goal & trend chart.'],
};

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const MEAL_PRESETS = [
  { name: 'Oats, Whey & Banana Bowl', type: 'breakfast', calories: 460, protein_g: 38, carbs_g: 56, fat_g: 9 },
  { name: 'Chicken / Paneer Rice Bowl', type: 'lunch', calories: 640, protein_g: 46, carbs_g: 68, fat_g: 18 },
  { name: '3-Egg Veggie Omelette & Toast', type: 'breakfast', calories: 410, protein_g: 26, carbs_g: 30, fat_g: 20 },
  { name: 'Whey Isolate + Milk Shake', type: 'snack', calories: 210, protein_g: 28, carbs_g: 12, fat_g: 4 },
];

const state = {
  user: null,
  activeView: 'dashboard',
  selectedDate: todayStr(),
  recovery: { muscles: [], muscleMap: {}, overallReadiness: 100 },
  selectedMuscle: 'chest',
  analytics: { summary: {}, weeklyBuckets: [], personalRecords: [], exerciseTimelines: [], calendar: [] },
  selectedExerciseTimelineId: '',
  workouts: [],
  routines: [],
  generatedWorkout: null,
  generatorForm: {
    equipment: 'gym',
    durationMin: 45,
    energyLevel: 'moderate',
    focus: 'smart',
    soreMuscles: [],
  },
  nutrition: { date: todayStr(), targets: {}, totals: {}, hydrationMl: 0, meals: [] },
  habits: [],
  bodyMetrics: { entries: [], current: {}, goalProgress: null },
  bmiUnit: 'metric', // metric | imperial
  bmiPreview: { weightKg: 72, heightCm: 175, bodyFat: '', waist: '', neck: '38', hip: '95' },
  exercises: [],
  exerciseFilter: { search: '', muscle: 'all', equipment: 'all' },
  schedule: [],
  editingDay: null,
  checkin: { today: null, checkinScorePct: null, recent: [] },
  checkinDraft: { sleep_score: 4, stress_score: 2, energy_score: 4, soreness_note: '' },
};

// ---------------- UTILITIES ----------------
function showToast(message, isError = false) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${isError ? 'error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function calcBmiClient(weightKg, heightCm) {
  const w = Number(weightKg);
  const h = Number(heightCm) / 100;
  if (!w || !h || h <= 0) {
    return { bmi: 0, category: 'Enter height & weight', healthyMinKg: 0, healthyMaxKg: 0 };
  }
  const bmi = Number((w / (h * h)).toFixed(1));
  let category = 'Healthy Weight';
  if (bmi < 18.5) category = 'Underweight';
  else if (bmi < 25) category = 'Healthy Weight';
  else if (bmi < 30) category = 'Overweight';
  else category = 'Obesity';
  return {
    bmi,
    category,
    healthyMinKg: Number((18.5 * h * h).toFixed(1)),
    healthyMaxKg: Number((24.9 * h * h).toFixed(1)),
  };
}

function bmiMarkerPct(bmi) {
  // Map BMI 14..38 onto 0%..100%
  const clamped = Math.max(14, Math.min(38, Number(bmi) || 22));
  return (((clamped - 14) / (38 - 14)) * 100).toFixed(1);
}

function calcNavyBfClient({ sex = 'male', heightCm, neckCm, waistCm, hipCm = 0, weightKg = 0 }) {
  const h = Number(heightCm);
  const n = Number(neckCm);
  const w = Number(waistCm);
  const hip = Number(hipCm);
  const weight = Number(weightKg) || 0;
  if (!h || !n || !w || h <= 0 || n <= 0) return null;

  let raw = 0;
  if (sex === 'female') {
    const circ = w + hip - n;
    if (!hip || circ <= 1) return null;
    raw = 495 / (1.29579 - 0.35004 * Math.log10(circ) + 0.221 * Math.log10(h)) - 450;
  } else {
    const diff = w - n;
    if (diff <= 1) return null;
    raw = 495 / (1.0324 - 0.19077 * Math.log10(diff) + 0.15456 * Math.log10(h)) - 450;
  }
  const bodyFatPct = Number(Math.max(3, Math.min(60, raw)).toFixed(1));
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

// ---------------- LIVE WORKOUT PLAYER ----------------
const player = new LiveWorkoutPlayer({
  overlayEl: document.getElementById('live-player-overlay'),
  contentEl: document.getElementById('live-player-content'),
  showToast,
  onClose: () => updateTopbarButtons(),
  onFinish: async () => {
    updateTopbarButtons();
    await loadAllAppData();
    renderCurrentView();
  },
});

function updateTopbarButtons() {
  const resumeBtn = document.getElementById('resume-live-btn');
  if (player.hasActiveSession()) resumeBtn.classList.remove('hidden');
  else resumeBtn.classList.add('hidden');
}

// ---------------- DATA LOADERS ----------------
async function loadAllAppData() {
  const [
    recovery,
    analytics,
    workoutsRes,
    routinesRes,
    nutrition,
    habitsRes,
    bodyMetrics,
    exercisesRes,
    scheduleRes,
    checkinRes,
  ] = await Promise.all([
    api.getRecovery(),
    api.getAnalytics(),
    api.getWorkouts(),
    api.getRoutines(),
    api.getNutrition(state.selectedDate),
    api.getHabits(state.selectedDate),
    api.getBodyMetrics(),
    api.getExercises(),
    api.getSchedule(),
    api.getCheckins(state.selectedDate),
  ]);

  state.recovery = recovery;
  state.analytics = analytics;
  state.workouts = workoutsRes.workouts || [];
  state.routines = routinesRes.routines || [];
  state.nutrition = nutrition;
  state.habits = habitsRes.habits || [];
  state.bodyMetrics = bodyMetrics;
  state.exercises = exercisesRes.exercises || [];
  state.schedule = scheduleRes.schedule || [];
  state.checkin = checkinRes;

  if (checkinRes.today) {
    state.checkinDraft = {
      sleep_score: checkinRes.today.sleep_score,
      stress_score: checkinRes.today.stress_score,
      energy_score: checkinRes.today.energy_score,
      soreness_note: checkinRes.today.soreness_note || '',
    };
    state.generatorForm.energyLevel =
      checkinRes.today.energy_score <= 2
        ? 'low'
        : checkinRes.today.energy_score >= 4
        ? 'high'
        : 'moderate';
  }

  if (!state.selectedExerciseTimelineId && analytics.exerciseTimelines?.length) {
    state.selectedExerciseTimelineId = analytics.exerciseTimelines[0].exerciseId;
  }
  if (state.user) {
    state.generatorForm.equipment = state.user.preferred_equipment || 'gym';
    state.bmiPreview.weightKg = state.user.weight_kg;
    state.bmiPreview.heightCm = state.user.height_cm;
    const latestWithWaist = (bodyMetrics.entries || []).find((m) => m.waist_cm);
    if (latestWithWaist && !state.bmiPreview.waist) {
      state.bmiPreview.waist = String(latestWithWaist.waist_cm);
    }
    if (latestWithWaist?.neck_cm) state.bmiPreview.neck = String(latestWithWaist.neck_cm);
    if (latestWithWaist?.hip_cm) state.bmiPreview.hip = String(latestWithWaist.hip_cm);
  }
}

function syncSidebarUser() {
  if (!state.user) return;
  document.getElementById('sidebar-user-name').textContent = state.user.name;
  document.getElementById('sidebar-user-goal').textContent = state.user.goal.replace('_', ' ');
  document.getElementById('user-avatar-initials').textContent = state.user.name
    .slice(0, 1)
    .toUpperCase();
}

// ---------------- NAVIGATION ----------------
function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  document.querySelectorAll('.view-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `view-${viewName}`);
  });
  const [title, sub] = VIEW_META[viewName] || ['FitBuddy', ''];
  document.getElementById('view-heading').textContent = title;
  document.getElementById('view-subheading').textContent = sub;
  renderCurrentView();
}

function renderCurrentView() {
  switch (state.activeView) {
    case 'dashboard':
      renderDashboard();
      break;
    case 'workouts':
      renderWorkouts();
      break;
    case 'exercises':
      renderExercises();
      break;
    case 'recovery':
      renderRecovery();
      break;
    case 'analytics':
      renderAnalytics();
      break;
    case 'nutrition':
      renderNutrition();
      break;
    case 'bmi':
      renderBmiHub();
      break;
  }
}

// ---------------- VIEW 1: DASHBOARD ----------------
function renderDashboard() {
  const el = document.getElementById('view-dashboard');
  const { summary } = state.analytics;
  const { targets, totals } = state.nutrition;
  const bmiNow = calcBmiClient(state.user.weight_kg, state.user.height_cm);

  const readyMuscles = state.recovery.muscles
    .filter((m) => m.status === 'fresh')
    .slice(0, 4)
    .map((m) => `<span class="badge badge-fresh">${m.label} ${m.readinessPct}%</span>`)
    .join(' ');

  const muscleScore = state.recovery.overallReadiness ?? 100;
  const checkinScore = state.checkin?.checkinScorePct;
  const blendedReadiness =
    checkinScore !== null && checkinScore !== undefined
      ? Math.round(muscleScore * 0.7 + checkinScore * 0.3)
      : muscleScore;

  const todayPlan = state.schedule.find((d) => d.isToday) || state.schedule[0];
  const scheduleStripHtml = state.schedule
    .map((d) => {
      const borderStyle = d.isToday
        ? 'border-color:rgba(16,185,129,0.65);background:rgba(16,185,129,0.08);'
        : d.completedThisWeek
        ? 'border-color:rgba(6,182,212,0.4);'
        : '';
      return `
        <div class="card" style="padding:10px 12px;${borderStyle}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <strong style="font-size:0.82rem;">${WEEKDAY_SHORT[d.day_of_week]} ${d.isToday ? '• Today' : ''}</strong>
            ${
              d.completedThisWeek
                ? '<span class="badge badge-fresh">✓</span>'
                : d.focus === 'rest'
                ? '<span class="badge badge-recovering">Rest</span>'
                : `<span class="badge badge-cyan">${d.duration_min}m</span>`
            }
          </div>
          <div style="font-size:0.78rem;color:var(--text-muted);line-height:1.3;">${escapeHtml(d.title)}</div>
        </div>
      `;
    })
    .join('');

  const cd = state.checkinDraft;
  const ratingBtns = (field, curVal, lowLabel, highLabel) => `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <span style="font-size:0.82rem;color:var(--text-muted);min-width:95px;">${lowLabel} / ${highLabel}</span>
      <div style="display:flex;gap:5px;">
        ${[1, 2, 3, 4, 5]
          .map(
            (n) => `<button type="button" class="chip ${Number(curVal) === n ? 'selected' : ''}" data-checkin-field="${field}" data-checkin-val="${n}" style="padding:4px 10px;">${n}</button>`
          )
          .join('')}
      </div>
    </div>
  `;

  const recentWorkoutsHtml = state.workouts.slice(0, 3).length
    ? state.workouts
        .slice(0, 3)
        .map(
          (w) => `
        <div class="list-row">
          <div>
            <div style="font-weight:700;">${escapeHtml(w.title)}</div>
            <div class="card-sub">${w.performed_at.slice(0, 10)} • ${w.total_sets} sets • ${w.total_volume_kg} kg volume</div>
          </div>
          ${w.pr_count > 0 ? `<span class="badge badge-fresh">${w.pr_count} PR</span>` : `<span class="badge badge-cyan">${w.duration_min}m</span>`}
        </div>
      `
        )
        .join('')
    : `<p class="card-sub">No workouts logged yet. Generate your first smart workout above!</p>`;

  el.innerHTML = `
    <div class="stack-md">
      <div class="grid-4">
        <div class="kpi-card">
          <div class="kpi-label">Body Readiness</div>
          <div class="kpi-value" style="color:#6ee7b7;">${blendedReadiness}%</div>
          <div class="kpi-foot">${checkinScore ? `Muscles ${muscleScore}% + Check-in ${checkinScore}%` : 'Log daily check-in below to refine'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Active Streak</div>
          <div class="kpi-value">${summary.activeStreakDays ?? 0} days</div>
          <div class="kpi-foot">${summary.totalWorkouts ?? 0} total workouts • ${summary.totalPrs ?? 0} PRs</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Today's Fuel</div>
          <div class="kpi-value">${totals.calories || 0} <span style="font-size:0.95rem;color:var(--text-muted);">/ ${targets.calorieTarget || 0} kcal</span></div>
          <div class="kpi-foot">${totals.protein_g || 0}g / ${targets.proteinTarget || 0}g protein</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Current BMI</div>
          <div class="kpi-value">${bmiNow.bmi} <span style="font-size:0.85rem;" class="badge ${bmiNow.category === 'Healthy Weight' ? 'badge-fresh' : 'badge-recovering'}">${bmiNow.category}</span></div>
          <div class="kpi-foot">${state.user.weight_kg} kg • ${state.user.height_cm} cm</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">This Week's Training Schedule</h3>
            <p class="card-sub">Completed workouts automatically check off your planned day</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${
              todayPlan && todayPlan.focus !== 'rest'
                ? `<button type="button" class="btn btn-primary btn-sm" id="dash-start-today-plan">Start Today: ${escapeHtml(todayPlan.title)}</button>`
                : ''
            }
            <button type="button" class="btn btn-ghost btn-sm" id="dash-edit-schedule">Edit Week</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;">
          ${scheduleStripHtml}
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Daily Readiness Check-In</h3>
              <p class="card-sub">${state.checkin?.today ? 'Saved for today — auto-tunes your Adaptive Workout energy' : 'Rate sleep, stress & energy (1–5) before training'}</p>
            </div>
            ${checkinScore ? `<span class="badge badge-fresh">${checkinScore}% Score</span>` : '<span class="badge badge-cyan">Not Logged</span>'}
          </div>
          <div class="stack-md" style="gap:10px;">
            ${ratingBtns('sleep_score', cd.sleep_score, 'Sleep', '1–5')}
            ${ratingBtns('stress_score', cd.stress_score, 'Stress', '1=Low')}
            ${ratingBtns('energy_score', cd.energy_score, 'Energy', '1–5')}
            <div style="display:flex;gap:8px;margin-top:4px;">
              <input id="dash-checkin-note" placeholder="Optional note (e.g. tight hamstrings)" value="${escapeHtml(cd.soreness_note)}" />
              <button type="button" class="btn btn-primary btn-sm" id="dash-save-checkin" style="white-space:nowrap;">Save Check-In</button>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Smart Readiness Recommendation</h3>
              <p class="card-sub">Fresh muscle groups ready for peak output today</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="dash-start-smart">Launch Smart Session</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;">${readyMuscles || '<span class="badge badge-fresh">All muscles fresh</span>'}</div>
          <div class="list-row">
            <div>
              <div style="font-weight:700;">45-Min Adaptive Session (${escapeHtml(state.user.preferred_equipment)})</div>
              <div class="card-sub">Automatically skips fatigued muscles and opens Live Rest/HIIT Timer</div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="dash-open-builder">Customize</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Recent Training Log</h3>
            <p class="card-sub">Your latest persisted sessions</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="dash-to-analytics">View PRs</button>
        </div>
        <div class="stack-md" style="gap:8px;">${recentWorkoutsHtml}</div>
      </div>
    </div>
  `;

  el.querySelector('#dash-start-smart').onclick = () => triggerSmartWorkout();
  el.querySelector('#dash-open-builder').onclick = () => switchView('workouts');
  el.querySelector('#dash-edit-schedule').onclick = () => switchView('workouts');
  el.querySelector('#dash-to-analytics').onclick = () => switchView('analytics');

  const todayPlanBtn = el.querySelector('#dash-start-today-plan');
  if (todayPlanBtn && todayPlan) {
    todayPlanBtn.onclick = () =>
      triggerSmartWorkout({
        equipment: state.user.preferred_equipment || 'gym',
        durationMin: todayPlan.duration_min || 45,
        energyLevel: state.generatorForm.energyLevel,
        focus: todayPlan.focus === 'rest' ? 'smart' : todayPlan.focus,
        soreMuscles: state.generatorForm.soreMuscles,
      });
  }

  el.querySelectorAll('[data-checkin-field]').forEach((btn) => {
    btn.onclick = () => {
      state.checkinDraft[btn.dataset.checkinField] = Number(btn.dataset.checkinVal);
      renderDashboard();
    };
  });

  el.querySelector('#dash-save-checkin').onclick = async () => {
    const note = el.querySelector('#dash-checkin-note').value;
    state.checkinDraft.soreness_note = note;
    const res = await api.saveCheckin({
      log_date: state.selectedDate,
      ...state.checkinDraft,
    });
    state.checkin = { ...state.checkin, today: res.checkin, checkinScorePct: res.checkinScorePct };
    state.generatorForm.energyLevel =
      res.checkin.energy_score <= 2 ? 'low' : res.checkin.energy_score >= 4 ? 'high' : 'moderate';
    showToast(`Readiness Check-In saved (${res.checkinScorePct}%)!`);
    renderDashboard();
  };
}

// ---------------- VIEW 2: ADAPTIVE WORKOUTS ----------------
async function triggerSmartWorkout(override = null) {
  try {
    const payload = override || {
      equipment: state.generatorForm.equipment,
      durationMin: state.generatorForm.durationMin,
      energyLevel: state.generatorForm.energyLevel,
      focus: state.generatorForm.focus,
      soreMuscles: state.generatorForm.soreMuscles,
    };
    const res = await api.generateWorkout(payload);
    state.generatedWorkout = res.workout;
    if (override === null && state.activeView !== 'workouts') {
      player.start(res.workout, state.analytics.personalRecords);
      updateTopbarButtons();
    } else {
      renderWorkouts();
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderWorkouts() {
  const el = document.getElementById('view-workouts');
  const gf = state.generatorForm;
  const muscleList = ['chest', 'back', 'shoulders', 'quads', 'hamstrings', 'glutes', 'arms', 'core'];

  const previewHtml = state.generatedWorkout
    ? `
      <div class="card" style="border-color:rgba(16,185,129,0.35);">
        <div class="card-header">
          <div>
            <span class="badge badge-fresh">ADAPTIVE PLAN READY</span>
            <h3 class="card-title" style="margin-top:6px;">${escapeHtml(state.generatedWorkout.title)}</h3>
            <p class="card-sub">${state.generatedWorkout.adaptationSummary.map(escapeHtml).join(' • ')}</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="save-routine-btn">Save Routine</button>
            <button type="button" class="btn btn-primary" id="launch-generated-btn">Start Live Workout</button>
          </div>
        </div>
        <div class="stack-md" style="gap:8px;">
          ${state.generatedWorkout.exercises
            .map(
              (ex, i) => `
              <div class="list-row">
                <div>
                  <div style="font-weight:700;">${i + 1}. ${escapeHtml(ex.name)}</div>
                  <div class="card-sub">${ex.primaryMuscle.toUpperCase()} • ${ex.sets.length} sets × ${ex.sets[0]?.reps || 10} reps @ RPE ${ex.targetRpe} • Rest ${ex.restSec}s</div>
                </div>
                <span class="badge badge-cyan">${escapeHtml(ex.movementType)}</span>
              </div>
            `
            )
            .join('')}
        </div>
      </div>
    `
    : `<div class="card"><p class="card-sub">Configure your equipment, time, energy, and any sore muscles on the left, then click <strong>Generate Adaptive Workout</strong>.</p></div>`;

  const routinesHtml = state.routines.length
    ? state.routines
        .map(
          (r) => `
        <div class="list-row">
          <div>
            <div style="font-weight:700;">${escapeHtml(r.title)}</div>
            <div class="card-sub">${r.exercises.length} exercises • ${r.duration_min}m • ${escapeHtml(r.equipment)}</div>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-primary btn-sm" data-run-routine="${r.id}">Start</button>
            <button type="button" class="btn btn-danger btn-sm" data-del-routine="${r.id}">Delete</button>
          </div>
        </div>
      `
        )
        .join('')
    : `<p class="card-sub">No saved routines yet. Generate a workout and click "Save Routine".</p>`;

  const historyHtml = state.workouts.length
    ? state.workouts
        .slice(0, 8)
        .map(
          (w) => `
        <div class="list-row">
          <div>
            <div style="font-weight:700;">${escapeHtml(w.title)}</div>
            <div class="card-sub">${w.performed_at.slice(0, 10)} • ${w.total_sets} sets • ${w.total_volume_kg} kg • ${w.pr_count} PRs</div>
          </div>
          <button type="button" class="btn btn-danger btn-sm" data-del-workout="${w.id}">Delete</button>
        </div>
      `
        )
        .join('')
    : `<p class="card-sub">No completed workouts logged yet.</p>`;

  el.innerHTML = `
    <div class="stack-md">
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Session Parameters</h3>
              <p class="card-sub">Real-time adaptation using your muscle recovery score</p>
            </div>
          </div>
          <div class="stack-md">
            <div class="grid-2">
              <div class="field">
                <label for="gen-equipment">Equipment Available</label>
                <select id="gen-equipment">
                  <option value="gym" ${gf.equipment === 'gym' ? 'selected' : ''}>Full Gym (Barbell + Cables)</option>
                  <option value="dumbbells" ${gf.equipment === 'dumbbells' ? 'selected' : ''}>Dumbbells + Home</option>
                  <option value="kettlebell" ${gf.equipment === 'kettlebell' ? 'selected' : ''}>Kettlebell + Home</option>
                  <option value="bodyweight" ${gf.equipment === 'bodyweight' ? 'selected' : ''}>Bodyweight Only</option>
                </select>
              </div>
              <div class="field">
                <label for="gen-duration">Time Available</label>
                <select id="gen-duration">
                  ${[20, 35, 45, 60]
                    .map((m) => `<option value="${m}" ${Number(gf.durationMin) === m ? 'selected' : ''}>${m} minutes</option>`)
                    .join('')}
                </select>
              </div>
            </div>

            <div class="grid-2">
              <div class="field">
                <label for="gen-focus">Training Focus</label>
                <select id="gen-focus">
                  <option value="smart" ${gf.focus === 'smart' ? 'selected' : ''}>Smart Readiness (Auto)</option>
                  <option value="upper" ${gf.focus === 'upper' ? 'selected' : ''}>Upper Body</option>
                  <option value="lower" ${gf.focus === 'lower' ? 'selected' : ''}>Lower Body</option>
                  <option value="full_body" ${gf.focus === 'full_body' ? 'selected' : ''}>Full Body</option>
                  <option value="conditioning" ${gf.focus === 'conditioning' ? 'selected' : ''}>Conditioning & Core</option>
                </select>
              </div>
              <div class="field">
                <label for="gen-energy">Today's Energy</label>
                <select id="gen-energy">
                  <option value="low" ${gf.energyLevel === 'low' ? 'selected' : ''}>Low (2 sets, RPE 7)</option>
                  <option value="moderate" ${gf.energyLevel === 'moderate' ? 'selected' : ''}>Moderate (3 sets, RPE 8)</option>
                  <option value="high" ${gf.energyLevel === 'high' ? 'selected' : ''}>High (4 sets, RPE 9)</option>
                </select>
              </div>
            </div>

            <div class="field">
              <label>Sore / Fatigued Muscles to Avoid</label>
              <div class="chip-group">
                ${muscleList
                  .map(
                    (m) => `
                    <button type="button" class="chip sore ${gf.soreMuscles.includes(m) ? 'selected' : ''}" data-sore-muscle="${m}">
                      ${m.charAt(0).toUpperCase() + m.slice(1)}
                    </button>
                  `
                  )
                  .join('')}
              </div>
            </div>

            <button type="button" id="generate-btn" class="btn btn-primary btn-full">Generate Adaptive Workout</button>
          </div>
        </div>

        <div class="stack-md">
          ${previewHtml}
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Saved Routines</h3>
          </div>
          <div class="stack-md" style="gap:8px;">${routinesHtml}</div>
        </div>
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Workout History</h3>
          </div>
          <div class="stack-md" style="gap:8px;">${historyHtml}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Weekly Training Schedule (Mon–Sun)</h3>
            <p class="card-sub">Plan your split for each day or launch any day's workout directly</p>
          </div>
        </div>
        <div class="stack-md" style="gap:8px;">
          ${state.schedule
            .map((d) => {
              const isEditing = state.editingDay === d.day_of_week;
              if (isEditing) {
                return `
                  <form class="list-row" data-sched-form="${d.day_of_week}" style="flex-wrap:wrap;">
                    <strong style="min-width:46px;">${WEEKDAY_SHORT[d.day_of_week]}</strong>
                    <input name="title" value="${escapeHtml(d.title)}" style="flex:1;min-width:160px;" required />
                    <select name="focus" style="width:auto;">
                      <option value="smart" ${d.focus === 'smart' ? 'selected' : ''}>Smart</option>
                      <option value="upper" ${d.focus === 'upper' ? 'selected' : ''}>Upper</option>
                      <option value="lower" ${d.focus === 'lower' ? 'selected' : ''}>Lower</option>
                      <option value="full_body" ${d.focus === 'full_body' ? 'selected' : ''}>Full Body</option>
                      <option value="conditioning" ${d.focus === 'conditioning' ? 'selected' : ''}>Conditioning</option>
                      <option value="rest" ${d.focus === 'rest' ? 'selected' : ''}>Rest Day</option>
                    </select>
                    <input name="duration_min" type="number" min="10" max="120" value="${d.duration_min}" style="width:82px;" />
                    <button type="submit" class="btn btn-primary btn-sm">Save</button>
                    <button type="button" class="btn btn-ghost btn-sm" id="cancel-sched-edit">Cancel</button>
                  </form>
                `;
              }
              return `
                <div class="list-row" style="${d.isToday ? 'border-color:rgba(16,185,129,0.5);' : ''}">
                  <div>
                    <div style="font-weight:700;">
                      ${WEEKDAY_SHORT[d.day_of_week]} ${d.isToday ? '(Today)' : ''} — ${escapeHtml(d.title)}
                      ${d.completedThisWeek ? '<span class="badge badge-fresh" style="margin-left:6px;">Done ✓</span>' : ''}
                    </div>
                    <div class="card-sub">Focus: ${escapeHtml(d.focus.replace('_', ' '))} • ${d.duration_min} min</div>
                  </div>
                  <div style="display:flex;gap:6px;">
                    ${d.focus !== 'rest' ? `<button type="button" class="btn btn-primary btn-sm" data-run-sched="${d.day_of_week}">Generate</button>` : ''}
                    <button type="button" class="btn btn-secondary btn-sm" data-edit-sched="${d.day_of_week}">Edit</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    </div>
  `;

  el.querySelector('#gen-equipment').onchange = (e) => (gf.equipment = e.target.value);
  el.querySelector('#gen-duration').onchange = (e) => (gf.durationMin = Number(e.target.value));
  el.querySelector('#gen-focus').onchange = (e) => (gf.focus = e.target.value);
  el.querySelector('#gen-energy').onchange = (e) => (gf.energyLevel = e.target.value);

  el.querySelectorAll('[data-sore-muscle]').forEach((btn) => {
    btn.onclick = () => {
      const m = btn.dataset.soreMuscle;
      if (gf.soreMuscles.includes(m)) {
        gf.soreMuscles = gf.soreMuscles.filter((x) => x !== m);
      } else {
        gf.soreMuscles.push(m);
      }
      renderWorkouts();
    };
  });

  el.querySelector('#generate-btn').onclick = () => triggerSmartWorkout(gf);

  const launchBtn = el.querySelector('#launch-generated-btn');
  if (launchBtn) {
    launchBtn.onclick = () => {
      player.start(state.generatedWorkout, state.analytics.personalRecords);
      updateTopbarButtons();
    };
  }

  const saveRoutineBtn = el.querySelector('#save-routine-btn');
  if (saveRoutineBtn) {
    saveRoutineBtn.onclick = async () => {
      await api.saveRoutine({
        title: state.generatedWorkout.title,
        equipment: state.generatedWorkout.equipment,
        durationMin: state.generatedWorkout.durationMin,
        exercises: state.generatedWorkout.exercises,
      });
      const res = await api.getRoutines();
      state.routines = res.routines;
      showToast('Routine saved to your library!');
      renderWorkouts();
    };
  }

  el.querySelectorAll('[data-run-routine]').forEach((btn) => {
    btn.onclick = () => {
      const r = state.routines.find((x) => x.id === Number(btn.dataset.runRoutine));
      if (!r) return;
      player.start(
        {
          title: r.title,
          equipment: r.equipment,
          durationMin: r.duration_min,
          energyLevel: 'moderate',
          exercises: r.exercises,
        },
        state.analytics.personalRecords
      );
      updateTopbarButtons();
    };
  });

  el.querySelectorAll('[data-del-routine]').forEach((btn) => {
    btn.onclick = async () => {
      await api.deleteRoutine(Number(btn.dataset.delRoutine));
      state.routines = state.routines.filter((x) => x.id !== Number(btn.dataset.delRoutine));
      renderWorkouts();
    };
  });

  el.querySelectorAll('[data-del-workout]').forEach((btn) => {
    btn.onclick = async () => {
      await api.deleteWorkout(Number(btn.dataset.delWorkout));
      await loadAllAppData();
      showToast('Workout deleted');
      renderWorkouts();
    };
  });

  el.querySelectorAll('[data-edit-sched]').forEach((btn) => {
    btn.onclick = () => {
      state.editingDay = Number(btn.dataset.editSched);
      renderWorkouts();
    };
  });

  const cancelEditBtn = el.querySelector('#cancel-sched-edit');
  if (cancelEditBtn) {
    cancelEditBtn.onclick = () => {
      state.editingDay = null;
      renderWorkouts();
    };
  }

  el.querySelectorAll('[data-sched-form]').forEach((form) => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const day = Number(form.dataset.schedForm);
      await api.updateScheduleDay(day, {
        title: form.title.value,
        focus: form.focus.value,
        duration_min: Number(form.duration_min.value),
      });
      state.editingDay = null;
      const schedRes = await api.getSchedule();
      state.schedule = schedRes.schedule;
      showToast(`${WEEKDAY_SHORT[day]} plan updated!`);
      renderWorkouts();
    };
  });

  el.querySelectorAll('[data-run-sched]').forEach((btn) => {
    btn.onclick = () => {
      const d = state.schedule.find((x) => x.day_of_week === Number(btn.dataset.runSched));
      if (!d) return;
      gf.focus = d.focus === 'rest' ? 'smart' : d.focus;
      gf.durationMin = d.duration_min || 45;
      triggerSmartWorkout(gf);
    };
  });
}

// ---------------- VIEW 2B: EXERCISE LIBRARY & CUSTOM EXERCISES ----------------
function renderExercises() {
  const el = document.getElementById('view-exercises');
  const f = state.exerciseFilter;
  const search = f.search.trim().toLowerCase();

  const filtered = state.exercises.filter((ex) => {
    if (f.muscle !== 'all' && ex.primaryMuscle !== f.muscle) return false;
    if (f.equipment !== 'all' && ex.equipment !== f.equipment) return false;
    if (search && !ex.name.toLowerCase().includes(search) && !ex.cues.toLowerCase().includes(search)) {
      return false;
    }
    return true;
  });

  const cardsHtml = filtered.length
    ? filtered
        .map(
          (ex) => `
        <div class="card" style="padding:16px;">
          <div class="card-header" style="margin-bottom:6px;">
            <div>
              <h4 class="card-title">${escapeHtml(ex.name)}</h4>
              <div class="card-sub">${ex.primaryMuscle.toUpperCase()} • ${escapeHtml(ex.equipment)} • ${escapeHtml(ex.movementType)}</div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;">
              ${ex.isCustom ? `<span class="badge badge-fresh">Custom</span>` : ''}
              ${
                ex.isCustom
                  ? `<button type="button" class="btn btn-danger btn-sm" data-del-custom-ex="${ex.customId}">Delete</button>`
                  : ''
              }
            </div>
          </div>
          <p class="card-sub" style="color:#cbd5e1;margin-bottom:8px;">${escapeHtml(ex.cues)}</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:0.78rem;color:var(--text-muted);">
            <span>Default: <strong>${ex.defaultReps} reps</strong></span>
            <span>Rest: <strong>${ex.defaultRestSec}s</strong></span>
            <span>Tempo: <strong>${escapeHtml(ex.tempo)}</strong></span>
          </div>
        </div>
      `
        )
        .join('')
    : `<div class="card"><p class="card-sub">No exercises matched your filter. Try clearing search or add a custom exercise!</p></div>`;

  el.innerHTML = `
    <div class="stack-md">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Add Your Own Custom Exercise</h3>
            <p class="card-sub">Saved to SQLite and automatically included in the Adaptive Workout Generator</p>
          </div>
        </div>
        <form id="custom-exercise-form" class="stack-md" style="gap:10px;">
          <div class="grid-4">
            <div class="field">
              <label for="cex-name">Exercise Name</label>
              <input id="cex-name" placeholder="e.g. Dumbbell Arnold Press" required />
            </div>
            <div class="field">
              <label for="cex-muscle">Primary Muscle</label>
              <select id="cex-muscle">
                <option value="chest">Chest</option>
                <option value="back">Back</option>
                <option value="shoulders">Shoulders</option>
                <option value="quads">Quads</option>
                <option value="hamstrings">Hamstrings</option>
                <option value="glutes">Glutes</option>
                <option value="arms">Arms</option>
                <option value="core">Core</option>
              </select>
            </div>
            <div class="field">
              <label for="cex-equip">Equipment</label>
              <select id="cex-equip">
                <option value="dumbbells">Dumbbells</option>
                <option value="gym">Full Gym</option>
                <option value="kettlebell">Kettlebell</option>
                <option value="bodyweight">Bodyweight</option>
              </select>
            </div>
            <div class="field">
              <label for="cex-type">Movement Type</label>
              <select id="cex-type">
                <option value="compound">Compound</option>
                <option value="isolation">Isolation</option>
                <option value="conditioning">Conditioning</option>
              </select>
            </div>
          </div>
          <div class="grid-4">
            <div class="field"><label for="cex-weight">Default Weight (kg)</label><input id="cex-weight" type="number" step="0.5" min="0" value="12" /></div>
            <div class="field"><label for="cex-reps">Default Reps</label><input id="cex-reps" type="number" min="1" value="10" /></div>
            <div class="field"><label for="cex-rest">Rest (sec)</label><input id="cex-rest" type="number" min="15" value="75" /></div>
            <div class="field"><label for="cex-tempo">Tempo</label><input id="cex-tempo" value="2-1-1" /></div>
          </div>
          <div style="display:flex;gap:10px;align-items:flex-end;">
            <div class="field" style="flex:1;">
              <label for="cex-cues">Form Cue</label>
              <input id="cex-cues" placeholder="e.g. Control lowering for 2 seconds, brace core" />
            </div>
            <button type="submit" class="btn btn-primary">Save Custom Exercise</button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="grid-3">
          <div class="field">
            <label for="ex-search">Search Exercises</label>
            <input id="ex-search" placeholder="Search name or cue (e.g. squat, row)..." value="${escapeHtml(f.search)}" />
          </div>
          <div class="field">
            <label for="ex-filter-muscle">Filter by Muscle</label>
            <select id="ex-filter-muscle">
              <option value="all" ${f.muscle === 'all' ? 'selected' : ''}>All Muscles</option>
              ${['chest', 'back', 'shoulders', 'quads', 'hamstrings', 'glutes', 'arms', 'core']
                .map((m) => `<option value="${m}" ${f.muscle === m ? 'selected' : ''}>${m.toUpperCase()}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field">
            <label for="ex-filter-equip">Filter by Equipment</label>
            <select id="ex-filter-equip">
              <option value="all" ${f.equipment === 'all' ? 'selected' : ''}>All Equipment</option>
              <option value="gym" ${f.equipment === 'gym' ? 'selected' : ''}>Full Gym</option>
              <option value="dumbbells" ${f.equipment === 'dumbbells' ? 'selected' : ''}>Dumbbells</option>
              <option value="kettlebell" ${f.equipment === 'kettlebell' ? 'selected' : ''}>Kettlebell</option>
              <option value="bodyweight" ${f.equipment === 'bodyweight' ? 'selected' : ''}>Bodyweight</option>
            </select>
          </div>
        </div>
        <p class="card-sub" style="margin-top:10px;">Showing ${filtered.length} of ${state.exercises.length} exercises</p>
      </div>

      <div class="grid-2">${cardsHtml}</div>
    </div>
  `;

  el.querySelector('#ex-search').oninput = (e) => {
    state.exerciseFilter.search = e.target.value;
    renderExercises();
    // Preserve cursor focus in search box
    const nextInput = document.getElementById('ex-search');
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
    }
  };
  el.querySelector('#ex-filter-muscle').onchange = (e) => {
    state.exerciseFilter.muscle = e.target.value;
    renderExercises();
  };
  el.querySelector('#ex-filter-equip').onchange = (e) => {
    state.exerciseFilter.equipment = e.target.value;
    renderExercises();
  };

  el.querySelector('#custom-exercise-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api.addExercise({
        name: el.querySelector('#cex-name').value,
        primaryMuscle: el.querySelector('#cex-muscle').value,
        equipment: el.querySelector('#cex-equip').value,
        movementType: el.querySelector('#cex-type').value,
        defaultWeightKg: Number(el.querySelector('#cex-weight').value),
        defaultReps: Number(el.querySelector('#cex-reps').value),
        defaultRestSec: Number(el.querySelector('#cex-rest').value),
        tempo: el.querySelector('#cex-tempo').value,
        cues: el.querySelector('#cex-cues').value,
      });
      const res = await api.getExercises();
      state.exercises = res.exercises;
      showToast('Custom exercise added to your library!');
      renderExercises();
    } catch (err) {
      showToast(err.message, true);
    }
  };

  el.querySelectorAll('[data-del-custom-ex]').forEach((btn) => {
    btn.onclick = async () => {
      await api.deleteExercise(Number(btn.dataset.delCustomEx));
      const res = await api.getExercises();
      state.exercises = res.exercises;
      showToast('Custom exercise removed');
      renderExercises();
    };
  });
}

// ---------------- VIEW 3: RECOVERY MAP ----------------
function renderRecovery() {
  const el = document.getElementById('view-recovery');
  const { muscles, muscleMap, overallReadiness } = state.recovery;
  const sel = muscleMap[state.selectedMuscle] || muscles[0] || {
    id: 'chest',
    label: 'Chest',
    readinessPct: 100,
    status: 'fresh',
    weeklySets: 0,
    weeklyTargetSets: 12,
    recoveryHours: 48,
    hoursSinceLast: null,
  };

  const badgeCls =
    sel.status === 'fatigued'
      ? 'badge-fatigued'
      : sel.status === 'recovering'
      ? 'badge-recovering'
      : 'badge-fresh';

  const muscleCards = muscles
    .map((m) => {
      const bCls =
        m.status === 'fatigued'
          ? 'badge-fatigued'
          : m.status === 'recovering'
          ? 'badge-recovering'
          : 'badge-fresh';
      const volPct = Math.min(100, Math.round((m.weeklySets / m.weeklyTargetSets) * 100));
      return `
        <div class="list-row" style="cursor:pointer;${m.id === sel.id ? 'border-color:rgba(16,185,129,0.55);' : ''}" data-select-muscle="${m.id}">
          <div style="flex:1;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>${m.label}</strong>
              <span class="badge ${bCls}">${m.readinessPct}%</span>
            </div>
            <div class="card-sub" style="margin:4px 0 6px;">${m.weeklySets} / ${m.weeklyTargetSets} weekly sets • ${m.hoursSinceLast !== null ? `${m.hoursSinceLast}h ago` : 'Fresh'}</div>
            <div class="progress-track"><div class="progress-fill ${m.status === 'fatigued' ? 'coral' : m.status === 'recovering' ? 'amber' : ''}" style="width:${volPct}%"></div></div>
          </div>
        </div>
      `;
    })
    .join('');

  el.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Interactive Muscle Heatmap</h3>
            <p class="card-sub">Click any muscle zone on front or back view to inspect recovery</p>
          </div>
          <span class="badge badge-fresh">Overall ${overallReadiness}%</span>
        </div>
        ${renderBodyMapHtml(muscleMap, sel.id)}
        <div style="display:flex;justify-content:center;gap:14px;margin-top:14px;flex-wrap:wrap;">
          <span class="badge badge-fresh">Fresh (80–100%)</span>
          <span class="badge badge-recovering">Recovering (55–79%)</span>
          <span class="badge badge-fatigued">Fatigued (&lt;55%)</span>
        </div>
      </div>

      <div class="stack-md">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">${sel.label} Recovery Inspector</h3>
              <p class="card-sub">Typical recovery window: ${sel.recoveryHours} hours</p>
            </div>
            <span class="badge ${badgeCls}">${sel.status.toUpperCase()} • ${sel.readinessPct}%</span>
          </div>
          <div class="grid-2">
            <div class="kpi-card">
              <div class="kpi-label">Weekly Working Sets</div>
              <div class="kpi-value">${sel.weeklySets} / ${sel.weeklyTargetSets}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Last Trained</div>
              <div class="kpi-value">${sel.hoursSinceLast !== null ? `${sel.hoursSinceLast}h ago` : 'Ready'}</div>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">All Muscle Groups</h3>
          </div>
          <div class="stack-md" style="gap:8px;">${muscleCards}</div>
        </div>
      </div>
    </div>
  `;

  el.querySelectorAll('[data-muscle], [data-select-muscle]').forEach((node) => {
    node.onclick = () => {
      state.selectedMuscle = node.dataset.muscle || node.dataset.selectMuscle;
      renderRecovery();
    };
  });
}

// ---------------- VIEW 4: ANALYTICS & PRs ----------------
function renderAnalytics() {
  const el = document.getElementById('view-analytics');
  const { summary, weeklyBuckets, personalRecords, exerciseTimelines, calendar } = state.analytics;

  const selectedTimeline =
    exerciseTimelines.find((e) => e.exerciseId === state.selectedExerciseTimelineId) ||
    exerciseTimelines[0];

  const timelineOptions = exerciseTimelines
    .map(
      (e) =>
        `<option value="${e.exerciseId}" ${e.exerciseId === selectedTimeline?.exerciseId ? 'selected' : ''}>${escapeHtml(e.exerciseName)}</option>`
    )
    .join('');

  const prCards = personalRecords.length
    ? personalRecords
        .map(
          (pr) => `
        <div class="list-row">
          <div>
            <div style="font-weight:700;">${escapeHtml(pr.exerciseName)}</div>
            <div class="card-sub">${pr.muscleGroup.toUpperCase()} • Best Set: ${pr.weightKg} kg × ${pr.reps} reps • ${pr.date}</div>
          </div>
          <span class="badge badge-fresh mono">Est 1RM: ${pr.est1rm} kg</span>
        </div>
      `
        )
        .join('')
    : `<p class="card-sub">Log weighted sets in a workout to unlock Personal Records!</p>`;

  el.innerHTML = `
    <div class="stack-md">
      <div class="grid-4">
        <div class="kpi-card">
          <div class="kpi-label">Workouts Logged</div>
          <div class="kpi-value">${summary.totalWorkouts ?? 0}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Lifetime Volume</div>
          <div class="kpi-value">${((summary.totalVolumeKg ?? 0) / 1000).toFixed(1)}t</div>
          <div class="kpi-foot">${summary.totalVolumeKg ?? 0} kg total lifted</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Tracked Exercise PRs</div>
          <div class="kpi-value" style="color:#6ee7b7;">${summary.totalPrs ?? 0}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Active Streak</div>
          <div class="kpi-value">${summary.activeStreakDays ?? 0} days</div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Weekly Training Volume</h3>
              <p class="card-sub">Total kg lifted across the last 6 weeks</p>
            </div>
          </div>
          ${renderWeeklyVolumeChart(weeklyBuckets)}
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Estimated 1RM Progression</h3>
              <p class="card-sub">Epley formula: weight × (1 + reps / 30)</p>
            </div>
            ${
              exerciseTimelines.length
                ? `<select id="timeline-exercise-select" style="width:auto;max-width:210px;">${timelineOptions}</select>`
                : ''
            }
          </div>
          ${renderLineChart(selectedTimeline?.points || [], { yKey: 'est1rm', unit: 'kg', color: '#10b981' })}
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">8-Week Consistency Heatmap</h3>
              <p class="card-sub">Combines workouts & daily habit completion</p>
            </div>
          </div>
          ${renderConsistencyHeatmap(calendar)}
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Personal Record Trophy Wall</h3>
              <p class="card-sub">Automatically updated whenever you beat an exercise 1RM</p>
            </div>
          </div>
          <div class="stack-md" style="gap:8px;max-height:280px;overflow-y:auto;">${prCards}</div>
        </div>
      </div>
    </div>
  `;

  const sel = el.querySelector('#timeline-exercise-select');
  if (sel) {
    sel.onchange = (e) => {
      state.selectedExerciseTimelineId = e.target.value;
      renderAnalytics();
    };
  }
}

// ---------------- VIEW 5: NUTRITION & HABITS ----------------
function renderNutrition() {
  const el = document.getElementById('view-nutrition');
  const { targets, totals, hydrationMl, meals } = state.nutrition;

  const macroRow = (label, cur, target, unit, cls = '') => {
    const pct = Math.min(100, Math.round(((cur || 0) / (target || 1)) * 100));
    return `
      <div>
        <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:5px;">
          <span>${label}</span>
          <span class="mono">${cur || 0} / ${target || 0} ${unit}</span>
        </div>
        <div class="progress-track"><div class="progress-fill ${cls}" style="width:${pct}%"></div></div>
      </div>
    `;
  };

  const mealsHtml = meals.length
    ? meals
        .map(
          (m) => `
        <div class="list-row">
          <div>
            <div style="font-weight:700;">${escapeHtml(m.meal_name)}</div>
            <div class="card-sub">${m.meal_type.toUpperCase()} • ${m.calories} kcal • P ${m.protein_g}g / C ${m.carbs_g}g / F ${m.fat_g}g</div>
          </div>
          <button type="button" class="btn btn-danger btn-sm" data-del-meal="${m.id}">Remove</button>
        </div>
      `
        )
        .join('')
    : `<p class="card-sub">No meals logged for ${state.selectedDate} yet.</p>`;

  const habitsHtml = state.habits
    .map(
      (h) => `
      <div class="habit-row ${h.completedToday ? 'done' : ''}" data-habit-toggle="${h.id}">
        <div style="display:flex;align-items:center;gap:10px;">
          <div class="check-box">${h.completedToday ? '✓' : ''}</div>
          <div>
            <div style="font-weight:600;">${escapeHtml(h.title)}</div>
            <div class="card-sub">${escapeHtml(h.target_label)} • ${h.streak} day streak</div>
          </div>
        </div>
        <button type="button" class="btn btn-danger btn-sm" data-del-habit="${h.id}">Delete</button>
      </div>
    `
    )
    .join('');

  el.innerHTML = `
    <div class="stack-md">
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Goal-Linked Daily Targets</h3>
              <p class="card-sub">BMR ${targets.bmr || 0} kcal • TDEE ${targets.tdee || 0} kcal ${targets.trainingBonus > 0 ? '• +220 kcal Training Bonus' : ''}</p>
            </div>
            <span class="badge badge-cyan">${escapeHtml(state.user.goal.replace('_', ' '))}</span>
          </div>
          <div class="stack-md" style="gap:11px;">
            ${macroRow('Calories', totals.calories, targets.calorieTarget, 'kcal')}
            ${macroRow('Protein', totals.protein_g, targets.proteinTarget, 'g', 'amber')}
            ${macroRow('Carbs', totals.carbs_g, targets.carbsTarget, 'g')}
            ${macroRow('Healthy Fats', totals.fat_g, targets.fatTarget, 'g')}
            ${macroRow('Hydration', hydrationMl, targets.hydrationTargetMl, 'ml')}
          </div>
          <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" data-water="250">+250ml Water</button>
            <button type="button" class="btn btn-secondary btn-sm" data-water="500">+500ml Water</button>
            <button type="button" class="btn btn-ghost btn-sm" data-water="-250">-250ml</button>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Log Meal or Quick Preset</h3>
              <p class="card-sub">1-click presets or custom macros saved to SQLite</p>
            </div>
          </div>
          <div class="chip-group" style="margin-bottom:14px;">
            ${MEAL_PRESETS.map(
              (p, i) => `<button type="button" class="chip" data-preset-meal="${i}">+ ${escapeHtml(p.name)} (${p.calories})</button>`
            ).join('')}
          </div>
          <form id="custom-meal-form" class="stack-md" style="gap:10px;">
            <div class="grid-2">
              <div class="field">
                <label for="meal-name">Meal Name</label>
                <input id="meal-name" placeholder="e.g. Grilled Salmon & Quinoa" required />
              </div>
              <div class="field">
                <label for="meal-type">Type</label>
                <select id="meal-type">
                  <option value="breakfast">Breakfast</option>
                  <option value="lunch">Lunch</option>
                  <option value="dinner">Dinner</option>
                  <option value="snack">Snack</option>
                </select>
              </div>
            </div>
            <div class="grid-4">
              <div class="field"><label for="meal-cal">Kcal</label><input id="meal-cal" type="number" min="0" value="450" required /></div>
              <div class="field"><label for="meal-pro">Protein (g)</label><input id="meal-pro" type="number" min="0" value="35" required /></div>
              <div class="field"><label for="meal-carb">Carbs (g)</label><input id="meal-carb" type="number" min="0" value="45" required /></div>
              <div class="field"><label for="meal-fat">Fat (g)</label><input id="meal-fat" type="number" min="0" value="12" required /></div>
            </div>
            <button type="submit" class="btn btn-primary">Add Meal</button>
          </form>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><h3 class="card-title">Today's Meals (${state.selectedDate})</h3></div>
          <div class="stack-md" style="gap:8px;">${mealsHtml}</div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Daily Habits & Streaks</h3>
              <p class="card-sub">Build non-negotiable daily consistency</p>
            </div>
          </div>
          <div class="stack-md" style="gap:8px;margin-bottom:14px;">${habitsHtml}</div>
          <form id="add-habit-form" style="display:flex;gap:8px;">
            <input id="new-habit-title" placeholder="New habit (e.g. Creatine 5g)" required />
            <input id="new-habit-target" placeholder="Target" style="max-width:110px;" value="Daily" />
            <button type="submit" class="btn btn-secondary">Add</button>
          </form>
        </div>
      </div>
    </div>
  `;

  el.querySelectorAll('[data-water]').forEach((btn) => {
    btn.onclick = async () => {
      const amt = Number(btn.dataset.water);
      const res = await api.addHydration({ log_date: state.selectedDate, amount_ml: amt });
      state.nutrition.hydrationMl = res.hydrationMl;
      renderNutrition();
    };
  });

  el.querySelectorAll('[data-preset-meal]').forEach((btn) => {
    btn.onclick = async () => {
      const p = MEAL_PRESETS[Number(btn.dataset.presetMeal)];
      await api.addMeal({
        log_date: state.selectedDate,
        meal_name: p.name,
        meal_type: p.type,
        calories: p.calories,
        protein_g: p.protein_g,
        carbs_g: p.carbs_g,
        fat_g: p.fat_g,
      });
      state.nutrition = await api.getNutrition(state.selectedDate);
      showToast(`Logged ${p.name}`);
      renderNutrition();
    };
  });

  el.querySelector('#custom-meal-form').onsubmit = async (e) => {
    e.preventDefault();
    await api.addMeal({
      log_date: state.selectedDate,
      meal_name: el.querySelector('#meal-name').value,
      meal_type: el.querySelector('#meal-type').value,
      calories: el.querySelector('#meal-cal').value,
      protein_g: el.querySelector('#meal-pro').value,
      carbs_g: el.querySelector('#meal-carb').value,
      fat_g: el.querySelector('#meal-fat').value,
    });
    state.nutrition = await api.getNutrition(state.selectedDate);
    showToast('Meal logged!');
    renderNutrition();
  };

  el.querySelectorAll('[data-del-meal]').forEach((btn) => {
    btn.onclick = async () => {
      await api.deleteMeal(Number(btn.dataset.delMeal));
      state.nutrition = await api.getNutrition(state.selectedDate);
      renderNutrition();
    };
  });

  el.querySelectorAll('[data-habit-toggle]').forEach((row) => {
    row.onclick = async (e) => {
      if (e.target.closest('[data-del-habit]')) return;
      await api.toggleHabit(Number(row.dataset.habitToggle), state.selectedDate);
      const [hRes, aRes] = await Promise.all([api.getHabits(state.selectedDate), api.getAnalytics()]);
      state.habits = hRes.habits;
      state.analytics = aRes;
      renderNutrition();
    };
  });

  el.querySelectorAll('[data-del-habit]').forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      await api.deleteHabit(Number(btn.dataset.delHabit));
      const hRes = await api.getHabits(state.selectedDate);
      state.habits = hRes.habits;
      renderNutrition();
    };
  });

  el.querySelector('#add-habit-form').onsubmit = async (e) => {
    e.preventDefault();
    await api.addHabit({
      title: el.querySelector('#new-habit-title').value,
      target_label: el.querySelector('#new-habit-target').value,
    });
    const hRes = await api.getHabits(state.selectedDate);
    state.habits = hRes.habits;
    showToast('Habit added!');
    renderNutrition();
  };
}

// ---------------- VIEW 6: BODY METRICS & BMI HUB ----------------
function renderBmiHub() {
  const el = document.getElementById('view-bmi');
  const bp = state.bmiPreview;
  const info = calcBmiClient(bp.weightKg, bp.heightCm);
  const markerLeft = bmiMarkerPct(info.bmi);
  const badgeCls =
    info.category === 'Healthy Weight'
      ? 'badge-fresh'
      : info.category === 'Overweight' || info.category === 'Underweight'
      ? 'badge-recovering'
      : 'badge-fatigued';

  const imperialLbs = (Number(bp.weightKg) * 2.20462).toFixed(1);
  const totalInches = Number(bp.heightCm) / 2.54;
  const feet = Math.floor(totalInches / 12);
  const inches = Math.round(totalInches % 12);

  const gp = state.bodyMetrics.goalProgress;
  const navyPreview = calcNavyBfClient({
    sex: state.user.sex,
    heightCm: bp.heightCm,
    neckCm: bp.neck,
    waistCm: bp.waist,
    hipCm: bp.hip,
    weightKg: bp.weightKg,
  });

  const goalHtml = gp
    ? `
      <div class="stack-md" style="gap:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div>
            <div style="font-weight:700;font-size:1.05rem;">
              ${gp.currentWeightKg} kg → ${gp.targetWeightKg} kg
            </div>
            <div class="card-sub">
              ${
                gp.direction === 'achieved'
                  ? 'Goal achieved!'
                  : `${gp.absRemainingKg} kg to ${gp.direction}${gp.estimatedWeeks ? ` • Est. ~${gp.estimatedWeeks} weeks at current pace` : ''}`
              }
            </div>
          </div>
          <span class="badge badge-fresh">${gp.progressPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${gp.progressPct}%"></div></div>
      </div>
    `
    : `<p class="card-sub">Set a target weight below to track your progress bar and weekly ETA.</p>`;

  const chartPoints = [...(state.bodyMetrics.entries || [])].reverse();
  const entriesHtml = (state.bodyMetrics.entries || []).length
    ? state.bodyMetrics.entries
        .slice(0, 10)
        .map(
          (m) => `
        <div class="list-row">
          <div>
            <div style="font-weight:700;">${m.weight_kg} kg • BMI ${m.bmi} (${escapeHtml(m.bmi_category)})</div>
            <div class="card-sub">${m.recorded_at.slice(0, 10)} ${m.body_fat_pct ? `• ${m.body_fat_pct}% BF` : ''} ${m.waist_cm ? `• ${m.waist_cm}cm waist` : ''}</div>
          </div>
          <button type="button" class="btn btn-danger btn-sm" data-del-metric="${m.id}">Delete</button>
        </div>
      `
        )
        .join('')
    : `<p class="card-sub">No body metric checkpoints logged yet.</p>`;

  el.innerHTML = `
    <div class="stack-md">
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Interactive BMI Calculator</h3>
              <p class="card-sub">Formula: BMI = weight (kg) / height (m)² • Syncs with Nutrition targets</p>
            </div>
            <div style="display:flex;gap:6px;">
              <button type="button" class="chip ${state.bmiUnit === 'metric' ? 'selected' : ''}" id="unit-metric">Metric</button>
              <button type="button" class="chip ${state.bmiUnit === 'imperial' ? 'selected' : ''}" id="unit-imperial">Imperial</button>
            </div>
          </div>

          <div class="stack-md">
            ${
              state.bmiUnit === 'metric'
                ? `
              <div class="grid-2">
                <div class="field">
                  <label for="bmi-weight-kg">Weight (kg)</label>
                  <input id="bmi-weight-kg" type="number" step="0.1" min="25" max="300" value="${bp.weightKg}" />
                </div>
                <div class="field">
                  <label for="bmi-height-cm">Height (cm)</label>
                  <input id="bmi-height-cm" type="number" step="0.5" min="90" max="240" value="${bp.heightCm}" />
                </div>
              </div>
            `
                : `
              <div class="grid-3">
                <div class="field">
                  <label for="bmi-weight-lbs">Weight (lbs)</label>
                  <input id="bmi-weight-lbs" type="number" step="0.5" min="60" max="650" value="${imperialLbs}" />
                </div>
                <div class="field">
                  <label for="bmi-height-ft">Feet</label>
                  <input id="bmi-height-ft" type="number" min="3" max="8" value="${feet}" />
                </div>
                <div class="field">
                  <label for="bmi-height-in">Inches</label>
                  <input id="bmi-height-in" type="number" min="0" max="11" value="${inches}" />
                </div>
              </div>
            `
            }

            <div class="grid-2">
              <div class="field">
                <label for="bmi-bf">Body Fat % (Optional)</label>
                <input id="bmi-bf" type="number" step="0.1" placeholder="e.g. 16.5" value="${bp.bodyFat}" />
              </div>
              <div class="field">
                <label for="bmi-waist">Waist cm (Optional)</label>
                <input id="bmi-waist" type="number" step="0.5" placeholder="e.g. 81" value="${bp.waist}" />
              </div>
            </div>

            <div class="card" style="background:rgba(255,255,255,0.02);">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <div>
                  <div class="kpi-label">Calculated BMI</div>
                  <div class="kpi-value" id="bmi-score-display">${info.bmi}</div>
                </div>
                <span id="bmi-cat-badge" class="badge ${badgeCls}" style="font-size:0.86rem;padding:6px 12px;">${info.category}</span>
              </div>

              <div class="bmi-spectrum">
                <div class="bmi-seg" style="width:18.75%;background:#38bdf8;" title="Underweight < 18.5"></div>
                <div class="bmi-seg" style="width:27.08%;background:#10b981;" title="Healthy 18.5 - 24.9"></div>
                <div class="bmi-seg" style="width:20.83%;background:#f59e0b;" title="Overweight 25 - 29.9"></div>
                <div class="bmi-seg" style="width:33.34%;background:#f43f5e;" title="Obesity 30+"></div>
                <div id="bmi-marker" class="bmi-marker" style="left:${markerLeft}%;"></div>
              </div>
              <div style="display:flex;justify-content:space-between;font-size:0.72rem;color:var(--text-dim);">
                <span>14</span><span>18.5</span><span>25</span><span>30</span><span>38</span>
              </div>
              <p class="card-sub" id="bmi-range-note" style="margin-top:10px;">
                Healthy weight range for your height: <strong>${info.healthyMinKg} kg – ${info.healthyMaxKg} kg</strong>.
                (Note: Strength athletes with higher muscle mass may read slightly higher on BMI.)
              </p>
            </div>

            <button type="button" id="save-bmi-btn" class="btn btn-primary btn-full">Save Checkpoint to Body Log & Sync Profile</button>
          </div>
        </div>

        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Target Weight Goal</h3>
                <p class="card-sub">Tracks progress from your starting weight checkpoint</p>
              </div>
            </div>
            ${goalHtml}
            <form id="target-weight-form" style="display:flex;gap:8px;margin-top:12px;">
              <input id="target-weight-input" type="number" step="0.1" min="30" max="250"
                placeholder="Target weight (kg)" value="${state.user.target_weight_kg || ''}" required />
              <button type="submit" class="btn btn-secondary" style="white-space:nowrap;">Save Goal</button>
            </form>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">US Navy Body Fat % Estimator</h3>
                <p class="card-sub">Uses tape measurements + height (${escapeHtml(state.user.sex)} formula)</p>
              </div>
              <span id="navy-cat-badge" class="badge badge-cyan">${navyPreview ? navyPreview.category : 'Enter cm'}</span>
            </div>
            <div class="grid-3">
              <div class="field">
                <label for="navy-neck">Neck (cm)</label>
                <input id="navy-neck" type="number" step="0.5" min="20" max="70" value="${bp.neck}" />
              </div>
              <div class="field">
                <label for="navy-waist">Waist (cm)</label>
                <input id="navy-waist" type="number" step="0.5" min="40" max="180" value="${bp.waist}" placeholder="e.g. 82" />
              </div>
              <div class="field ${state.user.sex === 'female' ? '' : 'hidden'}">
                <label for="navy-hip">Hip (cm)</label>
                <input id="navy-hip" type="number" step="0.5" min="50" max="180" value="${bp.hip}" />
              </div>
            </div>
            <div id="navy-result-box" class="list-row" style="margin-top:12px;">
              ${
                navyPreview
                  ? `
                <div>
                  <div style="font-weight:700;">Est. Body Fat: <span class="mono" style="color:#6ee7b7;">${navyPreview.bodyFatPct}%</span></div>
                  <div class="card-sub">Lean Mass: ${navyPreview.leanMassKg} kg • Fat Mass: ${navyPreview.fatMassKg} kg</div>
                </div>
                <button type="button" class="btn btn-primary btn-sm" id="apply-navy-bf-btn">Apply to Log</button>
              `
                  : `<span class="card-sub">Enter neck and waist (cm) to estimate body fat % and lean mass.</span>`
              }
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Weight Trend Over Time</h3>
                <p class="card-sub">Every saved BMI checkpoint updates your progress chart</p>
              </div>
            </div>
            ${renderLineChart(chartPoints, { yKey: 'weight_kg', unit: 'kg', color: '#06b6d4' })}
          </div>

          <div class="card">
            <div class="card-header"><h3 class="card-title">Profile & Goal Settings</h3></div>
            <form id="profile-settings-form" class="stack-md" style="gap:10px;">
              <div class="grid-2">
                <div class="field">
                  <label for="prof-name">Name</label>
                  <input id="prof-name" value="${escapeHtml(state.user.name)}" required />
                </div>
                <div class="field">
                  <label for="prof-age">Age</label>
                  <input id="prof-age" type="number" min="14" max="90" value="${state.user.age}" required />
                </div>
              </div>
              <div class="grid-3">
                <div class="field">
                  <label for="prof-goal">Goal</label>
                  <select id="prof-goal">
                    <option value="recomposition" ${state.user.goal === 'recomposition' ? 'selected' : ''}>Recomposition</option>
                    <option value="muscle_gain" ${state.user.goal === 'muscle_gain' ? 'selected' : ''}>Build Muscle</option>
                    <option value="fat_loss" ${state.user.goal === 'fat_loss' ? 'selected' : ''}>Fat Loss</option>
                    <option value="endurance" ${state.user.goal === 'endurance' ? 'selected' : ''}>Endurance</option>
                  </select>
                </div>
                <div class="field">
                  <label for="prof-activity">Activity</label>
                  <select id="prof-activity">
                    <option value="sedentary" ${state.user.activity_level === 'sedentary' ? 'selected' : ''}>Sedentary</option>
                    <option value="light" ${state.user.activity_level === 'light' ? 'selected' : ''}>Light</option>
                    <option value="moderate" ${state.user.activity_level === 'moderate' ? 'selected' : ''}>Moderate</option>
                    <option value="active" ${state.user.activity_level === 'active' ? 'selected' : ''}>Active</option>
                    <option value="athlete" ${state.user.activity_level === 'athlete' ? 'selected' : ''}>Athlete</option>
                  </select>
                </div>
                <div class="field">
                  <label for="prof-equip">Equipment</label>
                  <select id="prof-equip">
                    <option value="gym" ${state.user.preferred_equipment === 'gym' ? 'selected' : ''}>Full Gym</option>
                    <option value="dumbbells" ${state.user.preferred_equipment === 'dumbbells' ? 'selected' : ''}>Dumbbells</option>
                    <option value="kettlebell" ${state.user.preferred_equipment === 'kettlebell' ? 'selected' : ''}>Kettlebell</option>
                    <option value="bodyweight" ${state.user.preferred_equipment === 'bodyweight' ? 'selected' : ''}>Bodyweight</option>
                  </select>
                </div>
              </div>
              <button type="submit" class="btn btn-secondary">Update Profile & Recalculate Macros</button>
            </form>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Body & BMI Log History</h3></div>
        <div class="stack-md" style="gap:8px;">${entriesHtml}</div>
      </div>
    </div>
  `;

  el.querySelector('#unit-metric').onclick = () => {
    state.bmiUnit = 'metric';
    renderBmiHub();
  };
  el.querySelector('#unit-imperial').onclick = () => {
    state.bmiUnit = 'imperial';
    renderBmiHub();
  };

  const updateLiveBmiDisplay = () => {
    const updated = calcBmiClient(bp.weightKg, bp.heightCm);
    el.querySelector('#bmi-score-display').textContent = updated.bmi;
    const badge = el.querySelector('#bmi-cat-badge');
    badge.textContent = updated.category;
    badge.className = `badge ${
      updated.category === 'Healthy Weight'
        ? 'badge-fresh'
        : updated.category === 'Overweight' || updated.category === 'Underweight'
        ? 'badge-recovering'
        : 'badge-fatigued'
    }`;
    el.querySelector('#bmi-marker').style.left = `${bmiMarkerPct(updated.bmi)}%`;
    el.querySelector('#bmi-range-note').innerHTML = `Healthy weight range for your height: <strong>${updated.healthyMinKg} kg – ${updated.healthyMaxKg} kg</strong>. (Note: Strength athletes with higher muscle mass may read slightly higher on BMI.)`;
  };

  if (state.bmiUnit === 'metric') {
    el.querySelector('#bmi-weight-kg').oninput = (e) => {
      bp.weightKg = Number(e.target.value);
      updateLiveBmiDisplay();
    };
    el.querySelector('#bmi-height-cm').oninput = (e) => {
      bp.heightCm = Number(e.target.value);
      updateLiveBmiDisplay();
    };
  } else {
    const syncImp = () => {
      const lbs = Number(el.querySelector('#bmi-weight-lbs').value) || 0;
      const ft = Number(el.querySelector('#bmi-height-ft').value) || 0;
      const inc = Number(el.querySelector('#bmi-height-in').value) || 0;
      bp.weightKg = Number((lbs / 2.20462).toFixed(1));
      bp.heightCm = Number(((ft * 12 + inc) * 2.54).toFixed(1));
      updateLiveBmiDisplay();
    };
    el.querySelector('#bmi-weight-lbs').oninput = syncImp;
    el.querySelector('#bmi-height-ft').oninput = syncImp;
    el.querySelector('#bmi-height-in').oninput = syncImp;
  }

  el.querySelector('#bmi-bf').oninput = (e) => (bp.bodyFat = e.target.value);
  el.querySelector('#bmi-waist').oninput = (e) => {
    bp.waist = e.target.value;
    const nw = el.querySelector('#navy-waist');
    if (nw) nw.value = e.target.value;
  };

  const refreshNavyPreview = () => {
    const res = calcNavyBfClient({
      sex: state.user.sex,
      heightCm: bp.heightCm,
      neckCm: bp.neck,
      waistCm: bp.waist,
      hipCm: bp.hip,
      weightKg: bp.weightKg,
    });
    const badge = el.querySelector('#navy-cat-badge');
    const box = el.querySelector('#navy-result-box');
    if (res) {
      badge.textContent = res.category;
      box.innerHTML = `
        <div>
          <div style="font-weight:700;">Est. Body Fat: <span class="mono" style="color:#6ee7b7;">${res.bodyFatPct}%</span></div>
          <div class="card-sub">Lean Mass: ${res.leanMassKg} kg • Fat Mass: ${res.fatMassKg} kg</div>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="apply-navy-bf-btn">Apply to Log</button>
      `;
      el.querySelector('#apply-navy-bf-btn').onclick = () => {
        bp.bodyFat = String(res.bodyFatPct);
        el.querySelector('#bmi-bf').value = bp.bodyFat;
        el.querySelector('#bmi-waist').value = bp.waist;
        showToast(`Applied ${res.bodyFatPct}% Body Fat — click Save Checkpoint to store in SQLite`);
      };
    } else {
      badge.textContent = 'Enter cm';
      box.innerHTML = `<span class="card-sub">Enter neck and waist (cm) to estimate body fat % and lean mass.</span>`;
    }
  };

  el.querySelector('#navy-neck').oninput = (e) => {
    bp.neck = e.target.value;
    refreshNavyPreview();
  };
  el.querySelector('#navy-waist').oninput = (e) => {
    bp.waist = e.target.value;
    el.querySelector('#bmi-waist').value = e.target.value;
    refreshNavyPreview();
  };
  const hipInput = el.querySelector('#navy-hip');
  if (hipInput) {
    hipInput.oninput = (e) => {
      bp.hip = e.target.value;
      refreshNavyPreview();
    };
  }
  const applyNavyBtn = el.querySelector('#apply-navy-bf-btn');
  if (applyNavyBtn && navyPreview) {
    applyNavyBtn.onclick = () => {
      bp.bodyFat = String(navyPreview.bodyFatPct);
      el.querySelector('#bmi-bf').value = bp.bodyFat;
      el.querySelector('#bmi-waist').value = bp.waist;
      showToast(`Applied ${navyPreview.bodyFatPct}% Body Fat — click Save Checkpoint to store in SQLite`);
    };
  }

  el.querySelector('#target-weight-form').onsubmit = async (e) => {
    e.preventDefault();
    const targetKg = Number(el.querySelector('#target-weight-input').value);
    const res = await api.updateProfile({ target_weight_kg: targetKg });
    state.user = res.user;
    state.bodyMetrics = await api.getBodyMetrics();
    showToast(`Target weight set to ${targetKg} kg!`);
    renderBmiHub();
  };

  el.querySelector('#save-bmi-btn').onclick = async () => {
    try {
      const res = await api.addBodyMetric({
        weight_kg: bp.weightKg,
        height_cm: bp.heightCm,
        body_fat_pct: bp.bodyFat || null,
        waist_cm: bp.waist || null,
        neck_cm: bp.neck || null,
        hip_cm: state.user.sex === 'female' ? bp.hip || null : null,
        syncProfile: true,
      });
      state.user = res.user;
      await loadAllAppData();
      syncSidebarUser();
      showToast(`Saved BMI ${res.bmiInfo.bmi} (${res.bmiInfo.category}) to SQLite!`);
      renderBmiHub();
    } catch (err) {
      showToast(err.message, true);
    }
  };

  el.querySelectorAll('[data-del-metric]').forEach((btn) => {
    btn.onclick = async () => {
      await api.deleteBodyMetric(Number(btn.dataset.delMetric));
      state.bodyMetrics = await api.getBodyMetrics();
      renderBmiHub();
    };
  });

  el.querySelector('#profile-settings-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api.updateProfile({
        name: el.querySelector('#prof-name').value,
        age: Number(el.querySelector('#prof-age').value),
        goal: el.querySelector('#prof-goal').value,
        activity_level: el.querySelector('#prof-activity').value,
        preferred_equipment: el.querySelector('#prof-equip').value,
      });
      state.user = res.user;
      await loadAllAppData();
      syncSidebarUser();
      showToast('Profile & nutrition targets updated!');
      renderBmiHub();
    } catch (err) {
      showToast(err.message, true);
    }
  };
}

// ---------------- AUTH & BOOTSTRAP ----------------
function showAuthScreen() {
  document.getElementById('auth-view').classList.remove('hidden');
  document.getElementById('app-shell').classList.add('hidden');
}

async function enterApp(user) {
  state.user = user;
  document.getElementById('auth-view').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  syncSidebarUser();
  await loadAllAppData();
  switchView('dashboard');
}

function bindAuthEvents() {
  document.querySelectorAll('.auth-tab').forEach((tab) => {
    tab.onclick = () => {
      const mode = tab.dataset.authTab;
      document.querySelectorAll('.auth-tab').forEach((t) => t.classList.toggle('active', t === tab));
      document.getElementById('login-form').classList.toggle('hidden', mode !== 'login');
      document.getElementById('register-form').classList.toggle('hidden', mode !== 'register');
    };
  });

  document.getElementById('login-form').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('login-error');
    errEl.classList.add('hidden');
    try {
      const res = await api.login({
        email: document.getElementById('login-email').value,
        password: document.getElementById('login-password').value,
      });
      await enterApp(res.user);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  };

  document.getElementById('register-form').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('register-error');
    errEl.classList.add('hidden');
    try {
      const res = await api.register({
        name: document.getElementById('reg-name').value,
        age: Number(document.getElementById('reg-age').value),
        email: document.getElementById('reg-email').value,
        password: document.getElementById('reg-password').value,
        sex: document.getElementById('reg-sex').value,
        height_cm: Number(document.getElementById('reg-height').value),
        weight_kg: Number(document.getElementById('reg-weight').value),
        goal: document.getElementById('reg-goal').value,
        preferred_equipment: document.getElementById('reg-equipment').value,
      });
      showToast('Welcome to FitBuddy!');
      await enterApp(res.user);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  };

  document.getElementById('demo-login-btn').onclick = async () => {
    try {
      const res = await api.demoLogin();
      showToast('Signed in as Demo Athlete (Aarav Mehta)');
      await enterApp(res.user);
    } catch (err) {
      showToast(err.message, true);
    }
  };

  document.getElementById('logout-btn').onclick = async () => {
    await api.logout();
    state.user = null;
    player.discard();
    showAuthScreen();
  };

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => switchView(btn.dataset.view);
  });

  document.getElementById('quick-generate-btn').onclick = () => {
    switchView('workouts');
    triggerSmartWorkout(state.generatorForm);
  };

  document.getElementById('resume-live-btn').onclick = () => player.open();
}

async function init() {
  bindAuthEvents();
  try {
    const res = await api.me();
    await enterApp(res.user);
  } catch {
    showAuthScreen();
  }
}

init();
