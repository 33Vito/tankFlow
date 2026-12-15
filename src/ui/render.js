import { DIRS } from "../sim/geo.js";
import { TILE } from "../sim/map.js";

/**
 * @param {HTMLCanvasElement} canvas
 * @param {any} state
 * @param {{ selectedId: string | null, dpr: number }} ui
 */
export function drawArena(canvas, state, ui) {
	const dpr = ui.dpr || 1;
	const ctx = canvas.getContext("2d");
	const cols = state.width;
	const rows = state.height;
	const cell = Math.min(canvas.width / dpr / cols, canvas.height / dpr / rows);
	const ox = (canvas.width / dpr - cell * cols) / 2;
	const oy = (canvas.height / dpr - cell * rows) / 2;

	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);

	ctx.fillStyle = "#0a1018";
	roundRect(ctx, ox - 6, oy - 6, cell * cols + 12, cell * rows + 12, 10);
	ctx.fill();

	for (let y = 0; y < rows; y += 1) {
		for (let x = 0; x < cols; x += 1) {
			const px = ox + x * cell;
			const py = oy + y * cell;
			const tile = state.grid[y][x];
			if (tile === TILE.STEEL || tile === TILE.WALL) {
				ctx.fillStyle = tile === TILE.STEEL ? "#182433" : "#223246";
				ctx.fillRect(px + 1, py + 1, cell - 2, cell - 2);
				ctx.strokeStyle = "rgba(90, 130, 160, 0.25)";
				ctx.strokeRect(px + 1.5, py + 1.5, cell - 3, cell - 3);
			} else {
				ctx.fillStyle = (x + y) % 2 === 0 ? "#0e1620" : "#0c131c";
				ctx.fillRect(px, py, cell, cell);
			}
		}
	}

	const selected = state.tanks.find((t) => t.id === ui.selectedId) || null;
	if (selected && selected.intent && selected.intent.path) {
		ctx.save();
		ctx.globalAlpha = 0.35;
		ctx.fillStyle = selected.color;
		for (const p of selected.intent.path) {
			ctx.beginPath();
			ctx.arc(ox + (p.x + 0.5) * cell, oy + (p.y + 0.5) * cell, cell * 0.16, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.restore();
	}

	for (const tank of state.tanks) {
		if (!tank.intent || !tank.intent.aimId || !tank.alive) continue;
		const target = state.tanks.find((t) => t.id === tank.intent.aimId);
		if (!target) continue;
		ctx.save();
		ctx.strokeStyle = tank.color;
		ctx.globalAlpha = 0.45;
		ctx.setLineDash([4, 5]);
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		ctx.moveTo(ox + (tank.x + 0.5) * cell, oy + (tank.y + 0.5) * cell);
		ctx.lineTo(ox + (target.x + 0.5) * cell, oy + (target.y + 0.5) * cell);
		ctx.stroke();
		ctx.restore();
	}

	for (const tank of state.tanks) {
		drawTank(ctx, tank, ox, oy, cell, tank.id === ui.selectedId);
	}

	for (const b of state.bullets) {
		const px = ox + (b.x + 0.5) * cell;
		const py = oy + (b.y + 0.5) * cell;
		const owner = state.tanks.find((t) => t.id === b.ownerId);
		ctx.fillStyle = owner ? owner.color : "#fff";
		ctx.shadowColor = ctx.fillStyle;
		ctx.shadowBlur = 8;
		ctx.beginPath();
		ctx.arc(px, py, Math.max(2.5, cell * 0.12), 0, Math.PI * 2);
		ctx.fill();
		ctx.shadowBlur = 0;
	}

	return { cell, ox, oy };
}

function drawTank(ctx, tank, ox, oy, cell, selected) {
	const cx = ox + (tank.x + 0.5) * cell;
	const cy = oy + (tank.y + 0.5) * cell;
	const r = cell * 0.34;
	ctx.save();
	ctx.globalAlpha = tank.alive ? 1 : 0.28;
	ctx.translate(cx, cy);

	if (selected && tank.alive) {
		ctx.strokeStyle = tank.color;
		ctx.globalAlpha = 0.7;
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
		ctx.stroke();
		ctx.globalAlpha = tank.alive ? 1 : 0.28;
	}

	ctx.fillStyle = tank.alive ? "#101820" : "#1a1a1a";
	ctx.strokeStyle = tank.color;
	ctx.lineWidth = 2;
	roundRect(ctx, -r, -r * 0.82, r * 2, r * 1.64, 5);
	ctx.fill();
	ctx.stroke();

	const d = DIRS[tank.dir];
	ctx.fillStyle = tank.color;
	ctx.beginPath();
	ctx.moveTo(d.x * r * 0.15, d.y * r * 0.15);
	ctx.lineTo(d.y * r * 0.42, -d.x * r * 0.42);
	ctx.lineTo(d.x * r * 1.05, d.y * r * 1.05);
	ctx.lineTo(-d.y * r * 0.42, d.x * r * 0.42);
	ctx.closePath();
	ctx.fill();

	if (tank.alive) {
		const pip = Math.max(3, cell * 0.08);
		const gap = pip + 2;
		const total = 3 * gap - 2;
		let hx = -total / 2;
		const hy = r + 6;
		for (let i = 0; i < 3; i += 1) {
			ctx.fillStyle = i < tank.hp ? tank.color : "rgba(255,255,255,0.12)";
			ctx.fillRect(hx, hy, pip, 3);
			hx += gap;
		}
	}

	ctx.restore();

	ctx.save();
	ctx.font = `600 ${Math.max(9, Math.floor(cell * 0.22))}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
	ctx.textAlign = "center";
	ctx.fillStyle = tank.alive ? "#e8eef5" : "#6a7684";
	ctx.fillText(tank.name, cx, cy - r - 8);
	if (tank.alive && tank.intent && tank.intent.label) {
		ctx.font = `${Math.max(8, Math.floor(cell * 0.18))}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
		ctx.fillStyle = tank.color;
		ctx.fillText(tank.intent.label, cx, cy + r + 18);
	}
	ctx.restore();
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
