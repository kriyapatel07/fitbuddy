/**
 * public/js/player.js
 * Live Workout Player Controller:
 *  - Elapsed session timer
 *  - Auto Rest Countdown Timer (+15s / -15s / Skip) with gentle Web Audio chime
 *  - Built-in HIIT / EMOM Interval Timer (Work 30s / Rest 30s)
 *  - Per-set weight, reps, RPE logging + live estimated 1RM preview & PR detection
 */

import { api } from './api.js';

function playBeep(freq = 760, durationMs = 160) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
  } catch {
    // Ignore audio context restrictions if muted
  }
}

function formatSeconds(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(s / 60)).padStart(2, '0');
  const rem = String(s % 60).padStart(2, '0');
  return `${m}:${rem}`;
}

function calcEst1Rm(weight, reps) {
  const w = Number(weight) || 0;
  const r = Number(reps) || 0;
  if (w <= 0 || r <= 0) return 0;
  return r === 1 ? w : Number((w * (1 + r / 30)).toFixed(1));
}

export class LiveWorkoutPlayer {
  constructor({ overlayEl, contentEl, onFinish, onClose, showToast }) {
    this.overlayEl = overlayEl;
    this.contentEl = contentEl;
    this.onFinish = onFinish;
    this.onClose = onClose;
    this.showToast = showToast;

    this.session = null;
    this.best1RmMap = {};
    this.elapsedSec = 0;
    this.restRemaining = 0;
    this.hiitMode = false;
    this.hiitPhase = 'WORK'; // WORK | REST
    this.hiitRemaining = 30;
    this.hiitRound = 1;
    this.ticker = null;
    this.saving = false;
  }

  hasActiveSession() {
    return Boolean(this.session);
  }

  start(workout, bestPrList = []) {
    this.session = JSON.parse(JSON.stringify(workout));
    this.best1RmMap = {};
    for (const pr of bestPrList) {
      this.best1RmMap[pr.exerciseId] = pr.est1rm || 0;
    }
    this.elapsedSec = 0;
    this.restRemaining = 0;
    this.hiitMode = false;
    this.saving = false;

    if (this.ticker) clearInterval(this.ticker);
    this.ticker = setInterval(() => this.tick(), 1000);

    this.open();
  }

  open() {
    if (!this.session) return;
    this.overlayEl.classList.remove('hidden');
    this.render();
  }

  minimize() {
    this.overlayEl.classList.add('hidden');
    this.onClose?.();
  }

  discard() {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    this.session = null;
    this.overlayEl.classList.add('hidden');
    this.onClose?.();
  }

  tick() {
    this.elapsedSec += 1;

    if (this.restRemaining > 0) {
      this.restRemaining -= 1;
      if (this.restRemaining === 0) {
        playBeep(880, 220);
        this.showToast('Rest timer complete — ready for your next set!');
      }
    }

    if (this.hiitMode) {
      this.hiitRemaining -= 1;
      if (this.hiitRemaining <= 0) {
        if (this.hiitPhase === 'WORK') {
          this.hiitPhase = 'REST';
          this.hiitRemaining = 30;
          playBeep(520, 200);
        } else {
          this.hiitPhase = 'WORK';
          this.hiitRemaining = 30;
          this.hiitRound += 1;
          playBeep(920, 240);
        }
      }
    }

    if (!this.overlayEl.classList.contains('hidden')) {
      const elapsedEl = this.contentEl.querySelector('#live-elapsed');
      if (elapsedEl) elapsedEl.textContent = formatSeconds(this.elapsedSec);
      const restEl = this.contentEl.querySelector('#live-rest-clock');
      if (restEl) restEl.textContent = this.restRemaining > 0 ? formatSeconds(this.restRemaining) : 'Ready';
      const hiitEl = this.contentEl.querySelector('#live-hiit-clock');
      if (hiitEl) {
        hiitEl.textContent = `R${this.hiitRound} • ${this.hiitPhase} ${formatSeconds(this.hiitRemaining)}`;
      }
    }
  }

  async finishWorkout() {
    if (!this.session || this.saving) return;
    this.saving = true;
    this.render();

    try {
      const payload = {
        title: this.session.title,
        equipment: this.session.equipment || 'gym',
        durationMin: Math.max(5, Math.round(this.elapsedSec / 60) || this.session.durationMin || 30),
        energyLevel: this.session.energyLevel || 'moderate',
        soreMuscles: this.session.soreMuscles || [],
        exercises: this.session.exercises,
      };
      const result = await api.saveWorkout(payload);
      if (this.ticker) clearInterval(this.ticker);
      this.ticker = null;
      this.session = null;
      this.overlayEl.classList.add('hidden');

      if (result.prCount > 0) {
        this.showToast(`Workout saved! New Personal Record on ${result.prCount} set(s)!`);
      } else {
        this.showToast('Workout logged to SQLite! Recovery & analytics updated.');
      }
      this.onFinish?.(result);
    } catch (err) {
      this.saving = false;
      this.showToast(err.message, true);
      this.render();
    }
  }

  render() {
    if (!this.session) return;
    const completedCount = this.session.exercises.reduce(
      (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
      0
    );
    const totalCount = this.session.exercises.reduce((sum, ex) => sum + ex.sets.length, 0);

    const exercisesHtml = this.session.exercises
      .map((ex, exIdx) => {
        const setsHtml = ex.sets
          .map((s, sIdx) => {
            const e1rm = calcEst1Rm(s.weightKg, s.reps);
            const prevBest = this.best1RmMap[ex.exerciseId] || 0;
            const isLivePr = s.completed && s.weightKg > 0 && e1rm > prevBest;
            return `
              <div class="set-grid" style="padding:8px 0;border-top:1px solid rgba(255,255,255,0.06);">
                <div class="mono" style="font-weight:700;color:var(--text-muted);">#${s.setNumber}</div>
                <div>
                  <input type="number" step="0.5" min="0" value="${s.weightKg}"
                    data-ex="${exIdx}" data-set="${sIdx}" data-field="weightKg"
                    aria-label="Weight kg" />
                </div>
                <div>
                  <input type="number" min="1" max="100" value="${s.reps}"
                    data-ex="${exIdx}" data-set="${sIdx}" data-field="reps"
                    aria-label="Reps" />
                </div>
                <div>
                  <select data-ex="${exIdx}" data-set="${sIdx}" data-field="rpe" aria-label="RPE">
                    ${[6, 7, 7.5, 8, 8.5, 9, 9.5, 10]
                      .map((v) => `<option value="${v}" ${Number(s.rpe) === v ? 'selected' : ''}>RPE ${v}</option>`)
                      .join('')}
                  </select>
                </div>
                <div style="display:flex;justify-content:flex-end;align-items:center;gap:6px;">
                  ${isLivePr ? `<span class="badge badge-fresh">PR!</span>` : ''}
                  <button type="button" class="btn btn-sm ${s.completed ? 'btn-primary' : 'btn-secondary'}"
                    data-toggle-set="${exIdx}:${sIdx}">
                    ${s.completed ? 'Done ✓' : 'Log'}
                  </button>
                </div>
              </div>
            `;
          })
          .join('');

        return `
          <div class="card" style="margin-bottom:14px;">
            <div class="card-header" style="margin-bottom:8px;">
              <div>
                <h4 class="card-title">${ex.name}</h4>
                <p class="card-sub">${ex.primaryMuscle.toUpperCase()} • Tempo ${ex.tempo || '2-1-1'} • Rest ${ex.restSec}s</p>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" data-add-set="${exIdx}">+ Set</button>
            </div>
            <p class="card-sub" style="margin-bottom:10px;color:#cbd5e1;">Form cue: ${ex.cues}</p>
            <div class="set-grid" style="font-size:0.72rem;color:var(--text-dim);font-weight:700;padding-bottom:6px;">
              <div>SET</div><div>WEIGHT (KG)</div><div>REPS</div><div>EFFORT</div><div style="text-align:right;">STATUS</div>
            </div>
            ${setsHtml}
          </div>
        `;
      })
      .join('');

    this.contentEl.innerHTML = `
      <div class="card-header" style="margin-bottom:6px;">
        <div>
          <span class="badge badge-cyan">LIVE WORKOUT MODE</span>
          <h2 class="page-title" style="margin-top:6px;">${this.session.title}</h2>
          <p class="card-sub">${completedCount} of ${totalCount} sets completed • Elapsed <span id="live-elapsed" class="mono">${formatSeconds(this.elapsedSec)}</span></p>
        </div>
        <div style="display:flex;gap:8px;">
          <button type="button" id="player-minimize-btn" class="btn btn-ghost btn-sm">Minimize</button>
          <button type="button" id="player-discard-btn" class="btn btn-danger btn-sm">Discard</button>
        </div>
      </div>

      <div class="timer-banner">
        <div>
          <div style="font-size:0.74rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Rest Timer</div>
          <div id="live-rest-clock" class="mono" style="font-size:1.35rem;font-weight:800;color:#6ee7b7;">
            ${this.restRemaining > 0 ? formatSeconds(this.restRemaining) : 'Ready'}
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" data-rest-delta="-15">-15s</button>
          <button type="button" class="btn btn-secondary btn-sm" data-rest-delta="15">+15s</button>
          <button type="button" class="btn btn-ghost btn-sm" id="rest-skip-btn">Skip Rest</button>
          <button type="button" class="btn ${this.hiitMode ? 'btn-accent' : 'btn-secondary'} btn-sm" id="hiit-toggle-btn">
            ${this.hiitMode ? 'Stop HIIT 30/30' : 'Start HIIT 30/30'}
          </button>
        </div>
        ${
          this.hiitMode
            ? `<div id="live-hiit-clock" class="mono badge badge-recovering" style="font-size:0.9rem;">
                 R${this.hiitRound} • ${this.hiitPhase} ${formatSeconds(this.hiitRemaining)}
               </div>`
            : ''
        }
      </div>

      ${exercisesHtml}

      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
        <button type="button" id="player-finish-btn" class="btn btn-primary" ${this.saving ? 'disabled' : ''}>
          ${this.saving ? 'Saving Session...' : 'Finish & Save Workout'}
        </button>
      </div>
    `;

    // Bind interactive controls
    this.contentEl.querySelector('#player-minimize-btn').onclick = () => this.minimize();
    this.contentEl.querySelector('#player-discard-btn').onclick = () => this.discard();
    this.contentEl.querySelector('#player-finish-btn').onclick = () => this.finishWorkout();
    this.contentEl.querySelector('#rest-skip-btn').onclick = () => {
      this.restRemaining = 0;
      this.render();
    };
    this.contentEl.querySelector('#hiit-toggle-btn').onclick = () => {
      this.hiitMode = !this.hiitMode;
      this.hiitPhase = 'WORK';
      this.hiitRemaining = 30;
      this.hiitRound = 1;
      if (this.hiitMode) playBeep(860, 180);
      this.render();
    };

    this.contentEl.querySelectorAll('[data-rest-delta]').forEach((btn) => {
      btn.onclick = () => {
        const delta = Number(btn.dataset.restDelta);
        this.restRemaining = Math.max(0, this.restRemaining + delta);
        this.render();
      };
    });

    this.contentEl.querySelectorAll('[data-ex]').forEach((input) => {
      input.onchange = () => {
        const exIdx = Number(input.dataset.ex);
        const setIdx = Number(input.dataset.set);
        const field = input.dataset.field;
        this.session.exercises[exIdx].sets[setIdx][field] = Number(input.value);
      };
    });

    this.contentEl.querySelectorAll('[data-toggle-set]').forEach((btn) => {
      btn.onclick = () => {
        const [exIdx, sIdx] = btn.dataset.toggleSet.split(':').map(Number);
        const ex = this.session.exercises[exIdx];
        const setObj = ex.sets[sIdx];
        setObj.completed = !setObj.completed;
        if (setObj.completed) {
          this.restRemaining = ex.restSec || 60;
          const e1rm = calcEst1Rm(setObj.weightKg, setObj.reps);
          const prevBest = this.best1RmMap[ex.exerciseId] || 0;
          if (setObj.weightKg > 0 && e1rm > prevBest) {
            this.showToast(`NEW PR on ${ex.name}! Est. 1RM: ${e1rm} kg`);
            playBeep(1040, 200);
          }
        }
        this.render();
      };
    });

    this.contentEl.querySelectorAll('[data-add-set]').forEach((btn) => {
      btn.onclick = () => {
        const exIdx = Number(btn.dataset.addSet);
        const ex = this.session.exercises[exIdx];
        const last = ex.sets[ex.sets.length - 1] || { weightKg: 20, reps: 10, rpe: 8 };
        ex.sets.push({
          setNumber: ex.sets.length + 1,
          weightKg: last.weightKg,
          reps: last.reps,
          rpe: last.rpe,
          completed: false,
        });
        this.render();
      };
    });
  }
}
