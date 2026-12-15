#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const puppeteerUrl =
	process.env.PUPPETEER_MODULE ||
	"/tmp/tf-verify/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js";
const { default: puppeteer } = await import(puppeteerUrl);

const BASE = process.env.TANKFLOW_URL || "http://127.0.0.1:4173/";
const OUT = process.env.TANKFLOW_SHOTS || "/opt/cursor/artifacts";
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome-stable";
fs.mkdirSync(OUT, { recursive: true });

const ANDROID_UA =
	"Mozilla/5.0 (Linux; Android 14; Pixel Fold) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const MODES = ["shatter", "vice", "beacon", "fog"];
const SIZES = [
	{ name: "outer_360x800", width: 360, height: 800, deviceScaleFactor: 2.75 },
	{ name: "outer_412x915", width: 412, height: 915, deviceScaleFactor: 2.5 },
	{ name: "inner_884x1104", width: 884, height: 1104, deviceScaleFactor: 2.25 },
	{ name: "inner_1104x884", width: 1104, height: 884, deviceScaleFactor: 2.25 },
];

const browser = await puppeteer.launch({
	executablePath: CHROME,
	headless: true,
	args: ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars"],
});
const page = await browser.newPage();
await page.setCacheEnabled(false);
await page.setUserAgent(ANDROID_UA);
page.setDefaultTimeout(25000);
const errors = [];
page.on("pageerror", (err) => errors.push(String(err)));

function mobile(vp) {
	return {
		width: vp.width,
		height: vp.height,
		isMobile: true,
		hasTouch: true,
		deviceScaleFactor: vp.deviceScaleFactor,
	};
}

const played = [];

for (const mode of MODES) {
	for (const vp of SIZES) {
		await page.setViewport(mobile(vp));
		const url = `${BASE}?seed=42&mode=${mode}`;
		await page.goto(url, { waitUntil: "networkidle0" });
		await page.waitForSelector(".card h2");
		await new Promise((r) => setTimeout(r, 1400));
		const shot = path.join(OUT, `mode_${mode}_${vp.name}.png`);
		await page.screenshot({ path: shot, fullPage: false });
		const status = await page.$eval("#status", (el) => el.textContent);
		console.log(`${mode} ${vp.name} ${status} -> ${shot}`);
	}
}

await page.setViewport(mobile(SIZES[2]));
for (const mode of MODES) {
	await page.goto(`${BASE}?seed=7&mode=${mode}`, { waitUntil: "networkidle0" });
	await page.waitForSelector(".card h2");
	for (let i = 0; i < 8; i += 1) {
		await page.click("#step");
		await new Promise((r) => setTimeout(r, 40));
	}
	const after = await page.evaluate(() => ({
		status: document.getElementById("status").textContent,
		feed: [...document.querySelectorAll("#feed li")].slice(0, 4).map((li) => li.textContent),
		intents: [...document.querySelectorAll(".card .intent")].map((el) => el.textContent),
		tick: Number((document.getElementById("status").textContent.match(/tick (\d+)/) || [])[1] || 0),
		overflowX: Math.ceil(document.documentElement.scrollWidth - window.innerWidth),
	}));
	played.push({ mode, ...after });
	await page.screenshot({ path: path.join(OUT, `play_${mode}_inner.png`), fullPage: false });
	console.log(`played ${mode} tick ${after.tick} overflowX=${after.overflowX}`);
}

const rates = fs.readFileSync(new URL("../docs/win-rates.md", import.meta.url), "utf8");
const html = `<!doctype html><meta charset="utf-8"><title>Win rates</title>
<style>
body{font:16px/1.4 ui-monospace,monospace;background:#05060b;color:#f4f7fb;padding:24px}
h1{color:#ffc400}
table{border-collapse:collapse;width:100%}
td,th{border:1px solid #2a3344;padding:8px 10px;text-align:right}
th:first-child,td:first-child{text-align:left}
.vex{color:#ff2d2d}.mira{color:#00f5c8}.rook{color:#ffc400}.nox{color:#d24bff}
</style>
<pre>${rates.replaceAll("<", "&lt;")}</pre>`;
const ratesPath = path.join(OUT, "win-rates.html");
fs.writeFileSync(ratesPath, html);
await page.setViewport({ width: 900, height: 640, deviceScaleFactor: 2 });
await page.goto("file://" + ratesPath, { waitUntil: "networkidle0" });
await page.screenshot({ path: path.join(OUT, "win_rates_table.png"), fullPage: true });

fs.writeFileSync(path.join(OUT, "mode-shots-report.json"), JSON.stringify({ errors, played }, null, 2));
await browser.close();
if (errors.length) {
	console.error(errors.join("\n"));
	process.exit(1);
}
console.log("mode-shots ok");
