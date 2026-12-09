/**
 * public/js/charts.js
 * Clean, zero-dependency SVG chart renderers for FitBuddy Analytics & Body Metrics.
 */

export function renderWeeklyVolumeChart(buckets = []) {
  const width = 520;
  const height = 210;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxVol = Math.max(1000, ...buckets.map((b) => b.volumeKg || 0));
  const barW = innerW / Math.max(1, buckets.length);

  const bars = buckets
    .map((b, i) => {
      const val = b.volumeKg || 0;
      const barH = Math.max(4, (val / maxVol) * innerH);
      const x = padL + i * barW + barW * 0.18;
      const w = barW * 0.64;
      const y = padT + innerH - barH;
      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${barH.toFixed(1)}"
                rx="6" fill="url(#volGrad)" />
          <text x="${(x + w / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle"
                fill="#9aa6be" font-size="10.5" font-weight="600">${val > 0 ? `${(val / 1000).toFixed(1)}t` : '0'}</text>
          <text x="${(x + w / 2).toFixed(1)}" y="${height - 10}" text-anchor="middle"
                fill="#9aa6be" font-size="11">${b.label}</text>
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;display:block;">
      <defs>
        <linearGradient id="volGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#10b981" />
          <stop offset="100%" stop-color="#06b6d4" stop-opacity="0.65" />
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${padT + innerH}" x2="${width - padR}" y2="${padT + innerH}" stroke="rgba(255,255,255,0.12)" />
      <text x="${padL - 8}" y="${padT + 8}" text-anchor="end" fill="#64708a" font-size="10">${Math.round(maxVol)}kg</text>
      <text x="${padL - 8}" y="${padT + innerH}" text-anchor="end" fill="#64708a" font-size="10">0</text>
      ${bars}
    </svg>
  `;
}

export function renderLineChart(points = [], { yKey = 'est1rm', unit = 'kg', color = '#06b6d4' } = {}) {
  if (!points || points.length === 0) {
    return `<div class="card-sub" style="padding:28px 0;text-align:center;">Log workouts or measurements to view trend progression.</div>`;
  }

  const width = 520;
  const height = 200;
  const padL = 46;
  const padR = 20;
  const padT = 22;
  const padB = 32;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const vals = points.map((p) => Number(p[yKey]) || 0);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const span = Math.max(2, maxVal - minVal);
  const yMin = Math.max(0, minVal - span * 0.2);
  const yMax = maxVal + span * 0.2;

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1 ? padL + innerW / 2 : padL + (idx / (points.length - 1)) * innerW;
    const val = Number(p[yKey]) || 0;
    const y = padT + innerH - ((val - yMin) / Math.max(1, yMax - yMin)) * innerH;
    return { x, y, val, label: (p.date || p.recorded_at || '').slice(5, 10) };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const dots = coords
    .map(
      (c) => `
      <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.5" fill="${color}" stroke="#07090f" stroke-width="2" />
      <text x="${c.x.toFixed(1)}" y="${(c.y - 9).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="10.5" font-weight="600">${c.val}${unit}</text>
      <text x="${c.x.toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="#64708a" font-size="10">${c.label}</text>
    `
    )
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;display:block;">
      <line x1="${padL}" y1="${padT + innerH}" x2="${width - padR}" y2="${padT + innerH}" stroke="rgba(255,255,255,0.12)" />
      ${coords.length > 1 ? `<polyline fill="none" stroke="${color}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" points="${polyline}" />` : ''}
      ${dots}
    </svg>
  `;
}

export function renderConsistencyHeatmap(calendar = []) {
  const cells = calendar
    .map((day) => {
      const cls = day.score >= 3 ? 's3' : day.score === 2 ? 's2' : day.score === 1 ? 's1' : '';
      const tip = `${day.date}: ${day.hasWorkout ? 'Workout logged' : 'Rest'} • ${day.habitsDone} habits`;
      return `<div class="heat-cell ${cls}" title="${tip}"></div>`;
    })
    .join('');

  return `
    <div class="heatmap-grid">${cells}</div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;">
      <span class="card-sub">Last 56 days (workouts + daily habits)</span>
      <div style="display:flex;align-items:center;gap:6px;font-size:0.75rem;color:var(--text-muted);">
        <span>Less</span>
        <span class="heat-cell" style="width:12px;height:12px;display:inline-block;"></span>
        <span class="heat-cell s1" style="width:12px;height:12px;display:inline-block;"></span>
        <span class="heat-cell s2" style="width:12px;height:12px;display:inline-block;"></span>
        <span class="heat-cell s3" style="width:12px;height:12px;display:inline-block;"></span>
        <span>More</span>
      </div>
    </div>
  `;
}
