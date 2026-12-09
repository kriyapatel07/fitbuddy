# FitBuddy — Full-Stack Adaptive Fitness, Nutrition, Recovery & BMI Web App

FitBuddy is a **zero-dependency**, full-stack fitness web application built with **Node.js (`node:http`, `node:sqlite`, `node:crypto`)** and a **modular ES6 HTML/CSS/JavaScript frontend**. It requires **no `npm install`**, no build step, and no external database setup.

---

## How to Run

1. Open a terminal inside the `fitbuddy` folder:
   ```bash
   node server/index.js
   ```
2. Open your browser to:
   ```
   http://localhost:3001
   ```
3. You can **Create a New Account** or click **"Launch Demo Athlete"** (`demo@fitbuddy.app` / `demo1234`) to inspect 3 weeks of pre-seeded training, PRs, recovery heatmaps, nutrition, and BMI trends.

---

## Project Structure

```text
fitbuddy/
├── package.json
├── README.md
├── data/
│   └── fitbuddy.db             # Auto-created SQLite database file
├── server/
│   ├── index.js                # HTTP REST API & static file server
│   ├── db.js                   # SQLite schema & WAL initialization (node:sqlite)
│   ├── auth.js                 # scrypt password hashing & HTTP-only cookie sessions
│   ├── fitnessEngine.js        # Domain algorithms (1RM, Recovery, Workout Gen, BMR/TDEE, BMI)
│   └── seedDemo.js             # Starter habits & Demo Athlete history seeder
└── public/
    ├── index.html              # Single-page app shell & auth screens
    ├── css/styles.css          # Dark Performance UI theme & responsive layout
    └── js/
        ├── api.js              # Fetch API wrapper with session cookies
        ├── bodymap.js          # Interactive Front & Back SVG Muscle Recovery Map
        ├── charts.js           # Custom SVG Volume, 1RM, Weight & Consistency charts
        ├── player.js           # Live Workout Player (Rest timer, HIIT 30/30, PR alerts)
        └── app.js              # View state management & UI controllers
```

---

## Key Algorithms (For College Presentation / Viva)

1. **Authentication & Security (`server/auth.js`)**
   - Passwords are salted with 16 random bytes and hashed with `crypto.scryptSync`.
   - Password verification uses `crypto.timingSafeEqual` to prevent timing attacks.
   - Sessions use 256-bit random tokens stored in SQLite (`sessions` table) and delivered via `HttpOnly; SameSite=Lax` cookies.

2. **Adaptive Workout Generator (`server/fitnessEngine.js`)**
   - Filters the 33-exercise library by equipment tier (`gym`, `dumbbells`, `kettlebell`, `bodyweight`).
   - Scores exercises using muscle recovery readiness, weekly set volume deficit, and user-flagged sore muscles (penalizing sore primary/secondary muscles).
   - Scales exercise count by duration (`20–60 min`) and sets/RPE/rest by energy level (`low`, `moderate`, `high`).

3. **Muscle Recovery & Readiness (`computeMuscleRecovery`)**
   - Reads the user's logged `workout_sets` from SQLite and tracks hours elapsed since each muscle group was last trained against its recovery window (e.g., 24h for Core, 48h for Chest/Back, 60h for Quads/Hamstrings).
   - Computes a `25%–100%` readiness percentage and classifies each zone as `Fresh`, `Recovering`, or `Fatigued` on the Front & Back SVG Body Map.

4. **Strength PR Detection (`estimate1RM`)**
   - Uses the **Epley Formula**: $\text{1RM} = \text{weight} \times (1 + \frac{\text{reps}}{30})$.
   - Automatically checks each completed set against the user's historical maximum in SQLite and flags new Personal Records (`is_pr = 1`).

5. **Goal-Linked Nutrition (`calculateNutritionTargets`)**
   - Computes **BMR** via the **Mifflin-St Jeor Equation**, scales by activity multiplier (**TDEE**), adjusts for goal (`fat_loss`, `muscle_gain`, `recomposition`, `endurance`), and adds a **+220 kcal / +500 ml hydration training bonus** on days a workout is logged.

6. **BMI & Healthy Weight Range (`calculateBmi`)**
   - Computes $\text{BMI} = \frac{\text{weight (kg)}}{\text{height (m)}^2}$ across both Metric and Imperial inputs, maps it onto WHO categories (`<18.5`, `18.5–24.9`, `25–29.9`, `30+`), calculates healthy weight bounds for the user's height, and persists checkpoints to `body_metrics`.
