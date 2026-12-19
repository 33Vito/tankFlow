import { CATALOG, FACTORIES } from "../brains/registry";
import { commentate, commentsAt, type Comment } from "../narrate/commentator";
import { DEFAULT_LOADOUT, createMatch, fingerprint, stepMatch, type PilotCommand } from "../engine/match";
import { runLeague, type LeagueResult } from "../engine/league";
import { MODE_IDS, MODES, parseMode } from "../engine/modes";
import type { Dir, Match, Move } from "../engine/types";
import { drawArena, hitTank, type Layout } from "../render/arena";

type Tab = "arena" | "league" | "guide";

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export function bootApp(): void {
  const params = new URLSearchParams(location.search);
  let seed = Number(params.get("seed") || 42) >>> 0;
  let mode = parseMode(params.get("mode") || "shatter", seed);
  let loadout = (params.get("loadout") || DEFAULT_LOADOUT.join(",")).split(",").filter(Boolean);
  if (loadout.length < 2) loadout = DEFAULT_LOADOUT.slice();
  let jamTick = Number(params.get("jam") || 0) | 0;
  let callId = params.get("call");
  let tab: Tab = (params.get("tab") as Tab) || "arena";
  let match: Match = createMatch({ seed, mode, loadout, jamTick }, FACTORIES);
  let comments: Comment[] = commentate(match.state, match.events, match.brains.map((b) => b.meta));
  let selectedId: string | null = match.state.tanks[0]?.id ?? null;
  let playing = true;
  let speed = 1;
  let overlays = true;
  let acc = 0;
  let last = performance.now();
  let layout: Layout = { cell: 1, ox: 0, oy: 0 };
  let league: LeagueResult | null = null;
  const keys = new Set<string>();
  const stickMove = new Set<Dir>();
  let stickFire = false;

  const app = $("#app");
  app.innerHTML = `
    <div class="app">
      <header class="top">
        <div class="brand">
          <strong>TANKFLOW</strong>
          <h1>Glass Box</h1>
          <p>Named algorithms fight on a seeded grid. Paths, beliefs, forces, and one-line intents stay on the board.</p>
        </div>
        <div class="seedbox">
          <label class="field">Seed <input id="seed" type="number" inputmode="numeric" value="${seed}" /></label>
          <label class="field">Mode <select id="modes" aria-label="Arena mode"></select></label>
          <button id="random" type="button">Random seed</button>
          <button id="share" type="button">Copy link</button>
        </div>
      </header>
      <nav class="tabs" aria-label="Views">
        <button type="button" data-tab="arena">Arena</button>
        <button type="button" data-tab="league">League</button>
        <button type="button" data-tab="guide">Guide</button>
      </nav>
      <main>
        <section class="panel roster" id="roster" aria-label="Competitors"></section>
        <section class="stage">
          <div class="arena-frame"><canvas id="arena" width="640" height="640" aria-label="Arena"></canvas></div>
          <p class="callout" id="callout">Deploying.</p>
        </section>
        <section class="panel feed" aria-label="Glass box">
          <div class="mind" id="mind"></div>
          <h2>Commentary</h2>
          <ol id="feed"></ol>
        </section>
      </main>
      <section class="panel league" id="league" hidden></section>
      <section class="panel" id="guide" hidden></section>
      <div class="chrome">
        <div id="stick" class="stick" hidden>
          <p class="stick-hint">N W E S move. Fire looses a seeker. WASD and Space work too.</p>
          <button type="button" data-dir="N" aria-label="Move north">N</button>
          <button type="button" data-dir="W" aria-label="Move west">W</button>
          <button type="button" data-dir="E" aria-label="Move east">E</button>
          <button type="button" data-dir="S" aria-label="Move south">S</button>
          <button type="button" class="fire" data-fire aria-label="Fire">Fire</button>
        </div>
        <div class="book">
          <div id="odds" class="odds" aria-label="Call the winner"></div>
          <button type="button" id="overlay">Overlays on</button>
          <button type="button" data-jam>Jam overlays</button>
        </div>
        <footer class="deck">
          <button class="primary" id="toggle" type="button">Pause</button>
          <button id="step" type="button">Step</button>
          <button id="restart" type="button">Rematch</button>
          <label class="field">Speed
            <select id="speed">
              <option value="0.5">0.5x</option>
              <option value="1" selected>1x</option>
              <option value="2">2x</option>
              <option value="4">4x</option>
            </select>
          </label>
          <div id="slots" class="slots"></div>
          <div class="grow" id="status">seed ${seed}</div>
        </footer>
      </div>
    </div>
  `;

  const canvas = $<HTMLCanvasElement>("#arena");
  const modesEl = $<HTMLSelectElement>("#modes");
  const seedInput = $<HTMLInputElement>("#seed");
  const slotsEl = $("#slots");
  const rosterEl = $("#roster");
  const feedEl = $("#feed");
  const mindEl = $("#mind");
  const oddsEl = $("#odds");
  const stickEl = $("#stick");
  const statusEl = $("#status");
  const calloutEl = $("#callout");
  const toggleEl = $<HTMLButtonElement>("#toggle");
  const overlayEl = $<HTMLButtonElement>("#overlay");
  const leagueEl = $("#league");
  const guideEl = $("#guide");
  const mainEl = document.querySelector("main") as HTMLElement;
  const chromeEl = document.querySelector(".chrome") as HTMLElement;

  function dpr() {
    return Math.min(2.5, window.devicePixelRatio || 1);
  }

  function resize() {
    const h = window.visualViewport?.height ?? window.innerHeight;
    document.documentElement.style.setProperty("--vvh", `${Math.round(h)}px`);
    const scale = dpr();
    const box = canvas.getBoundingClientRect();
    const w = Math.max(120, Math.round(box.width * scale));
    const hh = Math.max(120, Math.round(box.height * scale));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== hh) canvas.height = hh;
  }

  function writeUrl() {
    const next = new URL(location.href);
    next.searchParams.set("seed", String(seed));
    next.searchParams.set("mode", mode);
    next.searchParams.set("loadout", loadout.join(","));
    next.searchParams.set("tab", tab);
    if (callId) next.searchParams.set("call", callId);
    else next.searchParams.delete("call");
    if (jamTick) next.searchParams.set("jam", String(jamTick));
    else next.searchParams.delete("jam");
    history.replaceState(null, "", next);
  }

  function restart(nextSeed = seed, nextLoadout = loadout, nextMode = mode, nextJam = jamTick) {
    seed = nextSeed >>> 0;
    loadout = nextLoadout.slice();
    mode = parseMode(nextMode, seed);
    jamTick = Number(nextJam) | 0;
    seedInput.value = String(seed);
    match = createMatch({ seed, mode, loadout, jamTick }, FACTORIES);
    comments = commentate(match.state, match.events, match.brains.map((b) => b.meta));
    selectedId = match.state.tanks[0]?.id || null;
    playing = true;
    toggleEl.textContent = "Pause";
    renderSlots();
    renderModes();
    writeUrl();
  }

  function renderModes() {
    modesEl.innerHTML = MODE_IDS.map((id) => `<option value="${id}" ${id === mode ? "selected" : ""}>${MODES[id].title}</option>`).join("");
  }

  function renderSlots() {
    slotsEl.innerHTML = loadout
      .map((id, i) => {
        const options = CATALOG.map((c) => `<option value="${c.id}" ${c.id === id ? "selected" : ""}>${c.name}</option>`).join("");
        return `<label class="field">Slot ${i + 1}<select data-slot="${i}">${options}</select></label>`;
      })
      .join("");
    stickEl.hidden = !loadout.includes("pilot");
    resize();
  }

  function rosterKey() {
    return `${seed}:${mode}:${loadout.join(",")}:${match.state.tanks.map((t) => t.id).join(",")}`;
  }

  function renderRoster() {
    if (rosterEl.dataset.key !== rosterKey()) {
      rosterEl.dataset.key = rosterKey();
      rosterEl.innerHTML = match.state.tanks
        .map((t) => {
          const meta = match.brains[t.slot].meta;
          return `<article class="card" style="--card:${t.color}" data-id="${t.id}">
          <h2>${t.name}</h2>
          <p class="title">${meta.algorithm} · ${meta.title}</p>
          <p class="kit"></p>
          <p class="intent"></p>
          <div class="hp">${Array.from({ length: t.maxHp }, () => "<i></i>").join("")}</div>
        </article>`;
        })
        .join("");
    }
    for (const t of match.state.tanks) {
      const card = rosterEl.querySelector(`[data-id="${t.id}"]`);
      if (!card) continue;
      card.classList.toggle("on", t.id === selectedId);
      const kit = card.querySelector(".kit");
      const intent = card.querySelector(".intent");
      if (kit) kit.textContent = `${t.weapon} · hull ${t.scale.toFixed(2)} · hp ${t.hp}/${t.maxHp}`;
      if (intent) intent.textContent = t.alive ? t.thought.intent : `down · ${t.kills} kills`;
      card.querySelectorAll(".hp i").forEach((pip, n) => pip.classList.toggle("on", n < t.hp));
    }
  }

  function renderMind() {
    const tank = match.state.tanks.find((t) => t.id === selectedId) ?? match.state.tanks[0];
    if (!tank) {
      mindEl.innerHTML = "";
      return;
    }
    const thought = tank.thought;
    const key = `${tank.id}:${thought.intent}:${(thought.options || []).map((o) => `${o.label}${o.score}${o.chosen}`).join(",")}`;
    if (mindEl.dataset.key === key) return;
    mindEl.dataset.key = key;
    const opts = (thought.options || [])
      .map((o) => `<div class="opt ${o.chosen ? "chosen" : ""}"><span>${o.label}</span><span>${o.score}</span></div>`)
      .join("");
    mindEl.innerHTML = `<h2>${tank.name} mind</h2><p>${escapeHtml(thought.intent)}</p>${opts}`;
  }

  function renderFeed() {
    const key = `${match.state.tick}:${match.events.length}`;
    if (feedEl.dataset.key === key) return;
    feedEl.dataset.key = key;
    comments = commentate(match.state, match.events, match.brains.map((b) => b.meta));
    feedEl.innerHTML = commentsAt(comments, match.state.tick)
      .slice()
      .reverse()
      .map((c) => `<li><span class="tick">${c.tick}</span>${escapeHtml(c.text)}</li>`)
      .join("");
  }

  function liveOdds() {
    const rows = match.state.tanks.map((t) => {
      const w = t.alive ? t.hp * 2 + t.score + t.kills * 3 + 1 : 0.15;
      return { id: t.id, name: t.name, color: t.color, w, alive: t.alive };
    });
    const sum = rows.reduce((a, b) => a + b.w, 0) || 1;
    return rows.map((row) => ({ ...row, odds: row.alive ? Math.max(1.1, sum / Math.max(row.w, 0.15)).toFixed(2) : "OUT" }));
  }

  function renderBook() {
    const rows = liveOdds();
    const ids = `${loadout.join(",")}:${rows.map((r) => r.id).join(",")}`;
    if (oddsEl.dataset.key !== ids) {
      oddsEl.dataset.key = ids;
      oddsEl.innerHTML = rows
        .map((row) => `<button type="button" data-call="${row.id}" style="--card:${row.color}"></button>`)
        .join("");
    }
    for (const row of rows) {
      const btn = oddsEl.querySelector(`[data-call="${row.id}"]`);
      if (!btn) continue;
      btn.classList.toggle("on", callId === row.id);
      btn.textContent = `${row.name} ${row.odds === "OUT" ? "OUT" : `${row.odds}x`}`;
    }
  }

  function renderLeague() {
    if (!league) {
      leagueEl.innerHTML = `<p>Running a seeded 1v1 payoff…</p>`;
      league = runLeague({ seeds: [7, 42], mode: "shatter" });
    }
    const ids = league.ids;
    const head = `<tr><th></th>${ids.map((id) => `<th>${id.toUpperCase()}</th>`).join("")}<th>wins</th></tr>`;
    const body = ids
      .map((row) => {
        const cells = ids
          .map((col) => {
            const cell = league!.matrix.find((c) => c.row === row && c.col === col)!;
            if (row === col) return "<td>—</td>";
            const pct = cell.games ? Math.round((cell.wins / cell.games) * 100) : 0;
            return `<td><button type="button" data-watch="${row},${col}">${pct}%</button></td>`;
          })
          .join("");
        const games = league!.games[row] || 1;
        const wr = Math.round((league!.wins[row] / games) * 100);
        return `<tr><th>${row.toUpperCase()}</th>${cells}<td>${wr}%</td></tr>`;
      })
      .join("");
    leagueEl.innerHTML = `<h2>Payoff league</h2><p>Each cell is row win-rate vs column across seeds ${league.seeds.join(", ")} on shatter. Click a cell to watch that pairing.</p><table>${head}${body}</table>`;
  }

  function renderGuide() {
    guideEl.innerHTML = `<h2>Field guide</h2>${CATALOG.map(
      (m) => `<article class="card" style="--card:${m.color}"><h2>${m.name}</h2><p class="title">${m.algorithm}</p><p class="motto">${m.motto}</p><p class="intent">${m.lesson}</p></article>`,
    ).join("")}<p>Same seed, mode, and loadout always replay the same match. Thoughts never enter the fingerprint.</p>`;
  }

  function showTab() {
    const arena = tab === "arena";
    mainEl.hidden = !arena;
    chromeEl.hidden = !arena;
    leagueEl.hidden = tab !== "league";
    guideEl.hidden = tab !== "guide";
    document.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
      btn.classList.toggle("on", btn.dataset.tab === tab);
    });
    if (tab === "league") renderLeague();
    if (tab === "guide") renderGuide();
    writeUrl();
    resize();
  }

  function paint(now = performance.now()) {
    resize();
    if (tab === "arena") {
      layout = drawArena(canvas, match.state, {
        selectedId,
        dpr: dpr(),
        now,
        overlays,
        jam: jamTick > 0 && match.state.tick >= jamTick && match.state.tick < jamTick + 4,
      });
      renderRoster();
      renderMind();
      renderFeed();
      renderBook();
    }
    const lastEvent = [...match.events].reverse().find((e) => e.type !== "intent");
    calloutEl.textContent = lastEvent ? lastEvent.text : MODES[mode].blurb;
    const winner = match.state.tanks.find((t) => t.id === match.state.winnerId);
    if (match.state.phase === "over") {
      playing = false;
      toggleEl.textContent = "Rematch";
      statusEl.textContent = `seed ${seed} · ${mode} · tick ${match.state.tick} · ${winner ? `${winner.name} wins` : "draw"}`;
    } else {
      statusEl.textContent = `seed ${seed} · ${mode} · tick ${match.state.tick}`;
    }
    (window as unknown as { __tankflow: unknown }).__tankflow = {
      seed,
      mode,
      tick: match.state.tick,
      winner: match.state.winnerId,
      fingerprint: fingerprint(match.state),
      tab,
    };
  }

  function pilotCommand(): PilotCommand {
    if (!loadout.includes("pilot")) return null;
    let move: Move = "stay";
    if (keys.has("w") || keys.has("ArrowUp") || stickMove.has("N")) move = "N";
    else if (keys.has("s") || keys.has("ArrowDown") || stickMove.has("S")) move = "S";
    else if (keys.has("a") || keys.has("ArrowLeft") || stickMove.has("W")) move = "W";
    else if (keys.has("d") || keys.has("ArrowRight") || stickMove.has("E")) move = "E";
    const fire = keys.has(" ") || stickFire;
    return { move, fire };
  }

  function tick(now: number) {
    const dt = Math.min(48, now - last);
    last = now;
    const ms = 170 / speed;
    if (playing && match.state.phase === "running" && tab === "arena") {
      acc += dt;
      while (acc >= ms && match.state.phase === "running") {
        acc -= ms;
        stepMatch(match, pilotCommand());
      }
    }
    paint(now);
    requestAnimationFrame(tick);
  }

  function escapeHtml(text: string) {
    return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  }

  rosterEl.addEventListener("click", (ev) => {
    const card = (ev.target as HTMLElement).closest(".card");
    if (card) selectedId = card.getAttribute("data-id");
  });
  slotsEl.addEventListener("change", (ev) => {
    const select = (ev.target as HTMLElement).closest("select[data-slot]") as HTMLSelectElement | null;
    if (!select) return;
    loadout[Number(select.dataset.slot)] = select.value;
    restart(seed, loadout, mode, jamTick);
  });
  modesEl.addEventListener("change", () => restart(seed, loadout, parseMode(modesEl.value, seed), jamTick));
  document.querySelector(".tabs")!.addEventListener("click", (ev) => {
    const btn = (ev.target as HTMLElement).closest("[data-tab]") as HTMLButtonElement | null;
    if (!btn?.dataset.tab) return;
    tab = btn.dataset.tab as Tab;
    showTab();
  });
  leagueEl.addEventListener("click", (ev) => {
    const btn = (ev.target as HTMLElement).closest("[data-watch]") as HTMLButtonElement | null;
    if (!btn?.dataset.watch) return;
    const [a, b] = btn.dataset.watch.split(",");
    tab = "arena";
    loadout = [a, b];
    restart(seed, loadout, "shatter", 0);
    showTab();
  });
  oddsEl.addEventListener("click", (ev) => {
    const btn = (ev.target as HTMLElement).closest("[data-call]") as HTMLButtonElement | null;
    if (!btn) return;
    callId = btn.getAttribute("data-call");
    writeUrl();
  });
  overlayEl.addEventListener("click", () => {
    overlays = !overlays;
    overlayEl.textContent = overlays ? "Overlays on" : "Overlays off";
  });
  document.querySelector("[data-jam]")!.addEventListener("click", () => {
    jamTick = match.state.tick + 1;
    match.state.jamTick = jamTick;
    writeUrl();
  });
  canvas.addEventListener("click", (ev) => {
    selectedId = hitTank(match.state, canvas, ev.clientX, ev.clientY, layout) || selectedId;
  });
  toggleEl.addEventListener("click", () => {
    if (match.state.phase === "over") {
      restart();
      return;
    }
    playing = !playing;
    toggleEl.textContent = playing ? "Pause" : "Play";
  });
  $("#step").addEventListener("click", () => {
    playing = false;
    toggleEl.textContent = "Play";
    if (match.state.phase === "running") stepMatch(match, pilotCommand());
  });
  $("#restart").addEventListener("click", () => restart());
  $("#random").addEventListener("click", () => restart((Math.random() * 0xffffffff) >>> 0, loadout, mode, jamTick));
  $("#share").addEventListener("click", async () => {
    writeUrl();
    try {
      await navigator.clipboard.writeText(location.href);
      statusEl.textContent = "link copied";
    } catch {
      statusEl.textContent = location.href;
    }
  });
  seedInput.addEventListener("change", () => restart(Number(seedInput.value) || 1, loadout, mode, jamTick));
  $<HTMLSelectElement>("#speed").addEventListener("change", (ev) => {
    speed = Number((ev.target as HTMLSelectElement).value) || 1;
  });
  window.addEventListener("keydown", (ev) => {
    keys.add(ev.key);
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(ev.key)) ev.preventDefault();
  });
  window.addEventListener("keyup", (ev) => keys.delete(ev.key));
  const onViewport = () => {
    resize();
    paint();
  };
  window.addEventListener("resize", onViewport);
  window.visualViewport?.addEventListener("resize", onViewport);
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => {
      resize();
      paint();
    });
    ro.observe(canvas);
    const frame = canvas.parentElement;
    if (frame) ro.observe(frame);
  }
  stickEl.addEventListener("pointerdown", (ev) => {
    const btn = (ev.target as HTMLElement).closest("[data-dir], [data-fire]") as HTMLElement | null;
    if (!btn) return;
    ev.preventDefault();
    if (btn.dataset.dir) stickMove.add(btn.dataset.dir as Dir);
    if (btn.hasAttribute("data-fire")) stickFire = true;
    btn.classList.add("on");
  });
  const release = (ev: Event) => {
    const btn = (ev.target as HTMLElement).closest("[data-dir], [data-fire]") as HTMLElement | null;
    if (!btn) return;
    if (btn.dataset.dir) stickMove.delete(btn.dataset.dir as Dir);
    if (btn.hasAttribute("data-fire")) stickFire = false;
    btn.classList.remove("on");
  };
  stickEl.addEventListener("pointerup", release);
  stickEl.addEventListener("pointercancel", release);

  renderSlots();
  renderModes();
  showTab();
  resize();
  requestAnimationFrame(tick);
}
