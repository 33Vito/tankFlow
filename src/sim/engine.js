import { fireKit, occupant, stepArcs, stepBullets, stepMines } from "./ammo.js";
import { DIRS, DIR_LIST, blocked, lineOfSight, manhattan } from "./geo.js";
import { kitFor } from "./kits.js";
import { mapForMode } from "./map.js";
import { inStorm, isBeaconCell, parseMode } from "./modes.js";
import { fnv1a, mulberry32 } from "./rng.js";

export const MAX_HP = 3;
export const SHOT_COOLDOWN = 4;
export const MAX_TICKS = 280;
export const FOG_MAX_TICKS = 90;
export const BEACON_WIN = 18;

export function tickCap(state) {
	return state.mode === "fog" ? FOG_MAX_TICKS : MAX_TICKS;
}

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
	const face = raw && DIR_LIST.includes(raw.face) ? raw.face : undefined;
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
		maxHp: t.maxHp,
		cooldown: t.cooldown,
		score: t.score,
		scrambled: t.scrambled,
		overcharge: t.overcharge,
		ammo: t.kit.ammo,
		scale: t.kit.scale,
		weapon: t.kit.weapon,
	};
}

function visibleTo(state, tank, other) {
	if (state.mode !== "fog") return true;
	if (manhattan(tank, other) <= 2) return true;
	if (state.tick > 0 && state.tick % 10 === 0) return true;
	return lineOfSight(state.grid, tank.x, tank.y, other.x, other.y);
}

/**
 * @param {ReturnType<typeof createMatch>['state']} state
 * @param {string} tankId
 * @param {() => number} rng
 */
export function makeView(state, tankId, rng) {
	const self = state.tanks.find((t) => t.id === tankId);
	const fogged = self.scrambled > 0;
	const enemies = state.tanks
		.filter((t) => t.alive && t.id !== tankId)
		.filter((t) => !fogged && visibleTo(state, self, t))
		.map(publicTank);
	return {
		self: publicTank(self),
		enemies,
		bullets: state.bullets
			.filter((b) => b.alive)
			.filter((b) => state.mode !== "fog" || visibleTo(state, self, b))
			.map((b) => ({
				ownerId: b.ownerId,
				x: b.x,
				y: b.y,
				dir: b.dir,
				kind: b.kind,
			})),
		mines: state.mines.map((m) => ({ x: m.x, y: m.y, ownerId: m.ownerId })),
		crates: state.crates.map((c) => ({ x: c.x, y: c.y })),
		grid: state.grid,
		width: state.width,
		height: state.height,
		tick: state.tick,
		mode: state.mode,
		stormInset: state.stormInset,
		rng,
	};
}

export function hitTank(state, victim, ownerId, events, dmg = 1, pierce = false) {
	if (!victim.alive) return;
	const armor = victim.kit.armor || 0;
	const applied = pierce || ownerId === "storm" ? dmg : dmg > 1 && armor ? Math.max(1, dmg - armor) : dmg;
	victim.hp -= applied;
	const attacker = state.tanks.find((t) => t.id === ownerId);
	events.push({
		tick: state.tick,
		type: "hit",
		tankId: ownerId,
		targetId: victim.id,
		x: victim.x,
		y: victim.y,
		dmg: applied,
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
			x: victim.x,
			y: victim.y,
			text: `${victim.name} is down`,
		});
	}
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

function pickEmpty(state, rng, occupied) {
	const cells = [];
	for (let y = 1; y < state.height - 1; y += 1) {
		for (let x = 1; x < state.width - 1; x += 1) {
			if (state.grid[y][x] !== 0) continue;
			const key = `${x},${y}`;
			if (occupied.has(key)) continue;
			cells.push({ x, y });
		}
	}
	if (cells.length === 0) return null;
	return cells[Math.floor(rng() * cells.length)];
}

function placeCrates(state, rng, count) {
	const occupied = new Set(state.tanks.map((t) => `${t.x},${t.y}`));
	for (const c of state.crates) occupied.add(`${c.x},${c.y}`);
	for (let i = 0; i < count; i += 1) {
		const cell = pickEmpty(state, rng, occupied);
		if (!cell) break;
		state.crates.push({ x: cell.x, y: cell.y });
		occupied.add(`${cell.x},${cell.y}`);
	}
}

function applyMode(state, events, worldRng) {
	if (state.mode === "vice" && state.tick > 0 && state.tick % 24 === 0 && state.stormInset < 4) {
		state.stormInset += 1;
		events.push({
			tick: state.tick,
			type: "storm",
			text: `the vice closes to ${state.stormInset}`,
		});
	}
	if (state.tick === state.surgeTick) {
		for (const t of state.tanks) t.cooldown = 0;
		events.push({
			tick: state.tick,
			type: "surge",
			text: "crowd surge: every barrel is hot",
		});
	}
	if (state.jamTick > 0 && state.tick === state.jamTick) {
		for (const t of state.tanks) t.scrambled = Math.max(t.scrambled, 4);
		events.push({
			tick: state.tick,
			type: "jam",
			text: "spectator jam: overlays white out",
		});
	}
	if (state.dropTick > 0 && state.tick === state.dropTick) {
		placeCrates(state, worldRng, 1);
		events.push({
			tick: state.tick,
			type: "drop",
			text: "a crate falls from the stands",
		});
	}
	for (const tank of state.tanks) {
		if (!tank.alive) continue;
		if (state.mode === "vice" && inStorm(state, tank.x, tank.y) && state.tick % 3 === 0) {
			hitTank(state, tank, "storm", events, 1);
		}
		if (state.mode === "beacon" && isBeaconCell(state, tank.x, tank.y)) {
			tank.score += 1;
			if (tank.score % 3 === 0 || tank.score >= BEACON_WIN) {
				events.push({
					tick: state.tick,
					type: "score",
					tankId: tank.id,
					text: `${tank.name} holds the beacon (${tank.score})`,
				});
			}
		}
		const crateIdx = state.crates.findIndex((c) => c.x === tank.x && c.y === tank.y);
		if (crateIdx >= 0) {
			tank.overcharge = 1;
			state.crates.splice(crateIdx, 1);
			events.push({
				tick: state.tick,
				type: "crate",
				tankId: tank.id,
				text: `${tank.name} overcharges the next round`,
			});
		}
	}
}

function checkEnd(state, events) {
	const living = state.tanks.filter((t) => t.alive);
	if (state.mode === "beacon") {
		const byScore = [...state.tanks].sort((a, b) => b.score - a.score || b.kills - a.kills || a.slot - b.slot);
		if (byScore[0] && byScore[0].score >= BEACON_WIN) {
			state.phase = "over";
			state.winnerId = byScore[0].id;
			events.push({
				tick: state.tick,
				type: "win",
				tankId: byScore[0].id,
				text: `${byScore[0].name} owns the beacon`,
			});
			return;
		}
	}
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
	if (living.length === 0 || state.tick >= tickCap(state)) {
		state.phase = "over";
		const ranked = [...state.tanks].sort(
			(a, b) => b.score - a.score || b.kills - a.kills || b.hp - a.hp || a.slot - b.slot,
		);
		state.winnerId = ranked[0] && ranked[0].alive ? ranked[0].id : ranked[0] ? ranked[0].id : null;
		if (living.length === 0) state.winnerId = ranked[0] ? ranked[0].id : null;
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
 * @param {() => number} [worldRng]
 */
export function applyActions(state, actions, worldRng = () => 0.5) {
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
		if (tank.scrambled > 0) tank.scrambled -= 1;
		let move = action.move;
		const stride = state.mode === "vice" ? 1 : tank.kit.moveEvery;
		if (stride > 1) {
			tank.moveWait += 1;
			if (tank.moveWait % stride !== 0) move = "stay";
		}
		tank.lastMove = move;
		if (action.fire && tank.cooldown === 0) fireKit(state, tank, events, hitTank);
		if (move !== "stay") {
			const d = DIRS[move];
			desired.set(tank.id, { x: tank.x + d.x, y: tank.y + d.y });
		} else {
			desired.set(tank.id, { x: tank.x, y: tank.y });
		}
	}

	stepBullets(state, events, hitTank);
	stepArcs(state, events, hitTank);
	resolveMoves(state, desired);
	stepMines(state, events, hitTank);

	for (const b of state.bullets) {
		if (!b.alive) continue;
		const here = occupant(state, b.x, b.y, b.ownerId);
		if (here) {
			b.alive = false;
			hitTank(state, here, b.ownerId, events, 1);
		}
	}
	state.bullets = state.bullets.filter((b) => b.alive);

	for (const tank of state.tanks) {
		if (tank.cooldown > 0) tank.cooldown -= 1;
	}

	applyMode(state, events, worldRng);
	checkEnd(state, events);
	return events;
}

export function fingerprint(state) {
	const tanks = state.tanks
		.map(
			(t) =>
				`${t.id}:${t.x},${t.y},${t.dir},${t.hp},${t.alive ? 1 : 0},${t.kills},${t.score},${t.scrambled}`,
		)
		.join("|");
	const bullets = state.bullets
		.filter((b) => b.alive)
		.map((b) => `${b.x},${b.y},${b.dir},${b.kind},${b.ownerId}`)
		.join("|");
	const mines = state.mines.map((m) => `${m.x},${m.y},${m.ownerId}`).join("|");
	const crates = state.crates.map((c) => `${c.x},${c.y}`).join("|");
	const bricks = state.grid.flat().join("");
	return `${state.tick};${state.mode};${state.stormInset};${state.phase};${state.winnerId || "-"};${tanks};${bullets};${mines};${crates};${bricks}`;
}

export function cloneState(state) {
	return structuredClone(state);
}

/**
 * @param {object} opts
 * @param {number} [opts.seed]
 * @param {string} [opts.mode]
 * @param {number} [opts.jamTick]
 * @param {ReturnType<typeof mapForMode>} [opts.map]
 * @param {import('../bots/types.js').Bot[]} opts.bots
 */
export function createMatch({ seed = 1, mode, jamTick = 0, map, bots }) {
	if (!bots || bots.length < 2) throw new Error("need at least two bots");
	const parsed = parseMode(mode, seed);
	const board = map || mapForMode(parsed.id);
	const n = Math.min(bots.length, board.spawns.length);
	const rng = mulberry32(seed >>> 0);
	const spawns = board.spawns.slice();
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
		const kit = kitFor(bot);
		if (parsed.id === "vice" && kit.ammo === "arc") kit.hp += 1;
		tanks.push({
			id: `t${i}`,
			slot: i,
			botId: bot.id,
			name: bot.name,
			title: bot.title,
			motto: bot.motto,
			color: kit.color || bot.color,
			kit,
			x: spawn.x,
			y: spawn.y,
			dir: faceSpawn(spawn, board.width, board.height),
			hp: kit.hp,
			maxHp: kit.hp,
			cooldown: 0,
			alive: true,
			kills: 0,
			score: 0,
			scrambled: 0,
			overcharge: 0,
			moveWait: 0,
			lastMove: "stay",
			intent: {
				label: "deployed",
				reason: `${bot.name} takes the field`,
				aimId: null,
				path: [],
			},
		});
	}

	const streams = bots.slice(0, n).map((_, i) => mulberry32((seed >>> 0) + (i + 1) * 9973));
	const worldRng = mulberry32((seed >>> 0) ^ 0x9e3779b9);

	const state = {
		seed: seed >>> 0,
		tick: 0,
		phase: "running",
		winnerId: null,
		mode: parsed.id,
		stormInset: 0,
		surgeTick: 40 + ((seed >>> 0) % 23),
		jamTick: Number(jamTick) | 0,
		dropTick: 52 + ((seed >>> 0) % 19),
		grid: board.grid.map((row) => row.slice()),
		width: board.width,
		height: board.height,
		tanks,
		bullets: [],
		arcs: [],
		mines: [],
		crates: [],
		nextBulletId: 1,
	};

	placeCrates(state, worldRng, parsed.id === "fog" ? 4 : 2);

	return {
		state,
		bots: bots.slice(0, n),
		streams,
		worldRng,
		events: [
			{
				tick: 0,
				type: "start",
				text: `${parsed.title} · seed ${seed >>> 0} · ${tanks.map((t) => t.name).join(" vs ")}`,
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
	const produced = applyActions(match.state, actions, match.worldRng);
	match.events.push(...produced);
	return produced;
}

export function runToEnd(match, maxTicks) {
	const cap = maxTicks == null ? tickCap(match.state) : maxTicks;
	while (match.state.phase === "running" && match.state.tick < cap) {
		stepMatch(match);
	}
	if (match.state.phase === "running") checkEnd(match.state, match.events);
	return summarize(match);
}

export function summarize(match) {
	const winner = match.state.tanks.find((t) => t.id === match.state.winnerId);
	const log = match.events.map((e) => `${e.tick}\t${e.type}\t${e.text}`).join("\n");
	return {
		seed: match.state.seed,
		mode: match.state.mode,
		ticks: match.state.tick,
		phase: match.state.phase,
		winnerId: match.state.winnerId,
		winnerName: winner ? winner.name : null,
		winnerBot: winner ? winner.botId : null,
		fingerprint: fingerprint(match.state),
		eventHash: fnv1a(log),
		tanks: match.state.tanks.map((t) => ({
			id: t.id,
			name: t.name,
			botId: t.botId,
			alive: t.alive,
			hp: t.hp,
			kills: t.kills,
			score: t.score,
			x: t.x,
			y: t.y,
		})),
		events: match.events,
	};
}
