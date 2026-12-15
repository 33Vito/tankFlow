/**
 * Declarative Mind-Ray Overlay Renderer (Canvas 2D) — OVERDRIVE Edition.
 * Strictly read-only presentation layer: renders all Round 1 + Round 2
 * Weaponized Mind-Ray primitives (tiles, cones, rings, paths including
 * ricochet/homing/arc/beam, force vectors, tactical markers, and diegetic
 * intent labels) using dual-pass additive neon strokes (zero shadowBlur).
 */

/**
 * Convert a #rrggbb or #rgb hex string into rgba(r, g, b, alpha).
 * @param {string} hex
 * @param {number} alpha
 * @returns {string}
 */
export function hexToRgba(hex, alpha) {
  if (typeof hex !== 'string') return `rgba(0, 245, 255, ${alpha})`;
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
  return `rgba(0, 245, 255, ${alpha})`;
}

/**
 * Interpolate neon scarlet -> solar gold -> acid lime for Monte Carlo rollout EV scores [0..1].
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
    r = Math.round(255 + (255 - 255) * t);
    g = Math.round(23 + (215 - 23) * t);
    b = Math.round(68 + (0 - 68) * t);
  } else {
    const t = (s - 0.5) * 2;
    r = Math.round(255 + (57 - 255) * t);
    g = Math.round(215 + (255 - 215) * t);
    b = Math.round(0 + (20 - 0) * t);
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Draw a crisp tactical arrow from (x, y) by (dx, dy).
 */
function drawArrow(ctx, x, y, dx, dy, color, lineWidth, dash = []) {
  const len = Math.hypot(dx, dy);
  if (len < 3) return;
  const ex = x + dx;
  const ey = y + dy;
  const angle = Math.atan2(dy, dx);
  const headLen = Math.min(11, Math.max(5.5, len * 0.28));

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
 * Draw a compact glowing pill label at (cx, cy) clamped inside arena bounds.
 */
function drawTagPill(ctx, text, cx, cy, borderColor, textColor, arenaWidth, arenaHeight, scale, boost) {
  ctx.save();
  const s = Math.min(1.3, Math.max(1, scale));
  const fontPx = +(9.5 * s).toFixed(2);
  ctx.font = `700 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  const clean = String(text).slice(0, 22);
  const tw = ctx.measureText(clean).width;
  const pw = tw + 10 * s;
  const ph = 15 * s;
  const px = Math.max(4, Math.min(arenaWidth - pw - 4, cx - pw / 2));
  const py = Math.max(4, Math.min(arenaHeight - ph - 4, cy - ph / 2));

  ctx.fillStyle = `rgba(3, 4, 14, ${Math.min(0.92, 0.86 * boost)})`;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.1;
  roundedRectPath(ctx, px, py, pw, ph, 4 * s);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clean, px + pw / 2, py + ph / 2 + 0.5);
  ctx.restore();
}

/**
 * Render Mind-Ray tile fields, cones, rings, weapon paths, vectors, and markers beneath tank entities.
 * When `labelCollector` is passed, tag pills are queued for unified collision-avoiding placement.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} snapshot
 * @param {Record<string, import('../core/constants.js').MindRayOverlay>} overlays
 * @param {ReadonlySet<string>} enabledTankIds
 * @param {string | null} spotlightTankId
 * @param {number} animTime
 * @param {number} [labelScale=1]
 * @param {{ focusCtx?: any, labelCollector?: any[] }} [declutterOpts]
 */
export function renderMindRayUnderlay(
  ctx,
  snapshot,
  overlays,
  enabledTankIds,
  spotlightTankId,
  animTime,
  labelScale = 1,
  declutterOpts = {}
) {
  if (!overlays || enabledTankIds.size === 0) return;

  const { tileSize, width: arenaW, height: arenaH } = snapshot.arena;
  const activeTanks = snapshot.tanks.filter((t) => t.alive && enabledTankIds.has(t.id) && overlays[t.id]);
  if (activeTanks.length === 0) return;

  const focusCtx = declutterOpts.focusCtx || null;
  const labelCollector = Array.isArray(declutterOpts.labelCollector) ? declutterOpts.labelCollector : null;
  const densityScale = activeTanks.length >= 4 ? 0.5 : activeTanks.length >= 2 ? 0.8 : 1.0;

  const boostFor = (tankId) =>
    focusCtx ? focusCtx.getOverlayBoost(tankId) : spotlightTankId === tankId ? 1.18 : densityScale;

  const emitTag = (tank, text, cx, cy, anchorX, anchorY, borderColor, textColor, basePriority, scaleMult = 1) => {
    const clean = String(text || '').trim().slice(0, 22);
    if (!clean) return;
    if (labelCollector) {
      const style = focusCtx
        ? focusCtx.getLabelStyle(tank.id, 'tag')
        : { alpha: 0.88, scale: 1, keep: true, isKey: spotlightTankId === tank.id };
      if (!style.keep) return;
      labelCollector.push({
        id: `tag:${tank.id}:${clean}:${Math.round(cx)}:${Math.round(cy)}`,
        kind: 'tag',
        tankId: tank.id,
        text: clean,
        anchorX,
        anchorY,
        idealX: cx,
        idealY: cy,
        priority: basePriority + (style.isKey ? 18 : 0),
        alpha: style.alpha,
        scale: Math.min(1.25, labelScale * style.scale * scaleMult),
        color: borderColor,
        textColor,
        isKey: false,
      });
    } else {
      drawTagPill(
        ctx,
        clean,
        cx,
        cy,
        hexToRgba(borderColor, 0.82),
        textColor,
        arenaW,
        arenaH,
        labelScale * scaleMult,
        boostFor(tank.id)
      );
    }
  };

  // PASS 1: Tile heatmaps / search frontiers / danger & safe zones
  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const ov = overlays[tank.id];
    if (!ov || !Array.isArray(ov.tiles) || ov.tiles.length === 0) continue;

    const boost = boostFor(tank.id);
    if (boost <= 0.08) continue;
    ctx.save();

    for (let k = 0; k < ov.tiles.length; k++) {
      const tile = ov.tiles[k];
      const w = Math.max(0.05, Math.min(1, tile.weight ?? 0.5));
      const x = tile.col * tileSize;
      const y = tile.row * tileSize;

      if (tile.kind === 'explored') {
        const a = Math.min(0.45, (0.08 + w * 0.22) * boost);
        ctx.fillStyle = hexToRgba(tank.color, a);
        ctx.fillRect(x + 2, y + 2, tileSize - 4, tileSize - 4);
        ctx.strokeStyle = hexToRgba(tank.color, a * 0.9);
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 2.5, y + 2.5, tileSize - 5, tileSize - 5);
      } else if (tile.kind === 'frontier') {
        const pulse = 0.72 + 0.28 * Math.sin(animTime * 6.5 + tile.col * 0.7 + tile.row * 0.5);
        const a = Math.min(0.8, 0.36 * pulse * boost);
        ctx.fillStyle = hexToRgba(tank.color, a * 0.45);
        ctx.fillRect(x + 3, y + 3, tileSize - 6, tileSize - 6);
        ctx.strokeStyle = hexToRgba(tank.color, Math.min(0.98, 0.82 * boost));
        ctx.lineWidth = 1.7;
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
        const pulse = 0.86 + 0.14 * Math.sin(animTime * 5 + tile.col * 0.4);
        const cx = x + tileSize * 0.5;
        const cy = y + tileSize * 0.5;
        const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, tileSize * 0.82);
        grad.addColorStop(0, hexToRgba(tank.color, Math.min(0.75, w * 0.6 * pulse * boost)));
        grad.addColorStop(0.62, hexToRgba(tank.color, Math.min(0.38, w * 0.28 * boost)));
        grad.addColorStop(1, hexToRgba(tank.color, 0));
        ctx.fillStyle = grad;
        ctx.fillRect(x - 6, y - 6, tileSize + 12, tileSize + 12);
        if (w >= 0.72) {
          ctx.fillStyle = hexToRgba('#FFE0F2', Math.min(0.95, w * 0.9 * boost));
          ctx.beginPath();
          ctx.arc(cx, cy, 2.5 + w * 2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (tile.kind === 'danger') {
        const a = Math.min(0.58, (0.14 + w * 0.36) * boost);
        ctx.fillStyle = `rgba(255, 23, 68, ${a})`;
        ctx.fillRect(x + 2, y + 2, tileSize - 4, tileSize - 4);
        ctx.strokeStyle = `rgba(255, 138, 160, ${Math.min(0.68, a * 1.2)})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x + 4, y + tileSize - 4);
        ctx.lineTo(x + tileSize - 4, y + 4);
        ctx.stroke();
      } else if (tile.kind === 'safe') {
        const a = Math.min(0.48, (0.12 + w * 0.26) * boost);
        ctx.fillStyle = `rgba(0, 255, 179, ${a})`;
        ctx.fillRect(x + 3, y + 3, tileSize - 6, tileSize - 6);
        ctx.strokeStyle = `rgba(0, 255, 179, ${Math.min(0.78, a * 1.8)})`;
        ctx.lineWidth = 1.3;
        ctx.strokeRect(x + 3.5, y + 3.5, tileSize - 7, tileSize - 7);
      }
    }

    ctx.restore();
  }

  // PASS 2: Weapon Cones (MonteCarlo Flak E[DMG] scatter cone & GreedyBlitz Nitro Ram corridor)
  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const ov = overlays[tank.id];
    if (!ov || !Array.isArray(ov.cones) || ov.cones.length === 0) continue;

    const boost = boostFor(tank.id);
    for (let cIdx = 0; cIdx < ov.cones.length; cIdx++) {
      const cone = ov.cones[cIdx];
      const spread = Math.max(0.05, cone.spread || 0.33);
      const radius = Math.max(24, cone.radius || 180);
      const a0 = cone.angle - spread;
      const a1 = cone.angle + spread;

      ctx.save();
      const grad = ctx.createRadialGradient(cone.x, cone.y, 10, cone.x, cone.y, radius);
      grad.addColorStop(0, hexToRgba(tank.color, Math.min(0.32, 0.26 * boost)));
      grad.addColorStop(0.7, hexToRgba(tank.color, Math.min(0.18, 0.14 * boost)));
      grad.addColorStop(1, hexToRgba(tank.color, 0.02));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cone.x, cone.y);
      ctx.arc(cone.x, cone.y, radius, a0, a1);
      ctx.closePath();
      ctx.fill();

      // Glowing boundary rays + pulsing outer arc
      ctx.strokeStyle = hexToRgba(tank.color, Math.min(0.82, 0.65 * boost));
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 4]);
      ctx.lineDashOffset = -animTime * 28;
      ctx.beginPath();
      ctx.moveTo(cone.x, cone.y);
      ctx.lineTo(cone.x + Math.cos(a0) * radius, cone.y + Math.sin(a0) * radius);
      ctx.arc(cone.x, cone.y, radius, a0, a1);
      ctx.lineTo(cone.x, cone.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      if (cone.label) {
        const lx = cone.x + Math.cos(cone.angle) * (radius * 0.68);
        const ly = cone.y + Math.sin(cone.angle) * (radius * 0.68);
        emitTag(tank, cone.label, lx, ly, lx, ly, tank.color, '#ffffff', 42);
      }
    }
  }

  // PASS 3: Tactical Rings (Mortar Blast Trap, Repulsor Deflect Dome, Mine Trigger, Sonar EMP, Objective)
  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const ov = overlays[tank.id];
    if (!ov || !Array.isArray(ov.rings) || ov.rings.length === 0) continue;

    const boost = boostFor(tank.id);
    for (let rIdx = 0; rIdx < ov.rings.length; rIdx++) {
      const ring = ov.rings[rIdx];
      const rad = Math.max(8, ring.radius || 40);
      const pulse = 1 + 0.045 * Math.sin(animTime * 7 + rIdx);
      const kind = ring.kind || 'objective';

      let ringCol = tank.color;
      let fillAlpha = 0.08;
      let dash = [6, 5];
      if (kind === 'blast') {
        ringCol = '#FF1744';
        fillAlpha = 0.14;
        dash = [8, 4];
      } else if (kind === 'repulsor') {
        ringCol = '#39FF14';
        fillAlpha = 0.1;
        dash = [10, 6];
      } else if (kind === 'mine') {
        ringCol = '#FF6A00';
        fillAlpha = 0.07;
        dash = [3, 4];
      } else if (kind === 'sonar') {
        ringCol = '#FF0099';
        fillAlpha = 0.06;
        dash = [12, 8];
      } else if (kind === 'objective') {
        ringCol = '#FFD700';
        fillAlpha = 0.08;
        dash = [6, 6];
      }

      ctx.save();
      ctx.fillStyle = hexToRgba(ringCol, Math.min(0.24, fillAlpha * boost));
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, rad * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Additive soft halo stroke
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = hexToRgba(ringCol, Math.min(0.32, 0.25 * boost));
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, rad * pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = hexToRgba(ringCol, Math.min(0.92, 0.78 * boost));
      ctx.lineWidth = kind === 'mine' ? 1.4 : 1.8;
      ctx.setLineDash(dash);
      ctx.lineDashOffset = (kind === 'repulsor' ? 1 : -1) * animTime * 30;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, rad * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Inner bullseye cross for mortar blast rings
      if (kind === 'blast') {
        ctx.strokeStyle = hexToRgba('#FFD700', Math.min(0.85, 0.7 * boost));
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, Math.min(18, rad * 0.38), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      if (ring.label) {
        emitTag(
          tank,
          ring.label,
          ring.x,
          ring.y - rad - 9,
          ring.x,
          ring.y - rad,
          ringCol,
          '#ffffff',
          kind === 'blast' ? 46 : 36
        );
      }
    }
  }

  // PASS 4: Planned paths, Monte Carlo ghosts, Orbit arcs, AND Weapon Paths (ricochet, homing, arc, beam)
  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const ov = overlays[tank.id];
    if (!ov || !Array.isArray(ov.paths) || ov.paths.length === 0) continue;

    const boost = boostFor(tank.id);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 4a. Ghost branches first so primary paths & weapon traces pop on top
    for (let pIdx = 0; pIdx < ov.paths.length; pIdx++) {
      const path = ov.paths[pIdx];
      if (path.style !== 'ghost' || !Array.isArray(path.points) || path.points.length < 2) continue;

      const score = path.score ?? 0.5;
      const alpha = Math.min(0.78, (0.26 + score * 0.44) * boost);
      ctx.strokeStyle = scoreToColor(score, alpha);
      ctx.lineWidth = 1.6 + score * 1.2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(path.points[0].x, path.points[0].y);
      for (let j = 1; j < path.points.length; j++) {
        ctx.lineTo(path.points[j].x, path.points[j].y);
      }
      ctx.stroke();

      const last = path.points[path.points.length - 1];
      ctx.fillStyle = scoreToColor(score, Math.min(0.95, alpha * 1.3));
      ctx.beginPath();
      ctx.arc(last.x, last.y, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4b. Planned, Orbit, Ricochet, Homing, Arc, and Beam paths
    for (let pIdx = 0; pIdx < ov.paths.length; pIdx++) {
      const path = ov.paths[pIdx];
      if (path.style === 'ghost' || !Array.isArray(path.points) || path.points.length < 2) continue;
      const pts = path.points;

      if (path.style === 'ricochet') {
        // Dual-pass additive electric cyan ricochet bank trace + glowing B1/B2 reflection diamonds!
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = hexToRgba(tank.color, Math.min(0.45, 0.34 * boost));
        ctx.lineWidth = 8;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();

        ctx.strokeStyle = hexToRgba('#E0FFFF', Math.min(0.98, 0.9 * boost));
        ctx.lineWidth = 2.1;
        ctx.setLineDash([10, 5]);
        ctx.lineDashOffset = -animTime * 54;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Interior reflection nodes (B1, B2, ...)
        for (let j = 1; j < pts.length - 1; j++) {
          const bp = pts[j];
          ctx.save();
          ctx.translate(bp.x, bp.y);
          ctx.fillStyle = '#E0FFFF';
          ctx.strokeStyle = tank.color;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(0, -5.5);
          ctx.lineTo(5.5, 0);
          ctx.lineTo(0, 5.5);
          ctx.lineTo(-5.5, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();

          emitTag(tank, `B${j}`, bp.x, bp.y - 12, bp.x, bp.y, tank.color, '#E0FFFF', 34, 0.9);
        }
      } else if (path.style === 'homing') {
        // Curved FlowField Vector Seeker prediction spline
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = hexToRgba('#39FF14', Math.min(0.36, 0.28 * boost));
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();

        ctx.strokeStyle = hexToRgba('#CCFF00', Math.min(0.94, 0.84 * boost));
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 5]);
        ctx.lineDashOffset = -animTime * 48;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      } else if (path.style === 'arc') {
        // Parabolic ThreatMinimax Siege Mortar flight arc
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = hexToRgba('#FF1744', Math.min(0.4, 0.3 * boost));
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();

        ctx.strokeStyle = hexToRgba('#FFD700', Math.min(0.96, 0.88 * boost));
        ctx.lineWidth = 2.0;
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = -animTime * 40;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Pulsing apex node at midpoint
        const mid = pts[Math.floor(pts.length / 2)];
        if (mid) {
          ctx.fillStyle = '#FFE0E6';
          ctx.beginPath();
          ctx.arc(mid.x, mid.y, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else if (path.style === 'beam') {
        // BayesHunter wall-piercing Phase Rail-Beam sightline
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = hexToRgba('#FF0099', Math.min(0.42, 0.32 * boost));
        ctx.lineWidth = 7.5;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();

        ctx.strokeStyle = hexToRgba('#FFE0F2', Math.min(0.95, 0.88 * boost));
        ctx.lineWidth = 1.8;
        ctx.setLineDash([12, 4, 3, 4]);
        ctx.lineDashOffset = -animTime * 60;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      } else if (path.style === 'orbit') {
        // FlowField slipstream orbit OR MonteCarlo electric gold Quantum Decoy rollout branch
        const orbitColor = tank.strategyId === 'monte-carlo' ? '#FFD700' : tank.color;
        ctx.strokeStyle = hexToRgba(orbitColor, Math.min(0.9, 0.72 * boost));
        ctx.lineWidth = 2.2;
        ctx.setLineDash([5, 5]);
        ctx.lineDashOffset = -animTime * 32;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        // Default 'planned': dual-pass additive neon ribbon + marching core
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = hexToRgba(tank.color, Math.min(0.42, 0.3 * boost));
        ctx.lineWidth = 6.5;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();
        ctx.restore();

        ctx.strokeStyle = hexToRgba(tank.color, Math.min(1, 0.94 * boost));
        ctx.lineWidth = 2.4;
        ctx.setLineDash([8, 5]);
        ctx.lineDashOffset = -animTime * 38;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = hexToRgba('#ffffff', Math.min(0.96, 0.88 * boost));
        for (let j = 1; j < pts.length; j++) {
          const pt = pts[j];
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, j === pts.length - 1 ? 3.5 : 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  // PASS 5: Force vectors & targeting beams
  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const ov = overlays[tank.id];
    if (!ov || !Array.isArray(ov.vectors) || ov.vectors.length === 0) continue;

    const boost = boostFor(tank.id);

    for (let vIdx = 0; vIdx < ov.vectors.length; vIdx++) {
      const vec = ov.vectors[vIdx];
      if (vec.kind === 'repel') {
        drawArrow(ctx, vec.x, vec.y, vec.dx, vec.dy, `rgba(255, 45, 95, ${Math.min(0.96, 0.88 * boost)})`, 2.3);
      } else if (vec.kind === 'attract') {
        drawArrow(ctx, vec.x, vec.y, vec.dx, vec.dy, `rgba(57, 255, 20, ${Math.min(0.96, 0.86 * boost)})`, 2.1);
      } else if (vec.kind === 'net') {
        drawArrow(ctx, vec.x, vec.y, vec.dx, vec.dy, hexToRgba(tank.color, Math.min(0.52, 0.42 * boost)), 6.5);
        drawArrow(ctx, vec.x, vec.y, vec.dx, vec.dy, `rgba(255, 255, 255, ${Math.min(1, 0.96 * boost)})`, 2.5);
      } else if (vec.kind === 'aim') {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = hexToRgba(tank.color, Math.min(0.36, 0.28 * boost));
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(vec.x, vec.y);
        ctx.lineTo(vec.x + vec.dx, vec.y + vec.dy);
        ctx.stroke();

        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = hexToRgba(tank.color, Math.min(0.98, 0.86 * boost));
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = -animTime * 46;
        ctx.beginPath();
        ctx.moveTo(vec.x, vec.y);
        ctx.lineTo(vec.x + vec.dx, vec.y + vec.dy);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // PASS 6: Tactical markers (GOAL, BREACH, BANK KILL!, INTERCEPT, DODGE, DANGER)
  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const ov = overlays[tank.id];
    if (!ov || !Array.isArray(ov.markers) || ov.markers.length === 0) continue;

    const boost = boostFor(tank.id);

    for (let mIdx = 0; mIdx < ov.markers.length; mIdx++) {
      const m = ov.markers[mIdx];
      const rad = m.radius || 14;
      const pulse = 1 + 0.1 * Math.sin(animTime * 5.5 + mIdx);

      ctx.save();
      ctx.translate(m.x, m.y);

      if (m.kind === 'intercept') {
        const col = hexToRgba(tank.color, Math.min(0.98, 0.9 * boost));
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.arc(0, 0, rad * pulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.rotate(animTime * 1.5);
        ctx.beginPath();
        for (let a = 0; a < 4; a++) {
          const ang = (a * Math.PI) / 2;
          ctx.moveTo(Math.cos(ang) * (rad * 0.45), Math.sin(ang) * (rad * 0.45));
          ctx.lineTo(Math.cos(ang) * (rad * 1.32), Math.sin(ang) * (rad * 1.32));
        }
        ctx.stroke();
      } else if (m.kind === 'trap') {
        const col = `rgba(255, 23, 68, ${Math.min(0.98, 0.88 * boost)})`;
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.1;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, rad * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const col = hexToRgba(tank.color, Math.min(0.98, 0.88 * boost));
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.9;
        const r = rad * 0.72 * pulse;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (m.label) {
        emitTag(
          tank,
          m.label,
          m.x,
          m.y - rad - 10,
          m.x,
          m.y - rad * 0.5,
          m.kind === 'trap' ? '#FF1744' : tank.color,
          m.kind === 'trap' ? '#FFE0E6' : '#ffffff',
          m.kind === 'trap' || m.kind === 'intercept' ? 48 : 38
        );
      }
    }
  }
}

/**
 * Collect floating diegetic intent pill candidates into a unified label declutter queue.
 * Dynamically adapts vertical offset to each tank's variable radius (e.g., dart vs boss).
 * @param {any} snapshot
 * @param {Record<string, import('../core/constants.js').MindRayOverlay>} overlays
 * @param {ReadonlySet<string>} enabledTankIds
 * @param {any} focusCtx
 * @param {number} labelScale
 * @param {any[]} outCandidates
 */
export function collectMindRayIntentLabels(
  snapshot,
  overlays,
  enabledTankIds,
  focusCtx,
  labelScale,
  outCandidates
) {
  if (!overlays || !enabledTankIds || enabledTankIds.size === 0) return;

  const baseScale = Math.min(1.26, Math.max(0.95, labelScale));
  for (let i = 0; i < snapshot.tanks.length; i++) {
    const tank = snapshot.tanks[i];
    if (!tank.alive || !enabledTankIds.has(tank.id)) continue;
    const raw = overlays[tank.id]?.intentLabel;
    const label = String(raw || '').trim().slice(0, 26);
    if (!label) continue;

    const style = focusCtx
      ? focusCtx.getLabelStyle(tank.id, 'intent')
      : { alpha: 0.92, scale: 1, keep: true, isKey: false };
    if (!style.keep) continue;

    const isFocused = focusCtx?.focusTankId === tank.id;
    const isLeader = focusCtx?.leaderTankId === tank.id;
    const r = tank.radius || 14;
    const priority = isFocused ? 98 : isLeader ? 90 : 68;

    outCandidates.push({
      id: `intent:${tank.id}`,
      kind: 'intent',
      tankId: tank.id,
      text: label,
      anchorX: tank.x,
      anchorY: tank.y - r - 4,
      idealX: tank.x,
      idealY: tank.y - r - 18,
      priority,
      alpha: style.alpha,
      scale: baseScale * style.scale,
      color: tank.color,
      textColor: tank.color,
      bgAlpha: isFocused ? 0.96 : isLeader ? 0.93 : 0.88,
      borderWidth: isFocused ? 1.6 : isLeader ? 1.35 : 1.05,
      isKey: isFocused || isLeader,
    });
  }
}

/**
 * Render floating diegetic intent badges above active Mind-Ray tanks (top layer).
 * Dynamically adapts vertical offset to each tank's variable radius (e.g., r=10.5 dart vs r=28 boss).
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} snapshot
 * @param {Record<string, import('../core/constants.js').MindRayOverlay>} overlays
 * @param {ReadonlySet<string>} enabledTankIds
 * @param {string | null} spotlightTankId
 * @param {number} [labelScale=1]
 */
export function renderMindRayIntentLabels(
  ctx,
  snapshot,
  overlays,
  enabledTankIds,
  spotlightTankId,
  labelScale = 1
) {
  if (!overlays || enabledTankIds.size === 0) return;

  const activeTanks = snapshot.tanks.filter(
    (t) => t.alive && enabledTankIds.has(t.id) && overlays[t.id]?.intentLabel
  );
  if (activeTanks.length === 0) return;

  const scale = Math.min(1.36, Math.max(1, labelScale));
  const fontPx = +(10 * scale).toFixed(2);
  ctx.save();
  ctx.font = `700 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < activeTanks.length; i++) {
    const tank = activeTanks[i];
    const label = String(overlays[tank.id].intentLabel || '').slice(0, 30);
    if (!label) continue;

    const isSpot = spotlightTankId === tank.id;
    const r = tank.radius || 14;
    const tw = ctx.measureText(label).width;
    const pw = tw + 14 * scale;
    const ph = 17 * scale;
    const px = Math.max(6, Math.min(snapshot.arena.width - pw - 6, tank.x - pw / 2));
    const py = Math.max(6, tank.y - r - 24 - (ph - 17));

    ctx.fillStyle = isSpot ? 'rgba(6, 8, 22, 0.96)' : 'rgba(3, 4, 14, 0.9)';
    ctx.strokeStyle = hexToRgba(tank.color, isSpot ? 0.98 : 0.78);
    ctx.lineWidth = isSpot ? 1.6 : 1.1;
    roundedRectPath(ctx, px, py, pw, ph, 5 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = tank.color;
    ctx.fillText(label, px + pw / 2, py + ph / 2 + 0.5);
  }

  ctx.restore();
}
