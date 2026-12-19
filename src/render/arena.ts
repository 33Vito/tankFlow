import { inStorm, isBeaconCell } from "../engine/modes";
import type { MatchState, Point } from "../engine/types";

export interface DrawUi {
  selectedId: string | null;
  dpr: number;
  now: number;
  overlays: boolean;
  jam: boolean;
}

export interface Layout {
  cell: number;
  ox: number;
  oy: number;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawArena(canvas: HTMLCanvasElement, state: MatchState, ui: DrawUi): Layout {
  const dpr = ui.dpr || 1;
  const ctx = canvas.getContext("2d")!;
  const cols = state.width;
  const rows = state.height;
  const cssW = canvas.width / dpr;
  const cssH = canvas.height / dpr;
  const cell = Math.min(cssW / cols, cssH / rows);
  const ox = (cssW - cell * cols) / 2;
  const oy = (cssH - cell * rows) / 2;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = "#07080f";
  roundRect(ctx, ox - 8, oy - 8, cell * cols + 16, cell * rows + 16, 12);
  ctx.fill();

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const px = ox + x * cell;
      const py = oy + y * cell;
      const storm = inStorm(state, x, y);
      ctx.fillStyle = storm ? "#3f1d2e" : (x + y) % 2 === 0 ? "#101322" : "#0c0f1a";
      ctx.fillRect(px, py, cell, cell);
      if (isBeaconCell(state, x, y)) {
        ctx.fillStyle = "rgba(94, 234, 212, 0.18)";
        ctx.fillRect(px, py, cell, cell);
      }
      const tile = state.grid[y][x];
      if (tile === 2) {
        ctx.fillStyle = "#334155";
        ctx.fillRect(px + 1, py + 1, cell - 2, cell - 2);
      } else if (tile === 1) {
        ctx.fillStyle = "#b45309";
        ctx.fillRect(px + 2, py + 2, cell - 4, cell - 4);
      }
    }
  }

  const selected = state.tanks.find((t) => t.id === ui.selectedId) ?? state.tanks.find((t) => t.alive);
  if (ui.overlays && selected && selected.alive && selected.scrambled <= 0 && !ui.jam) {
    drawThought(ctx, selected, ox, oy, cell);
  } else if (ui.overlays) {
    for (const tank of state.tanks) {
      if (!tank.alive || tank.scrambled > 0) continue;
      drawThought(ctx, tank, ox, oy, cell, 0.28);
    }
  }

  for (const crate of state.crates) {
    ctx.fillStyle = "#fde68a";
    ctx.fillRect(ox + crate.x * cell + cell * 0.3, oy + crate.y * cell + cell * 0.3, cell * 0.4, cell * 0.4);
  }
  for (const mine of state.mines) {
    ctx.strokeStyle = mine.armed ? "#fb923c" : "#78716c";
    ctx.beginPath();
    ctx.arc(ox + (mine.x + 0.5) * cell, oy + (mine.y + 0.5) * cell, cell * 0.18, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const arc of state.arcs) {
    ctx.strokeStyle = "rgba(251, 113, 133, 0.9)";
    ctx.beginPath();
    ctx.arc(ox + (arc.x + 0.5) * cell, oy + (arc.y + 0.5) * cell, cell * 0.42, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const b of state.bullets) {
    if (!b.alive) continue;
    ctx.fillStyle = b.kind === "homing" ? "#67e8f9" : b.kind === "bounce" ? "#fdba74" : "#f8fafc";
    ctx.beginPath();
    ctx.arc(ox + (b.x + 0.5) * cell, oy + (b.y + 0.5) * cell, cell * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const tank of state.tanks) {
    const cx = ox + (tank.x + 0.5) * cell;
    const cy = oy + (tank.y + 0.5) * cell;
    ctx.globalAlpha = tank.alive ? 1 : 0.28;
    ctx.fillStyle = tank.color;
    const s = cell * 0.34 * tank.scale;
    roundRect(ctx, cx - s, cy - s * 0.7, s * 2, s * 1.4, 4);
    ctx.fill();
    ctx.strokeStyle = tank.id === ui.selectedId ? "#fff" : "rgba(255,255,255,0.35)";
    ctx.lineWidth = tank.id === ui.selectedId ? 2 : 1;
    ctx.stroke();
    ctx.fillStyle = "#0f172a";
    const barrel = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }[tank.dir];
    ctx.fillRect(cx + barrel[0] * s * 0.2 - 2, cy + barrel[1] * s * 0.2 - 2, 4 + Math.abs(barrel[0]) * s, 4 + Math.abs(barrel[1]) * s);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#e2e8f0";
    ctx.font = `${Math.max(9, cell * 0.28)}px ui-sans-serif, system-ui`;
    ctx.textAlign = "center";
    ctx.fillText(tank.name, cx, cy - s - 4);
    if (tank.alive && tank.thought.state) {
      ctx.fillStyle = tank.color;
      ctx.fillText(tank.thought.state, cx, cy + s + 11);
    }
  }
  return { cell, ox, oy };
}

function drawThought(
  ctx: CanvasRenderingContext2D,
  tank: MatchState["tanks"][number],
  ox: number,
  oy: number,
  cell: number,
  alpha = 0.9,
) {
  const thought = tank.thought;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = tank.color;
  ctx.fillStyle = tank.color;
  if (thought.heat) {
    for (const h of thought.heat) {
      ctx.globalAlpha = alpha * Math.min(0.55, 0.15 + h.value * 0.4);
      ctx.fillRect(ox + h.x * cell, oy + h.y * cell, cell, cell);
    }
    ctx.globalAlpha = alpha;
  }
  if (thought.path && thought.path.length) {
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(ox + (tank.x + 0.5) * cell, oy + (tank.y + 0.5) * cell);
    for (const p of thought.path) ctx.lineTo(ox + (p.x + 0.5) * cell, oy + (p.y + 0.5) * cell);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (thought.shotPath && thought.shotPath.length) {
    ctx.beginPath();
    ctx.moveTo(ox + (tank.x + 0.5) * cell, oy + (tank.y + 0.5) * cell);
    for (const p of thought.shotPath) ctx.lineTo(ox + (p.x + 0.5) * cell, oy + (p.y + 0.5) * cell);
    ctx.stroke();
  }
  if (thought.vectors) {
    for (const v of thought.vectors) {
      const x0 = ox + (tank.x + 0.5) * cell;
      const y0 = oy + (tank.y + 0.5) * cell;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + v.dx * cell * 1.4, y0 + v.dy * cell * 1.4);
      ctx.stroke();
    }
  }
  if (thought.aim) {
    ctx.beginPath();
    ctx.arc(ox + (thought.aim.x + 0.5) * cell, oy + (thought.aim.y + 0.5) * cell, cell * 0.22, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export function hitTank(state: MatchState, canvas: HTMLCanvasElement, clientX: number, clientY: number, layout: Layout): string | null {
  const rect = canvas.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  for (const tank of state.tanks) {
    const cx = layout.ox + (tank.x + 0.5) * layout.cell;
    const cy = layout.oy + (tank.y + 0.5) * layout.cell;
    if (Math.hypot(x - cx, y - cy) <= layout.cell * 0.45) return tank.id;
  }
  return null;
}

export function cellCenter(p: Point, layout: Layout): Point {
  return { x: layout.ox + (p.x + 0.5) * layout.cell, y: layout.oy + (p.y + 0.5) * layout.cell };
}
