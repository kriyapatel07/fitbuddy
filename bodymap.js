/**
 * public/js/bodymap.js
 * Renders an interactive Front & Back SVG Muscle Recovery Heatmap.
 * Color-codes each muscle zone based on readiness %:
 *   - Fresh (>=80%): Emerald (#10b981)
 *   - Recovering (55-79%): Amber (#f59e0b)
 *   - Fatigued (<55%): Coral (#f43f5e)
 */

function statusColor(status, isSelected) {
  const base =
    status === 'fatigued'
      ? '#f43f5e'
      : status === 'recovering'
      ? '#f59e0b'
      : '#10b981';
  return {
    fill: base,
    opacity: isSelected ? '0.95' : '0.68',
    stroke: isSelected ? '#ffffff' : 'rgba(255,255,255,0.28)',
    strokeWidth: isSelected ? '2.4' : '1.2',
  };
}

function zoneAttrs(muscleMap, id, selectedId) {
  const m = muscleMap[id] || { status: 'fresh' };
  const s = statusColor(m.status, selectedId === id);
  return `class="muscle-zone" data-muscle="${id}" fill="${s.fill}" fill-opacity="${s.opacity}" stroke="${s.stroke}" stroke-width="${s.strokeWidth}"`;
}

export function renderBodyMapHtml(muscleMap, selectedId = 'chest') {
  return `
    <div class="bodymap-wrap">
      <div style="text-align:center;">
        <div class="card-sub" style="margin-bottom:8px;font-weight:700;">FRONT VIEW</div>
        <svg viewBox="0 0 200 360" class="body-svg" aria-label="Front Muscle Recovery Map">
          <!-- Silhouette Head & Neck -->
          <circle cx="100" cy="30" r="18" fill="#1b2438" stroke="rgba(255,255,255,0.14)" />
          <rect x="91" y="47" width="18" height="14" rx="4" fill="#1b2438" />

          <!-- Shoulders (Front Delts) -->
          <ellipse cx="62" cy="78" rx="16" ry="14" ${zoneAttrs(muscleMap, 'shoulders', selectedId)} />
          <ellipse cx="138" cy="78" rx="16" ry="14" ${zoneAttrs(muscleMap, 'shoulders', selectedId)} />

          <!-- Chest (Pectorals) -->
          <path d="M68 68 Q100 62 132 68 L130 102 Q100 108 70 102 Z" ${zoneAttrs(muscleMap, 'chest', selectedId)} />

          <!-- Core (Abs & Obliques) -->
          <rect x="77" y="106" width="46" height="62" rx="10" ${zoneAttrs(muscleMap, 'core', selectedId)} />

          <!-- Arms (Biceps & Forearms) -->
          <rect x="40" y="92" width="18" height="54" rx="8" ${zoneAttrs(muscleMap, 'arms', selectedId)} />
          <rect x="142" y="92" width="18" height="54" rx="8" ${zoneAttrs(muscleMap, 'arms', selectedId)} />
          <rect x="36" y="150" width="14" height="44" rx="6" fill="#1b2438" />
          <rect x="150" y="150" width="14" height="44" rx="6" fill="#1b2438" />

          <!-- Quads -->
          <path d="M68 176 L96 176 L92 254 L66 254 Z" ${zoneAttrs(muscleMap, 'quads', selectedId)} />
          <path d="M104 176 L132 176 L134 254 L108 254 Z" ${zoneAttrs(muscleMap, 'quads', selectedId)} />

          <!-- Lower Legs -->
          <rect x="68" y="260" width="22" height="72" rx="8" fill="#1b2438" />
          <rect x="110" y="260" width="22" height="72" rx="8" fill="#1b2438" />
        </svg>
      </div>

      <div style="text-align:center;">
        <div class="card-sub" style="margin-bottom:8px;font-weight:700;">BACK VIEW</div>
        <svg viewBox="0 0 200 360" class="body-svg" aria-label="Back Muscle Recovery Map">
          <!-- Head & Neck -->
          <circle cx="100" cy="30" r="18" fill="#1b2438" stroke="rgba(255,255,255,0.14)" />
          <rect x="91" y="47" width="18" height="14" rx="4" fill="#1b2438" />

          <!-- Rear Delts -->
          <ellipse cx="62" cy="78" rx="16" ry="14" ${zoneAttrs(muscleMap, 'shoulders', selectedId)} />
          <ellipse cx="138" cy="78" rx="16" ry="14" ${zoneAttrs(muscleMap, 'shoulders', selectedId)} />

          <!-- Back (Lats & Mid-Back) -->
          <path d="M67 66 L133 66 L123 142 L77 142 Z" ${zoneAttrs(muscleMap, 'back', selectedId)} />

          <!-- Triceps -->
          <rect x="40" y="92" width="18" height="54" rx="8" ${zoneAttrs(muscleMap, 'arms', selectedId)} />
          <rect x="142" y="92" width="18" height="54" rx="8" ${zoneAttrs(muscleMap, 'arms', selectedId)} />
          <rect x="36" y="150" width="14" height="44" rx="6" fill="#1b2438" />
          <rect x="150" y="150" width="14" height="44" rx="6" fill="#1b2438" />

          <!-- Glutes -->
          <ellipse cx="83" cy="168" rx="18" ry="20" ${zoneAttrs(muscleMap, 'glutes', selectedId)} />
          <ellipse cx="117" cy="168" rx="18" ry="20" ${zoneAttrs(muscleMap, 'glutes', selectedId)} />

          <!-- Hamstrings -->
          <path d="M68 192 L95 192 L92 256 L68 256 Z" ${zoneAttrs(muscleMap, 'hamstrings', selectedId)} />
          <path d="M105 192 L132 192 L132 256 L108 256 Z" ${zoneAttrs(muscleMap, 'hamstrings', selectedId)} />

          <!-- Calves -->
          <rect x="68" y="262" width="22" height="70" rx="8" fill="#1b2438" />
          <rect x="110" y="262" width="22" height="70" rx="8" fill="#1b2438" />
        </svg>
      </div>
    </div>
  `;
}
