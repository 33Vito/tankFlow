import { DIRS, DIR_LIST, blocked, faceToward, lineOfSight } from "./geo.js";
import { TILE } from "./map.js";

export function opposite(dir) {
	if (dir === "N") return "S";
	if (dir === "S") return "N";
	if (dir === "E") return "W";
	return "E";
}

export function spawnBullet(state, tank, x, y, dir, extra = {}) {
	state.bullets.push({
		id: `b${state.nextBulletId}`,
		ownerId: tank.id,
		x,
		y,
		dir,
		kind: extra.kind || "slug",
		bounces: extra.bounces || 0,
		life: extra.life || 12,
		targetId: extra.targetId || null,
		alive: true,
		fresh: true,
	});
	state.nextBulletId += 1;
}

export function smash(state, x, y, events, tankId) {
	if (y < 0 || x < 0 || y >= state.height || x >= state.width) return "steel";
	const tile = state.grid[y][x];
	if (tile === TILE.STEEL) return "steel";
	if (tile === TILE.WALL) {
		state.grid[y][x] = TILE.EMPTY;
		events.push({
			tick: state.tick,
			type: "brick",
			tankId,
			x,
			y,
			text: "a wall shatters",
		});
		return "brick";
	}
	return "open";
}

export function fireKit(state, tank, events, hitTank) {
	tank.cooldown = tank.kit.cooldown;
	const ammo = tank.kit.ammo;
	const over = tank.overcharge > 0;
	if (over) tank.overcharge = 0;
	const dmgBoost = over ? 1 : 0;
	if (ammo === "spread") fireSpread(state, tank, events, hitTank, dmgBoost);
	else if (ammo === "arc") fireArc(state, tank, events, dmgBoost);
	else if (ammo === "trap") fireTrap(state, tank, events, hitTank, dmgBoost);
	else if (ammo === "beam") fireBeam(state, tank, events, hitTank, dmgBoost);
	else if (ammo === "homing") fireHoming(state, tank, events, dmgBoost);
	else fireSlug(state, tank, events, hitTank, dmgBoost);
}

function ahead(tank) {
	const d = DIRS[tank.dir];
	return { x: tank.x + d.x, y: tank.y + d.y };
}

function fireSlug(state, tank, events, hitTank, dmgBoost) {
	const n = ahead(tank);
	const wall = smash(state, n.x, n.y, events, tank.id);
	if (wall !== "open") {
		events.push({ tick: state.tick, type: "block", tankId: tank.id, text: `${tank.name} ate the wall` });
		return;
	}
	const victim = occupant(state, n.x, n.y, tank.id);
	if (victim) {
		hitTank(state, victim, tank.id, events, 1 + dmgBoost);
		return;
	}
	spawnBullet(state, tank, n.x, n.y, tank.dir, { kind: "slug" });
	events.push({ tick: state.tick, type: "shot", tankId: tank.id, text: `${tank.name} fired a slug` });
}

function fireSpread(state, tank, events, hitTank, dmgBoost) {
	const d = DIRS[tank.dir];
	const perp = tank.dir === "N" || tank.dir === "S" ? ["E", "W"] : ["N", "S"];
	const cells = [
		{ x: tank.x + d.x, y: tank.y + d.y, dir: tank.dir },
		{ x: tank.x + d.x + DIRS[perp[0]].x, y: tank.y + d.y + DIRS[perp[0]].y, dir: tank.dir },
		{ x: tank.x + d.x + DIRS[perp[1]].x, y: tank.y + d.y + DIRS[perp[1]].y, dir: tank.dir },
	];
	events.push({ tick: state.tick, type: "shot", tankId: tank.id, text: `${tank.name} dumps a scattergun` });
	for (const c of cells) {
		const wall = smash(state, c.x, c.y, events, tank.id);
		if (wall !== "open") continue;
		const victim = occupant(state, c.x, c.y, tank.id);
		if (victim) {
			hitTank(state, victim, tank.id, events, 1 + dmgBoost);
			continue;
		}
		spawnBullet(state, tank, c.x, c.y, c.dir, { kind: "spread", life: 6 });
	}
}

function fireArc(state, tank, events, dmgBoost) {
	const aim =
		state.tanks
			.filter((t) => t.alive && t.id !== tank.id)
			.sort(
				(a, b) =>
					Math.abs(a.x - tank.x) +
					Math.abs(a.y - tank.y) -
					(Math.abs(b.x - tank.x) + Math.abs(b.y - tank.y)),
			)[0] || null;
	const tx = aim ? aim.x : tank.x + DIRS[tank.dir].x * 4;
	const ty = aim ? aim.y : tank.y + DIRS[tank.dir].y * 4;
	state.arcs.push({
		id: `a${state.nextBulletId}`,
		ownerId: tank.id,
		x: tx,
		y: ty,
		delay: 2,
		dmg: 1 + dmgBoost,
	});
	state.nextBulletId += 1;
	events.push({
		tick: state.tick,
		type: "arc",
		tankId: tank.id,
		x: tx,
		y: ty,
		text: `${tank.name} hangs a mortar on ${tx},${ty}`,
	});
}

function fireTrap(state, tank, events, hitTank, dmgBoost) {
	if (tank.lastMove === "stay") {
		const cell = { x: tank.x, y: tank.y };
		state.mines.push({
			id: `m${state.nextBulletId}`,
			ownerId: tank.id,
			x: cell.x,
			y: cell.y,
			armed: false,
			dmg: 3 + dmgBoost,
		});
		state.nextBulletId += 1;
		events.push({ tick: state.tick, type: "mine", tankId: tank.id, text: `${tank.name} seeds a mine` });
		return;
	}
	const n = ahead(tank);
	const wall = smash(state, n.x, n.y, events, tank.id);
	if (wall !== "open") {
		events.push({ tick: state.tick, type: "block", tankId: tank.id, text: `${tank.name} ricochet jammed` });
		return;
	}
	const victim = occupant(state, n.x, n.y, tank.id);
	if (victim) {
		hitTank(state, victim, tank.id, events, 1 + dmgBoost);
		return;
	}
		spawnBullet(state, tank, n.x, n.y, tank.dir, { kind: "bounce", bounces: 3, life: 16 });
	events.push({ tick: state.tick, type: "shot", tankId: tank.id, text: `${tank.name} banks a ricochet` });
}

function fireBeam(state, tank, events, hitTank, dmgBoost) {
	const d = DIRS[tank.dir];
	let x = tank.x + d.x;
	let y = tank.y + d.y;
	events.push({ tick: state.tick, type: "beam", tankId: tank.id, dir: tank.dir, text: `${tank.name} cuts a laser` });
	while (!blocked(state.grid, x, y)) {
		const victim = occupant(state, x, y, tank.id);
		if (victim) {
			hitTank(state, victim, tank.id, events, 1 + dmgBoost);
			victim.scrambled = Math.max(victim.scrambled, 6);
			events.push({
				tick: state.tick,
				type: "emp",
				tankId: tank.id,
				targetId: victim.id,
				text: `${victim.name}'s overlay whites out`,
			});
			return;
		}
		x += d.x;
		y += d.y;
	}
	smash(state, x, y, events, tank.id);
}

function fireHoming(state, tank, events, dmgBoost) {
	const n = ahead(tank);
	const wall = smash(state, n.x, n.y, events, tank.id);
	if (wall !== "open") {
		events.push({ tick: state.tick, type: "block", tankId: tank.id, text: `${tank.name} seeker hits stone` });
		return;
	}
	const victim = occupant(state, n.x, n.y, tank.id);
	if (victim) {
		hitTank(state, victim, tank.id, events, 1 + dmgBoost);
		return;
	}
	const target = state.tanks
		.filter((t) => t.alive && t.id !== tank.id)
		.sort((a, b) => Math.abs(a.x - tank.x) + Math.abs(a.y - tank.y) - (Math.abs(b.x - tank.x) + Math.abs(b.y - tank.y)))[0];
	spawnBullet(state, tank, n.x, n.y, tank.dir, {
		kind: "homing",
		life: 10,
		targetId: target ? target.id : null,
	});
	events.push({ tick: state.tick, type: "shot", tankId: tank.id, text: `${tank.name} looses a seeker` });
}

export function occupant(state, x, y, exceptId) {
	return state.tanks.find((t) => t.alive && t.x === x && t.y === y && t.id !== exceptId);
}

export function stepBullets(state, events, hitTank) {
	for (const b of state.bullets) {
		if (!b.alive) continue;
		if (b.fresh) {
			b.fresh = false;
			const here = occupant(state, b.x, b.y, b.ownerId);
			if (here) {
				b.alive = false;
				hitTank(state, here, b.ownerId, events, b.kind === "spread" ? 1 : 1);
			}
			continue;
		}
		b.life -= 1;
		if (b.life <= 0) {
			b.alive = false;
			continue;
		}
		if (b.kind === "homing") steerHoming(state, b);
		const d = DIRS[b.dir];
		let nx = b.x + d.x;
		let ny = b.y + d.y;
		if (blocked(state.grid, nx, ny)) {
			if (b.kind === "bounce" && b.bounces > 0) {
				b.dir = opposite(b.dir);
				b.bounces -= 1;
				const r = DIRS[b.dir];
				nx = b.x + r.x;
				ny = b.y + r.y;
				if (blocked(state.grid, nx, ny)) {
					smash(state, nx, ny, events, b.ownerId);
					b.alive = false;
					continue;
				}
			} else {
				smash(state, nx, ny, events, b.ownerId);
				b.alive = false;
				continue;
			}
		}
		const victim = occupant(state, nx, ny, b.ownerId);
		if (victim) {
			b.alive = false;
			hitTank(state, victim, b.ownerId, events, 1);
			continue;
		}
		b.x = nx;
		b.y = ny;
	}
	state.bullets = state.bullets.filter((b) => b.alive);
}

function steerHoming(state, b) {
	const target = state.tanks.find((t) => t.alive && t.id === b.targetId) ||
		state.tanks.filter((t) => t.alive && t.id !== b.ownerId)[0];
	if (!target) return;
	const face = faceToward(b, target);
	if (face) b.dir = face;
}

export function stepArcs(state, events, hitTank) {
	for (const arc of state.arcs) {
		arc.delay -= 1;
		if (arc.delay > 0) continue;
		smash(state, arc.x, arc.y, events, arc.ownerId);
		const victim = occupant(state, arc.x, arc.y, arc.ownerId);
		if (victim) hitTank(state, victim, arc.ownerId, events, arc.dmg);
		else {
			events.push({
				tick: state.tick,
				type: "blast",
				tankId: arc.ownerId,
				x: arc.x,
				y: arc.y,
				text: "mortar impact",
			});
		}
		arc.delay = -99;
	}
	state.arcs = state.arcs.filter((a) => a.delay >= 0);
}

export function stepMines(state, events, hitTank) {
	for (const mine of state.mines) {
		if (!mine.armed) {
			mine.armed = true;
			continue;
		}
		const victim = occupant(state, mine.x, mine.y, mine.ownerId);
		if (victim) {
			hitTank(state, victim, mine.ownerId, events, mine.dmg, true);
			events.push({
				tick: state.tick,
				type: "blast",
				tankId: mine.ownerId,
				targetId: victim.id,
				text: `${victim.name} trips a mine`,
			});
			mine.spent = true;
		}
	}
	state.mines = state.mines.filter((m) => !m.spent);
}

void DIR_LIST;
void lineOfSight;
