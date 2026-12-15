/**
 * tankFlow: OVERDRIVE — Browser Spectator Application Controller
 * Plain ES modules, zero dependencies, zero build step.
 * Connects the pure deterministic Round-2 core to the hyper-neon Canvas 2D renderer,
 * render-only Kill-Cam slow-mo accumulator, Mode Strip, Mutator Chips + Chaos Roll,
 * Archetype Tactical Scoreboard Cards, Overdrive Brain Lab, and chunked Tournament runner.
 */

import { DEFAULT_FOG_RADIUS, DT, TICK_RATE } from '../core/constants.js';
import { ARCHETYPE_REGISTRY, STANDARD_ARCHETYPE } from '../core/archetypes.js';
import { getMapPreset, MAP_PRESETS } from '../core/maps.js';
import { BR_KILL_SIPHON_HP, getGameMode, listGameModes } from '../core/modes.js';
import { MUTATOR_IDS, MUTATOR_REGISTRY, resolveActiveMutators } from '../core/mutators.js';
import { getSpecialSpec, getWeaponSpec } from '../core/weapons.js';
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
import { getArchetypeStatBounds, getBrainExplainer } from './explainers.js';
import { renderIcon } from './icons.js';
import { createArenaRenderer } from './renderer.js';
import { renderArchetypeSvg } from './silhouettes.js';
import { createMatchSession } from './timeline.js';
import { startChunkedTournament } from './tournamentRunner.js';

const SPEED_OPTIONS = [0.5, 1, 2, 4, 8];

const MODE_COLORS = Object.freeze({
  ffa: '#00F5FF',
  koth: '#39FF14',
  ctf: '#BF00FF',
  'battle-royale': '#FF6A00',
  'boss-raid': '#FF1744',
});

const SEED_ADJECTIVES = [
  'overdrive', 'neon', 'quantum', 'cyber', 'hyper', 'prism', 'pulse', 'vector', 'nova', 'apex',
];
const SEED_NOUNS = [
  'foundry', 'nexus', 'arena', 'matrix', 'vortex', 'rift', 'circuit', 'core', 'clash', 'storm',
];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function generateRandomSeed() {
  const adj = SEED_ADJECTIVES[Math.floor(Math.random() * SEED_ADJECTIVES.length)];
  const noun = SEED_NOUNS[Math.floor(Math.random() * SEED_NOUNS.length)];
  const num = Math.floor(10 + Math.random() * 989);
  return `${adj}-${noun}-${num}`;
}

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

function getDisplayColor(strategyId, parity = false) {
  if (!parity && ARCHETYPE_REGISTRY[strategyId]) {
    return ARCHETYPE_REGISTRY[strategyId].palette.primary;
  }
  return getStrategy(strategyId)?.manifest?.color || '#00F5FF';
}

function initApp() {
  const strategies = listStrategies();
  const gameModes = listGameModes();

  // --- DOM References ---
  const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('arena-canvas'));
  const renderer = createArenaRenderer(canvas);

  const tabButtons = Array.from(document.querySelectorAll('[data-tab-target]'));
  const tabPanels = Array.from(document.querySelectorAll('[data-tab-panel]'));

  // Header & Mode Strip controls
  const topbarEl = /** @type {HTMLElement | null} */ (document.querySelector('.topbar'));
  const topbarControlsHostEl = /** @type {HTMLElement | null} */ (document.getElementById('topbar-controls-host'));
  const stageDeckHostEl = /** @type {HTMLElement | null} */ (document.getElementById('stage-deck-host'));
  const modeStripBarEl = /** @type {HTMLElement | null} */ (document.getElementById('mode-strip-bar'));
  const configBarEl = /** @type {HTMLElement | null} */ (document.getElementById('config-bar'));
  const mindrayBarEl = /** @type {HTMLElement | null} */ (document.getElementById('mindray-bar'));
  const playbackDeckEl = /** @type {HTMLElement | null} */ (document.getElementById('playback-deck'));

  const settingsToggleBtn = /** @type {HTMLButtonElement | null} */ (
    document.getElementById('settings-toggle-btn')
  );
  const focusModeBtn = /** @type {HTMLButtonElement | null} */ (
    document.getElementById('focus-mode-btn')
  );
  const modePillsEl = /** @type {HTMLElement} */ (document.getElementById('mode-pills'));
  const bossPickerGroupEl = /** @type {HTMLElement} */ (document.getElementById('boss-picker-group'));
  const bossSelectEl = /** @type {HTMLSelectElement} */ (document.getElementById('boss-select'));
  const chaosRollBtn = /** @type {HTMLButtonElement} */ (document.getElementById('chaos-roll-btn'));
  const mutatorsQuickBtn = /** @type {HTMLButtonElement} */ (document.getElementById('mutators-quick-btn'));
  const mutatorChipsEl = /** @type {HTMLElement} */ (document.getElementById('mutator-chips'));
  const mutatorsClearBtn = /** @type {HTMLButtonElement} */ (document.getElementById('mutators-clear-btn'));

  // Mobile Bottom Sheet & Quick Action Bar + Focus Mode HUD
  const controlsSheetBackdropEl = /** @type {HTMLElement | null} */ (document.getElementById('controls-sheet-backdrop'));
  const controlsSheetEl = /** @type {HTMLElement | null} */ (document.getElementById('controls-sheet'));
  const controlsSheetBodyEl = /** @type {HTMLElement | null} */ (document.getElementById('controls-sheet-body'));
  const sheetCloseBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('sheet-close-btn'));
  const mobilePlayBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('mobile-play-btn'));
  const mobileSpeedBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('mobile-speed-btn'));
  const mobileRaysBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('mobile-rays-btn'));
  const mobileControlsBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('mobile-controls-btn'));
  const focusPlayBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('focus-play-btn'));
  const focusSpeedBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('focus-speed-btn'));
  const focusClockEl = /** @type {HTMLElement | null} */ (document.getElementById('focus-clock'));
  const focusExitBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('focus-exit-btn'));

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

  // Arena status bar & Mode HUD banner
  const statusModeEl = /** @type {HTMLElement} */ (document.getElementById('status-mode'));
  const statusMapEl = /** @type {HTMLElement} */ (document.getElementById('status-map'));
  const statusMapNameEl = /** @type {HTMLElement | null} */ (document.getElementById('status-map-name'));
  const statusMapSeedEl = /** @type {HTMLElement | null} */ (document.getElementById('status-map-seed'));
  const statusMutatorsEl = /** @type {HTMLElement} */ (document.getElementById('status-mutators'));
  const statusClockEl = /** @type {HTMLElement} */ (document.getElementById('status-clock'));
  const statusClockElapsedEl = /** @type {HTMLElement | null} */ (document.getElementById('status-clock-elapsed'));
  const statusClockMaxEl = /** @type {HTMLElement | null} */ (document.getElementById('status-clock-max'));
  const statusClockTickEl = /** @type {HTMLElement | null} */ (document.getElementById('status-clock-tick'));
  const statusAliveEl = /** @type {HTMLElement} */ (document.getElementById('status-alive'));
  const statusHashEl = /** @type {HTMLElement} */ (document.getElementById('status-hash'));
  const modeBannerEl = /** @type {HTMLElement} */ (document.getElementById('mode-banner'));
  const explainerModeBadgeEl = /** @type {HTMLElement | null} */ (document.getElementById('explainer-mode-badge'));
  const brainLabIntroCopyEl = /** @type {HTMLElement | null} */ (document.getElementById('brain-lab-intro-copy'));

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
  const killcamBtn = /** @type {HTMLButtonElement} */ (document.getElementById('killcam-btn'));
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
  const tourneyModeEl = /** @type {HTMLSelectElement} */ (document.getElementById('tourney-mode'));
  const tourneyMutatorsEl = /** @type {HTMLSelectElement} */ (document.getElementById('tourney-mutators'));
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
  let killCamEnabled = true;
  let focusModeActive = false;
  let sheetOpen = false;
  let usingMobileSheet = false;
  /** @type {HTMLElement | null} */
  let lastSheetOpener = null;

  const mobileSheetMq =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 600px) and (orientation: portrait)')
      : null;

  let selectedMode = 'battle-royale';
  /** @type {Set<string>} */
  let selectedMutators = new Set(['meteor-shower']);
  let selectedBoss = '';
  /** @type {string[]} */
  let selectedRoster = Array.from(BUILTIN_STRATEGY_IDS);

  /** @type {Set<string>} */
  let enabledMindRays = new Set();
  /** @type {string | null} */
  let spotlightTankId = null;
  /** @type {string | null} */
  let hoveredTankId = null;
  let selectedExplainerId = 'a-star';
  /** @type {Record<string, number>} */
  let latestTournamentElo = {};

  // Commentary & HUD dirty caches
  let cachedEventCount = -1;
  /** @type {ReturnType<typeof buildCommentaryLog>} */
  let cachedAllCommentary = [];
  let lastRenderedPinCount = '';
  let lastRenderedTick = -1;
  let lastHudDomPaintMs = 0;
  let suppressHashListener = false;
  let toastTimer = null;

  /** @type {ReturnType<typeof startChunkedTournament> | null} */
  let activeTourneyHandle = null;
  /** @type {any} */
  let lastTourneyState = null;

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible');
    }, 2400);
  }

  // --- Populate Static Select Controls ---
  function initControls() {
    // Mode pills
    modePillsEl.innerHTML = gameModes
      .map((m) => {
        const col = MODE_COLORS[m.id] || '#00F5FF';
        return `
          <button
            type="button"
            class="mode-pill"
            data-mode-id="${escapeHtml(m.id)}"
            style="--mode-color:${col}"
            title="${escapeHtml(m.description)}"
          >
            <span>${escapeHtml(m.shortLabel)}</span>
            <span class="mode-pill-tag">${escapeHtml(m.id === 'battle-royale' ? 'ROYALE' : m.id === 'boss-raid' ? '1v5' : m.id === 'ctf' ? 'CORES' : m.id === 'koth' ? 'HILL' : 'BRAWL')}</span>
          </button>
        `;
      })
      .join('');

    // Boss selector
    bossSelectEl.innerHTML =
      `<option value="">Seeded Auto</option>` +
      strategies
        .map((s) => {
          const arch = ARCHETYPE_REGISTRY[s.id];
          const label = arch ? `${s.name} (${arch.codename})` : s.name;
          return `<option value="${escapeHtml(s.id)}">${escapeHtml(label)}</option>`;
        })
        .join('');

    // Mutator toggle chips
    mutatorChipsEl.innerHTML = MUTATOR_IDS.map((id) => {
      const meta = MUTATOR_REGISTRY[id];
      return `
        <button
          type="button"
          class="mutator-chip"
          data-mut-id="${escapeHtml(id)}"
          style="--mut-color:${escapeHtml(meta.color)}"
          title="${escapeHtml(meta.name)}: ${escapeHtml(meta.description)}"
        >
          <span class="mut-dot"></span>
          <span>${escapeHtml(meta.shortLabel)}</span>
        </button>
      `;
    }).join('');

    // Map selects (6 presets including Reactor Foundry & Warp Nexus — text-only, zero emoji)
    mapSelect.innerHTML = MAP_PRESETS.map(
      (m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)}${m.hasHazards ? ' [Hazards]' : ''}</option>`
    ).join('');

    tourneyMapEl.innerHTML =
      `<option value="all">All ${MAP_PRESETS.length} Maps (Balanced Rotation)</option>` +
      MAP_PRESETS.map(
        (m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)}</option>`
      ).join('');

    // Speed buttons
    speedGroupEl.innerHTML = SPEED_OPTIONS.map(
      (s) =>
        `<button type="button" class="speed-btn${s === speed ? ' is-active' : ''}" data-speed="${s}">${s}x</button>`
    ).join('');

    renderRosterPopover();

    // Tournament roster toggles
    tourneyRosterEl.innerHTML = strategies
      .map((s) => {
        const col = getDisplayColor(s.id, false);
        return `
          <label class="tourney-roster-chip" style="--chip-color:${escapeHtml(col)}">
            <input type="checkbox" value="${escapeHtml(s.id)}" checked />
            <span class="check-box" aria-hidden="true"></span>
            <span class="chip-dot"></span>
            <span>${escapeHtml(s.name)}</span>
          </label>
        `;
      })
      .join('');

    renderBrainLab();
  }

  function renderModeAndMutatorControls() {
    for (const btn of modePillsEl.querySelectorAll('[data-mode-id]')) {
      const isActive = btn.getAttribute('data-mode-id') === selectedMode;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }

    bossPickerGroupEl.hidden = selectedMode !== 'boss-raid';
    bossSelectEl.value = selectedBoss;

    for (const chip of mutatorChipsEl.querySelectorAll('[data-mut-id]')) {
      const id = chip.getAttribute('data-mut-id');
      const isOn = id ? selectedMutators.has(id) : false;
      chip.classList.toggle('is-on', isOn);
      chip.setAttribute('aria-pressed', isOn ? 'true' : 'false');
    }

    mutatorsQuickBtn.textContent =
      selectedMutators.size > 0 ? `Mutators (${selectedMutators.size})` : 'Mutators';
    mutatorsQuickBtn.classList.toggle('is-active', selectedMutators.size > 0);
  }

  function renderRosterPopover() {
    const parity = selectedMutators.has('parity-classic');
    rosterCheckboxesEl.innerHTML = strategies
      .map((s) => {
        const checked = selectedRoster.includes(s.id);
        const col = getDisplayColor(s.id, parity);
        const arch = ARCHETYPE_REGISTRY[s.id];
        return `
          <label class="roster-option" style="--chip-color:${escapeHtml(col)}">
            <input type="checkbox" value="${escapeHtml(s.id)}" ${checked ? 'checked' : ''} />
            <span class="check-box" aria-hidden="true"></span>
            <span class="chip-dot"></span>
            <span class="roster-option-name">${escapeHtml(s.name)}</span>
            <span class="roster-option-paradigm">${escapeHtml(arch ? arch.codename : s.paradigm)}</span>
          </label>
        `;
      })
      .join('');
    rosterToggleBtn.textContent = `Roster (${selectedRoster.length})`;
  }

  function syncMobileSheetHosting() {
    const shouldUseSheet = Boolean(mobileSheetMq && mobileSheetMq.matches);
    if (shouldUseSheet === usingMobileSheet) return;
    usingMobileSheet = shouldUseSheet;

    if (shouldUseSheet) {
      if (controlsSheetBodyEl) {
        if (modeStripBarEl) controlsSheetBodyEl.appendChild(modeStripBarEl);
        if (configBarEl) controlsSheetBodyEl.appendChild(configBarEl);
        if (playbackDeckEl) controlsSheetBodyEl.appendChild(playbackDeckEl);
        if (mindrayBarEl) controlsSheetBodyEl.appendChild(mindrayBarEl);
      }
      topbarEl?.classList.remove('is-settings-open');
      setSheetOpen(false);
    } else {
      setSheetOpen(false);
      if (topbarControlsHostEl) {
        if (modeStripBarEl) topbarControlsHostEl.appendChild(modeStripBarEl);
        if (configBarEl) topbarControlsHostEl.appendChild(configBarEl);
      }
      if (stageDeckHostEl) {
        if (mindrayBarEl) stageDeckHostEl.appendChild(mindrayBarEl);
        if (playbackDeckEl) stageDeckHostEl.appendChild(playbackDeckEl);
      }
    }
    requestAnimationFrame(() => renderer.resize());
  }

  function setSheetOpen(open, opener = null) {
    sheetOpen = Boolean(open && usingMobileSheet);
    if (sheetOpen && opener) lastSheetOpener = opener;
    if (controlsSheetEl) controlsSheetEl.hidden = !sheetOpen;
    if (controlsSheetBackdropEl) controlsSheetBackdropEl.hidden = !sheetOpen;
    document.body.classList.toggle('is-sheet-open', sheetOpen);
    settingsToggleBtn?.setAttribute('aria-expanded', sheetOpen ? 'true' : 'false');
    mobileControlsBtn?.setAttribute('aria-expanded', sheetOpen ? 'true' : 'false');
    if (!sheetOpen) {
      rosterPopover.hidden = true;
      rosterToggleBtn.setAttribute('aria-expanded', 'false');
      if (lastSheetOpener && opener === null) {
        lastSheetOpener.focus?.();
        lastSheetOpener = null;
      }
    }
  }

  function setSettingsOpen(open, opener = null) {
    if (usingMobileSheet) {
      setSheetOpen(open, opener);
      return;
    }
    if (!topbarEl || !settingsToggleBtn) return;
    topbarEl.classList.toggle('is-settings-open', open);
    settingsToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open) {
      rosterPopover.hidden = true;
      rosterToggleBtn.setAttribute('aria-expanded', 'false');
    }
    renderer.resize();
  }

  function applyFocusModeState(active) {
    focusModeActive = Boolean(active);
    if (focusModeActive && activeTab !== 'arena') {
      switchTab('arena');
    }
    if (focusModeActive) {
      setSheetOpen(false);
    }
    document.body.classList.toggle('is-focus-mode', focusModeActive);
    if (focusModeBtn) {
      focusModeBtn.setAttribute('aria-pressed', focusModeActive ? 'true' : 'false');
      focusModeBtn.setAttribute(
        'aria-label',
        focusModeActive ? 'Exit fullscreen focus mode' : 'Enter fullscreen focus mode'
      );
      focusModeBtn.innerHTML = `${renderIcon(focusModeActive ? 'compress' : 'expand', { size: 14 })}<span class="btn-label-desktop">${focusModeActive ? 'Exit' : 'Focus'}</span>`;
    }
    requestAnimationFrame(() => renderer.resize());
    setTimeout(() => renderer.resize(), 120);
  }

  function setFocusMode(active) {
    const next = Boolean(active);
    applyFocusModeState(next);
    try {
      if (next) {
        if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
          const p = document.documentElement.requestFullscreen();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      } else if (document.fullscreenElement && document.exitFullscreen) {
        const p = document.exitFullscreen();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch {
      // CSS-only Focus Mode fallback already active
    }
  }

  function cyclePlaybackSpeed() {
    const idx = SPEED_OPTIONS.indexOf(speed);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    speed = next;
    syncSpeedControls();
  }

  function syncSpeedControls() {
    for (const b of speedGroupEl.querySelectorAll('.speed-btn')) {
      const active = Number(b.getAttribute('data-speed')) === speed;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    if (mobileSpeedBtn) {
      mobileSpeedBtn.textContent = `${speed}x`;
      mobileSpeedBtn.setAttribute('aria-label', `Playback speed ${speed}x, tap to cycle`);
    }
    if (focusSpeedBtn) {
      focusSpeedBtn.textContent = `${speed}x`;
      focusSpeedBtn.setAttribute('aria-label', `Playback speed ${speed}x, tap to cycle`);
    }
  }

  function switchTab(nextTab) {
    if (focusModeActive && nextTab !== 'arena') {
      setFocusMode(false);
    }
    if (sheetOpen) setSheetOpen(false);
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
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (activeTab === 'arena') {
      requestAnimationFrame(() => renderer.resize());
    }
  }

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
  function loadMatch(matchCfg, opts = {}) {
    const preset = getMapPreset(matchCfg.mapId || 'open-yard');
    const modeHandler = getGameMode(matchCfg.gameMode || 'ffa');
    const entrants = sanitizeEntrants(matchCfg.entrants);
    const seed = String(matchCfg.seed ?? 'overdrive-42').trim() || 'overdrive-42';

    const resolvedMuts = resolveActiveMutators(seed, matchCfg.mutators, {
      parityMode: matchCfg.parityMode,
      chaosRoll: matchCfg.chaosRoll,
    });

    selectedMode = modeHandler.meta.id;
    selectedMutators = new Set(resolvedMuts);
    selectedBoss = selectedMode === 'boss-raid' ? String(matchCfg.bossStrategy || '') : '';
    selectedRoster = Array.from(new Set(entrants));
    if (selectedRoster.length < 2) selectedRoster = Array.from(BUILTIN_STRATEGY_IDS);

    const normalized = {
      seed,
      mapId: preset.id,
      gameMode: selectedMode,
      mutators: resolvedMuts.length > 0 ? resolvedMuts : undefined,
      bossStrategy: selectedBoss || undefined,
      parityMode: matchCfg.parityMode === true ? true : undefined,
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

    // Sync header form controls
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
    renderModeAndMutatorControls();
    renderRosterPopover();

    // Reset commentary & scrubber caches
    cachedEventCount = -1;
    cachedAllCommentary = [];
    lastRenderedPinCount = '';
    lastRenderedTick = -1;

    // Configure timeline slider & storm marker
    const maxTicks = session.getMaxTicks();
    const stormStart = session.getStormStartTick();
    timelineSlider.max = String(maxTicks);
    timelineSlider.value = '0';
    if (Number.isFinite(stormStart) && stormStart < maxTicks) {
      timelineStormMarkEl.hidden = false;
      const stormPct = Math.min(100, Math.max(0, (stormStart / maxTicks) * 100));
      timelineStormMarkEl.style.left = `${stormPct}%`;
      timelineStormMarkEl.title = `Storm shrink starts at ${formatTickTime(stormStart)}`;
    } else {
      timelineStormMarkEl.hidden = true;
    }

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
    const seed = seedInput.value.trim() || 'overdrive-42';
    const mapId = mapSelect.value || 'reactor-foundry';
    /** @type {number | undefined} */
    let fogRadius;
    if (fogSelect.value === 'off') fogRadius = Infinity;
    else if (fogSelect.value === '280') fogRadius = DEFAULT_FOG_RADIUS;
    else if (fogSelect.value === '200') fogRadius = 200;

    return {
      seed,
      mapId,
      gameMode: selectedMode,
      mutators: Array.from(selectedMutators).sort(),
      bossStrategy: selectedMode === 'boss-raid' && selectedBoss ? selectedBoss : undefined,
      entrants: selectedRoster.length >= 2 ? [...selectedRoster] : Array.from(BUILTIN_STRATEGY_IDS),
      fogRadius,
    };
  }

  function updatePlayPauseButton() {
    const isEnd = session && session.isAtEnd();
    let iconName = 'play';
    let label = 'Play';
    let aria = 'Play match';
    if (isEnd && !playing) {
      iconName = 'restart';
      label = 'Replay';
      aria = 'Replay match';
    } else if (playing) {
      iconName = 'pause';
      label = 'Pause';
      aria = 'Pause match';
    }
    const html = `${renderIcon(iconName, { size: 13 })}<span>${label}</span>`;
    for (const btn of [playPauseBtn, mobilePlayBtn, focusPlayBtn]) {
      if (!btn) continue;
      btn.innerHTML = html;
      btn.setAttribute('aria-label', aria);
      btn.classList.toggle('is-playing', playing);
    }
  }

  // --- Mind-Ray Toggle Strip (updates existing chips in-place so dblclick Spotlight works cleanly) ---
  function renderMindRayToggleStrip() {
    const snap = session.getCurrentFrame().snapshot;
    const sig = snap.tanks.map((t) => `${t.id}:${t.color}`).join('|');
    if (mindRayTogglesEl.dataset.rosterSig !== sig) {
      mindRayTogglesEl.dataset.rosterSig = sig;
      mindRayTogglesEl.innerHTML = snap.tanks
        .map((t, idx) => `
          <button
            type="button"
            class="mr-chip"
            data-mr-tank="${escapeHtml(t.id)}"
            aria-pressed="false"
            style="--chip-color:${escapeHtml(t.color)}"
            title="Click to toggle ${escapeHtml(t.name)} Mind-Ray • Shift+Click or double-click to Spotlight (Key ${idx + 1})"
          >
            <span class="mr-key">${idx + 1}</span>
            <span class="chip-dot"></span>
            <span class="mr-name">${escapeHtml(t.name)}</span>
          </button>
        `)
        .join('');
    }

    for (const chip of mindRayTogglesEl.querySelectorAll('[data-mr-tank]')) {
      const id = chip.getAttribute('data-mr-tank');
      const tk = snap.tanks.find((t) => t.id === id);
      if (!tk) continue;
      const active = enabledMindRays.has(tk.id);
      const spot = spotlightTankId === tk.id;
      chip.classList.toggle('is-on', active);
      chip.classList.toggle('is-spot', spot);
      chip.classList.toggle('is-ko', !tk.alive);
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    mrLabelsBtn.textContent = showIntentLabels ? 'Intents: ON' : 'Intents: OFF';
    mrLabelsBtn.classList.toggle('is-active', showIntentLabels);
    mrLabelsBtn.setAttribute('aria-pressed', showIntentLabels ? 'true' : 'false');

    if (mobileRaysBtn) {
      const n = enabledMindRays.size;
      const total = snap.tanks.length;
      const rayTxt = n === 0 ? 'Rays: 0' : n === total ? 'Rays: All' : `Rays: ${n}`;
      mobileRaysBtn.innerHTML = `${renderIcon('ray', { size: 14 })}<span>${rayTxt}</span>`;
      mobileRaysBtn.classList.toggle('is-active', n > 0);
    }
  }

  function toggleBrainMindRay(tankId, solo = false) {
    const snap = session.getCurrentFrame().snapshot;
    const tank = snap.tanks.find((t) => t.id === tankId);
    if (!tank) return;

    if (solo) {
      if (spotlightTankId === tankId && enabledMindRays.size === 1) {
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
      gameMode: snap.gameMode,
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

  // --- Mode HUD Banner (Boss HP / CTF Score / KOTH Control / BR Phase) ---
  function updateModeBannerDom(snap) {
    const ms = snap.modeState;
    if (!ms || snap.gameMode === 'ffa') {
      modeBannerEl.hidden = true;
      return;
    }

    modeBannerEl.hidden = false;

    if (snap.gameMode === 'boss-raid') {
      const boss = snap.tanks.find((t) => t.isBoss) || snap.tanks.find((t) => t.id === ms.bossId);
      const hp = Math.max(0, ms.bossHp ?? boss?.hp ?? 0);
      const maxHp = Math.max(1, ms.bossMaxHp ?? boss?.maxHp ?? 600);
      const pct = Math.min(100, (hp / maxHp) * 100);
      const phase = ms.bossPhase || 1;
      const lives = ms.raiderLivesRemaining ?? 0;
      const novaSec = phase >= 2 ? ` • NOVA ${(Math.max(0, ms.novaCooldown ?? 0) / TICK_RATE).toFixed(1)}s` : '';

      modeBannerEl.innerHTML = `
        <div class="boss-hud">
          <div class="boss-hud-top">
            <span class="boss-hud-title">
              <span class="hud-inline">${renderIcon('star', { size: 12 })}<span>${escapeHtml(boss?.codename || boss?.name || 'APEX BOSS')}</span></span>
              <span class="boss-phase-pill${phase >= 2 ? ' is-enraged' : ''}">${phase >= 2 ? `${renderIcon('hazard', { size: 11 })}<span>P2 ENRAGE</span>` : 'PHASE 1'}</span>
            </span>
            <span class="mono hud-inline">${Math.ceil(hp)}/${maxHp} HP<span class="hide-compact">${novaSec}</span> • ${renderIcon('shield', { size: 11 })}<span>${lives}</span><span class="hide-compact"> LIVES</span></span>
          </div>
          <div class="boss-hp-rail">
            <div class="boss-hp-fill" style="width:${pct.toFixed(1)}%"></div>
            <div class="boss-hp-midmark" title="Phase 2 Enrage Threshold (50% HP)"></div>
          </div>
        </div>
      `;
    } else if (snap.gameMode === 'ctf') {
      const sc = ms.teamScores || { cyan: 0, crimson: 0 };
      const cCore = ms.cores?.find((c) => c.teamId === 'cyan');
      const rCore = ms.cores?.find((c) => c.teamId === 'crimson');
      const cState = cCore ? String(cCore.state).toUpperCase() : 'HOME';
      const rState = rCore ? String(rCore.state).toUpperCase() : 'HOME';
      modeBannerEl.innerHTML = `
        <div class="ctf-hud">
          <span class="ctf-team-cyan hud-inline">${renderIcon('diamond', { size: 11 })}<span>CYAN ${sc.cyan}</span><small>(${escapeHtml(cState)})</small></span>
          <span class="ctf-score-center">FIRST TO ${ms.capturesToWin || 3}</span>
          <span class="ctf-team-crimson hud-inline"><small>(${escapeHtml(rState)})</small><span>CRIMSON ${sc.crimson}</span>${renderIcon('diamond', { size: 11 })}</span>
        </div>
      `;
    } else if (snap.gameMode === 'koth' && ms.hill) {
      const hill = ms.hill;
      const owner = hill.ownerId ? snap.tanks.find((t) => t.id === hill.ownerId) : null;
      const shiftSec = Math.max(0, ((hill.nextShiftTick || 450) - snap.tick) / TICK_RATE).toFixed(1);
      let leader = null;
      let topScore = -1;
      for (const t of snap.tanks) {
        const s = ms.scores?.[t.id] ?? t.score ?? 0;
        if (s > topScore) {
          topScore = s;
          leader = t;
        }
      }
      const statusHtml = hill.contested
        ? `${renderIcon('crossed', { size: 12 })}<span>CONTESTED</span>`
        : owner
          ? `${renderIcon('crown', { size: 12 })}<span>${escapeHtml(owner.name.toUpperCase())}<span class="hide-compact"> HOLDING</span></span>`
          : '<span>HILL OPEN</span>';
      modeBannerEl.innerHTML = `
        <div class="koth-hud">
          <span class="hud-inline" style="color:${escapeHtml(owner?.color || '#39FF14')}">${statusHtml}</span>
          <span><span class="hide-compact">LEADER: </span>${escapeHtml(leader?.name || '—')} ${Math.max(0, topScore)}/${ms.targetScore || 600}</span>
          <span style="color:var(--neon-cyan)">SHIFT ${shiftSec}s</span>
        </div>
      `;
    } else if (snap.gameMode === 'battle-royale') {
      const phase = ms.stormPhase || 0;
      const nextDrop = ms.supplyDrops?.[0];
      const dropHtml = nextDrop
        ? `${renderIcon('diamond', { size: 11 })}<span>DROP ${(nextDrop.ticksLeft / TICK_RATE).toFixed(1)}s</span>`
        : `<span>SIPHON +${BR_KILL_SIPHON_HP} HP<span class="hide-compact"> &amp; FULL AMMO</span></span>`;
      modeBannerEl.innerHTML = `
        <div class="br-hud">
          <span class="hud-inline" style="color:#FF6A00">${renderIcon('diamond', { size: 10 })}<span><span class="hide-compact">BATTLE ROYALE • </span>${phase === 0 ? 'PRE-STORM' : `STORM P${phase}/3`}</span></span>
          <span class="hud-inline" style="color:#FFD700">${dropHtml}</span>
        </div>
      `;
    }
  }

  // --- Archetype Tactical Scoreboard Cards ---
  function updateScoreboardDom() {
    const frame = session.getCurrentFrame();
    const snap = frame.snapshot;
    const overlays = frame.overlays || {};
    const mode = snap.gameMode || 'ffa';
    const ms = snap.modeState || {};

    const aliveCount = snap.tanks.filter((t) => t.alive).length;
    scoreboardAlivePillEl.innerHTML =
      mode === 'boss-raid'
        ? `<span class="hud-inline">BOSS P${ms.bossPhase || 1} • ${renderIcon('shield', { size: 11 })}${ms.raiderLivesRemaining ?? 0}</span>`
        : `${aliveCount}/${snap.tanks.length} ALIVE`;

    // Mode-aware ranking
    const sorted = [...snap.tanks].sort((a, b) => {
      if (mode === 'boss-raid') {
        if (a.isBoss !== b.isBoss) return a.isBoss ? -1 : 1;
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        if (Math.abs(b.damageDealt - a.damageDealt) > 0.1) return b.damageDealt - a.damageDealt;
        return b.kills - a.kills;
      }
      if (mode === 'koth') {
        const sa = ms.scores?.[a.id] ?? a.score ?? 0;
        const sb = ms.scores?.[b.id] ?? b.score ?? 0;
        if (sb !== sa) return sb - sa;
      }
      if (mode === 'ctf') {
        if ((b.captures || 0) !== (a.captures || 0)) return (b.captures || 0) - (a.captures || 0);
        if (Boolean(b.carryingCore) !== Boolean(a.carryingCore)) return b.carryingCore ? 1 : -1;
      }
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (a.alive && b.alive && Math.abs(b.hp - a.hp) > 0.1) return b.hp - a.hp;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (Math.abs(b.damageDealt - a.damageDealt) > 0.1) return b.damageDealt - a.damageDealt;
      return a.id < b.id ? -1 : 1;
    });

    scoreboardListEl.innerHTML = sorted
      .map((t, idx) => {
        const hpPct = Math.max(0, Math.min(100, (t.hp / Math.max(1, t.maxHp)) * 100));
        const shield = t.shield || 0;
        const shieldPct = shield > 0 ? Math.min(100, (shield / Math.max(1, t.maxShield || 40)) * 100) : 0;
        const rayOn = enabledMindRays.has(t.id);
        const isSpot = spotlightTankId === t.id;
        const intent = t.alive ? overlays[t.id]?.intentLabel || t.paradigm : 'Eliminated';

        const arch = ARCHETYPE_REGISTRY[t.strategyId] || STANDARD_ARCHETYPE;
        const pal = t.archetypeId === 'standard' ? { primary: t.color, core: '#ffffff', accent: t.color } : arch.palette;
        const weaponSpec = getWeaponSpec(t.weaponId);
        const specialSpec = getSpecialSpec(t.specialId);

        const hullSvg = renderArchetypeSvg(t.hullShape || arch.hullShape, pal, {
          size: 26,
          radius: t.radius || arch.radius,
          isBoss: t.isBoss,
        });

        const statusClass = !t.alive
          ? 'status-ko'
          : t.overchargeTicks > 0
            ? 'status-oc'
            : shield > 0
              ? 'status-shield'
              : 'status-alive';
        const statusLabel = !t.alive
          ? 'KO'
          : shield > 0
            ? `${Math.ceil(t.hp)}+${Math.ceil(shield)}`
            : `${Math.ceil(t.hp)} HP`;

        // Mode-specific badge pill (zero emoji, crisp inline SVGs)
        let modePill = `<span class="score-kills" title="Eliminations">${t.kills} KO</span>`;
        if (mode === 'koth') {
          const pts = ms.scores?.[t.id] ?? t.score ?? 0;
          modePill = `<span class="score-mode-pill" title="Hill Points">${pts} PTS</span>`;
        } else if (mode === 'ctf') {
          const teamCls = t.teamId === 'crimson' ? ' is-crimson' : '';
          const coreFlag = t.carryingCore ? ` ${renderIcon('diamond', { size: 10 })}` : '';
          modePill = `<span class="score-mode-pill hud-inline${teamCls}" title="Team & Captures">${String(t.teamId || '').slice(0, 3).toUpperCase()} ${t.captures || 0}${coreFlag}</span>`;
        } else if (mode === 'boss-raid') {
          modePill = t.isBoss
            ? `<span class="score-mode-pill hud-inline is-boss">${renderIcon('star', { size: 10 })}<span>BOSS P${t.bossPhase || 1}</span></span>`
            : `<span class="score-mode-pill hud-inline">${renderIcon('shield', { size: 10 })}<span>${t.lives ?? 0}</span></span>`;
        }

        // Compact ammo pips (cap 10)
        const maxPips = Math.min(10, t.maxAmmo || 5);
        const fullPips = Math.round((t.ammo / Math.max(1, t.maxAmmo || 5)) * maxPips);
        const ammoDots = Array.from({ length: maxPips }, (_, a) =>
          `<span class="ammo-dot${a < fullPips ? ' is-full' : ''}"></span>`
        ).join('');

        // Special ability charge bar
        let specialHtml = '';
        if (specialSpec && t.specialMaxCooldown > 0) {
          const rem = t.specialCooldown || 0;
          const isRamActive = t.specialId === 'nitro-ram' && (t.ramTicks || 0) > 0;
          const ready = rem <= 0 && t.alive;
          const chargePct = isRamActive
            ? 100
            : Math.max(0, Math.min(100, (1 - rem / Math.max(1, t.specialMaxCooldown)) * 100));
          const spLabel = isRamActive
            ? 'RAM ACTIVE!'
            : ready
              ? `${specialSpec.shortLabel} RDY`
              : `${specialSpec.shortLabel} ${(rem / TICK_RATE).toFixed(1)}s`;
          specialHtml = `
            <div class="special-row" title="${escapeHtml(specialSpec.name)}">
              <span class="special-tag${isRamActive ? ' is-active' : ready ? ' is-ready' : ''}">${escapeHtml(spLabel)}</span>
              <div class="special-track">
                <div class="special-fill${ready ? ' is-ready' : ''}" style="width:${chargePct.toFixed(0)}%"></div>
              </div>
            </div>
          `;
        }

        return `
          <div
            class="score-row${!t.alive ? ' is-ko' : ''}${t.isBoss ? ' is-boss' : ''}${isSpot ? ' is-spot' : ''}${selectedExplainerId === t.strategyId ? ' is-inspected' : ''}"
            style="--tank-color:${escapeHtml(t.color)}"
            data-score-tank="${escapeHtml(t.id)}"
            data-score-strategy="${escapeHtml(t.strategyId)}"
          >
            <div class="score-top">
              <div class="score-identity">
                <span class="score-rank">#${idx + 1}</span>
                <span class="score-hull">${hullSvg}</span>
                <div class="score-name-col">
                  <div class="score-name-line">
                    <span class="score-name">${escapeHtml(t.name)}</span>
                    <span class="score-weapon-badge">${escapeHtml(weaponSpec.badge || 'CANNON')}</span>
                  </div>
                  <span class="score-codename">${escapeHtml(t.codename || t.paradigm)}</span>
                </div>
              </div>
              <div class="score-badges">
                ${modePill}
                <span class="score-status ${statusClass}">${statusLabel}</span>
              </div>
            </div>

            <div class="score-bar-row">
              <div class="hp-shield-wrap">
                <div class="hp-track">
                  <div class="hp-fill" style="width:${hpPct.toFixed(1)}%"></div>
                </div>
                ${
                  shield > 0
                    ? `<div class="shield-track"><div class="shield-fill" style="width:${shieldPct.toFixed(1)}%"></div></div>`
                    : ''
                }
              </div>
              <div class="ammo-strip" title="Ammo ${t.ammo}/${t.maxAmmo}">${ammoDots}</div>
            </div>

            ${specialHtml}

            <div class="score-foot">
              <span class="score-intent" title="${escapeHtml(intent)}">${escapeHtml(intent)}</span>
              <div class="score-actions">
                <button
                  type="button"
                  class="mini-btn${rayOn ? ' is-on' : ''}"
                  data-action="toggle-ray"
                  data-tank-id="${escapeHtml(t.id)}"
                  aria-pressed="${rayOn ? 'true' : 'false'}"
                  aria-label="Toggle ${escapeHtml(t.name)} Mind-Ray overlay"
                  title="Toggle Mind-Ray overlay"
                >${rayOn ? 'Ray ON' : 'Ray OFF'}</button>
                <button
                  type="button"
                  class="mini-btn"
                  data-action="inspect-brain"
                  data-strategy-id="${escapeHtml(t.strategyId)}"
                  data-tank-id="${escapeHtml(t.id)}"
                  aria-label="Inspect ${escapeHtml(t.name)} brain and archetype"
                  title="How this brain & archetype work"
                >?</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // --- Shared Overdrive Archetype Stat & Loadout Markup (100% Registry-Driven) ---
  function renderArchetypeDetailsMarkup(info) {
    return `
      <div class="stat-bars-grid">
        <div class="stat-bar-item">
          <div class="stat-bar-head"><span>HULL SIZE</span><strong>r=${info.radius}px</strong></div>
          <div class="stat-bar-rail"><div class="stat-bar-fill" style="width:${info.stats.sizePct}%"></div></div>
        </div>
        <div class="stat-bar-item">
          <div class="stat-bar-head"><span>ARMOR HP</span><strong>${info.stats.hp}${info.stats.armorPct > 0 ? ` (${info.stats.armorPct}% DR)` : ''}</strong></div>
          <div class="stat-bar-rail"><div class="stat-bar-fill" style="width:${info.stats.hpPct}%"></div></div>
        </div>
        <div class="stat-bar-item">
          <div class="stat-bar-head"><span>TOP SPEED</span><strong>${info.stats.speed} px/s</strong></div>
          <div class="stat-bar-rail"><div class="stat-bar-fill" style="width:${info.stats.speedPct}%"></div></div>
        </div>
        <div class="stat-bar-item">
          <div class="stat-bar-head"><span>FIREPOWER</span><strong>${info.stats.maxAmmo} clip</strong></div>
          <div class="stat-bar-rail"><div class="stat-bar-fill" style="width:${info.stats.burstPct}%"></div></div>
        </div>
      </div>

      <div class="loadout-grid">
        <div class="loadout-box">
          <div class="loadout-kicker">
            <span>WEAPON</span>
            <span>${escapeHtml(info.weapon.badge)}</span>
          </div>
          <div class="loadout-title">${escapeHtml(info.weapon.name)}</div>
          <p class="loadout-desc">${escapeHtml(info.weapon.desc)}</p>
        </div>
        <div class="loadout-box">
          <div class="loadout-kicker">
            <span>SPECIAL</span>
            <span>${info.special.cooldownSec > 0 ? `CD ${info.special.cooldownSec}s` : 'NONE'}</span>
          </div>
          <div class="loadout-title">${escapeHtml(info.special.name)}</div>
          <p class="loadout-desc">${escapeHtml(info.special.desc)}</p>
        </div>
      </div>
    `;
  }

  // --- "How This Brain Thinks" Sidebar Panel (reflects live archetype / Boss / Parity) ---
  function renderExplainerPanel() {
    const snap = session.getCurrentFrame().snapshot;
    const parityActive = Array.isArray(snap.activeMutators) && snap.activeMutators.includes('parity-classic');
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
            aria-pressed="${active ? 'true' : 'false'}"
            style="--chip-color:${escapeHtml(t.color)}"
          >
            <span class="chip-dot"></span>
            <span>${escapeHtml(t.name)}</span>
          </button>
        `;
      })
      .join('');

    const tankMeta = uniqueStrats.get(selectedExplainerId);
    const info = getBrainExplainer(selectedExplainerId, tankMeta, {
      liveTank: tankMeta,
      parityClassic: parityActive,
    });
    const svg = renderArchetypeSvg(info.hullShape, info.palette, {
      size: 42,
      radius: info.radius,
      isBoss: info.isBoss,
    });

    if (explainerModeBadgeEl) {
      explainerModeBadgeEl.textContent = info.isBoss
        ? 'APEX BOSS'
        : parityActive
          ? 'CLASSIC PARITY'
          : 'OVERDRIVE ARCHETYPE';
    }

    explainerBodyEl.innerHTML = `
      <div class="exp-header" style="--brain-color:${escapeHtml(info.color)}">
        <div class="exp-hero-left">
          <div class="exp-silhouette-box">
            ${svg}
            <span class="exp-radius-chip">r${info.radius}</span>
          </div>
          <div>
            <div class="exp-title-row">
              <span class="exp-badge">${escapeHtml(info.badge)}</span>
              <h4 class="exp-name">${escapeHtml(info.name)}</h4>
              <span class="exp-codename">${escapeHtml(info.codename)}</span>
            </div>
            <div class="exp-paradigm">${escapeHtml(info.paradigm)}</div>
            <code class="exp-formula">${escapeHtml(info.formula)}</code>
          </div>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          data-action="spotlight-strat"
          data-strategy-id="${escapeHtml(info.id)}"
        >${renderIcon('ray', { size: 13 })}<span>Spotlight</span></button>
      </div>

      <div style="--brain-color:${escapeHtml(info.color)}">
        ${renderArchetypeDetailsMarkup(info)}
      </div>

      <div class="exp-section-label">How the Algorithm Plays It</div>
      <p class="exp-summary">${escapeHtml(info.summary)}</p>

      <div class="exp-legend">
        <div class="exp-subhead">Weaponized Mind-Ray Key</div>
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
          <span class="tradeoff-label">Strengths</span>
          <p>${escapeHtml(info.strength)}</p>
        </div>
        <div class="tradeoff-box is-con">
          <span class="tradeoff-label">Weaknesses</span>
          <p>${escapeHtml(info.blindSpot)}</p>
        </div>
      </div>

      <div class="exp-concepts">
        ${info.concepts.map((c) => `<span class="concept-tag">${escapeHtml(c)}</span>`).join('')}
      </div>
    `;
  }

  // --- Full Overdrive Brain Lab Tab (100% Registry-Driven) ---
  function renderBrainLab() {
    if (brainLabIntroCopyEl) {
      const bounds = getArchetypeStatBounds();
      const ratio = (bounds.maxRadius / Math.max(1, bounds.minRadius)).toFixed(1);
      brainLabIntroCopyEl.innerHTML =
        `In <strong>tankFlow: OVERDRIVE</strong>, all 6 computer science paradigms pilot asymmetric hulls read live from the archetype registry (spanning <strong>${ratio}×</strong> hitbox size from <code>r=${bounds.minRadius}px</code> to <code>r=${bounds.maxRadius}px</code>), fire signature weapons from the weapon registry, and trigger cooldown specials projected live via <strong>Mind-Ray overlays</strong>. Toggle <strong>Classic Parity</strong> anytime for equal-hardware benchmarks.`;
    }

    brainLabGridEl.innerHTML = strategies
      .map((m) => {
        const info = getBrainExplainer(m.id, m);
        const svg = renderArchetypeSvg(info.hullShape, info.palette, { size: 46, radius: info.radius });

        return `
          <article class="brain-card" style="--brain-color:${escapeHtml(info.color)}">
            <div class="brain-card-head">
              <div class="exp-hero-left">
                <div class="exp-silhouette-box">
                  ${svg}
                  <span class="exp-radius-chip">r${info.radius}</span>
                </div>
                <div>
                  <div class="exp-title-row">
                    <span class="exp-badge">${escapeHtml(info.badge)}</span>
                    <h3>${escapeHtml(info.name)}</h3>
                    <span class="exp-codename">${escapeHtml(info.codename)}</span>
                  </div>
                  <div class="brain-card-paradigm">${escapeHtml(info.paradigm)}</div>
                </div>
              </div>
              <button
                type="button"
                class="btn btn-accent btn-sm"
                data-lab-spotlight="${escapeHtml(info.id)}"
              >${renderIcon('ray', { size: 13 })}<span>Spotlight in Arena</span></button>
            </div>
            <code class="exp-formula">${escapeHtml(info.formula)}</code>
            ${renderArchetypeDetailsMarkup(info)}
            <div class="exp-section-label">How the Algorithm Plays It</div>
            <p class="exp-summary">${escapeHtml(info.summary)}</p>
            <div class="exp-legend">
              <div class="exp-subhead">What Its Mind-Ray Shows</div>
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
                <span class="tradeoff-label">Strengths</span>
                <p>${escapeHtml(info.strength)}</p>
              </div>
              <div class="tradeoff-box is-con">
                <span class="tradeoff-label">Weaknesses</span>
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

    // Throttle high-frequency DOM redraws to ~15Hz on desktop / 10Hz on mobile while playing fast
    const nowMs = performance.now();
    const minIntervalMs = speed >= 4 ? 110 : 65;
    if (!force && playing && !session.isAtEnd() && nowMs - lastHudDomPaintMs < minIntervalMs) {
      return;
    }
    lastHudDomPaintMs = nowMs;
    lastRenderedTick = viewTick;

    const frame = session.getCurrentFrame();
    const snap = frame.snapshot;
    const maxTicks = session.getMaxTicks();
    const recordedMax = session.getMaxRecordedTick();
    const modeMeta = getGameMode(snap.gameMode).meta;
    const modeCol = MODE_COLORS[snap.gameMode] || '#00F5FF';

    const aliveCount = snap.tanks.filter((t) => t.alive).length;
    statusModeEl.textContent = modeMeta.shortLabel;
    statusModeEl.style.setProperty('--mode-badge-color', modeCol);
    if (statusMapNameEl && statusMapSeedEl) {
      statusMapNameEl.textContent = snap.mapName;
      statusMapSeedEl.textContent = ` • ${snap.seed}`;
    } else {
      statusMapEl.textContent = `${snap.mapName} • ${snap.seed}`;
    }
    statusMapEl.title = `${snap.mapName} • Seed: ${snap.seed}`;

    const elapsedTxt = formatTickTime(viewTick);
    const maxTxt = formatTickTime(maxTicks);
    if (statusClockElapsedEl && statusClockMaxEl && statusClockTickEl) {
      statusClockElapsedEl.textContent = elapsedTxt;
      statusClockMaxEl.textContent = ` / ${maxTxt}`;
      statusClockTickEl.textContent = `(T${viewTick})`;
    } else {
      statusClockEl.textContent = `${elapsedTxt} / ${maxTxt} (T${viewTick})`;
    }
    if (focusClockEl) {
      focusClockEl.textContent = `${elapsedTxt} (T${viewTick})`;
    }
    statusAliveEl.textContent = `${aliveCount}/${snap.tanks.length} ALIVE`;
    statusHashEl.textContent = `#${snap.stateHash.slice(0, 10)}`;
    statusHashEl.title = `Deterministic State Hash: ${snap.stateHash}`;

    // Active mutator micro-pills
    const muts = snap.activeMutators || [];
    statusMutatorsEl.innerHTML = muts
      .map((id) => {
        const meta = MUTATOR_REGISTRY[id];
        if (!meta) return '';
        return `<span class="mut-micro" style="--mut-color:${escapeHtml(meta.color)}" title="${escapeHtml(meta.name)}">${escapeHtml(meta.shortLabel)}</span>`;
      })
      .join('');

    updateModeBannerDom(snap);

    // Scrubber bar visuals
    const sliderMax = session.isMatchFinished() ? Math.max(1, recordedMax) : maxTicks;
    timelineSlider.max = String(sliderMax);
    timelineSlider.value = String(viewTick);

    const playedPct = Math.min(100, (viewTick / sliderMax) * 100);
    const bufferedPct = Math.min(100, (recordedMax / sliderMax) * 100);
    const stormStart = session.getStormStartTick();

    timelineFillEl.style.width = `${playedPct.toFixed(2)}%`;
    timelineBufferedEl.style.width = `${bufferedPct.toFixed(2)}%`;
    if (Number.isFinite(stormStart) && stormStart < sliderMax) {
      timelineStormMarkEl.hidden = false;
      timelineStormMarkEl.style.left = `${Math.min(100, (stormStart / sliderMax) * 100).toFixed(2)}%`;
    } else {
      timelineStormMarkEl.hidden = true;
    }
    timelineTimeEl.textContent = `${formatTickTime(viewTick)} / ${formatTickTime(sliderMax)}`;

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
    const arch = ARCHETYPE_REGISTRY[id];
    return {
      name: m?.name || id,
      color: arch?.palette?.primary || m?.color || '#00F5FF',
      paradigm: arch?.codename || m?.paradigm || 'Custom',
    };
  }

  function renderTournamentState(state) {
    lastTourneyState = state;
    if (state.eloByStrategy) {
      latestTournamentElo = state.eloByStrategy;
    }

    const pct = state.total > 0 ? Math.round((state.completed / state.total) * 100) : 0;
    tourneyProgressFillEl.style.width = `${pct}%`;

    const statusWord = state.cancelled ? 'Stopped' : state.done ? 'Complete' : 'Simulating...';
    tourneyStatusTextEl.textContent = `${statusWord} — ${state.completed} / ${state.total} matches (${pct}%)`;

    const eloConserved = Math.abs(state.eloSum - state.expectedEloSum) < 0.05;
    const modeLabel = getGameMode(state.gameMode).meta.shortLabel;
    const mutLabel = state.mutators?.length ? state.mutators.join(',') : 'Overdrive';
    tourneyMetaPillsEl.innerHTML = `
      <span class="meta-pill">${state.format === 'ffa' ? `${modeLabel} Circuit` : '1v1 Round-Robin'}</span>
      <span class="meta-pill">${escapeHtml(mutLabel)}</span>
      <span class="meta-pill">${state.totalTicksSimulated.toLocaleString()} ticks</span>
      <span class="meta-pill hud-inline ${eloConserved ? 'is-ok' : ''}"><span>Elo Σ ${state.eloSum.toFixed(1)} / ${state.expectedEloSum.toFixed(0)}</span>${eloConserved ? renderIcon('check', { size: 12 }) : ''}</span>
      <span class="meta-pill mono">Hash ${escapeHtml(state.summaryHash.slice(0, 10))}</span>
    `;

    const leader = state.leaderboard[0];
    const upset = state.biggestUpset;
    const fast = state.fastestKillMatch;
    const upsetWinner = upset?.winnerId ? getStrategyDisplay(upset.winnerId) : null;
    const fastWinner = fast?.winnerId ? getStrategyDisplay(fast.winnerId) : null;

    tourneyHighlightsEl.innerHTML = `
      <div class="highlight-card" style="--hl-color:${escapeHtml(leader?.color || '#00F5FF')}">
        <div class="hl-kicker">Current Leader</div>
        <div class="hl-value">${leader ? escapeHtml(leader.name) : '—'}</div>
        <div class="hl-sub">${leader ? `${leader.elo.toFixed(1)} Elo • ${leader.wins}W (${(leader.winRate * 100).toFixed(0)}%)` : 'Run a tournament'}</div>
      </div>

      <div class="highlight-card" style="--hl-color:#FF0099">
        <div class="hl-kicker">Biggest Upset</div>
        <div class="hl-value">${upsetWinner ? escapeHtml(upsetWinner.name) : '—'}</div>
        <div class="hl-sub">${upset ? `${escapeHtml(upset.mapName)} • ${escapeHtml(upset.seed)} • Upset ${(upset.upsetScore * 100).toFixed(0)}%` : 'Awaiting matches'}</div>
        ${upset ? `<button type="button" class="btn btn-accent btn-sm hl-btn" data-replay-match-idx="${upset.index}">${renderIcon('play', { size: 11 })}<span>Watch Upset</span></button>` : ''}
      </div>

      <div class="highlight-card" style="--hl-color:#FFD700">
        <div class="hl-kicker">Fastest First Blood</div>
        <div class="hl-value">${fast ? formatTickTime(fast.fastestKillTick) : '—'}</div>
        <div class="hl-sub">${fast ? `${escapeHtml(fast.mapName)} • Won by ${escapeHtml(fastWinner?.name || 'Draw')}` : 'Awaiting matches'}</div>
        ${fast ? `<button type="button" class="btn btn-accent btn-sm hl-btn" data-replay-match-idx="${fast.index}">${renderIcon('play', { size: 11 })}<span>Watch Match</span></button>` : ''}
      </div>
    `;

    tourneyLeaderboardBodyEl.innerHTML = state.leaderboard
      .map((r) => {
        const delta = r.elo - 1200;
        const deltaStr = `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}`;
        const record =
          state.format === 'duel' ? `${r.wins}-${r.draws}-${r.losses}` : `${r.wins}-${r.losses}`;
        return `
          <tr>
            <td class="mono">#${r.position}</td>
            <td>
              <div class="lb-brain">
                <span class="chip-dot" style="background:${escapeHtml(r.color)};box-shadow:0 0 8px ${escapeHtml(r.color)}"></span>
                <div>
                  <div class="lb-name">${escapeHtml(r.name)}</div>
                  <div class="lb-paradigm">${escapeHtml(r.codename || r.paradigm)}</div>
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
                    ? `rgba(57, 255, 20, ${(0.14 + (wr - 0.5) * 0.65).toFixed(2)})`
                    : wr < 0.45
                      ? `rgba(255, 23, 68, ${(0.14 + (0.5 - wr) * 0.65).toFixed(2)})`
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

    const displayMatches = [...state.matches].reverse();
    tourneyMatchesBodyEl.innerHTML = displayMatches
      .map((m) => {
        const winDisp = m.winnerId ? getStrategyDisplay(m.winnerId) : null;
        const label = m.duel
          ? `${getStrategyDisplay(m.duel[0]).name} vs ${getStrategyDisplay(m.duel[1]).name}`
          : `${m.placements ? m.placements.length : state.entrants.length}-Bot ${getGameMode(m.gameMode).meta.shortLabel}`;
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
              <button type="button" class="btn btn-ghost btn-sm" data-replay-match-idx="${m.index}">${renderIcon('play', { size: 11 })}<span>Replay</span></button>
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
    const gameMode = format === 'duel' ? 'ffa' : tourneyModeEl.value || 'ffa';
    const mutVal = tourneyMutatorsEl.value;
    const mutators = mutVal ? [mutVal] : [];
    const seeds = Math.max(
      1,
      Math.min(format === 'ffa' ? 80 : 4, Number(tourneySeedsEl.value) || (format === 'ffa' ? 12 : 1))
    );
    const seedPrefix = tourneyPrefixEl.value.trim() || `overdrive-${gameMode}`;
    const selectedMap = tourneyMapEl.value;
    const maps = selectedMap === 'all' ? undefined : [selectedMap];

    tourneyRunBtn.disabled = true;
    tourneyStopBtn.disabled = false;

    activeTourneyHandle = startChunkedTournament({
      format,
      gameMode,
      mutators,
      parityMode: mutVal === 'parity-classic',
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
    for (const btn of tabButtons) {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab-target');
        if (target) switchTab(target);
      });
    }

    settingsToggleBtn?.addEventListener('click', () => {
      if (usingMobileSheet) {
        setSheetOpen(!sheetOpen, settingsToggleBtn);
      } else {
        const isOpen = topbarEl?.classList.contains('is-settings-open') ?? false;
        setSettingsOpen(!isOpen, settingsToggleBtn);
      }
    });

    mutatorsQuickBtn?.addEventListener('click', () => {
      if (usingMobileSheet) {
        setSheetOpen(!sheetOpen, mutatorsQuickBtn);
      } else {
        const isOpen = topbarEl?.classList.contains('is-settings-open') ?? false;
        setSettingsOpen(!isOpen, mutatorsQuickBtn);
      }
    });

    // Mobile Bottom Sheet controls + Quick Arena Bar
    mobileControlsBtn?.addEventListener('click', () => {
      setSheetOpen(!sheetOpen, mobileControlsBtn);
    });

    sheetCloseBtn?.addEventListener('click', () => {
      setSheetOpen(false);
    });

    controlsSheetBackdropEl?.addEventListener('click', () => {
      setSheetOpen(false);
    });

    mobilePlayBtn?.addEventListener('click', () => {
      playPauseBtn.click();
    });

    mobileSpeedBtn?.addEventListener('click', () => {
      cyclePlaybackSpeed();
    });

    mobileRaysBtn?.addEventListener('click', () => {
      if (enabledMindRays.size > 0) {
        mrNoneBtn.click();
      } else {
        mrAllBtn.click();
      }
    });

    // Focus / Fullscreen mode controls
    focusModeBtn?.addEventListener('click', () => {
      setFocusMode(!focusModeActive);
    });

    focusExitBtn?.addEventListener('click', () => {
      setFocusMode(false);
    });

    focusPlayBtn?.addEventListener('click', () => {
      playPauseBtn.click();
    });

    focusSpeedBtn?.addEventListener('click', () => {
      cyclePlaybackSpeed();
    });

    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && focusModeActive) {
        applyFocusModeState(false);
      }
    });

    mobileSheetMq?.addEventListener?.('change', syncMobileSheetHosting);
    window.addEventListener('resize', syncMobileSheetHosting, { passive: true });

    // Mode Strip 1-tap switching
    modePillsEl.addEventListener('click', (e) => {
      const btn = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-mode-id]');
      if (!btn) return;
      const modeId = btn.getAttribute('data-mode-id');
      if (!modeId || modeId === selectedMode) return;
      selectedMode = modeId;
      // Pick an iconic default arena for Boss Raid if user hasn't explicitly customized
      renderModeAndMutatorControls();
      loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
      showToast(`Switched to ${getGameMode(modeId).meta.name}`);
    });

    bossSelectEl.addEventListener('change', () => {
      selectedBoss = bossSelectEl.value;
      loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
    });

    // Deterministic Chaos Roll
    chaosRollBtn.addEventListener('click', () => {
      let seed = seedInput.value.trim() || 'overdrive-42';
      let rolled = resolveActiveMutators(seed, [], { chaosRoll: true });
      const prevKey = Array.from(selectedMutators).sort().join(',');
      if (rolled.join(',') === prevKey) {
        seed = generateRandomSeed();
        seedInput.value = seed;
        rolled = resolveActiveMutators(seed, [], { chaosRoll: true });
      }
      selectedMutators = new Set(rolled);
      renderModeAndMutatorControls();
      loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
      const labels = rolled.map((id) => MUTATOR_REGISTRY[id]?.shortLabel || id).join(' + ');
      showToast(`Chaos Roll: ${labels}`);
    });

    // Mutator Chips toggle
    mutatorChipsEl.addEventListener('click', (e) => {
      const chip = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-mut-id]');
      if (!chip) return;
      const id = chip.getAttribute('data-mut-id');
      if (!id) return;
      if (selectedMutators.has(id)) {
        selectedMutators.delete(id);
      } else {
        selectedMutators.add(id);
      }
      renderModeAndMutatorControls();
      loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
    });

    mutatorsClearBtn.addEventListener('click', () => {
      if (selectedMutators.size === 0) return;
      selectedMutators.clear();
      renderModeAndMutatorControls();
      loadMatch(readFormConfig(), { autoPlay: true, syncHash: true });
      showToast('Mutators cleared — standard Overdrive rules');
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
      rosterPopover.hidden = !rosterPopover.hidden;
      rosterToggleBtn.setAttribute('aria-expanded', rosterPopover.hidden ? 'false' : 'true');
    });

    document.addEventListener('click', (e) => {
      if (
        !rosterPopover.hidden &&
        !rosterPopover.contains(/** @type {Node} */ (e.target)) &&
        e.target !== rosterToggleBtn
      ) {
        rosterPopover.hidden = true;
        rosterToggleBtn.setAttribute('aria-expanded', 'false');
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

    // Copy Replay Link (encodes seed, map, mode, mutators, boss, parity, roster)
    copyLinkBtn.addEventListener('click', async () => {
      const replayCfg = session.getReplayConfig();
      syncUrlHash(replayCfg);
      const url = buildReplayUrl(window.location.href, replayCfg);
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(url);
          showToast('Replay link copied (mode + mutators + seed encoded)!');
        } else {
          throw new Error('Clipboard unavailable');
        }
      } catch {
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

    window.addEventListener('hashchange', () => {
      if (suppressHashListener) return;
      if (hasReplayParams(window.location.hash)) {
        const decoded = decodeReplayHash(window.location.hash);
        switchTab('arena');
        loadMatch(
          {
            ...decoded,
            gameMode: decoded.gameMode || 'ffa',
            mutators: decoded.mutators || [],
            entrants: decoded.entrants || Array.from(BUILTIN_STRATEGY_IDS),
          },
          { autoPlay: true, syncHash: false }
        );
        showToast(`Loaded replay: ${decoded.seed}`);
      }
    });

    // Mind-Ray bar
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

    // Playback transport + Kill-Cam toggle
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
        renderer.ingestEvents(f.events, f.snapshot, { allowKillCam: false });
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

    killcamBtn.addEventListener('click', () => {
      killCamEnabled = !killCamEnabled;
      renderer.setKillCamEnabled(killCamEnabled);
      killcamBtn.innerHTML = `${renderIcon('clapper', { size: 14 })}<span>Kill-Cam: ${killCamEnabled ? 'ON' : 'OFF'}</span>`;
      killcamBtn.classList.toggle('is-active', killCamEnabled);
      killcamBtn.setAttribute('aria-pressed', killCamEnabled ? 'true' : 'false');
    });

    speedGroupEl.addEventListener('click', (e) => {
      const btn = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-speed]');
      if (!btn) return;
      const next = Number(btn.getAttribute('data-speed'));
      if (Number.isFinite(next) && next > 0) {
        speed = next;
        syncSpeedControls();
      }
    });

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

    commentaryFeedEl.addEventListener('click', (e) => {
      const row = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-jump-tick]');
      if (!row) return;
      const tick = Number(row.getAttribute('data-jump-tick'));
      if (Number.isFinite(tick)) {
        jumpToTick(Math.max(0, tick - 10), true);
      }
    });

    // Canvas hover & tap-to-spotlight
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
      tourneyModeEl.disabled = isDuel;
      tourneySeedsLabelEl.textContent = isDuel ? 'Seeds / Pair' : 'Seeds';
      tourneySeedsEl.value = isDuel ? '1' : '12';
      tourneySeedsEl.max = isDuel ? '4' : '80';
      if (isDuel) {
        tourneyPrefixEl.value = 'overdrive-duel';
      } else {
        tourneyPrefixEl.value = `overdrive-${tourneyModeEl.value || 'ffa'}`;
      }
    });

    tourneyModeEl.addEventListener('change', () => {
      if (tourneyFormatEl.value !== 'duel') {
        tourneyPrefixEl.value = `overdrive-${tourneyModeEl.value || 'ffa'}`;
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

    const tourneyPanel = document.querySelector('[data-tab-panel="tournament"]');
    tourneyPanel?.addEventListener('click', (e) => {
      const el = /** @type {HTMLElement | null} */ (e.target)?.closest('[data-replay-match-idx]');
      if (!el) return;
      const idx = Number(el.getAttribute('data-replay-match-idx'));
      if (Number.isFinite(idx)) {
        replayTournamentMatchByIndex(idx);
      }
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (sheetOpen) {
          setSheetOpen(false);
          return;
        }
        if (focusModeActive) {
          setFocusMode(false);
          return;
        }
      }
      const tag = /** @type {HTMLElement | null} */ (e.target)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (activeTab !== 'arena') return;

      if (e.code === 'Space') {
        e.preventDefault();
        playPauseBtn.click();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setFocusMode(!focusModeActive);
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

  // --- Main Fixed-Timestep Render Loop (30 Hz sim, render-only Kill-Cam pacing) ---
  let lastFrameTime = performance.now();
  let accumulator = 0;

  function rafLoop(now) {
    const dtSec = Math.min(0.1, Math.max(0, (now - lastFrameTime) / 1000));
    lastFrameTime = now;

    if (activeTab === 'arena' && session) {
      if (playing && !session.isAtEnd()) {
        // Presentation-only Kill-Cam slow-mo scales accumulator wall-clock pacing only —
        // sim.step() NEVER changes fixed DT = 1/30!
        const timeScale = speed < 4 ? renderer.getTimeScale() : 1.0;
        accumulator += dtSec * speed * timeScale;

        let stepsThisFrame = 0;
        const maxStepsPerFrame = Math.max(2, Math.ceil(speed * 2));
        while (accumulator >= DT && stepsThisFrame < maxStepsPerFrame && !session.isAtEnd()) {
          const entered = session.stepForward(1);
          for (const f of entered) {
            renderer.ingestEvents(f.events, f.snapshot, { allowKillCam: speed < 4 });
          }
          accumulator -= DT;
          stepsThisFrame++;
        }
        if (accumulator > DT * 4) accumulator = 0;

        if (session.isAtEnd()) {
          playing = false;
          updatePlayPauseButton();
          updateHudForCurrentFrame(true);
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

  // --- Initialize & Auto-Start Wild Showcase Match (or Exact URL Replay) ---
  initControls();
  syncSpeedControls();
  bindEvents();
  syncMobileSheetHosting();

  let initialConfig;
  let fromUrl = false;

  if (hasReplayParams(window.location.hash)) {
    const decoded = decodeReplayHash(window.location.hash);
    initialConfig = {
      ...decoded,
      gameMode: decoded.gameMode || 'ffa',
      mutators: decoded.mutators || [],
      entrants: decoded.entrants || Array.from(BUILTIN_STRATEGY_IDS),
    };
    fromUrl = true;
  } else if (hasReplayParams(window.location.search)) {
    const decoded = decodeReplayHash(window.location.search);
    initialConfig = {
      ...decoded,
      gameMode: decoded.gameMode || 'ffa',
      mutators: decoded.mutators || [],
      entrants: decoded.entrants || Array.from(BUILTIN_STRATEGY_IDS),
    };
    fromUrl = true;
  } else {
    // Dramatic default showcase: Battle Royale on Reactor Foundry (Lava + Turbo Conveyors) + Orbital Meteors!
    initialConfig = {
      seed: 'overdrive-42',
      mapId: 'reactor-foundry',
      gameMode: 'battle-royale',
      mutators: ['meteor-shower'],
      entrants: Array.from(BUILTIN_STRATEGY_IDS),
    };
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
