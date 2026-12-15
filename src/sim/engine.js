import { DIRS, DIR_LIST, blocked } from "./geo.js";
import { defaultMap } from "./map.js";
import { fnv1a, mulberry32 } from "./rng.js";

export const MAX_HP = 3;
export const SHOT_COOLDOWN = 5;
export const MAX_TICKS = 420;

const IDLE_INTENT = {
	label: "idle",
	reason: "no action",
	aimId: null,
	path: [],
};

/**
 * @param {any} raw
 * @returns {import('../bots/types.js').BotAction}
 */
export function normalizeAction(raw) {
	const move =
		raw && (raw.move === "stay" || DIR_LIST.includes(raw.move))
			? raw.move
			: "stay";
	const face =
		raw && DIR_LIST.includes(raw.face) ? raw.face : undefined;
	const fire = Boolean(raw && raw.fire);
	const intent = raw && raw.intent ? raw.intent : IDLE_INTENT;
	return {
		move,
		face,
		fire,
		intent: {
			label: String(intent.label || "idle").slice(0, 42),
			reason: String(intent.reason || "").slice(0, 140),
			aimId: intent.aimId ? String(intent.aimId) : null,
			path: Array.isArray(intent.path)
				? intent.path
						.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
						.slice(0, 40)
						.map((p) => ({ x: p.x | 0, y: p.y | 0 }))
				: [],
		},
	};
}

function publicTank(t) {
	return {
		id: t.id,
		name: t.name,
		color: t.color,
		x: t.x,
		y: t.y,
		dir: t.dir,
		hp: t.hp,
		cooldown: t.cooldown,
	};
}

/**
 * @param {ReturnType<typeof createMatch>['state']} state
 * @param {string} tankId
 * @param {() => number} rng
 */
export function makeView(state, tankId, rng) {
	const self = state.tanks.find((t) => t.id === tankId);
	return {
		self: publicTank(self),
		enemies: state.tanks
			.filter((t) => t.alive && t.id !== tankId)
			.map(publicTank),
		bullets: state.bullets
			.filter((b) => b.alive)
			.map((b) => ({ ownerId: b.ownerId, x: b.x, y: b.y, dir: b.dir })),
		grid: state.grid,
		width: state.width,
		height: state.height,
		tick: state.tick,
		rng,
	};
}

function tankAt(state, x, y, exceptId) {
	return state.tanks.find(
		(t) => t.alive && t.x === x && t.y === y && t.id !== exceptId,
	);
}

function applyFire(state, tank, events) {
	const d = DIRS[tank.dir];
	const x = tank.x + d.x;
	const y = tank.y + d.y;
	tank.cooldown = SHOT_COOLDOWN;
	if (blocked(state.grid, x, y)) {
		events.push({
			tick: state.tick,
			type: "block",
			tankId: tank.id,
			text: `${tank.name} shot the wall`,
		});
		return;
	}
	const victim = tankAt(state, x, y, tank.id);
	if (victim) {
		hitTank(state, victim, tank.id, events);
		return;
	}
	state.bullets.push({
		id: `b${state.nextBulletId}`,
		ownerId: tank.id,
		x,
		y,
		dir: tank.dir,
		alive: true,
		fresh: true,
	});
	state.nextBulletId += 1;
	events.push({
		tick: state.tick,
		type: "shot",
		tankId: tank.id,
		text: `${tank.name} fired ${tank.dir}`,
	});
}

function hitTank(state, victim, ownerId, events) {
	victim.hp -= 1;
	const attacker = state.tanks.find((t) => t.id === ownerId);
	events.push({
		tick: state.tick,
		type: "hit",
		tankId: ownerId,
		targetId: victim.id,
		text: `${attacker ? attacker.name : ownerId} hit ${victim.name} (${victim.hp} hp)`,
	});
	if (victim.hp <= 0) {
		victim.alive = false;
		victim.hp = 0;
		if (attacker) attacker.kills += 1;
		events.push({
			tick: state.tick,
			type: "kill",
			tankId: ownerId,
			targetId: victim.id,
			text: `${victim.name} is down`,
		});
	}
}

function moveBullets(state, events) {
	for (const b of state.bullets) {
		if (!b.alive) continue;
		if (b.fresh) {
			b.fresh = false;
			const occupant = tankAt(state, b.x, b.y, b.ownerId);
			if (occupant) {
				b.alive = false;
				hitTank(state, occupant, b.ownerId, events);
			}
			continue;
		}
		const d = DIRS[b.dir];
		const x = b.x + d.x;
		const y = b.y + d.y;
		if (blocked(state.grid, x, y)) {
			b.alive = false;
			continue;
		}
		const occupant = tankAt(state, x, y, b.ownerId);
		if (occupant) {
			b.alive = false;
			hitTank(state, occupant, b.ownerId, events);
			continue;
		}
		b.x = x;
		b.y = y;
	}
	state.bullets = state.bullets.filter((b) => b.alive);
}

function resolveMoves(state, desired) {
	const living = state.tanks.filter((t) => t.alive);
	/** @type {Map<string, {x:number,y:number}>} */
	const dest = new Map();
	for (const t of living) {
		const want = desired.get(t.id) || { x: t.x, y: t.y };
		if (blocked(state.grid, want.x, want.y)) dest.set(t.id, { x: t.x, y: t.y });
		else dest.set(t.id, want);
	}
	let changed = true;
	while (changed) {
		changed = false;
		/** @type {Map<string, string[]>} */
		const owners = new Map();
		for (const t of living) {
			const d = dest.get(t.id);
			const k = `${d.x},${d.y}`;
			const list = owners.get(k) || [];
			list.push(t.id);
			owners.set(k, list);
		}
		for (const ids of owners.values()) {
			if (ids.length < 2) continue;
			for (const id of ids) {
				const t = living.find((x) => x.id === id);
				const d = dest.get(id);
				if (d.x !== t.x || d.y !== t.y) {
					dest.set(id, { x: t.x, y: t.y });
					changed = true;
				}
			}
		}
	}
	for (const t of living) {
		const d = dest.get(t.id);
		t.x = d.x;
		t.y = d.y;
	}
}

function checkEnd(state, events) {
	const living = state.tanks.filter((t) => t.alive);
	if (living.length === 1) {
		state.phase = "over";
		state.winnerId = living[0].id;
		events.push({
			tick: state.tick,
			type: "win",
			tankId: living[0].id,
			text: `${living[0].name} holds the arena`,
		});
		return;
	}
	if (living.length === 0 || state.tick >= MAX_TICKS) {
		state.phase = "over";
		const ranked = [...state.tanks].sort(
			(a, b) => b.kills - a.kills || b.hp - a.hp || a.slot - b.slot,
		);
		state.winnerId = ranked[0] && ranked[0].alive ? ranked[0].id : null;
		const text = state.winnerId
			? `${ranked[0].name} wins the clock on score`
			: "draw, no one stands";
		events.push({
			tick: state.tick,
			type: state.winnerId ? "win" : "draw",
			tankId: state.winnerId,
			text,
		});
	}
}

/**
 * Apply already-normalized actions. Does not call bots. Used by lookahead.
 * @param {any} state
 * @param {Map<string, import('../bots/types.js').BotAction>} actions
 */
export function applyActions(state, actions) {
	const events = [];
	if (state.phase !== "running") return events;

	state.tick += 1;
	/** @type {Map<string, {x:number,y:number}>} */
	const desired = new Map();

	for (const tank of state.tanks) {
		if (!tank.alive) continue;
		const action = actions.get(tank.id) || normalizeAction(null);
		if (action.face) tank.dir = action.face;
		else if (action.move !== "stay") tank.dir = action.move;
		tank.intent = action.intent;
		if (action.fire && tank.cooldown === 0) applyFire(state, tank, events);
		if (action.move !== "stay") {
			const d = DIRS[action.move];
			desired.set(tank.id, { x: tank.x + d.x, y: tank.y + d.y });
		} else {
			desired.set(tank.id, { x: tank.x, y: tank.y });
		}
	}

	moveBullets(state, events);
	resolveMoves(state, desired);

	for (const b of state.bullets) {
		if (!b.alive) continue;
		const occupant = tankAt(state, b.x, b.y, b.ownerId);
		if (occupant) {
			b.alive = false;
			hitTank(state, occupant, b.ownerId, events);
		}
	}
	state.bullets = state.bullets.filter((b) => b.alive);

	for (const tank of state.tanks) {
		if (tank.cooldown > 0) tank.cooldown -= 1;
	}

	checkEnd(state, events);
	return events;
}

export function fingerprint(state) {
	const tanks = state.tanks
		.map(
			(t) =>
				`${t.id}:${t.x},${t.y},${t.dir},${t.hp},${t.alive ? 1 : 0},${t.kills}`,
		)
		.join("|");
	const bullets = state.bullets
		.filter((b) => b.alive)
		.map((b) => `${b.x},${b.y},${b.dir},${b.ownerId}`)
		.join("|");
	return `${state.tick};${state.phase};${state.winnerId || "-"};${tanks};${bullets}`;
}

export function cloneState(state) {
	return structuredClone(state);
}

/**
 * @param {object} opts
 * @param {number} [opts.seed]
 * @param {ReturnType<typeof defaultMap>} [opts.map]
 * @param {import('../bots/types.js').Bot[]} opts.bots
 */
export function createMatch({ seed = 1, map = defaultMap(), bots }) {
	if (!bots || bots.length < 2) throw new Error("need at least two bots");
	const n = Math.min(bots.length, map.spawns.length);
	const rng = mulberry32(seed >>> 0);
	const spawns = map.spawns.slice();
	for (let i = spawns.length - 1; i > 0; i -= 1) {
		const j = Math.floor(rng() * (i + 1));
		const tmp = spawns[i];
		spawns[i] = spawns[j];
		spawns[j] = tmp;
	}

	const tanks = [];
	for (let i = 0; i < n; i += 1) {
		const bot = bots[i];
		const spawn = spawns[i];
		tanks.push({
			id: `t${i}`,
			slot: i,
			botId: bot.id,
			name: bot.name,
			title: bot.title,
			motto: bot.motto,
			color: bot.color,
			x: spawn.x,
			y: spawn.y,
			dir: faceSpawn(spawn, map.width, map.height),
			hp: MAX_HP,
			cooldown: 0,
			alive: true,
			kills: 0,
			intent: {
				label: "deployed",
				reason: `${bot.name} takes the field`,
				aimId: null,
				path: [],
			},
		});
	}

	const streams = bots.slice(0, n).map((_, i) => mulberry32((seed >>> 0) + (i + 1) * 9973));

	const state = {
		seed: seed >>> 0,
		tick: 0,
		phase: "running",
		winnerId: null,
		grid: map.grid,
		width: map.width,
		height: map.height,
		tanks,
		bullets: [],
		nextBulletId: 1,
	};

	return {
		state,
		bots: bots.slice(0, n),
		streams,
		events: [
			{
				tick: 0,
				type: "start",
				text: `seed ${seed >>> 0} · ${tanks.map((t) => t.name).join(" vs ")}`,
			},
		],
	};
}

function faceSpawn(spawn, width, height) {
	const cx = (width - 1) / 2;
	const cy = (height - 1) / 2;
	return faceSafe(spawn.x, spawn.y, cx, cy);
}

function faceSafe(x0, y0, x1, y1) {
	const dx = x1 - x0;
	const dy = y1 - y0;
	if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "E" : "W";
	return dy >= 0 ? "S" : "N";
}

function safeStep(bot, view) {
	try {
		return normalizeAction(bot.step(view));
	} catch (err) {
		return normalizeAction({
			move: "stay",
			fire: false,
			intent: {
				label: "fault",
				reason: String(err && err.message ? err.message : err),
				aimId: null,
				path: [],
			},
		});
	}
}

export function stepMatch(match) {
	if (match.state.phase !== "running") return [];
	/** @type {Map<string, import('../bots/types.js').BotAction>} */
	const actions = new Map();
	for (let i = 0; i < match.state.tanks.length; i += 1) {
		const tank = match.state.tanks[i];
		if (!tank.alive) continue;
		const view = makeView(match.state, tank.id, match.streams[i]);
		const action = safeStep(match.bots[i], view);
		actions.set(tank.id, action);
		if (
			!tank.intent ||
			tank.intent.label !== action.intent.label ||
			tank.intent.reason !== action.intent.reason
		) {
			match.events.push({
				tick: match.state.tick + 1,
				type: "intent",
				tankId: tank.id,
				text: `${tank.name}: ${action.intent.label}. ${action.intent.reason}`,
			});
		}
	}
	const produced = applyActions(match.state, actions);
	match.events.push(...produced);
	return produced;
}

export function runToEnd(match, maxTicks = MAX_TICKS) {
	while (match.state.phase === "running" && match.state.tick < maxTicks) {
		stepMatch(match);
	}
	if (match.state.phase === "running") checkEnd(match.state, match.events);
	return summarize(match);
}

export function summarize(match) {
	const winner = match.state.tanks.find((t) => t.id === match.state.winnerId);
	const log = match.events
		.map((e) => `${e.tick}\t${e.type}\t${e.text}`)
		.join("\n");
	return {
		seed: match.state.seed,
		ticks: match.state.tick,
		phase: match.state.phase,
		winnerId: match.state.winnerId,
		winnerName: winner ? winner.name : null,
		fingerprint: fingerprint(match.state),
		eventHash: fnv1a(log),
		tanks: match.state.tanks.map((t) => ({
			id: t.id,
			name: t.name,
			botId: t.botId,
			alive: t.alive,
			hp: t.hp,
			kills: t.kills,
			x: t.x,
			y: t.y,
		})),
		events: match.events,
	};
}
