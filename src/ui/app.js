/**
 * tankFlow: Mindfield — Browser Spectator Application Controller
 * Plain ES modules, zero dependencies, zero build step.
 * Imports the pure deterministic core and connects it to the decoupled Canvas 2D renderer,
 * timeline scrubber, auto-commentary ticker, Mind-Ray inspector, Brain Lab, and chunked Tournament tab.
 */

import { DEFAULT_FOG_RADIUS, DT, TICK_RATE } from '../core/constants.js';
import { getMapPreset, MAP_PRESETS } from '../core/maps.js';
import {
  buildReplayUrl,
  decodeReplayHash,
  encodeReplayHash,
  hasReplayParams,
} from '../core/replay.js';
import {
  BUILTIN_STRATEGY_IDS,
  getStrategy,
  listStrategies,
} from '../strategies/index.js';
import { buildCommentaryLog, extractHighlightPins, formatTickTime } from './commentary.js';
import { getBrainExplainer } from './explainers.js';
import { createArenaRenderer } from './renderer.js';
import { createMatchSession } from './timeline.js';
import { startChunkedTournament } from './tournamentRunner.js';

const SPEED_OPTIONS = [0.5, 1, 2, 4, 8];

const SEED_ADJECTIVES = [
  'neon', 'quantum', 'cyber', 'hyper', 'prism', 'pulse', 'vector', 'nova', 'flux', 'apex',
];
const SEED_NOUNS = [
  'arena', 'matrix', 'grid', 'gauntlet', 'vortex', 'sector', 'rift', 'circuit', 'core', 'clash',
];

/**
 * Escape HTML special characters for safe template insertion.
 * @param {unknown} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generate a fun human-readable random seed string (presentation-only).
 */
function generateRandomSeed() {
  const adj = SEED_ADJECTIVES[Math.floor(Math.random() * SEED_ADJECTIVES.length)];
  const noun = SEED_NOUNS[Math.floor(Math.random() * SEED_NOUNS.length)];
  const num = Math.floor(10 + Math.random() * 989);
  return `${adj}-${noun}-${num}`;
}

/**
 * Validate entrants list against registered strategies, preserving valid IDs.
 * @param {readonly string[] | undefined} raw
 * @returns {string[]}
 */
function sanitizeEntrants(raw) {
  if (!Array.isArray(raw) || raw.length === 0) {
    return Array.from(BUILTIN_STRATEGY_IDS);
  }
  const valid = raw.filter((id) => Boolean(getStrategy(id)));
  if (valid.length < 2) {
    return Array.from(BUILTIN_STRATEGY_IDS);
  }
  return valid.slice(0, 6);
}

/**
 * Bootstrap the tankFlow spectator application.
 */
function initApp() {
  const strategies = listStrategies();

  // --- DOM References ---
  const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('arena-canvas'));
  const renderer = createArenaRenderer(canvas);

  const tabButtons = Array.from(document.querySelectorAll('[data-tab-target]'));
  const tabPanels = Array.from(document.querySelectorAll('[data-tab-panel]'));

  // Header controls
  const topbarEl = /** @type {HTMLElement | null} */ (document.querySelector('.topbar'));
  const settingsToggleBtn = /** @type {HTMLButtonElement | null} */ (
    document.getElementById('settings-toggle-btn')
  );
  const mapSelect = /** @type {HTMLSelectElement} */ (document.getElementById('map-select'));
  const seedInput = /** @type {HTMLInputElement} */ (document.getElementById('seed-input'));
  const fogSelect = /** @type {HTMLSelectElement} */ (document.getElementById('fog-select'));
  const randomSeedBtn = /** @type {HTMLButtonElement} */ (document.getElementById('random-seed-btn'));
  const applyMatchBtn = /** @type {HTMLButtonElement} */ (document.getElementById('apply-match-btn'));
  const copyLinkBtn = /** @type {HTMLButtonElement} */ (document.getElementById('copy-link-btn'));
  const rosterToggleBtn = /** @type {HTMLButtonElement} */ (document.getElementById('roster-toggle-btn'));
  const rosterPopover = /** @type {HTMLElement} */ (document.getElementById('roster-popover'));
  const rosterCheckboxesEl = /** @type {HTMLElement} */ (document.getElementById('roster-checkboxes'));
  const toastEl = /** @type {HTMLElement} */ (document.getElementById('toast'));

  // Arena status bar
  const statusMapEl = /** @type {HTMLElement} */ (document.getElementById('status-map'));
  const statusClockEl = /** @type {HTMLElement} */ (document.getElementById('status-clock'));
  const statusAliveEl = /** @type {HTMLElement} */ (document.getElementById('status-alive'));
  const statusHashEl = /** @type {HTMLElement} */ (document.getElementById('status-hash'));

  // Mind-Ray bar
  const mrAllBtn = /** @type {HTMLButtonElement} */ (document.getElementById('mr-all-btn'));
  const mrNoneBtn = /** @type {HTMLButtonElement} */ (document.getElementById('mr-none-btn'));
  const mrLabelsBtn = /** @type {HTMLButtonElement} */ (document.getElementById('mr-labels-btn'));
  const mindRayTogglesEl = /** @type {HTMLElement} */ (document.getElementById('mindray-toggles'));

  // Playback & Scrubber
  const playPauseBtn = /** @type {HTMLButtonElement} */ (document.getElementById('play-pause-btn'));
  const stepBackBtn = /** @type {HTMLButtonElement} */ (document.getElementById('step-back-btn'));
  const stepFwdBtn = /** @type {HTMLButtonElement} */ (document.getElementById('step-fwd-btn'));
  const restartBtn = /** @type {HTMLButtonElement} */ (document.getElementById('restart-btn'));
  const fastSimBtn = /** @type {HTMLButtonElement} */ (document.getElementById('fast-sim-btn'));
  const speedGroupEl = /** @type {HTMLElement} */ (document.getElementById('speed-group'));
  const timelineSlider = /** @type {HTMLInputElement} */ (document.getElementById('timeline-slider'));
  const timelineFillEl = /** @type {HTMLElement} */ (document.getElementById('timeline-fill'));
  const timelineBufferedEl = /** @type {HTMLElement} */ (document.getElementById('timeline-buffered'));
  const timelineStormMarkEl = /** @type {HTMLElement} */ (document.getElementById('timeline-storm-mark'));
  const timelinePinsEl = /** @type {HTMLElement} */ (document.getElementById('timeline-pins'));
  const timelineTimeEl = /** @type {HTMLElement} */ (document.getElementById('timeline-time'));

  // Commentary
  const commentaryHeadlineEl = /** @type {HTMLElement} */ (document.getElementById('commentary-headline'));
  const commentaryFeedEl = /** @type {HTMLElement} */ (document.getElementById('commentary-feed'));

  // Scoreboard & Explainer
  const scoreboardListEl = /** @type {HTMLElement} */ (document.getElementById('scoreboard-list'));
  const scoreboardAlivePillEl = /** @type {HTMLElement} */ (document.getElementById('scoreboard-alive-pill'));
  const explainerTabsEl = /** @type {HTMLElement} */ (document.getElementById('explainer-tabs'));
  const explainerBodyEl = /** @type {HTMLElement} */ (document.getElementById('explainer-body'));

  // Tournament DOM
  const tourneyFormatEl = /** @type {HTMLSelectElement} */ (document.getElementById('tourney-format'));
  const tourneySeedsEl = /** @type {HTMLInputElement} */ (document.getElementById('tourney-seeds'));
  const tourneySeedsLabelEl = /** @type {HTMLElement} */ (document.getElementById('tourney-seeds-label'));
  const tourneyPrefixEl = /** @type {HTMLInputElement} */ (document.getElementById('tourney-prefix'));
  const tourneyMapEl = /** @type {HTMLSelectElement} */ (document.getElementById('tourney-map'));
  const tourneyRosterEl = /** @type {HTMLElement} */ (document.getElementById('tourney-roster'));
  const tourneyRunBtn = /** @type {HTMLButtonElement} */ (document.getElementById('tourney-run-btn'));
  const tourneyStopBtn = /** @type {HTMLButtonElement} */ (document.getElementById('tourney-stop-btn'));
  const tourneyProgressFillEl = /** @type {HTMLElement} */ (document.getElementById('tourney-progress-fill'));
  const tourneyStatusTextEl = /** @type {HTMLElement} */ (document.getElementById('tourney-status-text'));
  const tourneyMetaPillsEl = /** @type {HTMLElement} */ (document.getElementById('tourney-meta-pills'));
  const tourneyHighlightsEl = /** @type {HTMLElement} */ (document.getElementById('tourney-highlights'));
  const tourneyLeaderboardBodyEl = /** @type {HTMLElement} */ (document.getElementById('tourney-leaderboard-body'));
  const tourneyMatrixWrapEl = /** @type {HTMLElement} */ (document.getElementById('tourney-matrix-wrap'));
  const tourneyMatrixGridEl = /** @type {HTMLElement} */ (document.getElementById('tourney-matrix-grid'));
  const tourneyMatchesBodyEl = /** @type {HTMLElement} */ (document.getElementById('tourney-matches-body'));

  // Brain Lab DOM
  const brainLabGridEl = /** @type {HTMLElement} */ (document.getElementById('brain-lab-grid'));

  // --- Application State ---
  let activeTab = 'arena';
  /** @type {ReturnType<typeof createMatchSession>} */
  let session;
  let playing = true;
  let speed = 1;
  let showIntentLabels = true;
  /** @type {Set<string>} */
  let enabledMindRays = new Set();
  /** @type {string | null} */
  let spotlightTankId = null;
  /** @type {string | null} */
  let hoveredTankId = null;
  let selectedExplainerId = 'a-star';
  /** @type {string[]} */
  let selectedRoster = Array.from(BUILTIN_STRATEGY_IDS);
  /** @type {Record<string, number>} */
  let latestTournamentElo = {};

  // Commentary cache keyed to recorded event count so we don't recompute unnecessarily
  let cachedEventCount = -1;
  /** @type {ReturnType<typeof buildCommentaryLog>} */
  let cachedAllCommentary = [];
  let lastRenderedPinCount = '';
  let lastRenderedTick = -1;
  let suppressHashListener = false;
  let toastTimer = null;

  // Tournament runtime state
  /** @type {ReturnType<typeof startChunkedTournament> | null} */
  let activeTourneyHandle = null;
  /** @type {any} */
  let lastTourneyState = null;

  // --- Toast Helper ---
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible');
    }, 2200);
  }

  // --- Populate Static Select Controls ---
  function initControls() {
    // Map selects
    mapSelect.innerHTML = MAP_PRESETS.map(
      (m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)}</option>`
    ).join('');

    tourneyMapEl.innerHTML =
      `<option value="all">All 4 Maps (Balanced Rotation)</option>` +
      MAP_PRESETS.map(
        (m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)}</option>`
      ).join('');

    // Speed buttons
    speedGroupEl.innerHTML = SPEED_OPTIONS.map(
      (s) =>
        `<button type="button" class="speed-btn${s === speed ? ' is-active' : ''}" data-speed="${s}">${s}x</button>`
    ).join('');

    // Roster popover checkboxes
    renderRosterPopover();

    // Tournament roster toggles
    tourneyRosterEl.innerHTML = strategies
      .map(
        (s) => `
          <label class="tourney-roster-chip" style="--chip-color:${escapeHtml(s.color)}">
            <input type="checkbox" value="${escapeHtml(s.id)}" checked />
            <span class="chip-dot"></span>
            <span>${escapeHtml(s.name)}</span>
          </label>
        `
      )
      .join('');

    // Brain Lab full educational gallery
    renderBrainLab();
  }

  function renderRosterPopover() {
    rosterCheckboxesEl.innerHTML = strategies
      .map((s) => {
        const checked = selectedRoster.includes(s.id);
        return `
          <label class="roster-option" style="--chip-color:${escapeHtml(s.color)}">
            <input type="checkbox" value="${escapeHtml(s.id)}" ${checked ? 'checked' : ''} />
            <span class="chip-dot"></span>
            <span class="roster-option-name">${escapeHtml(s.name)}</span>
            <span class="roster-option-paradigm">${escapeHtml(s.paradigm)}</span>
          </label>
        `;
      })
      .join('');
    rosterToggleBtn.textContent = `Roster (${selectedRoster.length})`;
  }

  // --- Settings Disclosure (Compact Mobile / Short-Landscape Topbar) ---
  function setSettingsOpen(open) {
    if (!topbarEl || !settingsToggleBtn) return;
    topbarEl.classList.toggle('is-settings-open', open);
    settingsToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open) {
      rosterPopover.hidden = true;
    }
    renderer.resize();
  }

  // --- Tab Switching ---
  function switchTab(nextTab) {
    activeTab = nextTab;
    for (const btn of tabButtons) {
      const target = btn.getAttribute('data-tab-target');
      btn.classList.toggle('is-active', target === activeTab);
      btn.setAttribute('aria-selected', target === activeTab ? 'true' : 'false');
    }
    for (const panel of tabPanels) {
      const id = panel.getAttribute('data-tab-panel');
      panel.hidden = id !== activeTab;
    }
    if (activeTab === 'arena') {
      requestAnimationFrame(() => renderer.resize());
    }
  }

  // --- Sync URL Hash ---
  function syncUrlHash(config) {
    const nextHash = encodeReplayHash(config);
    if (window.location.hash === nextHash) return;
    suppressHashListener = true;
    try {
      window.history.replaceState(null, '', nextHash);
    } catch {
      window.location.hash = nextHash;
    }
    setTimeout(() => {
      suppressHashListener = false;
    }, 30);
  }

  // --- Load / Start a Match ---
  /**
   * @param {{
   *   seed?: string | number,
   *   mapId?: string,
   *   entrants?: readonly string[],
   *   fogRadius?: number,
   *   maxTicks?: number,
   *   stormStartTick?: number,
   *   spawnRotation?: number,
   *   enablePickups?: boolean,
   * }} matchCfg
   * @param {{ autoPlay?: boolean, syncHash?: boolean, spotlightStrategyId?: string | null }} [opts]
   */
  function loadMatch(matchCfg, opts = {}) {
    const preset = getMapPreset(matchCfg.mapId || 'open-yard');
    const entrants = sanitizeEntrants(matchCfg.entrants);
    selectedRoster = Array.from(new Set(entrants));
    if (selectedRoster.length < 2) selectedRoster = Array.from(BUILTIN_STRATEGY_IDS);

    const normalized = {
      seed: String(matchCfg.seed ?? 'mindfield-42').trim() || 'mindfield-42',
      mapId: preset.id,
      entrants,
      fogRadius: matchCfg.fogRadius,
      maxTicks: matchCfg.maxTicks,
      stormStartTick: matchCfg.stormStartTick,
      spawnRotation: matchCfg.spawnRotation ?? 0,
      enablePickups: matchCfg.enablePickups !== false,
    };

    session = createMatchSession(normalized);
    renderer.resetFx();

    const snap = session.getCurrentFrame().snapshot;

    // Reset Mind-Ray toggles
    enabledMindRays = new Set();
    spotlightTankId = null;

    if (opts.spotlightStrategyId) {
      const targetTank = snap.tanks.find((t) => t.strategyId === opts.spotlightStrategyId);
      if (targetTank) {
        enabledMindRays.add(targetTank.id);
        spotlightTankId = targetTank.id;
        selectedExplainerId = targetTank.strategyId;
      }
    }
    if (enabledMindRays.size === 0) {
      for (const t of snap.tanks) {
        enabledMindRays.add(t.id);
      }
    }

    if (!snap.tanks.some((t) => t.strategyId === selectedExplainerId)) {
      selectedExplainerId = snap.tanks[0]?.strategyId || 'a-star';
    }

    // Sync header form controls to current match
    mapSelect.value = snap.mapId;
    seedInput.value = snap.seed;
    if (matchCfg.fogRadius === undefined) {
      fogSelect.value = 'default';
    } else if (!Number.isFinite(matchCfg.fogRadius)) {
      fogSelect.value = 'off';
    } else if (matchCfg.fogRadius <= 210) {
      fogSelect.value = '200';
    } else {
      fogSelect.value = '280';
    }
    renderRosterPopover();

    // Reset commentary & scrubber caches
    cachedEventCount = -1;
    cachedAllCommentary = [];
    lastRenderedPinCount = '';
    lastRenderedTick = -1;

    // Configure timeline slider bounds
    const maxTicks = session.getMaxTicks();
    timelineSlider.max = String(maxTicks);
    timelineSlider.value = '0';
    const stormPct = Math.min(100, Math.max(0, (session.getStormStartTick() / maxTicks) * 100));
    timelineStormMarkEl.style.left = `${stormPct}%`;
    timelineStormMarkEl.title = `Storm shrink starts at ${formatTickTime(session.getStormStartTick())}`;

    playing = opts.autoPlay !== false;
    updatePlayPauseButton();

    renderMindRayToggleStrip();
    renderExplainerPanel();
    updateHudForCurrentFrame(true);

    if (opts.syncHash !== false) {
      syncUrlHash(session.getReplayConfig());
    }
  }

  function readFormConfig() {
    const seed = seedInput.value.trim() || 'mindfield-42';
    const mapId = mapSelect.value || 'open-yard';
    /** @type {number | undefined} */
    let fogRadius;
    if (fogSelect.value === 'off') fogRadius = Infinity;
    else if (fogSelect.value === '280') fogRadius = DEFAULT_FOG_RADIUS;
    else if (fogSelect.value === '200') fogRadius = 200;

    return {
      seed,
      mapId,
      entrants: selectedRoster.length >= 2 ? [...selectedRoster] : Array.from(BUILTIN_STRATEGY_IDS),
      fogRadius,
    };
  }

  function updatePlayPauseButton() {
    const isEnd = session && session.isAtEnd();
    if (isEnd && !playing) {
      playPauseBtn.textContent = '↻ Replay';
      playPauseBtn.setAttribute('aria-label', 'Replay match');
    } else if (playing) {
      playPauseBtn.textContent = '❚❚ Pause';
      playPauseBtn.setAttribute('aria-label', 'Pause match');
    } else {
      playPauseBtn.textContent = '▶ Play';
      playPauseBtn.setAttribute('aria-label', 'Play match');
    }
    playPauseBtn.classList.toggle('is-playing', playing);
  }

  // --- Mind-Ray Toggle Strip ---
  function renderMindRayToggleStrip() {
    const snap = session.getCurrentFrame().snapshot;
    mindRayTogglesEl.innerHTML = snap.tanks
      .map((t, idx) => {
        const active = enabledMindRays.has(t.id);
        const spot = spotlightTankId === t.id;
        return `
          <button
            type="button"
            class="mr-chip${active ? ' is-on' : ''}${spot ? ' is-spot' : ''}${!t.alive ? ' is-ko' : ''}"
            data-mr-tank="${escapeHtml(t.id)}"
            style="--chip-color:${escapeHtml(t.color)}"
            title="Click to toggle ${escapeHtml(t.name)} Mind-Ray • Shift+Click or double-click to Spotlight (Key ${idx + 1})"
          >
            <span class="mr-key">${idx + 1}</span>
            <span class="chip-dot"></span>
            <span class="mr-name">${escapeHtml(t.name)}</span>
          </button>
        `;
      })
      .join('');

    mrLabelsBtn.textContent = showIntentLabels ? 'Intents: ON' : 'Intents: OFF';
    mrLabelsBtn.classList.toggle('is-active', showIntentLabels);
  }

  function toggleBrainMindRay(tankId, solo = false) {
    const snap = session.getCurrentFrame().snapshot;
    const tank = snap.tanks.find((t) => t.id === tankId);
    if (!tank) return;

    if (solo) {
      if (spotlightTankId === tankId && enabledMindRays.size === 1) {
        // Clicking spotlight again restores all brains
        spotlightTankId = null;
        enabledMindRays = new Set(snap.tanks.map((t) => t.id));
      } else {
        spotlightTankId = tankId;
        enabledMindRays = new Set([tankId]);
      }
    } else {
      spotlightTankId = null;
      if (enabledMindRays.has(tankId)) {
        enabledMindRays.delete(tankId);
      } else {
        enabledMindRays.add(tankId);
      }
      if (enabledMindRays.size === 1) {
        spotlightTankId = Array.from(enabledMindRays)[0];
      }
    }

    selectedExplainerId = tank.strategyId;
    renderMindRayToggleStrip();
    renderExplainerPanel();
    updateScoreboardDom();
  }

  // --- Commentary & Scrubber Pins ---
  function ensureCommentaryUpToDate() {
    const allEvs = session.getAllRecordedEvents();
    if (allEvs.length === cachedEventCount) return;

    const snap = session.getCurrentFrame().snapshot;
    cachedEventCount = allEvs.length;
    cachedAllCommentary = buildCommentaryLog(allEvs, snap.tanks, {
      eloByStrategy: latestTournamentElo,
      mapName: snap.mapName,
      radarRange: snap.radarRange,
    });
  }

  function renderTimelinePins(force = false) {
    ensureCommentaryUpToDate();
    const pins = extractHighlightPins(cachedAllCommentary);
    const sliderMax = session.isMatchFinished()
      ? Math.max(1, session.getMaxRecordedTick())
      : Math.max(1, session.getMaxTicks());
    const pinSignature = `${pins.length}:${sliderMax}`;
    if (!force && pinSignature === lastRenderedPinCount) return;
    lastRenderedPinCount = pinSignature;

    timelinePinsEl.innerHTML = pins
      .map((pin) => {
        const pct = Math.min(100, Math.max(0, (pin.tick / sliderMax) * 100));
        return `
          <button
            type="button"
            class="timeline-pin pin-${escapeHtml(pin.kind)}"
            data-pin-tick="${pin.tick}"
            style="--pin-pct:${pct.toFixed(2)}%; --pin-color:${escapeHtml(pin.color)}"
            title="[${escapeHtml(pin.timeLabel)}] ${escapeHtml(pin.badge)}: ${escapeHtml(pin.text)}"
            aria-label="Jump to ${escapeHtml(pin.badge)} at ${escapeHtml(pin.timeLabel)}"
          ></button>
        `;
      })
      .join('');
  }

  function updateCommentaryDom() {
    ensureCommentaryUpToDate();
    const viewTick = session.getViewTick();
    const visible = cachedAllCommentary.filter((c) => c.tick <= viewTick);

    // Latest headline (prefer latest priority >= 2 if within recent window, else latest)
    const latest = visible[visible.length - 1];
    if (latest) {
      commentaryHeadlineEl.innerHTML = `
        <span class="comm-badge comm-${escapeHtml(latest.kind)}" style="--badge-color:${escapeHtml(latest.accentColor)}">${escapeHtml(latest.badge)}</span>
        <span class="comm-headline-time">${escapeHtml(latest.timeLabel)}</span>
        <span class="comm-headline-text">${escapeHtml(latest.text)}</span>
      `;
    } else {
      commentaryHeadlineEl.innerHTML = `<span class="comm-headline-text">Awaiting match kickoff...</span>`;
    }

    // Reverse chronological feed (newest on top), max 28 items for crispness
    const recent = visible.slice(-28).reverse();
    commentaryFeedEl.innerHTML = recent
      .map(
        (item) => `
          <button
            type="button"
            class="comm-row${item.tick === latest?.tick && item.id === latest?.id ? ' is-latest' : ''}"
            data-jump-tick="${item.tick}"
          >
            <span class="comm-time">${escapeHtml(item.timeLabel)}</span>
            <span class="comm-pill comm-${escapeHtml(item.kind)}" style="--badge-color:${escapeHtml(item.accentColor)}">${escapeHtml(item.badge)}</span>
            <span class="comm-msg">${escapeHtml(item.text)}</span>
          </button>
        `
      )
      .join('');
  }

  // --- Scoreboard DOM ---
  function updateScoreboardDom() {
    const frame = session.getCurrentFrame();
    const snap = frame.snapshot;
    const overlays = frame.overlays || {};

    const aliveCount = snap.tanks.filter((t) => t.alive).length;
    scoreboardAlivePillEl.textContent = `${aliveCount}/${snap.tanks.length} ALIVE`;

    // Rank alive first (HP -> kills -> dmg), then eliminated (kills -> dmg)
    const sorted = [...snap.tanks].sort((a, b) => {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (a.alive && b.alive && Math.abs(b.hp - a.hp) > 0.1) return b.hp - a.hp;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (Math.abs(b.damageDealt - a.damageDealt) > 0.1) return b.damageDealt - a.damageDealt;
      return a.id < b.id ? -1 : 1;
    });

    scoreboardListEl.innerHTML = sorted
      .map((t, idx) => {
        const hpPct = Math.max(0, Math.min(100, (t.hp / t.maxHp) * 100));
        const rayOn = enabledMindRays.has(t.id);
        const isSpot = spotlightTankId === t.id;
        const intent = t.alive ? overlays[t.id]?.intentLabel || t.paradigm : 'Eliminated';
        const statusClass = !t.alive
          ? 'status-ko'
          : t.overchargeTicks > 0
            ? 'status-oc'
            : 'status-alive';
        const statusLabel = !t.alive
          ? 'KO'
          : t.overchargeTicks > 0
            ? 'OVER'
            : `${Math.ceil(t.hp)} HP`;

        const ammoDots = Array.from({ length: t.maxAmmo }, (_, a) =>
          `<span class="ammo-dot${a < t.ammo ? ' is-full' : ''}"></span>`
        ).join('');

        return `
          <div
            class="score-row${!t.alive ? ' is-ko' : ''}${isSpot ? ' is-spot' : ''}${selectedExplainerId === t.strategyId ? ' is-inspected' : ''}"
            style="--tank-color:${escapeHtml(t.color)}"
            data-score-tank="${escapeHtml(t.id)}"
            data-score-strategy="${escapeHtml(t.strategyId)}"
          >
            <div class="score-top">
              <div class="score-identity">
                <span class="score-rank">#${idx + 1}</span>
                <span class="chip-dot"></span>
                <span class="score-name">${escapeHtml(t.name)}</span>
                <span class="score-paradigm">${escapeHtml(t.paradigm)}</span>
              </div>
              <div class="score-badges">
                <span class="score-kills" title="Eliminations">${t.kills} KO</span>
                <span class="score-status ${statusClass}">${statusLabel}</span>
              </div>
            </div>

            <div class="score-bar-row">
              <div class="hp-track">
                <div class="hp-fill" style="width:${hpPct.toFixed(1)}%"></div>
              </div>
              <div class="ammo-strip" title="Ammo ${t.ammo}/${t.maxAmmo}">${ammoDots}</div>
            </div>

            <div class="score-foot">
              <span class="score-intent" title="${escapeHtml(intent)}">${escapeHtml(intent)}</span>
              <div class="score-actions">
                <button
                  type="button"
                  class="mini-btn${rayOn ? ' is-on' : ''}"
                  data-action="toggle-ray"
                  data-tank-id="${escapeHtml(t.id)}"
                  title="Toggle Mind-Ray overlay"
                >${rayOn ? 'Ray ON' : 'Ray OFF'}</button>
                <button
                  type="button"
                  class="mini-btn"
                  data-action="inspect-brain"
                  data-strategy-id="${escapeHtml(t.strategyId)}"
                  data-tank-id="${escapeHtml(t.id)}"
                  title="How this brain thinks"
                >?</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // --- "How This Brain Thinks" Explainer Panel ---
  function renderExplainerPanel() {
    const snap = session.getCurrentFrame().snapshot;
    /** @type {Map<string, any>} */
    const uniqueStrats = new Map();
    for (const t of snap.tanks) {
      if (!uniqueStrats.has(t.strategyId)) uniqueStrats.set(t.strategyId, t);
    }

    explainerTabsEl.innerHTML = Array.from(uniqueStrats.values())
      .map((t) => {
        const active = t.strategyId === selectedExplainerId;
        return `
          <button
            type="button"
            class="exp-tab${active ? ' is-active' : ''}"
            data-exp-strat="${escapeHtml(t.strategyId)}"
            style="--chip-color:${escapeHtml(t.color)}"
          >
            <span class="chip-dot"></span>
            <span>${escapeHtml(t.name)}</span>
          </button>
        `;
      })
      .join('');

    const tankMeta = uniqueStrats.get(selectedExplainerId);
    const info = getBrainExplainer(selectedExplainerId, tankMeta);

    explainerBodyEl.innerHTML = `
      <div class="exp-header" style="--brain-color:${escapeHtml(info.color)}">
        <div>
          <div class="exp-title-row">
            <span class="exp-badge">${escapeHtml(info.badge)}</span>
            <h4 class="exp-name">${escapeHtml(info.name)}</h4>
            <span class="exp-paradigm">${escapeHtml(info.paradigm)}</span>
          </div>
          <code class="exp-formula">${escapeHtml(info.formula)}</code>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          data-action="spotlight-strat"
          data-strategy-id="${escapeHtml(info.id)}"
        >Spotlight Ray</button>
      </div>

      <p class="exp-summary">${escapeHtml(info.summary)}</p>

      <div class="exp-legend">
        <div class="exp-subhead">Mind-Ray Visual Key</div>
        ${info.mindRayLegend
          .map(
            (item) => `
              <div class="exp-legend-row">
                <span class="legend-swatch swatch-${escapeHtml(item.shape)}" style="--swatch:${escapeHtml(item.color)}"></span>
                <span><strong>${escapeHtml(item.label)}:</strong> ${escapeHtml(item.desc)}</span>
              </div>
            `
          )
          .join('')}
      </div>

      <div class="exp-tradeoffs">
        <div class="tradeoff-box is-pro">
          <span class="tradeoff-label">Strength</span>
          <p>${escapeHtml(info.strength)}</p>
        </div>
        <div class="tradeoff-box is-con">
          <span class="tradeoff-label">Blind Spot</span>
          <p>${escapeHtml(info.blindSpot)}</p>
        </div>
      </div>

      <div class="exp-concepts">
        ${info.concepts.map((c) => `<span class="concept-tag">${escapeHtml(c)}</span>`).join('')}
      </div>
    `;
  }

  // --- Full Brain Lab Tab ---
  function renderBrainLab() {
    brainLabGridEl.innerHTML = strategies
      .map((m) => {
        const info = getBrainExplainer(m.id, m);
        return `
          <article class="brain-card" style="--brain-color:${escapeHtml(info.color)}">
            <div class="brain-card-head">
              <div class="exp-title-row">
                <span class="exp-badge">${escapeHtml(info.badge)}</span>
                <div>
                  <h3>${escapeHtml(info.name)}</h3>
                  <div class="brain-card-paradigm">${escapeHtml(info.paradigm)}</div>
                </div>
              </div>
              <button
                type="button"
                class="btn btn-accent btn-sm"
                data-lab-spotlight="${escapeHtml(info.id)}"
              >Spotlight in Arena ▶</button>
            </div>
            <code class="exp-formula">${escapeHtml(info.formula)}</code>
            <p class="exp-summary">${escapeHtml(info.summary)}</p>
            <div class="exp-legend">
              <div class="exp-subhead">What You See in Mind-Ray</div>
              ${info.mindRayLegend
                .map(
                  (item) => `
                    <div class="exp-legend-row">
                      <span class="legend-swatch swatch-${escapeHtml(item.shape)}" style="--swatch:${escapeHtml(item.color)}"></span>
                      <span><strong>${escapeHtml(item.label)}:</strong> ${escapeHtml(item.desc)}</span>
                    </div>
                  `
                )
                .join('')}
            </div>
            <div class="exp-tradeoffs">
              <div class="tradeoff-box is-pro">
                <span class="tradeoff-label">Signature Strength</span>
                <p>${escapeHtml(info.strength)}</p>
              </div>
              <div class="tradeoff-box is-con">
                <span class="tradeoff-label">Classic Blind Spot</span>
                <p>${escapeHtml(info.blindSpot)}</p>
              </div>
            </div>
            <div class="exp-concepts">
              ${info.concepts.map((c) => `<span class="concept-tag">${escapeHtml(c)}</span>`).join('')}
            </div>
          </article>
        `;
      })
      .join('');
  }

  // --- Sync All Arena HUD Elements for Current Frame ---
  function updateHudForCurrentFrame(force = false) {
    const viewTick = session.getViewTick();
    if (!force && viewTick === lastRenderedTick) return;
    lastRenderedTick = viewTick;

    const frame = session.getCurrentFrame();
    const snap = frame.snapshot;
    const maxTicks = session.getMaxTicks();
    const recordedMax = session.getMaxRecordedTick();

    const aliveCount = snap.tanks.filter((t) => t.alive).length;
    statusMapEl.textContent = `${snap.mapName} • ${snap.seed}`;
    statusClockEl.textContent = `${formatTickTime(viewTick)} / ${formatTickTime(maxTicks)} (T${viewTick})`;
    statusAliveEl.textContent = `${aliveCount}/${snap.tanks.length} ALIVE`;
    statusHashEl.textContent = `#${snap.stateHash.slice(0, 10)}`;
    statusHashEl.title = `Deterministic State Hash: ${snap.stateHash}`;

    // Scrubber bar visuals
    const sliderMax = session.isMatchFinished() ? Math.max(1, recordedMax) : maxTicks;
    timelineSlider.max = String(sliderMax);
    timelineSlider.value = String(viewTick);

    const playedPct = Math.min(100, (viewTick / sliderMax) * 100);
    const bufferedPct = Math.min(100, (recordedMax / sliderMax) * 100);
    const stormPct = Math.min(100, (session.getStormStartTick() / sliderMax) * 100);

    timelineFillEl.style.width = `${playedPct.toFixed(2)}%`;
    timelineBufferedEl.style.width = `${bufferedPct.toFixed(2)}%`;
    timelineStormMarkEl.style.left = `${stormPct.toFixed(2)}%`;
    timelineTimeEl.textContent = `${formatTickTime(viewTick)} / ${formatTickTime(sliderMax)}`;

    // Keep Mind-Ray chip alive/KO state subtle and fresh
    const chips = mindRayTogglesEl.querySelectorAll('[data-mr-tank]');
    for (const chip of chips) {
      const id = chip.getAttribute('data-mr-tank');
      const tk = snap.tanks.find((t) => t.id === id);
      if (tk) chip.classList.toggle('is-ko', !tk.alive);
    }

    renderTimelinePins(force || session.isMatchFinished());
    updateCommentaryDom();
    updateScoreboardDom();
  }

  // --- Timeline Seek Helper ---
  function jumpToTick(targetTick, pausePlayback = true) {
    if (pausePlayback) {
      playing = false;
      updatePlayPauseButton();
    }
    const frame = session.seekToTick(targetTick);
    renderer.resetFx();
    renderer.syncCratersFromEvents(session.getEventsUpTo(frame.tick), frame.snapshot);
    updateHudForCurrentFrame(true);
  }

  // --- Tournament UI Rendering ---
  function getStrategyDisplay(id) {
    const m = getStrategy(id)?.manifest;
    return {
      name: m?.name || id,
      color: m?.color || '#38bdf8',
      paradigm: m?.paradigm || 'Custom',
    };
  }

  function renderTournamentState(state) {
    lastTourneyState = state;
    if (state.eloByStrategy) {
      latestTournamentElo = state.eloByStrategy;
    }

    const pct = state.total > 0 ? Math.round((state.completed / state.total) * 100) : 0;
    tourneyProgressFillEl.style.width = `${pct}%`;

    const statusWord = state.cancelled
      ? 'Stopped'
      : state.done
        ? 'Complete'
        : 'Simulating...';
    tourneyStatusTextEl.textContent = `${statusWord} — ${state.completed} / ${state.total} matches (${pct}%)`;

    const eloConserved = Math.abs(state.eloSum - state.expectedEloSum) < 0.05;
    tourneyMetaPillsEl.innerHTML = `
      <span class="meta-pill">${state.format === 'ffa' ? 'FFA Circuit' : '1v1 Round-Robin'}</span>
      <span class="meta-pill">${state.totalTicksSimulated.toLocaleString()} ticks</span>
      <span class="meta-pill ${eloConserved ? 'is-ok' : ''}">Elo Σ ${state.eloSum.toFixed(1)} / ${state.expectedEloSum.toFixed(0)} ${eloConserved ? '✓' : ''}</span>
      <span class="meta-pill mono">Hash ${escapeHtml(state.summaryHash.slice(0, 10))}</span>
    `;

    // Highlights
    const leader = state.leaderboard[0];
    const upset = state.biggestUpset;
    const fast = state.fastestKillMatch;

    const upsetWinner = upset?.winnerId ? getStrategyDisplay(upset.winnerId) : null;
    const fastWinner = fast?.winnerId ? getStrategyDisplay(fast.winnerId) : null;

    tourneyHighlightsEl.innerHTML = `
      <div class="highlight-card" style="--hl-color:${escapeHtml(leader?.color || '#38bdf8')}">
        <div class="hl-kicker">Current Leader</div>
        <div class="hl-value">${leader ? escapeHtml(leader.name) : '—'}</div>
        <div class="hl-sub">${leader ? `${leader.elo.toFixed(1)} Elo • ${leader.wins}W (${(leader.winRate * 100).toFixed(0)}%)` : 'Run a tournament'}</div>
      </div>

      <div class="highlight-card" style="--hl-color:#ec4899">
        <div class="hl-kicker">Biggest Upset</div>
        <div class="hl-value">${upsetWinner ? escapeHtml(upsetWinner.name) : '—'}</div>
        <div class="hl-sub">${upset ? `${escapeHtml(upset.mapName)} • ${escapeHtml(upset.seed)} • Upset ${(upset.upsetScore * 100).toFixed(0)}%` : 'Awaiting matches'}</div>
        ${upset ? `<button type="button" class="btn btn-accent btn-sm hl-btn" data-replay-match-idx="${upset.index}">Watch Upset ▶</button>` : ''}
      </div>

      <div class="highlight-card" style="--hl-color:#fbbf24">
        <div class="hl-kicker">Fastest First Blood</div>
        <div class="hl-value">${fast ? formatTickTime(fast.fastestKillTick) : '—'}</div>
        <div class="hl-sub">${fast ? `${escapeHtml(fast.mapName)} • Won by ${escapeHtml(fastWinner?.name || 'Draw')}` : 'Awaiting matches'}</div>
        ${fast ? `<button type="button" class="btn btn-accent btn-sm hl-btn" data-replay-match-idx="${fast.index}">Watch Match ▶</button>` : ''}
      </div>
    `;

    // Elo Leaderboard Table
    tourneyLeaderboardBodyEl.innerHTML = state.leaderboard
      .map((r) => {
        const delta = r.elo - 1200;
        const deltaStr = `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}`;
        const record =
          state.format === 'duel'
            ? `${r.wins}-${r.draws}-${r.losses}`
            : `${r.wins}-${r.losses}`;
        return `
          <tr>
            <td class="mono">#${r.position}</td>
            <td>
              <div class="lb-brain">
                <span class="chip-dot" style="background:${escapeHtml(r.color)};box-shadow:0 0 8px ${escapeHtml(r.color)}"></span>
                <div>
                  <div class="lb-name">${escapeHtml(r.name)}</div>
                  <div class="lb-paradigm">${escapeHtml(r.paradigm)}</div>
                </div>
              </div>
            </td>
            <td class="mono lb-elo">
              <strong>${r.elo.toFixed(1)}</strong>
              <span class="elo-delta ${delta >= 0 ? 'is-pos' : 'is-neg'}">${deltaStr}</span>
            </td>
            <td class="mono">${record}</td>
            <td class="mono">${(r.winRate * 100).toFixed(1)}%</td>
            <td class="mono">${r.avgRank.toFixed(2)}</td>
            <td class="mono">${r.kills}</td>
            <td class="mono">${Number(r.kd).toFixed(2)}</td>
            <td class="mono">${(r.accuracy * 100).toFixed(0)}%</td>
            <td class="mono">${r.avgSurvivalSec.toFixed(1)}s</td>
          </tr>
        `;
      })
      .join('');

    // Pairwise Matrix (1v1 mode only)
    if (state.format === 'duel' && state.matrix) {
      tourneyMatrixWrapEl.hidden = false;
      const cols = state.entrants;
      const headerCells = cols
        .map((id) => {
          const d = getStrategyDisplay(id);
          return `<th style="color:${escapeHtml(d.color)}">${escapeHtml(d.name.slice(0, 9))}</th>`;
        })
        .join('');

      const bodyRows = cols
        .map((rowId) => {
          const rowDisp = getStrategyDisplay(rowId);
          const cells = cols
            .map((colId) => {
              if (rowId === colId) return `<td class="matrix-self">—</td>`;
              const cell = state.matrix[rowId][colId];
              const wr = cell.total > 0 ? cell.winRate : 0.5;
              const bg =
                cell.total === 0
                  ? 'rgba(15, 23, 42, 0.5)'
                  : wr > 0.55
                    ? `rgba(16, 185, 129, ${(0.15 + (wr - 0.5) * 0.8).toFixed(2)})`
                    : wr < 0.45
                      ? `rgba(239, 68, 68, ${(0.15 + (0.5 - wr) * 0.8).toFixed(2)})`
                      : 'rgba(148, 163, 184, 0.14)';
              const txt = cell.draws > 0 ? `${cell.wins}-${cell.draws}-${cell.losses}` : `${cell.wins}-${cell.losses}`;
              const idxAttr =
                cell.sampleMatch !== null && cell.sampleMatch !== undefined
                  ? `data-replay-match-idx="${cell.sampleMatch.index}" title="Click to replay ${escapeHtml(rowDisp.name)} vs ${escapeHtml(getStrategyDisplay(colId).name)}"`
                  : '';
              return `<td class="matrix-cell" style="background:${bg}" ${idxAttr}>${txt}</td>`;
            })
            .join('');
          return `<tr><th style="color:${escapeHtml(rowDisp.color)}">${escapeHtml(rowDisp.name)}</th>${cells}</tr>`;
        })
        .join('');

      tourneyMatrixGridEl.innerHTML = `<thead><tr><th>vs</th>${headerCells}</tr></thead><tbody>${bodyRows}</tbody>`;
    } else {
      tourneyMatrixWrapEl.hidden = true;
    }

    // Match list (newest first while streaming, full clickable list when done)
    const displayMatches = [...state.matches].reverse();
    tourneyMatchesBodyEl.innerHTML = displayMatches
      .map((m) => {
        const winDisp = m.winnerId ? getStrategyDisplay(m.winnerId) : null;
        const label = m.duel
          ? `${getStrategyDisplay(m.duel[0]).name} vs ${getStrategyDisplay(m.duel[1]).name}`
          : `${m.placements ? m.placements.length : state.entrants.length}-Bot FFA`;
        return `
          <tr>
            <td class="mono">#${m.index + 1}</td>
            <td>${escapeHtml(m.mapName)}</td>
            <td class="mono">${escapeHtml(m.seed)}</td>
            <td>${escapeHtml(label)}</td>
            <td>
              ${
                winDisp
                  ? `<span class="winner-pill" style="--pill-color:${escapeHtml(winDisp.color)}"><span class="chip-dot"></span>${escapeHtml(winDisp.name)}</span>`
                  : `<span class="winner-pill">Draw</span>`
              }
            </td>
            <td class="mono">${formatTickTime(m.ticks)}</td>
            <td class="mono">${(m.upsetScore * 100).toFixed(0)}%</td>
            <td>
              <button type="button" class="btn btn-ghost btn-sm" data-replay-match-idx="${m.index}">Replay ▶</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tourneyRunBtn.disabled = !state.done;
    tourneyStopBtn.disabled = state.done;
  }

  function launchTournament() {
    if (activeTourneyHandle) {
      activeTourneyHandle.cancel();
      activeTourneyHandle = null;
    }

    const checked = Array.from(tourneyRosterEl.querySelectorAll('input[type="checkbox"]:checked')).map(
      (el) => /** @type {HTMLInputElement} */ (el).value
    );
    if (checked.length < 2) {
      showToast('Select at least 2 brains for a tournament.');
      return;
    }

    const format = tourneyFormatEl.value === 'duel' ? 'duel' : 'ffa';
    const seeds = Math.max(1, Math.min(format === 'ffa' ? 80 : 4, Number(tourneySeedsEl.value) || (format === 'ffa' ? 16 : 1)));
    const seedPrefix = tourneyPrefixEl.value.trim() || (format === 'ffa' ? 'mindfield-ffa' : 'mindfield-duel');
    const selectedMap = tourneyMapEl.value;
    const maps = selectedMap === 'all' ? undefined : [selectedMap];

    tourneyRunBtn.disabled = true;
    tourneyStopBtn.disabled = false;

    activeTourneyHandle = startChunkedTournament({
      format,
      entrants: checked,
      seeds,
      seedPrefix,
      maps,
      onUpdate: (st) => {
        renderTournamentState(st);
      },
    });

    activeTourneyHandle.promise.finally(() => {
      activeTourneyHandle = null;
      tourneyRunBtn.disabled = false;
      tourneyStopBtn.disabled = true;
    });
  }

  function replayTournamentMatchByIndex(matchIndex) {
    if (!lastTourneyState) return;
    const rec = lastTourneyState.matches.find((m) => m.index === matchIndex);
    if (!rec || !rec.matchConfig) return;
    switchTab('arena');
    loadMatch(rec.matchConfig, { autoPlay: true, syncHash: true });
    showToast(`Replaying Match #${rec.index + 1} (${rec.seed})`);
  }

  // --- Wire Up Events ---
  function bindEvents() {
    // Tab switching
    for (const btn of tabButtons) {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab-target');
        if (target) switchTab(target);
      });
    }

    // Header match controls
    settingsToggleBtn?.addEventListener('click', () => {
      const isOpen = topbarEl?.classList.contains('is-settings-open') ?? false;
      setSettingsOpen(!isOpen);
    });

    randomSeedBtn.addEventListener('click', () => {
      seedInput.value = generateRandomSeed();
      loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
    });

    applyMatchBtn.addEventListener('click', () => {
      loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
      setSettingsOpen(false);
    });

    seedInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
        setSettingsOpen(false);
      }
    });

    mapSelect.addEventListener('change', () => {
      loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
    });

    fogSelect.addEventListener('change', () => {
      loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
    });

    // Roster Popover
    rosterToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = rosterPopover.hidden;
      rosterPopover.hidden = !willOpen;
    });

    document.addEventListener('click', (e) => {
      if (
        !rosterPopover.hidden &&
        !rosterPopover.contains(/** @type {Node} */ (e.target)) &&
        e.target !== rosterToggleBtn
      ) {
        rosterPopover.hidden = true;
      }
    });

    rosterCheckboxesEl.addEventListener('change', () => {
      const checked = Array.from(rosterCheckboxesEl.querySelectorAll('input[type="checkbox"]:checked')).map(
        (el) => /** @type {HTMLInputElement} */ (el).value
      );
      if (checked.length < 2) {
        showToast('Need at least 2 brains in the arena.');
        renderRosterPopover();
        return;
      }
      selectedRoster = checked;
      rosterToggleBtn.textContent = `Roster (${selectedRoster.length})`;
      loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
    });

    document.getElementById('roster-all-btn')?.addEventListener('click', () => {
      selectedRoster = Array.from(BUILTIN_STRATEGY_IDS);
      renderRosterPopover();
      loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
    });

    // Copy Replay Link (URL hash)
    copyLinkBtn.addEventListener('click', async () => {
      const replayCfg = session.getReplayConfig();
      syncUrlHash(replayCfg);
      const url = buildReplayUrl(window.location.href, replayCfg);
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(url);
          showToast('Replay link copied to clipboard!');
        } else {
          throw new Error('Clipboard unavailable');
        }
      } catch {
        // Fallback select-copy
        const temp = document.createElement('textarea');
        temp.value = url;
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        try {
          document.execCommand('copy');
          showToast('Replay link copied!');
        } catch {
          showToast('Replay hash updated in address bar!');
        }
        document.body.removeChild(temp);
      }
    });

    // Hash change (user pastes or edits replay hash in browser address bar)
    window.addEventListener('hashchange', () => {
      if (suppressHashListener) return;
      if (hasReplayParams(window.location.hash)) {
        const decoded = decodeReplayHash(window.location.hash);
        switchTab('arena');
        loadMatch(decoded, { autoPlay: true, syncHash: false });
        showToast(`Loaded replay: ${decoded.seed}`);
      }
    });

    // Mind-Ray bar actions
    mrAllBtn.addEventListener('click', () => {
      const snap = session.getCurrentFrame().snapshot;
      enabledMindRays = new Set(snap.tanks.map((t) => t.id));
      spotlightTankId = null;
      renderMindRayToggleStrip();
      updateScoreboardDom();
    });

    mrNoneBtn.addEventListener('click', () => {
      enabledMindRays.clear();
      spotlightTankId = null;
      renderMindRayToggleStrip();
      updateScoreboardDom();
    });

    mrLabelsBtn.addEventListener('click', () => {
      showIntentLabels = !showIntentLabels;
      renderMindRayToggleStrip();
    });

    mindRayTogglesEl.addEventListener('click', (e) => {
      const btn = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-mr-tank]');
      if (!btn) return;
      const tankId = btn.getAttribute('data-mr-tank');
      if (tankId) toggleBrainMindRay(tankId, e.shiftKey);
    });

    mindRayTogglesEl.addEventListener('dblclick', (e) => {
      const btn = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-mr-tank]');
      if (!btn) return;
      const tankId = btn.getAttribute('data-mr-tank');
      if (tankId) toggleBrainMindRay(tankId, true);
    });

    // Playback transport
    playPauseBtn.addEventListener('click', () => {
      if (session.isAtEnd()) {
        jumpToTick(0, false);
        playing = true;
      } else {
        playing = !playing;
      }
      updatePlayPauseButton();
    });

    stepBackBtn.addEventListener('click', () => {
      playing = false;
      updatePlayPauseButton();
      const frame = session.stepBackward(1);
      renderer.resetFx();
      renderer.syncCratersFromEvents(session.getEventsUpTo(frame.tick), frame.snapshot);
      updateHudForCurrentFrame(true);
    });

    stepFwdBtn.addEventListener('click', () => {
      playing = false;
      updatePlayPauseButton();
      const entered = session.stepForward(1);
      for (const f of entered) {
        renderer.ingestEvents(f.events, f.snapshot);
      }
      updateHudForCurrentFrame(true);
    });

    restartBtn.addEventListener('click', () => {
      jumpToTick(0, false);
      playing = true;
      updatePlayPauseButton();
    });

    fastSimBtn.addEventListener('click', () => {
      const curTick = session.getViewTick();
      session.simulateToEnd();
      session.seekToTick(curTick);
      renderTimelinePins(true);
      updateHudForCurrentFrame(true);
      showToast(`Full match cached (${formatTickTime(session.getMaxRecordedTick())}) — scrub freely!`);
    });

    speedGroupEl.addEventListener('click', (e) => {
      const btn = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-speed]');
      if (!btn) return;
      const next = Number(btn.getAttribute('data-speed'));
      if (Number.isFinite(next) && next > 0) {
        speed = next;
        for (const b of speedGroupEl.querySelectorAll('.speed-btn')) {
          b.classList.toggle('is-active', Number(b.getAttribute('data-speed')) === speed);
        }
      }
    });

    // Timeline slider scrubbing
    timelineSlider.addEventListener('input', () => {
      const target = Number(timelineSlider.value);
      if (Number.isFinite(target)) {
        jumpToTick(target, true);
      }
    });

    timelinePinsEl.addEventListener('click', (e) => {
      const pin = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-pin-tick]');
      if (!pin) return;
      const tick = Number(pin.getAttribute('data-pin-tick'));
      if (Number.isFinite(tick)) {
        jumpToTick(Math.max(0, tick - 12), false);
        playing = true;
        updatePlayPauseButton();
      }
    });

    // Commentary jump-to-tick
    commentaryFeedEl.addEventListener('click', (e) => {
      const row = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-jump-tick]');
      if (!row) return;
      const tick = Number(row.getAttribute('data-jump-tick'));
      if (Number.isFinite(tick)) {
        jumpToTick(Math.max(0, tick - 10), true);
      }
    });

    // Canvas hover (mouse only so touch taps don't stick) & click/tap-to-spotlight
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const snap = session.getCurrentFrame().snapshot;
      hoveredTankId = renderer.hitTestTank(e.clientX, e.clientY, snap);
      canvas.style.cursor = hoveredTankId ? 'pointer' : 'default';
    });

    canvas.addEventListener('pointerleave', () => {
      hoveredTankId = null;
      canvas.style.cursor = 'default';
    });

    canvas.addEventListener('click', (e) => {
      const snap = session.getCurrentFrame().snapshot;
      const hitId = renderer.hitTestTank(e.clientX, e.clientY, snap);
      if (hitId) {
        toggleBrainMindRay(hitId, true);
      }
    });

    // Scoreboard interactions
    scoreboardListEl.addEventListener('click', (e) => {
      const target = /** @type {HTMLElement | null} */ (e.target);
      const actionBtn = target?.closest('[data-action]');
      if (actionBtn) {
        const action = actionBtn.getAttribute('data-action');
        const tankId = actionBtn.getAttribute('data-tank-id');
        const stratId = actionBtn.getAttribute('data-strategy-id');
        if (action === 'toggle-ray' && tankId) {
          toggleBrainMindRay(tankId, e.shiftKey);
        } else if (action === 'inspect-brain' && stratId) {
          selectedExplainerId = stratId;
          renderExplainerPanel();
          updateScoreboardDom();
        }
        return;
      }
      const row = target?.closest('[data-score-strategy]');
      if (row) {
        const stratId = row.getAttribute('data-score-strategy');
        if (stratId) {
          selectedExplainerId = stratId;
          renderExplainerPanel();
          updateScoreboardDom();
        }
      }
    });

    // Explainer tabs & spotlight button
    explainerTabsEl.addEventListener('click', (e) => {
      const btn = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-exp-strat]');
      if (!btn) return;
      const stratId = btn.getAttribute('data-exp-strat');
      if (stratId) {
        selectedExplainerId = stratId;
        renderExplainerPanel();
        updateScoreboardDom();
      }
    });

    explainerBodyEl.addEventListener('click', (e) => {
      const btn = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-action="spotlight-strat"]');
      if (!btn) return;
      const stratId = btn.getAttribute('data-strategy-id');
      if (!stratId) return;
      const snap = session.getCurrentFrame().snapshot;
      const tank = snap.tanks.find((t) => t.strategyId === stratId);
      if (tank) toggleBrainMindRay(tank.id, true);
    });

    // Brain Lab Spotlight launcher
    brainLabGridEl.addEventListener('click', (e) => {
      const btn = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-lab-spotlight]');
      if (!btn) return;
      const stratId = btn.getAttribute('data-lab-spotlight');
      if (!stratId) return;
      switchTab('arena');
      const snap = session.getCurrentFrame().snapshot;
      const existing = snap.tanks.find((t) => t.strategyId === stratId);
      if (existing) {
        spotlightTankId = existing.id;
        enabledMindRays = new Set([existing.id]);
        selectedExplainerId = stratId;
        renderMindRayToggleStrip();
        renderExplainerPanel();
        updateScoreboardDom();
      } else {
        const cfg = readFormConfig();
        if (!cfg.entrants.includes(stratId)) {
          cfg.entrants = [stratId, ...cfg.entrants.slice(0, 5)];
        }
        loadMatch(cfg, { autoPlay: true, syncHash: true, spotlightStrategyId: stratId });
      }
      showToast(`Spotlighting ${getStrategyDisplay(stratId).name} Mind-Ray`);
    });

    // Tournament controls
    tourneyFormatEl.addEventListener('change', () => {
      const isDuel = tourneyFormatEl.value === 'duel';
      tourneySeedsLabelEl.textContent = isDuel ? 'Seeds / Pair' : 'Seeds';
      tourneySeedsEl.value = isDuel ? '1' : '16';
      tourneySeedsEl.max = isDuel ? '4' : '80';
      if (tourneyPrefixEl.value === 'mindfield-ffa' && isDuel) {
        tourneyPrefixEl.value = 'mindfield-duel';
      } else if (tourneyPrefixEl.value === 'mindfield-duel' && !isDuel) {
        tourneyPrefixEl.value = 'mindfield-ffa';
      }
    });

    tourneyRunBtn.addEventListener('click', () => {
      launchTournament();
    });

    tourneyStopBtn.addEventListener('click', () => {
      if (activeTourneyHandle) {
        activeTourneyHandle.cancel();
        showToast('Tournament stopped.');
      }
    });

    // Click-to-replay delegation across tournament highlights, matrix, and match table
    const tourneyPanel = document.querySelector('[data-tab-panel="tournament"]');
    tourneyPanel?.addEventListener('click', (e) => {
      const el = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-replay-match-idx]');
      if (!el) return;
      const idx = Number(el.getAttribute('data-replay-match-idx'));
      if (Number.isFinite(idx)) {
        replayTournamentMatchByIndex(idx);
      }
    });

    // Keyboard shortcuts (when not typing in an input)
    window.addEventListener('keydown', (e) => {
      const tag = /** @type {HTMLElement | null} */ (e.target)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (activeTab !== 'arena') return;

      if (e.code === 'Space') {
        e.preventDefault();
        playPauseBtn.click();
      } else if (e.key === 'r' || e.key === 'R') {
        restartBtn.click();
      } else if (e.key === 'ArrowRight' || e.key === '.') {
        e.preventDefault();
        stepFwdBtn.click();
      } else if (e.key === 'ArrowLeft' || e.key === ',') {
        e.preventDefault();
        stepBackBtn.click();
      } else if (e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        const snap = session.getCurrentFrame().snapshot;
        const tank = snap.tanks[idx];
        if (tank) toggleBrainMindRay(tank.id, e.shiftKey);
      } else if (e.key === '0') {
        mrAllBtn.click();
      }
    });
  }

  // --- Main Fixed-Timestep Render Loop (30 ticks/s base * speed) ---
  let lastFrameTime = performance.now();
  let accumulator = 0;

  function rafLoop(now) {
    const dtSec = Math.min(0.1, Math.max(0, (now - lastFrameTime) / 1000));
    lastFrameTime = now;

    if (activeTab === 'arena' && session) {
      if (playing && !session.isAtEnd()) {
        accumulator += dtSec * speed;
        // Cap steps per animation frame so 8x never stalls the browser
        let stepsThisFrame = 0;
        const maxStepsPerFrame = Math.max(2, Math.ceil(speed * 2));
        while (accumulator >= DT && stepsThisFrame < maxStepsPerFrame && !session.isAtEnd()) {
          const entered = session.stepForward(1);
          for (const f of entered) {
            renderer.ingestEvents(f.events, f.snapshot);
          }
          accumulator -= DT;
          stepsThisFrame++;
        }
        if (accumulator > DT * 4) accumulator = 0;

        if (session.isAtEnd()) {
          playing = false;
          updatePlayPauseButton();
        }
      } else {
        accumulator = 0;
      }

      renderer.tickFx(dtSec);
      const frame = session.getCurrentFrame();
      renderer.render(frame.snapshot, frame.overlays, {
        enabledTankIds: enabledMindRays,
        spotlightTankId,
        hoveredTankId,
        stormStartTick: session.getStormStartTick(),
        showIntentLabels,
      });

      updateHudForCurrentFrame(false);
    }

    requestAnimationFrame(rafLoop);
  }

  // --- Initialize & Auto-Start Match ---
  initControls();
  bindEvents();

  let initialConfig = {
    seed: 'mindfield-42',
    mapId: 'crossfire-pillars',
    entrants: Array.from(BUILTIN_STRATEGY_IDS),
  };
  let fromUrl = false;

  if (hasReplayParams(window.location.hash)) {
    initialConfig = { ...initialConfig, ...decodeReplayHash(window.location.hash) };
    fromUrl = true;
  } else if (hasReplayParams(window.location.search)) {
    initialConfig = { ...initialConfig, ...decodeReplayHash(window.location.search) };
    fromUrl = true;
  }

  loadMatch(initialConfig, { autoPlay: true, syncHash: true });
  if (fromUrl) {
    showToast(`Loaded shared replay: ${initialConfig.seed}`);
  }

  requestAnimationFrame(rafLoop);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
  initApp();
}
