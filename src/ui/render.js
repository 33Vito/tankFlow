import { DIRS } from "../sim/geo.js";
import { TILE } from "../sim/map.js";
import { inStorm, isBeaconCell } from "../sim/modes.js";
import { getFx, pushTrail, reduceMotionOn } from "./fx.js";

/**
 * @param {HTMLCanvasElement} canvas
 * @param {any} state
 * @param {{ selectedId: string | null, dpr: number, now?: number, callId?: string | null }} ui
 */
export function drawArena(canvas, state, ui) {
	const dpr = ui.dpr || 1;
	const now = ui.now || 0;
	const reduce = reduceMotionOn();
	const fx = getFx(now);
	const ctx = canvas.getContext("2d");
	const cols = state.width;
	const rows = state.height;
	const cell = Math.min(canvas.width / dpr / cols, canvas.height / dpr / rows);
	let ox = (canvas.width / dpr - cell * cols) / 2;
	let oy = (canvas.height / dpr - cell * rows) / 2;

	if (fx.focus && !reduce) {
		const zx = ox + (fx.focus.x + 0.5) * cell;
		const zy = oy + (fx.focus.y + 0.5) * cell;
		ox += (canvas.width / dpr / 2 - zx) * 0.18;
		oy += (canvas.height / dpr / 2 - zy) * 0.18;
	}
	if (fx.shake && !reduce) {
		ox += (Math.random() - 0.5) * fx.shake * 7;
		oy += (Math.random() - 0.5) * fx.shake * 7;
	}

	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);

	const pulse = reduce ? 0 : Math.sin(now / 420) * 0.5 + 0.5;
	ctx.fillStyle = "#05060b";
	roundRect(ctx, ox - 8, oy - 8, cell * cols + 16, cell * rows + 16, 12);
	ctx.fill();

	for (let y = 0; y < rows; y += 1) {
		for (let x = 0; x < cols; x += 1) {
			const px = ox + x * cell;
			const py = oy + y * cell;
			const tile = state.grid[y][x];
			const storm = inStorm(state, x, y);
			if (tile === TILE.STEEL || tile === TILE.WALL) {
				const steel = tile === TILE.STEEL;
				ctx.fillStyle = steel ? "#141c2a" : `rgba(${40 + pulse * 30 | 0}, ${70 + pulse * 40 | 0}, 110, 1)`;
				ctx.fillRect(px + 1, py + 1, cell - 2, cell - 2);
				ctx.strokeStyle = steel ? "rgba(90,140,200,0.35)" : "rgba(120,210,255,0.45)";
				ctx.shadowColor = ctx.strokeStyle;
				ctx.shadowBlur = steel ? 0 : 6 + pulse * 6;
				ctx.strokeRect(px + 1.5, py + 1.5, cell - 3, cell - 3);
				ctx.shadowBlur = 0;
			} else {
				const beacon = isBeaconCell(state, x, y);
				if (beacon) {
					ctx.fillStyle = `rgba(255, 196, 0, ${0.18 + pulse * 0.18})`;
				} else if (storm) {
					ctx.fillStyle = `rgba(180, 20, 70, ${0.16 + pulse * 0.12})`;
				} else {
					ctx.fillStyle = (x + y) % 2 === 0 ? "#0b1018" : "#080c13";
				}
				ctx.fillRect(px, py, cell, cell);
				if (beacon) {
					ctx.strokeStyle = `rgba(255,196,0,${0.4 + pulse * 0.4})`;
					ctx.strokeRect(px + 2, py + 2, cell - 4, cell - 4);
				}
			}
		}
	}

	if (state.mode === "fog") drawFog(ctx, state, ox, oy, cell, ui.selectedId);

	for (const crate of state.crates) {
		const cx = ox + (crate.x + 0.5) * cell;
		const cy = oy + (crate.y + 0.5) * cell;
		ctx.save();
		ctx.translate(cx, cy);
		ctx.rotate(reduce ? 0 : now / 700);
		ctx.fillStyle = "#ffe08a";
		ctx.shadowColor = "#ffe08a";
		ctx.shadowBlur = 12;
		ctx.fillRect(-cell * 0.14, -cell * 0.14, cell * 0.28, cell * 0.28);
		ctx.restore();
	}

	for (const mine of state.mines) {
		const mx = ox + (mine.x + 0.5) * cell;
		const my = oy + (mine.y + 0.5) * cell;
		ctx.fillStyle = "#ffc400";
		ctx.shadowColor = "#ffc400";
		ctx.shadowBlur = 10;
		ctx.beginPath();
		ctx.arc(mx, my, cell * 0.12, 0, Math.PI * 2);
		ctx.fill();
		ctx.shadowBlur = 0;
		ctx.strokeStyle = "#111";
		ctx.lineWidth = 1;
		ctx.stroke();
	}

	for (const arc of state.arcs) {
		const ax = ox + (arc.x + 0.5) * cell;
		const ay = oy + (arc.y + 0.5) * cell;
		ctx.strokeStyle = "rgba(0,245,200,0.85)";
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.arc(ax, ay, cell * (0.3 + (2 - arc.delay) * 0.15), 0, Math.PI * 2);
		ctx.stroke();
	}

	const selected = state.tanks.find((t) => t.id === ui.selectedId) || null;
	if (selected && selected.intent && selected.intent.path) {
		ctx.save();
		ctx.globalAlpha = 0.4;
		ctx.fillStyle = selected.color;
		for (const p of selected.intent.path) {
			ctx.beginPath();
			ctx.arc(ox + (p.x + 0.5) * cell, oy + (p.y + 0.5) * cell, cell * 0.14, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.restore();
	}

	for (const tank of state.tanks) {
		if (!tank.intent || !tank.intent.aimId || !tank.alive) continue;
		if (tank.scrambled > 0) continue;
		const target = state.tanks.find((t) => t.id === tank.intent.aimId);
		if (!target) continue;
		ctx.save();
		ctx.strokeStyle = tank.color;
		ctx.globalAlpha = 0.5;
		ctx.setLineDash([5, 6]);
		ctx.lineWidth = 1.8;
		ctx.shadowColor = tank.color;
		ctx.shadowBlur = 8;
		ctx.beginPath();
		ctx.moveTo(ox + (tank.x + 0.5) * cell, oy + (tank.y + 0.5) * cell);
		ctx.lineTo(ox + (target.x + 0.5) * cell, oy + (target.y + 0.5) * cell);
		ctx.stroke();
		ctx.restore();
	}

	if (!reduce) {
		for (const tank of state.tanks) {
			if (tank.alive) pushTrail(tank);
		}
	}
	for (const t of fx.trails) {
		ctx.globalAlpha = t.life * 0.25;
		ctx.fillStyle = t.color;
		ctx.beginPath();
		ctx.arc(ox + t.x * cell, oy + t.y * cell, cell * 0.08, 0, Math.PI * 2);
		ctx.fill();
		ctx.globalAlpha = 1;
	}

	for (const tank of state.tanks) {
		drawTank(ctx, tank, ox, oy, cell, tank.id === ui.selectedId, now, ui.callId);
	}

	for (const b of state.bullets) {
		drawBullet(ctx, b, state, ox, oy, cell);
	}

	for (const p of fx.particles) {
		ctx.globalAlpha = Math.max(0, p.life);
		ctx.fillStyle = p.color;
		ctx.shadowColor = p.color;
		ctx.shadowBlur = p.kind === "spark" ? 10 : 4;
		ctx.beginPath();
		ctx.arc(ox + p.x * cell, oy + p.y * cell, p.size, 0, Math.PI * 2);
		ctx.fill();
		ctx.shadowBlur = 0;
		ctx.globalAlpha = 1;
	}

	if (fx.slow && !reduce && cell >= 20) {
		ctx.fillStyle = "rgba(255, 244, 180, 0.05)";
		ctx.fillRect(ox, oy, cell * cols, cell * rows);
		ctx.fillStyle = "#ffe08a";
		ctx.font = `700 ${Math.max(10, Math.min(14, cell * 0.22))}px ui-monospace, monospace`;
		ctx.textAlign = "center";
		ctx.fillText("KILL CAM", ox + (cell * cols) / 2, oy + 14);
	}

	return { cell, ox, oy };
}

function drawFog(ctx, state, ox, oy, cell, selectedId) {
	const observer = state.tanks.find((t) => t.id === selectedId && t.alive) || state.tanks.find((t) => t.alive);
	if (!observer) return;
	ctx.fillStyle = "rgba(4, 8, 14, 0.55)";
	for (let y = 0; y < state.height; y += 1) {
		for (let x = 0; x < state.width; x += 1) {
			const dx = Math.abs(x - observer.x);
			const dy = Math.abs(y - observer.y);
			if (dx + dy > 4) {
				ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
			}
		}
	}
}

function drawBullet(ctx, b, state, ox, oy, cell) {
	const px = ox + (b.x + 0.5) * cell;
	const py = oy + (b.y + 0.5) * cell;
	const owner = state.tanks.find((t) => t.id === b.ownerId);
	const color = owner ? owner.color : "#fff";
	ctx.save();
	ctx.fillStyle = color;
	ctx.shadowColor = color;
	ctx.shadowBlur = 14;
	if (b.kind === "homing") {
		ctx.beginPath();
		ctx.moveTo(px, py - cell * 0.18);
		ctx.lineTo(px + cell * 0.12, py + cell * 0.12);
		ctx.lineTo(px - cell * 0.12, py + cell * 0.12);
		ctx.closePath();
		ctx.fill();
	} else if (b.kind === "bounce") {
		ctx.fillRect(px - cell * 0.1, py - cell * 0.1, cell * 0.2, cell * 0.2);
	} else if (b.kind === "spread") {
		ctx.beginPath();
		ctx.arc(px, py, Math.max(2, cell * 0.09), 0, Math.PI * 2);
		ctx.fill();
	} else {
		ctx.beginPath();
		ctx.arc(px, py, Math.max(2.5, cell * 0.12), 0, Math.PI * 2);
		ctx.fill();
	}
	ctx.restore();
}

function drawTank(ctx, tank, ox, oy, cell, selected, now, callId) {
	const cx = ox + (tank.x + 0.5) * cell;
	const cy = oy + (tank.y + 0.5) * cell;
	const scale = tank.kit ? tank.kit.scale : 1;
	const r = cell * 0.3 * scale;
	ctx.save();
	ctx.globalAlpha = tank.alive ? 1 : 0.28;
	ctx.translate(cx, cy);

	if (tank.alive && cell >= 22) {
		ctx.shadowColor = tank.color;
		ctx.shadowBlur = selected ? 12 : 6;
	}
	if (selected && tank.alive) {
		ctx.strokeStyle = tank.color;
		ctx.globalAlpha = 0.75;
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
		ctx.stroke();
		ctx.globalAlpha = tank.alive ? 1 : 0.28;
	}
	if (callId && tank.id === callId) {
		ctx.strokeStyle = "#ffe08a";
		ctx.setLineDash([3, 3]);
		ctx.beginPath();
		ctx.arc(0, 0, r + 9, 0, Math.PI * 2);
		ctx.stroke();
		ctx.setLineDash([]);
	}

	ctx.fillStyle = tank.alive ? "#0c1018" : "#1a1a1a";
	ctx.strokeStyle = tank.color;
	ctx.lineWidth = 2.2;
	roundRect(ctx, -r, -r * 0.82, r * 2, r * 1.64, 5);
	ctx.fill();
	ctx.stroke();
	ctx.shadowBlur = 0;

	const d = DIRS[tank.dir];
	ctx.fillStyle = tank.color;
	ctx.beginPath();
	ctx.moveTo(d.x * r * 0.15, d.y * r * 0.15);
	ctx.lineTo(d.y * r * 0.42, -d.x * r * 0.42);
	ctx.lineTo(d.x * r * 1.12, d.y * r * 1.12);
	ctx.lineTo(-d.y * r * 0.42, d.x * r * 0.42);
	ctx.closePath();
	ctx.fill();

	if (tank.scrambled > 0 && tank.alive) {
		ctx.fillStyle = "rgba(210,75,255,0.35)";
		ctx.fillRect(-r, -r * 0.82, r * 2, r * 1.64);
	}

	if (tank.alive) {
		const pips = tank.maxHp || 3;
		const pip = Math.max(3, cell * 0.07);
		const gap = pip + 2;
		const total = pips * gap - 2;
		let hx = -total / 2;
		const hy = r + 6;
		for (let i = 0; i < pips; i += 1) {
			ctx.fillStyle = i < tank.hp ? tank.color : "rgba(255,255,255,0.12)";
			ctx.fillRect(hx, hy, pip, 3);
			hx += gap;
		}
	}

	ctx.restore();

	ctx.save();
	const namePx = Math.max(10, Math.min(14, Math.floor(cell * 0.28)));
	ctx.font = `700 ${namePx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
	ctx.textAlign = "center";
	ctx.lineWidth = 3;
	ctx.strokeStyle = "rgba(5,6,11,0.85)";
	ctx.strokeText(tank.name, cx, cy - r - 6);
	ctx.fillStyle = tank.alive ? "#f4f7fb" : "#6a7684";
	ctx.fillText(tank.name, cx, cy - r - 6);
	const showIntent = tank.alive && tank.intent && tank.intent.label && (selected || cell >= 26);
	if (showIntent) {
		const label = tank.scrambled > 0 ? "JAMMED" : tank.intent.label;
		ctx.font = `${Math.max(9, Math.min(12, Math.floor(cell * 0.2)))}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
		ctx.strokeText(label, cx, cy + r + 16);
		ctx.fillStyle = tank.scrambled > 0 ? "#d24bff" : tank.color;
		ctx.fillText(label, cx, cy + r + 16);
	}
	ctx.restore();
	void now;
}

export function hitTank(state, canvas, clientX, clientY, layout) {
	const rect = canvas.getBoundingClientRect();
	const x = clientX - rect.left;
	const y = clientY - rect.top;
	const { cell, ox, oy } = layout;
	const gx = Math.floor((x - ox) / cell);
	const gy = Math.floor((y - oy) / cell);
	const tank = state.tanks.find((t) => t.x === gx && t.y === gy);
	return tank ? tank.id : null;
}

function roundRect(ctx, x, y, w, h, r) {
	const rad = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.moveTo(x + rad, y);
	ctx.arcTo(x + w, y, x + w, y + h, rad);
	ctx.arcTo(x + w, y + h, x, y + h, rad);
	ctx.arcTo(x, y + h, x, y, rad);
	ctx.arcTo(x, y, x + w, y, rad);
	ctx.closePath();
}
