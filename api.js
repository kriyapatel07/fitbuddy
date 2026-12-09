/**
 * public/js/api.js
 * Lightweight REST API client using browser `fetch()` with session cookies.
 */

async function request(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  // Auth
  me: () => request('/api/auth/me'),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  register: (payload) =>
    request('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  demoLogin: () => request('/api/auth/demo', { method: 'POST' }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),

  // Profile
  updateProfile: (payload) =>
    request('/api/profile', { method: 'PUT', body: JSON.stringify(payload) }),

  // Workouts & Generator
  getExercises: () => request('/api/exercises'),
  addExercise: (payload) =>
    request('/api/exercises', { method: 'POST', body: JSON.stringify(payload) }),
  deleteExercise: (id) => request(`/api/exercises/${id}`, { method: 'DELETE' }),
  generateWorkout: (payload) =>
    request('/api/workouts/generate', { method: 'POST', body: JSON.stringify(payload) }),
  getWorkouts: () => request('/api/workouts'),
  saveWorkout: (payload) =>
    request('/api/workouts', { method: 'POST', body: JSON.stringify(payload) }),
  deleteWorkout: (id) => request(`/api/workouts/${id}`, { method: 'DELETE' }),

  // Routines
  getRoutines: () => request('/api/routines'),
  saveRoutine: (payload) =>
    request('/api/routines', { method: 'POST', body: JSON.stringify(payload) }),
  deleteRoutine: (id) => request(`/api/routines/${id}`, { method: 'DELETE' }),

  // Recovery & Analytics
  getRecovery: () => request('/api/recovery'),
  getAnalytics: () => request('/api/analytics'),

  // Nutrition & Hydration
  getNutrition: (date) => request(`/api/nutrition?date=${encodeURIComponent(date)}`),
  addMeal: (payload) =>
    request('/api/nutrition/meals', { method: 'POST', body: JSON.stringify(payload) }),
  deleteMeal: (id) => request(`/api/nutrition/meals/${id}`, { method: 'DELETE' }),
  addHydration: (payload) =>
    request('/api/nutrition/hydration', { method: 'POST', body: JSON.stringify(payload) }),

  // Habits
  getHabits: (date) => request(`/api/habits?date=${encodeURIComponent(date)}`),
  addHabit: (payload) =>
    request('/api/habits', { method: 'POST', body: JSON.stringify(payload) }),
  toggleHabit: (id, logDate) =>
    request(`/api/habits/${id}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ log_date: logDate }),
    }),
  deleteHabit: (id) => request(`/api/habits/${id}`, { method: 'DELETE' }),

  // Body Metrics & BMI
  getBodyMetrics: () => request('/api/body-metrics'),
  addBodyMetric: (payload) =>
    request('/api/body-metrics', { method: 'POST', body: JSON.stringify(payload) }),
  deleteBodyMetric: (id) => request(`/api/body-metrics/${id}`, { method: 'DELETE' }),

  // Weekly Schedule & Daily Check-ins
  getSchedule: () => request('/api/schedule'),
  updateScheduleDay: (dayOfWeek, payload) =>
    request(`/api/schedule/${dayOfWeek}`, { method: 'PUT', body: JSON.stringify(payload) }),
  getCheckins: (date) => request(`/api/checkins?date=${encodeURIComponent(date)}`),
  saveCheckin: (payload) =>
    request('/api/checkins', { method: 'POST', body: JSON.stringify(payload) }),
};
