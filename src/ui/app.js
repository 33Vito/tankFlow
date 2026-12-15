import { CATALOG, DEFAULT_LOADOUT, instantiate } from "../bots/registry.js";
import { createMatch, fingerprint, stepMatch } from "../sim/engine.js";
import { MODE_IDS, MODES, parseMode } from "../sim/modes.js";
import { cheer, getFx, ingestEvents, reduceMotionOn, resetFx, stepFx } from "./fx.js";
import { drawArena, hitTank } from "./render.js";

const keys = new Set();
const stickMove = new Set();
let stickFire = false;
const params = new URLSearchParams(location.search);
const seedInput = document.getElementById("seed");
const rosterEl = document.getElementById("roster");
const feedEl = document.getElementById("feed");
const calloutEl = document.getElementById("callout");
const statusEl = document.getElementById("status");
const canvas = document.getElementById("arena");
const speedEl = document.getElementById("speed");
const slotsEl = document.getElementById("slots");
const toggleEl = document.getElementById("toggle");
const stickEl = document.getElementById("stick");
const chromeEl = document.querySelector(".chrome");
const headerEl = document.querySelector(".top");
const modesEl = document.getElementById("modes");
const bookEl = document.getElementById("book");
const oddsEl = document.getElementById("odds");

let loadout = parseLoadout(params.get("loadout"));
let seed = Number(params.get("seed") || seedInput.value || 42) || 42;
let mode = parseMode(params.get("mode"), seed).id;
let callId = params.get("call") || "";
let jamTick = Number(params.get("jam") || 0) || 0;
seedInput.value = String(seed);

let match = boot(seed, loadout, mode, jamTick);
let playing = true;
let selectedId = match.state.tanks[0]?.id || null;
let layout = { cell: 32, ox: 0, oy: 0 };
let acc = 0;
let last = performance.now();
window.__matchFingerprint = fingerprint(match.state);

function parseLoadout(raw) {
	if (!raw) return DEFAULT_LOADOUT.slice();
	const ids = raw.split(",").map((s) => s.trim()).filter(Boolean);
	if (ids.length !== 4) return DEFAULT_LOADOUT.slice();
	const known = new Set(CATALOG.map((c) => c.id));
	if (ids.some((id) => !known.has(id))) return DEFAULT_LOADOUT.slice();
	return ids;
}

function getCommand() {
	let move = "stay";
	if (stickMove.has("N") || keys.has("ArrowUp") || keys.has("w") || keys.has("W")) move = "N";
	else if (stickMove.has("E") || keys.has("ArrowRight") || keys.has("d") || keys.has("D")) move = "E";
	else if (stickMove.has("S") || keys.has("ArrowDown") || keys.has("s") || keys.has("S")) move = "S";
	else if (stickMove.has("W") || keys.has("ArrowLeft") || keys.has("a") || keys.has("A")) move = "W";
	return { move, fire: stickFire || keys.has(" ") || keys.has("Spacebar") };
}

function boot(nextSeed, nextLoadout, nextMode, nextJam) {
	const bots = instantiate(nextLoadout, { seed: nextSeed, getCommand });
	return createMatch({ seed: nextSeed, bots, mode: nextMode, jamTick: nextJam });
}

function dpr() {
	const raw = window.devicePixelRatio || 1;
	return Math.min(Math.max(raw, 1), 3);
}

function syncViewportVar() {
	const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
	const headerH = headerEl ? headerEl.getBoundingClientRect().height : 0;
	const chromeH = chromeEl ? chromeEl.getBoundingClientRect().height : 0;
	document.documentElement.style.setProperty("--vvh", `${Math.round(h)}px`);
	document.documentElement.style.setProperty("--header-h", `${Math.round(headerH)}px`);
	document.documentElement.style.setProperty("--chrome-h", `${Math.max(72, Math.round(chromeH))}px`);
}

function resize() {
	syncViewportVar();
	const scale = dpr();
	const box = canvas.getBoundingClientRect();
	const w = Math.max(160, Math.round(box.width * scale));
	const h = Math.max(160, Math.round(box.height * scale));
	if (canvas.width !== w) canvas.width = w;
	if (canvas.height !== h) canvas.height = h;
}

function liveOdds() {
	const living = match.state.tanks.filter((t) => t.alive);
	const weight = match.state.tanks.map((t) => {
		const w = t.alive ? t.hp * 2 + t.score + t.kills * 3 + 1 : 0.15;
		return { id: t.id, name: t.name, color: t.color, w, alive: t.alive };
	});
	const sum = weight.reduce((a, b) => a + b.w, 0) || 1;
	return weight.map((row) => ({
		...row,
		pct: row.w / sum,
		odds: row.alive ? Math.max(1.1, (sum / Math.max(row.w, 0.15)).toFixed(2)) : "OUT",
	}));
}

function paint(now = performance.now()) {
	layout = drawArena(canvas, match.state, {
		selectedId,
		dpr: dpr(),
		now,
		callId,
	});
	renderRoster();
	renderFeed();
	renderBook();
	const lastEvent = match.events[match.events.length - 1];
	calloutEl.textContent = lastEvent ? lastEvent.text : "";
	const winner = match.state.tanks.find((t) => t.id === match.state.winnerId);
	const called = winner && callId && winner.id === callId;
	if (match.state.phase === "over") {
		playing = false;
		toggleEl.textContent = "Rematch";
		statusEl.textContent = `seed ${match.state.seed} · ${match.state.mode} · tick ${match.state.tick} · ${winner ? winner.name + " wins" : "draw"}${called ? " · you called it" : ""}`;
	} else {
		statusEl.textContent = `seed ${match.state.seed} · ${match.state.mode} · tick ${match.state.tick}`;
	}
	window.__matchFingerprint = fingerprint(match.state);
}

function renderModes() {
	modesEl.innerHTML = MODE_IDS.map((id) => {
		const m = MODES[id];
		return `<option value="${id}" ${id === mode ? "selected" : ""} title="${m.blurb}">${m.title}</option>`;
	}).join("");
}

function renderSlots() {
	slotsEl.innerHTML = loadout
		.map((id, i) => {
			const options = CATALOG.map(
				(c) => `<option value="${c.id}" ${c.id === id ? "selected" : ""}>${c.id}</option>`,
			).join("");
			return `<label class="field">Slot ${i + 1}<select data-slot="${i}">${options}</select></label>`;
		})
		.join("");
	stickEl.hidden = !loadout.includes("pilot");
	resize();
}

function rosterKey() {
	return `${match.state.seed}:${mode}:${loadout.join(",")}:${match.state.tanks.map((t) => t.id).join(",")}`;
}

function renderRoster() {
	if (rosterEl.dataset.key !== rosterKey()) {
		rosterEl.dataset.key = rosterKey();
		rosterEl.innerHTML = match.state.tanks
			.map((t) => {
				return `<article class="card" style="--card:${t.color}" data-id="${t.id}">
				<header>
					<h2></h2>
					<span class="title"></span>
				</header>
				<p class="motto"></p>
				<p class="kit"></p>
				<p class="intent"></p>
				<div class="hp"></div>
			</article>`;
			})
			.join("");
		for (const t of match.state.tanks) {
			const card = rosterEl.querySelector(`[data-id="${t.id}"]`);
			card.querySelector("h2").textContent = t.name;
			card.querySelector(".title").textContent = t.title;
			card.querySelector(".motto").textContent = t.motto;
			card.querySelector(".kit").textContent = `${t.kit.weapon} · hull ${t.kit.scale.toFixed(2)} · hp ${t.maxHp}`;
			card.querySelector(".hp").innerHTML = Array.from({ length: t.maxHp }, () => "<i></i>").join("");
		}
	}
	for (const t of match.state.tanks) {
		const card = rosterEl.querySelector(`[data-id="${t.id}"]`);
		card.classList.toggle("on", t.id === selectedId);
		card.querySelector(".intent").textContent = t.alive
			? `${t.intent.label}. ${t.intent.reason}`
			: `down. ${t.kills} kills · score ${t.score}`;
		card.querySelectorAll(".hp i").forEach((pip, n) => {
			pip.classList.toggle("on", n < t.hp);
		});
	}
}

function renderFeed() {
	const rows = match.events.filter((e) => e.type !== "intent" || e.tick % 6 === 0).slice(-18).reverse();
	feedEl.innerHTML = rows
		.map((e) => `<li><span class="tick">${e.tick}</span>${escapeHtml(e.text)}</li>`)
		.join("");
}

function renderBook() {
	const rows = liveOdds();
	oddsEl.innerHTML = rows
		.map(
			(row) =>
				`<button type="button" data-call="${row.id}" class="${callId === row.id ? "on" : ""}" style="--card:${row.color}">${row.name} ${row.odds === "OUT" ? "OUT" : `${row.odds}x`}</button>`,
		)
		.join("");
}

function escapeHtml(text) {
	return String(text)
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}

function restart(nextSeed = seed, nextLoadout = loadout, nextMode = mode, nextJam = jamTick) {
	seed = nextSeed >>> 0;
	loadout = nextLoadout.slice();
	mode = parseMode(nextMode, seed).id;
	jamTick = Number(nextJam) | 0;
	seedInput.value = String(seed);
	resetFx();
	match = boot(seed, loadout, mode, jamTick);
	selectedId = match.state.tanks[0]?.id || null;
	playing = true;
	toggleEl.textContent = "Pause";
	renderSlots();
	renderModes();
	writeUrl();
}

function writeUrl() {
	const next = new URL(location.href);
	next.searchParams.set("seed", String(seed));
	next.searchParams.set("loadout", loadout.join(","));
	next.searchParams.set("mode", mode);
	if (callId) next.searchParams.set("call", callId);
	else next.searchParams.delete("call");
	if (jamTick) next.searchParams.set("jam", String(jamTick));
	else next.searchParams.delete("jam");
	history.replaceState(null, "", next);
}

function tick(now) {
	const dt = Math.min(48, now - last);
	last = now;
	const fx = getFx(now);
	const slow = fx.slow && !reduceMotionOn() ? 0.28 : 1;
	const ms = 95 / (Number(speedEl.value || 1) * slow);
	stepFx(dt, reduceMotionOn());
	if (playing && match.state.phase === "running") {
		acc += dt;
		while (acc >= ms && match.state.phase === "running") {
			acc -= ms;
			const produced = stepMatch(match);
			ingestEvents(produced, match.state, now, reduceMotionOn());
		}
	}
	paint(now);
	requestAnimationFrame(tick);
}

rosterEl.addEventListener("click", (ev) => {
	const card = ev.target.closest(".card");
	if (card) selectedId = card.getAttribute("data-id");
});

slotsEl.addEventListener("change", (ev) => {
	const select = ev.target.closest("select[data-slot]");
	if (!select) return;
	const slot = Number(select.getAttribute("data-slot"));
	loadout[slot] = select.value;
	restart(seed, loadout, mode, jamTick);
});

modesEl.addEventListener("change", () => {
	restart(seed, loadout, modesEl.value, jamTick);
});

function onBookClick(ev) {
	const callBtn = ev.target.closest("[data-call]");
	if (callBtn) {
		callId = callBtn.getAttribute("data-call");
		writeUrl();
		paint();
		return;
	}
	if (ev.target.closest("[data-cheer]")) {
		cheer(match.state, performance.now(), reduceMotionOn());
		return;
	}
	if (ev.target.closest("[data-jam]")) {
		jamTick = match.state.tick + 1;
		match.state.jamTick = jamTick;
		writeUrl();
	}
}

bookEl.addEventListener("click", onBookClick);
chromeEl.addEventListener("click", onBookClick);

canvas.addEventListener("click", (ev) => {
	selectedId = hitTank(match.state, canvas, ev.clientX, ev.clientY, layout) || selectedId;
	paint();
});

toggleEl.addEventListener("click", () => {
	if (match.state.phase === "over") {
		restart(seed, loadout, mode, jamTick);
		return;
	}
	playing = !playing;
	toggleEl.textContent = playing ? "Pause" : "Play";
});

document.getElementById("step").addEventListener("click", () => {
	playing = false;
	toggleEl.textContent = "Play";
	if (match.state.phase === "running") {
		const produced = stepMatch(match);
		ingestEvents(produced, match.state, performance.now(), reduceMotionOn());
	}
	paint();
});

document.getElementById("restart").addEventListener("click", () => restart(seed, loadout, mode, jamTick));
document.getElementById("random").addEventListener("click", () => {
	restart((Math.random() * 0xffffffff) >>> 0, loadout, mode, jamTick);
});
document.getElementById("share").addEventListener("click", async () => {
	writeUrl();
	try {
		await navigator.clipboard.writeText(location.href);
		statusEl.textContent = "link copied";
	} catch {
		statusEl.textContent = location.href;
	}
});
seedInput.addEventListener("change", () => {
	restart(Number(seedInput.value) || 1, loadout, mode, jamTick);
});

window.addEventListener("keydown", (ev) => {
	keys.add(ev.key);
	if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(ev.key)) ev.preventDefault();
});
window.addEventListener("keyup", (ev) => keys.delete(ev.key));

function onViewportChange() {
	resize();
	paint();
}

window.addEventListener("resize", onViewportChange);
window.addEventListener("orientationchange", onViewportChange);
if (window.visualViewport) {
	window.visualViewport.addEventListener("resize", onViewportChange);
}

stickEl.addEventListener("pointerdown", (ev) => {
	const btn = ev.target.closest("[data-dir], [data-fire]");
	if (!btn) return;
	ev.preventDefault();
	if (ev.pointerId != null) {
		try {
			btn.setPointerCapture(ev.pointerId);
		} catch {
			/* synthetic events have no active pointer */
		}
	}
	if (btn.dataset.dir) stickMove.add(btn.dataset.dir);
	if (btn.hasAttribute("data-fire")) stickFire = true;
	btn.classList.add("on");
});

function releaseStick(ev) {
	const btn = ev.target.closest("[data-dir], [data-fire]");
	if (!btn) return;
	if (btn.dataset.dir) stickMove.delete(btn.dataset.dir);
	if (btn.hasAttribute("data-fire")) stickFire = false;
	btn.classList.remove("on");
}

stickEl.addEventListener("pointerup", releaseStick);
stickEl.addEventListener("pointercancel", releaseStick);

renderSlots();
renderModes();
resize();
requestAnimationFrame(tick);
