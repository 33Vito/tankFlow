#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const puppeteerUrl =
	process.env.PUPPETEER_MODULE ||
	"/tmp/tf-verify/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js";
const { default: puppeteer } = await import(puppeteerUrl);

const BASE = process.env.TANKFLOW_URL || "http://127.0.0.1:4173/?seed=42";
const OUT = process.env.TANKFLOW_SHOTS || "/opt/cursor/artifacts";
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome-stable";
fs.mkdirSync(OUT, { recursive: true });

const ANDROID_UA =
	"Mozilla/5.0 (Linux; Android 14; Pixel Fold) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const VIEWPORTS = [
	{ name: "cover_412x915", width: 412, height: 915, deviceScaleFactor: 2.5 },
	{ name: "cover_360x800", width: 360, height: 800, deviceScaleFactor: 2.75 },
	{ name: "inner_884x1104", width: 884, height: 1104, deviceScaleFactor: 2.25 },
	{ name: "inner_1104x884", width: 1104, height: 884, deviceScaleFactor: 2.25 },
	{ name: "inner_768x840", width: 768, height: 840, deviceScaleFactor: 2.25 },
];

function mobile(vp) {
	return {
		width: vp.width,
		height: vp.height,
		deviceScaleFactor: vp.deviceScaleFactor,
		isMobile: true,
		hasTouch: true,
	};
}

const browser = await puppeteer.launch({
	executablePath: CHROME,
	headless: true,
	args: ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars"],
});

const page = await browser.newPage();
await page.setCacheEnabled(false);
await page.setUserAgent(ANDROID_UA);
page.setDefaultTimeout(20000);
const errors = [];
page.on("pageerror", (err) => errors.push(String(err)));

async function measure(label) {
	return page.evaluate((labelName) => {
		const doc = document.documentElement;
		const canvas = document.getElementById("arena");
		const canvasRect = canvas.getBoundingClientRect();
		const stick = document.getElementById("stick");
		const controls = [...document.querySelectorAll("button, select, input")];
		const minTouch = Math.min(
			...controls.map((el) => {
				const r = el.getBoundingClientRect();
				if (r.width === 0 || r.height === 0) return 999;
				return Math.min(r.width, r.height);
			}),
		);
		const overflowX = Math.ceil(doc.scrollWidth - window.innerWidth);
		const overflowY = Math.ceil(doc.scrollHeight - window.innerHeight);
		const inViewX = canvasRect.left >= -1 && canvasRect.right <= window.innerWidth + 1;
		const inViewY = canvasRect.top >= -1 && canvasRect.bottom <= window.innerHeight + 1;
		return {
			label: labelName,
			inner: { w: window.innerWidth, h: window.innerHeight },
			dpr: window.devicePixelRatio,
			overflowX,
			overflowY,
			minTouch,
			canvas: {
				cssW: Math.round(canvasRect.width),
				cssH: Math.round(canvasRect.height),
				bufW: canvas.width,
				bufH: canvas.height,
				top: Math.round(canvasRect.top),
				left: Math.round(canvasRect.left),
				bottom: Math.round(canvasRect.bottom),
				right: Math.round(canvasRect.right),
			},
			inViewX,
			inViewY,
			stickVisible: Boolean(stick && !stick.hidden),
			status: document.getElementById("status")?.textContent || "",
			cards: document.querySelectorAll(".card").length,
		};
	}, label);
}

function failReasons(m, { wantStick = false } = {}) {
	const reasons = [];
	if (m.overflowX > 1) reasons.push(`overflowX ${m.overflowX}`);
	if (m.minTouch < 44) reasons.push(`minTouch ${m.minTouch}`);
	if (!m.inViewX) reasons.push("canvas clips horizontally");
	if (!m.inViewY) reasons.push("canvas not fully in viewport");
	if (m.canvas.cssW < 120 || m.canvas.cssH < 120) reasons.push("canvas too small");
	if (Math.abs(m.canvas.cssW - m.canvas.cssH) > 3) reasons.push("canvas not square");
	const expectedBufW = Math.round(m.canvas.cssW * m.dpr);
	if (Math.abs(m.canvas.bufW - expectedBufW) > 2) reasons.push(`dpr buffer ${m.canvas.bufW} vs ${expectedBufW}`);
	if (m.cards !== 4) reasons.push(`cards ${m.cards}`);
	if (wantStick && !m.stickVisible) reasons.push("pilot stick hidden");
	if (!wantStick && m.stickVisible) reasons.push("pilot stick shown without pilot");
	return reasons;
}

const report = { errors, viewports: [], liveResize: null, pilot: null };
let failed = false;

await page.setViewport(mobile(VIEWPORTS[0]));
await page.goto(BASE, { waitUntil: "networkidle0" });
await page.waitForSelector(".card h2");
await new Promise((r) => setTimeout(r, 900));
await page.click("#toggle");
const pausedTick = await page.evaluate(
	() => Number((document.getElementById("status").textContent.match(/tick (\d+)/) || [])[1] || 0),
);
const pausedSeed = await page.$eval("#seed", (el) => el.value);
for (const vp of VIEWPORTS) {
	await page.setViewport(mobile(vp));
	await new Promise((r) => setTimeout(r, 250));
	const mid = await measure(`paused_${vp.name}`);
	const midReasons = failReasons(mid);
	const tickNow = Number((mid.status.match(/tick (\d+)/) || [])[1] || 0);
	if (tickNow !== pausedTick) midReasons.push(`tick reset ${pausedTick} -> ${tickNow}`);
	if (mid.cards !== 4) midReasons.push("roster lost on resize");
	report.viewports.push({ ...mid, reasons: midReasons, paused: true });
	if (midReasons.length) failed = true;
	console.log(`paused-resize ${vp.name} tick ${tickNow} ${midReasons.join("; ") || "ok"}`);
}
await page.click("#toggle");

for (const vp of VIEWPORTS) {
	await page.setViewport(mobile(vp));
	await new Promise((r) => setTimeout(r, 350));
	const m = await measure(vp.name);
	const reasons = failReasons(m);
	const shot = path.join(OUT, `fold_${vp.name}.png`);
	await page.screenshot({ path: shot, fullPage: false });
	await page.screenshot({ path: path.join(OUT, `fold_${vp.name}_full.png`), fullPage: true });
	report.viewports.push({ ...m, reasons, shot });
	if (reasons.length) failed = true;
	console.log(`${vp.name} overflowX=${m.overflowX} minTouch=${m.minTouch} canvas=${m.canvas.cssW}x${m.canvas.cssH} buf=${m.canvas.bufW}x${m.canvas.bufH} dpr=${m.dpr} ${m.status} ${reasons.join("; ") || "ok"}`);
}

const before = await page.evaluate(() => ({
	status: document.getElementById("status").textContent,
	tick: Number((document.getElementById("status").textContent.match(/tick (\d+)/) || [])[1] || 0),
	seed: document.getElementById("seed").value,
	fingerprint: window.__matchFingerprint || null,
}));

const seedAtStart = await page.$eval("#seed", (el) => el.value);
for (const vp of VIEWPORTS) {
	await page.setViewport(mobile(vp));
	await new Promise((r) => setTimeout(r, 220));
}
await new Promise((r) => setTimeout(r, 400));
const after = await page.evaluate(() => ({
	status: document.getElementById("status").textContent,
	tick: Number((document.getElementById("status").textContent.match(/tick (\d+)/) || [])[1] || 0),
	seed: document.getElementById("seed").value,
}));
const liveReasons = [];
if (after.seed !== seedAtStart) liveReasons.push("seed changed on resize");
if (after.tick < before.tick) liveReasons.push("tick went backwards");
const liveLast = await measure("after_live_resize");
liveReasons.push(...failReasons(liveLast));
report.liveResize = { before, after, liveLast, reasons: liveReasons };
if (liveReasons.length) failed = true;
console.log(`live-resize seed ${after.seed} tick ${before.tick} -> ${after.tick} ${liveReasons.join("; ") || "ok"}`);

const pilotUrl = BASE.includes("?") ? `${BASE}&loadout=pilot,hunter,baiter,oracle` : `${BASE}?loadout=pilot,hunter,baiter,oracle`;
await page.setViewport(mobile(VIEWPORTS[1]));
await page.goto(pilotUrl.replace("seed=42&loadout", "seed=42&loadout"), { waitUntil: "networkidle0" });
await page.waitForSelector("#stick");
await page.waitForFunction(() => !document.getElementById("stick").hidden);
const pilotMeasure = await measure("pilot_360");
await page.$eval("[data-fire]", (el) => {
	el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
});
await page.$eval('[data-dir="N"]', (el) => {
	el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 2 }));
});
await new Promise((r) => setTimeout(r, 120));
const pilotReasons = failReasons(pilotMeasure, { wantStick: true });
const stickShot = path.join(OUT, "fold_pilot_stick_360x800.png");
await page.screenshot({ path: stickShot, fullPage: true });
report.pilot = { ...pilotMeasure, reasons: pilotReasons, shot: stickShot };
if (pilotReasons.length) failed = true;
console.log(`pilot stick ${pilotMeasure.stickVisible} ${pilotReasons.join("; ") || "ok"}`);

if (errors.length) {
	failed = true;
	console.log(`page errors: ${errors.join(" | ")}`);
}

fs.writeFileSync(path.join(OUT, "foldable-report.json"), JSON.stringify(report, null, 2));
await browser.close();
if (failed) {
	console.error("foldable-check failed");
	process.exit(1);
}
console.log("foldable-check passed");
