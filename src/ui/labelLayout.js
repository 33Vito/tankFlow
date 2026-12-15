/**
 * Presentation-Only Mind-Ray & Arena Label Declutter Engine.
 * - Identifies the live focus (spotlight/hover) and mode-aware leader tank.
 * - Computes crowding-aware overlay alpha & label scale/opacity fading.
 * - Caps simultaneous labels and resolves collisions via greedy slot search
 *   + cheap pairwise force relaxation (< 0.05ms/frame for <= 16 labels).
 * - Draws subtle neon leader lines when pills are nudged away from their anchors.
 * Strictly read-only presentation layer — zero impact on simulation determinism.
 */

import { drawCanvasIcon } from './icons.js';
import { hexToRgba, roundedRectPath } from './mindRayRenderer.js';

/**
 * Determine the current match leader among alive tanks (mode-aware).
 * Always returns a deterministic tank ID or null.
 * @param {any} snapshot
 * @returns {string | null}
 */
export function resolveLeaderTankId(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.tanks)) return null;
  const alive = snapshot.tanks.filter((t) => t.alive);
  if (alive.length === 0) return null;

  const mode = snapshot.gameMode || 'ffa';
  const ms = snapshot.modeState || {};

  if (mode === 'boss-raid') {
    const boss = alive.find((t) => t.isBoss);
    if (boss) return boss.id;
  }

  if (mode === 'koth') {
    if (ms.hill?.ownerId) {
      const holder = alive.find((t) => t.id === ms.hill.ownerId);
      if (holder) return holder.id;
    }
    let best = alive[0];
    let bestScore = ms.scores?.[best.id] ?? best.score ?? 0;
    for (let i = 1; i < alive.length; i++) {
      const t = alive[i];
      const sc = ms.scores?.[t.id] ?? t.score ?? 0;
      if (sc > bestScore || (sc === bestScore && t.kills > best.kills)) {
        best = t;
        bestScore = sc;
      }
    }
    return best.id;
  }

  if (mode === 'ctf') {
    const carrier = alive.find((t) => Boolean(t.carryingCore));
    if (carrier) return carrier.id;
    let best = alive[0];
    for (let i = 1; i < alive.length; i++) {
      const t = alive[i];
      if (
        (t.captures || 0) > (best.captures || 0) ||
        ((t.captures || 0) === (best.captures || 0) && t.kills > best.kills) ||
        ((t.captures || 0) === (best.captures || 0) && t.kills === best.kills && t.hp > best.hp)
      ) {
        best = t;
      }
    }
    return best.id;
  }

  // FFA / Battle Royale: kills -> HP -> damageDealt
  let best = alive[0];
  for (let i = 1; i < alive.length; i++) {
    const t = alive[i];
    if (
      t.kills > best.kills ||
      (t.kills === best.kills && t.hp > best.hp) ||
      (t.kills === best.kills && t.hp === best.hp && t.damageDealt > best.damageDealt)
    ) {
      best = t;
    }
  }
  return best.id;
}

/**
 * Compute per-frame focus, leader, and crowding policy for overlays & labels.
 * @param {any} snapshot
 * @param {ReadonlySet<string>} enabledTankIds
 * @param {string | null} spotlightTankId
 * @param {string | null} hoveredTankId
 */
export function createOverlayFocusContext(snapshot, enabledTankIds, spotlightTankId, hoveredTankId) {
  const focusTankId = spotlightTankId || hoveredTankId || null;
  const leaderTankId = resolveLeaderTankId(snapshot);

  let visibleOverlayCount = 0;
  if (snapshot?.tanks && enabledTankIds) {
    for (let i = 0; i < snapshot.tanks.length; i++) {
      const t = snapshot.tanks[i];
      if (t.alive && enabledTankIds.has(t.id)) visibleOverlayCount++;
    }
  }
  const isCrowded = visibleOverlayCount > 3;

  /**
   * Alpha boost multiplier for Mind-Ray underlay geometry (tiles, cones, rings, paths, vectors).
   * @param {string} tankId
   */
  function getOverlayBoost(tankId) {
    if (focusTankId) {
      if (tankId === focusTankId) return 1.18;
      if (tankId === leaderTankId) return 0.42;
      return 0.2;
    }
    if (isCrowded) {
      return tankId === leaderTankId ? 1.02 : 0.46;
    }
    if (visibleOverlayCount >= 2) {
      return tankId === leaderTankId ? 1.02 : 0.78;
    }
    return 1.14;
  }

  /**
   * Opacity, scale, and eligibility for a label belonging to `tankId`.
   * Leader and spotlight/focused tanks ALWAYS retain full opacity (1.0) and full scale (1.0).
   * @param {string | null} tankId
   * @param {'name' | 'intent' | 'tag' | 'damage'} kind
   */
  function getLabelStyle(tankId, kind) {
    const isFocused = Boolean(focusTankId && tankId === focusTankId);
    const isLeader = Boolean(leaderTankId && tankId === leaderTankId);

    if (kind === 'damage') {
      return { alpha: 1.0, scale: 1.0, keep: true, isKey: isFocused || isLeader };
    }

    if (isFocused || isLeader) {
      return { alpha: 1.0, scale: 1.0, keep: true, isKey: true };
    }

    if (focusTankId) {
      if (kind === 'tag') return { alpha: 0, scale: 0.78, keep: false, isKey: false };
      if (kind === 'intent') return { alpha: 0.36, scale: 0.82, keep: true, isKey: false };
      return { alpha: 0.48, scale: 0.86, keep: true, isKey: false };
    }

    if (isCrowded) {
      if (kind === 'tag') return { alpha: 0.56, scale: 0.82, keep: true, isKey: false };
      if (kind === 'intent') return { alpha: 0.64, scale: 0.86, keep: true, isKey: false };
      return { alpha: 0.8, scale: 0.91, keep: true, isKey: false };
    }

    if (kind === 'tag') return { alpha: 0.82, scale: 0.9, keep: true, isKey: false };
    if (kind === 'intent') return { alpha: 0.9, scale: 0.95, keep: true, isKey: false };
    return { alpha: 0.94, scale: 0.98, keep: true, isKey: false };
  }

  return {
    focusTankId,
    leaderTankId,
    visibleOverlayCount,
    isCrowded,
    getOverlayBoost,
    getLabelStyle,
  };
}

function rectOverlapArea(ax, ay, aw, ah, bx, by, bw, bh, pad = 0) {
  const dx = Math.min(ax + aw * 0.5 + pad, bx + bw * 0.5) - Math.max(ax - aw * 0.5 - pad, bx - bw * 0.5);
  if (dx <= 0) return 0;
  const dy = Math.min(ay + ah * 0.5 + pad, by + bh * 0.5) - Math.max(ay - ah * 0.5 - pad, by - bh * 0.5);
  if (dy <= 0) return 0;
  return dx * dy;
}

function clampBoxCenter(x, y, w, h, bounds) {
  const halfW = w * 0.5;
  const halfH = h * 0.5;
  return {
    x: Math.max(bounds.minX + halfW, Math.min(bounds.maxX - halfW, x)),
    y: Math.max(bounds.minY + halfH, Math.min(bounds.maxY - halfH, y)),
  };
}

/**
 * Cap, resolve collisions via greedy slot selection + 6-iteration force nudging,
 * and render all decluttered canvas labels + leader lines in a single cheap pass.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<{
 *   id: string,
 *   kind: 'name' | 'intent' | 'damage' | 'tag',
 *   tankId: string | null,
 *   text: string,
 *   anchorX: number,
 *   anchorY: number,
 *   idealX: number,
 *   idealY: number,
 *   priority: number,
 *   alpha: number,
 *   scale: number,
 *   color: string,
 *   textColor?: string,
 *   bgAlpha?: number,
 *   borderWidth?: number,
 *   icon?: string | null,
 *   isKey?: boolean,
 * }>} candidates
 * @param {{
 *   arenaWidth: number,
 *   arenaHeight: number,
 *   topSafeY?: number,
 *   bottomSafeY?: number,
 *   obstacles?: Array<{ x: number, y: number, w: number, h: number, hard?: boolean }>,
 *   compact?: boolean,
 *   focusActive?: boolean,
 *   isCrowded?: boolean,
 * }} opts
 */
export function layoutAndRenderLabels(ctx, candidates, opts) {
  if (!candidates || candidates.length === 0) return;

  const {
    arenaWidth,
    arenaHeight,
    topSafeY = 8,
    bottomSafeY = arenaHeight - 8,
    obstacles = [],
    compact = false,
    focusActive = false,
    isCrowded = false,
  } = opts;

  const bounds = {
    minX: 6,
    maxX: arenaWidth - 6,
    minY: topSafeY,
    maxY: bottomSafeY,
  };

  // 1. Sort by priority descending & enforce simultaneous category + total label caps
  candidates.sort((a, b) => b.priority - a.priority || (a.id < b.id ? -1 : 1));

  const maxTotal = compact ? 11 : 16;
  const maxDamage = compact ? 4 : 5;
  const maxTags = focusActive ? (compact ? 2 : 4) : isCrowded ? (compact ? 1 : 3) : compact ? 3 : 6;
  const maxIntents = focusActive ? (compact ? 2 : 4) : compact ? 4 : 6;

  let countDamage = 0;
  let countTags = 0;
  let countIntents = 0;

  /** @type {any[]} */
  const active = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (!c.text || c.alpha <= 0.04) continue;
    const isMustKeep = Boolean(c.isKey);

    if (!isMustKeep && active.length >= maxTotal) continue;
    if (c.kind === 'damage') {
      if (countDamage >= maxDamage) continue;
      countDamage++;
    } else if (c.kind === 'tag') {
      if (!isMustKeep && countTags >= maxTags) continue;
      countTags++;
    } else if (c.kind === 'intent') {
      if (!isMustKeep && countIntents >= maxIntents) continue;
      countIntents++;
    }

    // Measure pill / text bounding box cleanly
    const s = Math.max(0.75, Math.min(1.42, c.scale));
    let font = '';
    let w = 40;
    let h = 16;
    const iconPad = c.icon ? 12 * s : 0;

    if (c.kind === 'name') {
      const fontPx = +(9.5 * s).toFixed(2);
      font = `700 ${fontPx}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
      ctx.font = font;
      const tw = ctx.measureText(c.text).width;
      w = tw + 10 * s + iconPad;
      h = 13.8 * s;
    } else if (c.kind === 'intent') {
      const fontPx = +(9.8 * s).toFixed(2);
      font = `700 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.font = font;
      const tw = ctx.measureText(c.text).width;
      w = tw + 12 * s + iconPad;
      h = 16.5 * s;
    } else if (c.kind === 'damage') {
      const fontPx = Math.max(9.5, Math.round(11.5 * s));
      font = `900 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.font = font;
      const tw = ctx.measureText(c.text).width;
      w = tw + 8;
      h = fontPx + 5;
    } else {
      const fontPx = +(9.0 * s).toFixed(2);
      font = `700 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.font = font;
      const tw = ctx.measureText(c.text).width;
      w = tw + 9 * s + iconPad;
      h = 14.2 * s;
    }

    const clamped = clampBoxCenter(c.idealX, c.idealY, w, h, bounds);
    active.push({
      ...c,
      font,
      w,
      h,
      iconPad,
      x: clamped.x,
      y: clamped.y,
      idealClampedX: clamped.x,
      idealClampedY: clamped.y,
      dropped: false,
    });
  }

  if (active.length === 0) return;

  // 2. Greedy candidate-slot placement in priority order
  const PAD = 3.2;
  /** @type {any[]} */
  const placed = [];

  for (let i = 0; i < active.length; i++) {
    const item = active[i];
    const hw = item.w * 0.5;
    const hh = item.h * 0.5;
    const shiftX = hw + 12;
    const shiftY = item.h + 5;

    // Candidate offsets relative to ideal position (prefer vertical shifts first for tank pills)
    const slots =
      item.kind === 'name'
        ? [
            [0, 0],
            [0, shiftY],
            [shiftX * 0.72, 0],
            [-shiftX * 0.72, 0],
            [0, -shiftY * 1.4],
            [shiftX * 0.65, shiftY],
            [-shiftX * 0.65, shiftY],
          ]
        : [
            [0, 0],
            [0, -shiftY],
            [0, shiftY],
            [shiftX * 0.72, -shiftY * 0.35],
            [-shiftX * 0.72, -shiftY * 0.35],
            [shiftX * 0.72, shiftY * 0.55],
            [-shiftX * 0.72, shiftY * 0.55],
            [0, -shiftY * 2],
            [0, shiftY * 2],
          ];

    let bestX = item.idealClampedX;
    let bestY = item.idealClampedY;
    let bestCost = Infinity;

    for (let sIdx = 0; sIdx < slots.length; sIdx++) {
      const cand = clampBoxCenter(
        item.idealX + slots[sIdx][0],
        item.idealY + slots[sIdx][1],
        item.w,
        item.h,
        bounds
      );

      let overlapCost = 0;
      for (let j = 0; j < placed.length; j++) {
        const other = placed[j];
        const area = rectOverlapArea(cand.x, cand.y, item.w, item.h, other.x, other.y, other.w, other.h, PAD);
        if (area > 0) overlapCost += area * 120;
      }

      for (let o = 0; o < obstacles.length; o++) {
        const ob = obstacles[o];
        const area = rectOverlapArea(cand.x, cand.y, item.w, item.h, ob.x, ob.y, ob.w, ob.h, 1.5);
        if (area > 0) overlapCost += area * (ob.hard ? 95 : 14);
      }

      const distCost = Math.hypot(cand.x - item.idealClampedX, cand.y - item.idealClampedY) * 0.35;
      const slotBias = sIdx * 1.6;
      const totalCost = overlapCost + distCost + slotBias;

      if (totalCost < bestCost) {
        bestCost = totalCost;
        bestX = cand.x;
        bestY = cand.y;
        if (overlapCost === 0 && sIdx === 0) break;
      }
    }

    item.x = bestX;
    item.y = bestY;
    placed.push(item);
  }

  // 3. Cheap pairwise force-based relaxation (6 passes, O(N^2) with N <= 16)
  const ITERATIONS = 6;
  for (let iter = 0; iter < ITERATIONS; iter++) {
    for (let i = 0; i < placed.length; i++) {
      const a = placed[i];
      for (let j = i + 1; j < placed.length; j++) {
        const b = placed[j];
        const minSepX = (a.w + b.w) * 0.5 + PAD;
        const minSepY = (a.h + b.h) * 0.5 + PAD;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const ox = minSepX - Math.abs(dx);
        const oy = minSepY - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;

        // Higher-priority labels resist nudging; lower-priority yield smoothly
        const aFixed = a.isKey ? 0.18 : 0.32;
        const bMove = a.priority > b.priority + 3 ? 1 - aFixed : 0.5;
        const aMove = 1 - bMove;

        if (oy <= ox * 1.25) {
          const signY = dy === 0 ? (b.idealY >= a.idealY ? 1 : -1) : dy > 0 ? 1 : -1;
          const push = oy * 0.65;
          a.y -= signY * push * aMove;
          b.y += signY * push * bMove;
        } else {
          const signX = dx === 0 ? (b.idealX >= a.idealX ? 1 : -1) : dx > 0 ? 1 : -1;
          const push = ox * 0.65;
          a.x -= signX * push * aMove;
          b.x += signX * push * bMove;
        }
      }

      // Push clear of hard obstacles (e.g. top announcer banner) and gently off tank hulls
      for (let o = 0; o < obstacles.length; o++) {
        const ob = obstacles[o];
        const minSepX = (a.w + ob.w) * 0.5 + 2;
        const minSepY = (a.h + ob.h) * 0.5 + 2;
        const dx = a.x - ob.x;
        const dy = a.y - ob.y;
        const ox = minSepX - Math.abs(dx);
        const oy = minSepY - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        const factor = ob.hard ? 0.85 : 0.28;
        if (oy <= ox) {
          const sgn = dy >= 0 ? 1 : -1;
          a.y += sgn * oy * factor;
        } else {
          const sgn = dx >= 0 ? 1 : -1;
          a.x += sgn * ox * factor;
        }
      }

      const clamped = clampBoxCenter(a.x, a.y, a.w, a.h, bounds);
      a.x = clamped.x;
      a.y = clamped.y;
    }
  }

  // 4. Residual overlap guard: drop low-priority labels that STILL heavily collide with a higher-priority label
  for (let i = 1; i < placed.length; i++) {
    const cur = placed[i];
    if (cur.isKey) continue;
    const areaCur = cur.w * cur.h;
    for (let j = 0; j < i; j++) {
      const hi = placed[j];
      if (hi.dropped) continue;
      const ov = rectOverlapArea(cur.x, cur.y, cur.w, cur.h, hi.x, hi.y, hi.w, hi.h, 0);
      if (ov > areaCur * 0.34) {
        cur.dropped = true;
        break;
      }
    }
  }

  // 5. Render leader lines for nudged labels FIRST (underneath pills)
  ctx.save();
  for (let i = placed.length - 1; i >= 0; i--) {
    const it = placed[i];
    if (it.dropped) continue;

    // Nearest point on label rectangle to its anchor
    const halfW = it.w * 0.5;
    const halfH = it.h * 0.5;
    const nearX = Math.max(it.x - halfW, Math.min(it.x + halfW, it.anchorX));
    const nearY = Math.max(it.y - halfH, Math.min(it.y + halfH, it.anchorY));
    const nudgeDist = Math.hypot(it.x - it.idealClampedX, it.y - it.idealClampedY);
    const tetherLen = Math.hypot(nearX - it.anchorX, nearY - it.anchorY);

    if (nudgeDist > 9 && tetherLen > 7 && tetherLen < 160) {
      const lineAlpha = Math.max(0.18, Math.min(0.72, it.alpha * 0.58));
      ctx.strokeStyle = hexToRgba(it.color, lineAlpha);
      ctx.lineWidth = it.isKey ? 1.3 : 1.0;
      ctx.setLineDash(it.kind === 'damage' ? [3, 3] : []);
      ctx.beginPath();
      ctx.moveTo(it.anchorX, it.anchorY);
      ctx.lineTo(nearX, nearY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = hexToRgba(it.color, Math.min(0.9, lineAlpha * 1.35));
      ctx.beginPath();
      ctx.arc(it.anchorX, it.anchorY, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // 6. Render label pills & damage pops in ascending priority (highest priority paints on top!)
  ctx.save();
  ctx.textBaseline = 'middle';
  for (let i = placed.length - 1; i >= 0; i--) {
    const it = placed[i];
    if (it.dropped) continue;

    const px = it.x - it.w * 0.5;
    const py = it.y - it.h * 0.5;
    ctx.font = it.font;
    ctx.globalAlpha = Math.max(0.05, Math.min(1, it.alpha));

    if (it.kind === 'damage') {
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(3, 3, 12, 0.92)';
      ctx.strokeText(it.text, it.x, it.y);
      ctx.fillStyle = it.color;
      ctx.fillText(it.text, it.x, it.y);
    } else {
      const rad = it.kind === 'intent' ? 5 * Math.min(1.2, it.scale) : 3.8 * Math.min(1.2, it.scale);
      const bgA = it.bgAlpha ?? (it.isKey ? 0.94 : 0.86);
      ctx.fillStyle = `rgba(3, 4, 15, ${bgA})`;
      ctx.strokeStyle = hexToRgba(it.color, it.isKey ? 0.95 : 0.72);
      ctx.lineWidth = it.borderWidth ?? (it.isKey ? 1.45 : 1.0);
      roundedRectPath(ctx, px, py, it.w, it.h, rad);
      ctx.fill();
      ctx.stroke();

      if (it.icon) {
        const iconSize = Math.max(8, 9.5 * it.scale);
        drawCanvasIcon(ctx, it.icon, px + 4 * it.scale + iconSize * 0.5, it.y, iconSize, it.color);
      }

      ctx.fillStyle = it.textColor || it.color;
      ctx.textAlign = 'center';
      ctx.fillText(it.text, it.x + it.iconPad * 0.45, it.y + 0.5);
    }
  }
  ctx.restore();
}
