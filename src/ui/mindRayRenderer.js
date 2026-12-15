/**
 * Declarative Mind-Ray Overlay Renderer (Canvas 2D).
 * Strictly read-only presentation layer: renders paths, tiles, force vectors,
 * markers, and diegetic intent labels emitted by strategies in `action.debug`.
 */

/**
 * Convert a #rrggbb hex string into rgba(r, g, b, alpha).
 * @param {string} hex
 * @param {number} alpha
 * @returns {string}
 */
export function hexToRgba(hex, alpha) {
  if (typeof hex !== 'string') return `rgba(56, 189, 248, ${alpha})`;
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(56, 189, 248, ${alpha})`;
}

/**
 * Interpolate red -> amber -> electric green for Monte Carlo rollout EV scores [0..1].
 * @param {number} score
 * @param {number} alpha
 * @returns {string}
 */
function scoreToColor(score, alpha) {
  const s = Math.max(0, Math.min(1, Number.isFinite(score) ? score : 0.5));
  let r;
  let g;
  let b;
  if (s < 0.5) {
    const t = s * 2;
    r = Math.round(239 + (245 - 239) * t);
    g = Math.round(68 + (158 - 68) * t);
    b = Math.round(68 + (11 - 68) * t);
  } else {
    const t = (s - 0.5) * 2;
    r = Math.round(245 + (34 - 245) * t);
    g = Math.round(158 + (211 - 158) * t);
    b = Math.round(11 + (136 - 11) * t);
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Draw a crisp tactical arrow from (x, y) by (dx, dy).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} dx
 * @param {number} dy
 * @param {string} color
 * @param {number} lineWidth
 * @param {number[]} [dash]
 */
function drawArrow(ctx, x, y, dx, dy, color, lineWidth, dash = []) {
  const len = Math.hypot(dx, dy);
  if (len < 3) return;
  const ex = x + dx;
  const ey = y + dy;
  const angle = Math.atan2(dy, dx);
  const headLen = Math.min(10, Math.max(5.5, len * 0.28));

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.setLineDash(dash);

  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - Math.cos(angle - 0.45) * headLen, ey - Math.sin(angle - 0.45) * headLen);
  ctx.lineTo(ex - Math.cos(angle + 0.45) * headLen, ey - Math.sin(angle + 0.45) * headLen);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draw a rounded rectangle path.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number} r
 */
export function roundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Render Mind-Ray tile fields, paths, vectors, and markers beneath tank entities.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} snapshot
 * @param {Record<string, import('../core/constants.js').MindRayOverlay>} overlays
 * @param {ReadonlySet<string>} enabledTankIds
 * @param {string | null} spotlightTankId
 * @param {number} animTime
 * @param {number} [labelScale=1]
 */
export function renderMindRayUnderlay(ctx, snapshot, overlays, enabledTankIds, spotlightTankId, animTime, labelScale = 1) {
  if (!overlays || enabledTankIds.size === 0) return;

  const tileSize = snapshot.arena.tileSize;
  const activeTanks = snapshot.tanks.filter((t) => t.alive && enabledTankIds.has(t.id) && overlays[t.id]);
  if (activeTanks.length === 0) return;

  const densityScale = activeTanks.length >= 4 ? 0.68 : activeTanks.length >= 2 ? 0.84 : 1.0;

  // PASS 1: Tile heatmaps / search frontiers / danger & safe zones
  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const ov = overlays[tank.id];
    if (!ov || !Array.isArray(ov.tiles) || ov.tiles.length === 0) continue;

    const boost = spotlightTankId === tank.id ? 1.15 : densityScale;
    ctx.save();

    for (let k = 0; k < ov.tiles.length; k++) {
      const tile = ov.tiles[k];
      const w = Math.max(0.05, Math.min(1, tile.weight ?? 0.5));
      const x = tile.col * tileSize;
      const y = tile.row * tileSize;

      if (tile.kind === 'explored') {
        const a = Math.min(0.45, (0.08 + w * 0.2) * boost);
        ctx.fillStyle = hexToRgba(tank.color, a);
        ctx.fillRect(x + 2, y + 2, tileSize - 4, tileSize - 4);
        ctx.strokeStyle = hexToRgba(tank.color, a * 0.85);
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 2.5, y + 2.5, tileSize - 5, tileSize - 5);
      } else if (tile.kind === 'frontier') {
        const pulse = 0.75 + 0.25 * Math.sin(animTime * 6 + tile.col * 0.7 + tile.row * 0.5);
        const a = Math.min(0.75, 0.32 * pulse * boost);
        ctx.fillStyle = hexToRgba(tank.color, a * 0.45);
        ctx.fillRect(x + 3, y + 3, tileSize - 6, tileSize - 6);
        // Corner brackets for open-set frontier tiles
        ctx.strokeStyle = hexToRgba(tank.color, Math.min(0.95, 0.75 * boost));
        ctx.lineWidth = 1.6;
        const b = 7;
        ctx.beginPath();
        ctx.moveTo(x + 3, y + 3 + b);
        ctx.lineTo(x + 3, y + 3);
        ctx.lineTo(x + 3 + b, y + 3);
        ctx.moveTo(x + tileSize - 3 - b, y + 3);
        ctx.lineTo(x + tileSize - 3, y + 3);
        ctx.lineTo(x + tileSize - 3, y + 3 + b);
        ctx.moveTo(x + 3, y + tileSize - 3 - b);
        ctx.lineTo(x + 3, y + tileSize - 3);
        ctx.lineTo(x + 3 + b, y + tileSize - 3);
        ctx.moveTo(x + tileSize - 3 - b, y + tileSize - 3);
        ctx.lineTo(x + tileSize - 3, y + tileSize - 3);
        ctx.lineTo(x + tileSize - 3, y + tileSize - 3 - b);
        ctx.stroke();
      } else if (tile.kind === 'belief') {
        const pulse = 0.88 + 0.12 * Math.sin(animTime * 4.5 + tile.col * 0.4);
        const cx = x + tileSize * 0.5;
        const cy = y + tileSize * 0.5;
        const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, tileSize * 0.78);
        grad.addColorStop(0, hexToRgba(tank.color, Math.min(0.7, w * 0.55 * pulse * boost)));
        grad.addColorStop(0.65, hexToRgba(tank.color, Math.min(0.35, w * 0.24 * boost)));
        grad.addColorStop(1, hexToRgba(tank.color, 0));
        ctx.fillStyle = grad;
        ctx.fillRect(x - 6, y - 6, tileSize + 12, tileSize + 12);
        if (w >= 0.72) {
          ctx.fillStyle = hexToRgba('#f5d0fe', Math.min(0.9, w * 0.85 * boost));
          ctx.beginPath();
          ctx.arc(cx, cy, 2.5 + w * 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (tile.kind === 'danger') {
        const a = Math.min(0.55, (0.12 + w * 0.34) * boost);
        ctx.fillStyle = `rgba(239, 68, 68, ${a})`;
        ctx.fillRect(x + 2, y + 2, tileSize - 4, tileSize - 4);
        // Subtle diagonal hazard stripe inside tile
        ctx.strokeStyle = `rgba(252, 165, 165, ${Math.min(0.6, a * 1.15)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 4, y + tileSize - 4);
        ctx.lineTo(x + tileSize - 4, y + 4);
        ctx.stroke();
      } else if (tile.kind === 'safe') {
        const a = Math.min(0.45, (0.1 + w * 0.24) * boost);
        ctx.fillStyle = `rgba(16, 185, 129, ${a})`;
        ctx.fillRect(x + 3, y + 3, tileSize - 6, tileSize - 6);
        ctx.strokeStyle = `rgba(52, 211, 153, ${Math.min(0.7, a * 1.6)})`;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x + 3.5, y + 3.5, tileSize - 7, tileSize - 7);
      }
    }

    ctx.restore();
  }

  // PASS 2: Planned paths, Monte Carlo ghost rollout fans, and FlowField orbit arcs
  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const ov = overlays[tank.id];
    if (!ov || !Array.isArray(ov.paths) || ov.paths.length === 0) continue;

    const boost = spotlightTankId === tank.id ? 1.15 : densityScale;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Draw ghost branches first so the selected planned path pops crisply on top
    for (let pIdx = 0; pIdx < ov.paths.length; pIdx++) {
      const path = ov.paths[pIdx];
      if (path.style !== 'ghost' || !Array.isArray(path.points) || path.points.length < 2) continue;

      const score = path.score ?? 0.5;
      const alpha = Math.min(0.75, (0.24 + score * 0.42) * boost);
      ctx.strokeStyle = scoreToColor(score, alpha);
      ctx.lineWidth = 1.5 + score * 1.1;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(path.points[0].x, path.points[0].y);
      for (let j = 1; j < path.points.length; j++) {
        ctx.lineTo(path.points[j].x, path.points[j].y);
      }
      ctx.stroke();

      const last = path.points[path.points.length - 1];
      ctx.fillStyle = scoreToColor(score, Math.min(0.9, alpha * 1.3));
      ctx.beginPath();
      ctx.arc(last.x, last.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw planned and orbit paths
    for (let pIdx = 0; pIdx < ov.paths.length; pIdx++) {
      const path = ov.paths[pIdx];
      if (path.style === 'ghost' || !Array.isArray(path.points) || path.points.length < 2) continue;

      if (path.style === 'orbit') {
        ctx.strokeStyle = hexToRgba(tank.color, Math.min(0.85, 0.65 * boost));
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4, 5]);
        ctx.lineDashOffset = -animTime * 28;
        ctx.beginPath();
        ctx.moveTo(path.points[0].x, path.points[0].y);
        for (let j = 1; j < path.points.length; j++) {
          ctx.lineTo(path.points[j].x, path.points[j].y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        // Outer neon glow ribbon
        ctx.strokeStyle = hexToRgba(tank.color, Math.min(0.42, 0.3 * boost));
        ctx.lineWidth = 6;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(path.points[0].x, path.points[0].y);
        for (let j = 1; j < path.points.length; j++) {
          ctx.lineTo(path.points[j].x, path.points[j].y);
        }
        ctx.stroke();

        // Crisp marching neon core
        ctx.strokeStyle = hexToRgba(tank.color, Math.min(1, 0.92 * boost));
        ctx.lineWidth = 2.4;
        ctx.setLineDash([8, 5]);
        ctx.lineDashOffset = -animTime * 36;
        ctx.beginPath();
        ctx.moveTo(path.points[0].x, path.points[0].y);
        for (let j = 1; j < path.points.length; j++) {
          ctx.lineTo(path.points[j].x, path.points[j].y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Waypoint micro-nodes (skip first which is tank center)
        ctx.fillStyle = hexToRgba('#ffffff', Math.min(0.95, 0.85 * boost));
        for (let j = 1; j < path.points.length; j++) {
          const pt = path.points[j];
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, j === path.points.length - 1 ? 3.5 : 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  // PASS 3: Force vectors & targeting beams
  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const ov = overlays[tank.id];
    if (!ov || !Array.isArray(ov.vectors) || ov.vectors.length === 0) continue;

    const boost = spotlightTankId === tank.id ? 1.15 : densityScale;

    for (let vIdx = 0; vIdx < ov.vectors.length; vIdx++) {
      const vec = ov.vectors[vIdx];
      if (vec.kind === 'repel') {
        drawArrow(ctx, vec.x, vec.y, vec.dx, vec.dy, `rgba(251, 113, 133, ${Math.min(0.95, 0.85 * boost)})`, 2.2);
      } else if (vec.kind === 'attract') {
        drawArrow(ctx, vec.x, vec.y, vec.dx, vec.dy, `rgba(74, 222, 128, ${Math.min(0.95, 0.82 * boost)})`, 2.0);
      } else if (vec.kind === 'net') {
        drawArrow(ctx, vec.x, vec.y, vec.dx, vec.dy, hexToRgba(tank.color, Math.min(0.5, 0.4 * boost)), 6);
        drawArrow(ctx, vec.x, vec.y, vec.dx, vec.dy, `rgba(248, 250, 252, ${Math.min(1, 0.94 * boost)})`, 2.4);
      } else if (vec.kind === 'aim') {
        ctx.save();
        ctx.strokeStyle = hexToRgba(tank.color, Math.min(0.32, 0.25 * boost));
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(vec.x, vec.y);
        ctx.lineTo(vec.x + vec.dx, vec.y + vec.dy);
        ctx.stroke();

        ctx.strokeStyle = hexToRgba(tank.color, Math.min(0.95, 0.82 * boost));
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = -animTime * 42;
        ctx.beginPath();
        ctx.moveTo(vec.x, vec.y);
        ctx.lineTo(vec.x + vec.dx, vec.y + vec.dy);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // PASS 4: Tactical markers (GOAL, BREACH, INTERCEPT, DODGE, DANGER)
  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const ov = overlays[tank.id];
    if (!ov || !Array.isArray(ov.markers) || ov.markers.length === 0) continue;

    const boost = spotlightTankId === tank.id ? 1.15 : densityScale;

    for (let mIdx = 0; mIdx < ov.markers.length; mIdx++) {
      const m = ov.markers[mIdx];
      const rad = m.radius || 14;
      const pulse = 1 + 0.1 * Math.sin(animTime * 5 + mIdx);

      ctx.save();
      ctx.translate(m.x, m.y);

      if (m.kind === 'intercept') {
        const col = hexToRgba(tank.color, Math.min(0.96, 0.88 * boost));
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(0, 0, rad * pulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.rotate(animTime * 1.4);
        ctx.beginPath();
        for (let a = 0; a < 4; a++) {
          const ang = (a * Math.PI) / 2;
          ctx.moveTo(Math.cos(ang) * (rad * 0.45), Math.sin(ang) * (rad * 0.45));
          ctx.lineTo(Math.cos(ang) * (rad * 1.3), Math.sin(ang) * (rad * 1.3));
        }
        ctx.stroke();
      } else if (m.kind === 'trap') {
        const col = `rgba(251, 113, 133, ${Math.min(0.95, 0.85 * boost)})`;
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, rad * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        // Target diamond reticle
        const col = hexToRgba(tank.color, Math.min(0.95, 0.86 * boost));
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.8;
        const r = rad * 0.72 * pulse;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
        ctx.stroke();

        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (m.label) {
        ctx.save();
        const mkScale = Math.min(1.3, Math.max(1, labelScale));
        const fontPx = +(9.5 * mkScale).toFixed(2);
        ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
        const text = String(m.label).slice(0, 20);
        const tw = ctx.measureText(text).width;
        const pw = tw + 10 * mkScale;
        const ph = 15 * mkScale;
        const px = Math.max(4, Math.min(snapshot.arena.width - pw - 4, m.x - pw / 2));
        const py = Math.max(4, m.y - rad - ph - 3);

        ctx.fillStyle = `rgba(6, 10, 20, ${Math.min(0.9, 0.84 * boost)})`;
        ctx.strokeStyle = m.kind === 'trap' ? 'rgba(251, 113, 133, 0.75)' : hexToRgba(tank.color, 0.75);
        ctx.lineWidth = 1;
        roundedRectPath(ctx, px, py, pw, ph, 4 * mkScale);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = m.kind === 'trap' ? '#fda4af' : '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, px + pw / 2, py + ph / 2 + 0.5);
        ctx.restore();
      }
    }
  }
}

/**
 * Render floating diegetic intent badges above active Mind-Ray tanks (top layer).
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} snapshot
 * @param {Record<string, import('../core/constants.js').MindRayOverlay>} overlays
 * @param {ReadonlySet<string>} enabledTankIds
 * @param {string | null} spotlightTankId
 * @param {number} [labelScale=1]
 */
export function renderMindRayIntentLabels(ctx, snapshot, overlays, enabledTankIds, spotlightTankId, labelScale = 1) {
  if (!overlays || enabledTankIds.size === 0) return;

  const activeTanks = snapshot.tanks.filter((t) => t.alive && enabledTankIds.has(t.id) && overlays[t.id]?.intentLabel);
  if (activeTanks.length === 0) return;

  const scale = Math.min(1.36, Math.max(1, labelScale));
  const fontPx = +(10 * scale).toFixed(2);
  ctx.save();
  ctx.font = `600 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const label = String(overlays[tank.id].intentLabel || '').slice(0, 28);
    if (!label) continue;

    const isSpot = spotlightTankId === tank.id;
    const tw = ctx.measureText(label).width;
    const pw = tw + 14 * scale;
    const ph = 17 * scale;
    const px = Math.max(6, Math.min(snapshot.arena.width - pw - 6, tank.x - pw / 2));
    const py = Math.max(6, tank.y - 40 - (ph - 17));

    ctx.fillStyle = isSpot ? 'rgba(8, 14, 28, 0.94)' : 'rgba(6, 10, 20, 0.88)';
    ctx.strokeStyle = hexToRgba(tank.color, isSpot ? 0.95 : 0.72);
    ctx.lineWidth = isSpot ? 1.5 : 1;
    roundedRectPath(ctx, px, py, pw, ph, 5 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = hexToRgba(tank.color, 1);
    ctx.fillText(label, px + pw / 2, py + ph / 2 + 0.5);
  }

  ctx.restore();
}
