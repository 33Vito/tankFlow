const MAX_PARTICLES = 220;

/** @type {{x:number,y:number,vx:number,vy:number,life:number,max:number,color:string,size:number,kind:string}[]} */
let particles = [];
let shake = 0;
let slowUntil = 0;
let focus = null;
let trails = [];

export function reduceMotionOn() {
	return (
		typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

export function ingestEvents(events, state, now, reduce) {
	for (const e of events) {
		const color = colorFor(state, e.tankId || e.targetId);
		if (e.type === "shot" || e.type === "beam" || e.type === "arc") {
			burst(e, state, color, reduce ? 4 : 14, 0.9);
			if (!reduce) shake = Math.max(shake, 0.35);
		}
		if (e.type === "hit") {
			burst(e, state, color, reduce ? 6 : 22, 1.4);
			if (!reduce) shake = Math.max(shake, 0.7);
		}
		if (e.type === "kill" || e.type === "blast") {
			burst(e, state, "#fff4c2", reduce ? 8 : 36, 2.1);
			if (!reduce) {
				shake = Math.max(shake, 1.4);
				slowUntil = now + 720;
				focus = { x: e.x, y: e.y, until: now + 900 };
			}
		}
		if (e.type === "brick") burst(e, state, "#8fd4ff", reduce ? 3 : 10, 0.8);
		if (e.type === "emp" || e.type === "jam") {
			burst(e, state, "#d24bff", reduce ? 6 : 18, 1.2);
		}
		if (e.type === "crate" || e.type === "surge") burst(e, state, "#ffe08a", reduce ? 4 : 12, 1);
		if (e.type === "win") {
			burst(e, state, color, reduce ? 10 : 40, 2.4);
			if (!reduce) slowUntil = now + 1100;
		}
	}
}

export function cheer(state, now, reduce) {
	const living = state.tanks.filter((t) => t.alive);
	for (const t of living) burst({ x: t.x, y: t.y }, state, t.color, reduce ? 6 : 20, 1.6);
	if (!reduce) shake = Math.max(shake, 1.1);
	void now;
}

function burst(e, state, color, count, power) {
	const tank = e.tankId ? state.tanks.find((t) => t.id === e.tankId) : null;
	const x = (e.x ?? tank?.x ?? 0) + 0.5;
	const y = (e.y ?? tank?.y ?? 0) + 0.5;
	for (let i = 0; i < count; i += 1) {
		if (particles.length >= MAX_PARTICLES) particles.shift();
		const a = Math.random() * Math.PI * 2;
		const s = (0.4 + Math.random()) * power * 0.08;
		particles.push({
			x,
			y,
			vx: Math.cos(a) * s,
			vy: Math.sin(a) * s,
			life: 1,
			max: 0.35 + Math.random() * 0.45,
			color,
			size: 1.2 + Math.random() * 2.4 * power,
			kind: power > 1.8 ? "spark" : "dust",
		});
	}
}

function colorFor(state, id) {
	const t = state.tanks.find((x) => x.id === id);
	return t ? t.color : "#ffffff";
}

export function stepFx(dt, reduce) {
	if (reduce) {
		particles = [];
		shake *= 0.5;
		return;
	}
	const k = dt / 16.6;
	for (const p of particles) {
		p.x += p.vx * k;
		p.y += p.vy * k;
		p.vy += 0.001 * k;
		p.life -= k / (p.max * 60);
	}
	particles = particles.filter((p) => p.life > 0);
	shake *= Math.pow(0.86, k);
	if (shake < 0.02) shake = 0;
	trails = trails.filter((t) => t.life > 0);
	for (const t of trails) t.life -= k * 0.08;
}

const lastTrail = new Map();

export function pushTrail(tank) {
	const key = `${tank.x},${tank.y}`;
	if (lastTrail.get(tank.id) === key) return;
	lastTrail.set(tank.id, key);
	trails.push({ x: tank.x + 0.5, y: tank.y + 0.5, color: tank.color, life: 1 });
	if (trails.length > 80) trails.shift();
}

export function getFx(now) {
	return {
		particles,
		trails,
		shake,
		slow: now < slowUntil,
		focus: focus && now < focus.until ? focus : null,
	};
}

export function resetFx() {
	particles = [];
	trails = [];
	shake = 0;
	slowUntil = 0;
	focus = null;
	lastTrail.clear();
}
