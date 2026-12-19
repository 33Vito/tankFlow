import { BRAINS, getBrain } from '../brains';
import type { Genome } from '../brains/darwin';
import { Match } from '../engine/match';
import type { Frame, MatchResult, Thought } from '../engine/types';
import { clock, commentate, keyMoments, type Comment, type TankMeta } from '../narrate/commentator';
import { getPreset, PRESETS } from '../modes/presets';
import { chaosRoll, getMutator, MUTATORS, normalizeMutators, withMutators } from '../modes/mutators';
import { MAX_ENTRANTS } from '../engine/match';
import { WEAPONS } from '../engine/weapons';
import { arenaLink, entrantFor, esc, h, parseGenome } from './dom';
import { ArenaRenderer, type RenderOptions } from './render';
import { getMotion, setMotion } from './motion';
import { getCoins, setCoins } from './wallet';

interface Loaded {
  match: Match;
  frames: Frame[];
  result: MatchResult;
  meta: TankMeta[];
  comments: Comment[];
  moments: Comment[];
  /** The blow that ended the match (gets the kill-cam). */
  finalKill: { tick: number; victim: number } | null;
}

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];

export function mountArena(root: HTMLElement, params: URLSearchParams): () => void {
  // ---- State --------------------------------------------------------------
  let seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e6);
  let lineup = (params.get('lineup') ?? 'ariadne,sentinel,magnet,oracle,darwin,vendetta').split(',').filter((id) => BRAINS.some((b) => b.id === id)).slice(0, MAX_ENTRANTS);
  if (lineup.length < 2) lineup = ['ariadne', 'oracle'];
  let rules = getPreset(params.get('rules')).id;
  let mutators = normalizeMutators(params.get('mut'));
  if (params.get('rules') === 'glass') mutators = normalizeMutators([...mutators, 'glass']); // old links
  const genome: Genome | undefined = parseGenome(params.get('genome'));
  const autoplay = params.get('play') === '1';

  let loaded: Loaded | null = null;
  let index = 0;
  let playing = false;
  let speed = 1;
  let acc = 0;
  let maxSeen = 0;
  let focus: number | null = null;
  let slowmoUntil: number | null = null;
  let prediction: number | null | undefined; // undefined = not asked yet
  let stake = 0;
  let motion = getMotion();
  let killcam: { from: number; to: number; x: number; y: number; done: boolean } | null = null;
  let holdUntil = 0; // hit-stop (render-only playback pause)
  let lastDrawIndex = 0;
  let lastDrawAcc = 0;
  let showAllMarkers = false;
  const opts: RenderOptions = { paths: true, aim: true, forces: true, ghosts: true, bubbles: 'focus' };
  let panelTab: 'minds' | 'comm' | 'moments' = 'minds'; // narrow screens only
  let raf = 0;
  let last = performance.now();
  let feedCount = -1;

  // ---- Layout -------------------------------------------------------------
  const canvas = h('canvas') as HTMLCanvasElement;
  const renderer = new ArenaRenderer(canvas);
  const overlay = h('div.overlay', { style: 'display:none' });
  const badges = h('div.mut-badges');
  const stage = h('div.stage', {}, canvas, badges, overlay);
  const chips = h('div.chips');
  const seedInput = h('input', { type: 'number', value: seed, title: 'Map + match seed' }) as HTMLInputElement;
  const rulesSel = h('div.modes', { role: 'radiogroup', 'aria-label': 'Game mode' });
  const rulesBlurb = h('span.dim', { style: 'font-size:12px' });
  const mutSel = h('div.modes.mutators', { role: 'group', 'aria-label': 'Mutators' });
  const playBtn = h('button', { title: 'Space' }, '▶') as HTMLButtonElement;
  const speedSel = h('select', {}, ...SPEEDS.map((s) => h('option', { value: s, selected: s === 1 }, `${s}×`))) as HTMLSelectElement;
  const scrub = h('input', { type: 'range', min: 0, max: 0, value: 0 }) as HTMLInputElement;
  const markers = h('div.marks');
  const timeline = h('div.timeline', {}, markers, scrub);
  const clockEl = h('span.clock');
  const feed = h('div.feed');
  const highlights = h('div.highlights');
  const minds = h('div.minds');
  const toggles = h('div.toggles');
  const setupSummary = h('div.setup-summary.dim');
  const tabBtns = {
    minds: h('button', { type: 'button', onclick: () => setPanelTab('minds') }, '🧠 Minds'),
    comm: h('button', { type: 'button', onclick: () => setPanelTab('comm') }, '🎙 Commentary'),
    moments: h('button', { type: 'button', onclick: () => setPanelTab('moments') }, '⭐ Moments', h('span.n')),
  };
  const tabs = h('div.a-tabs', { role: 'tablist' }, tabBtns.minds, tabBtns.comm, tabBtns.moments);

  const runBtn = h('button.primary', { onclick: () => start() }, 'Run match');
  const diceBtn = h('button', { title: 'New random seed', onclick: () => { seedInput.value = String(Math.floor(Math.random() * 1e6)); start(); } }, '🎲', h('span.long', {}, ' New seed'));
  const shareBtn = h('button', { title: 'Copy a link that reproduces this exact match', onclick: () => share() }, '🔗', h('span.long', {}, ' Share'));

  const setupToggle = h('button.setup-toggle', { type: 'button', title: 'Show lineup, seed and rules', onclick: () => {
    const open = setup.classList.toggle('open');
    setupToggle.textContent = open ? '✕ Setup' : '⚙ Setup';
  } }, '⚙ Setup');
  const overlaysBtn = h('button.overlays-btn', { type: 'button', title: 'Overlay options', onclick: () => {
    const open = toggles.classList.toggle('open');
    overlaysBtn.classList.toggle('primary', open);
  } }, '👁');
  const opt = (label: string, el: HTMLElement) => h('div.stack.setup-opt', { style: 'gap:6px' }, h('span.dim', { style: 'font-size:12px' }, label), el);
  const setup = h('div.setup', {},
    opt(`LINEUP (2–${MAX_ENTRANTS} tanks · tap to add/remove · long-press or shift-click for a clone)`, h('div.row', { style: 'gap:6px' }, chips,
      h('button.ffa', { type: 'button', title: 'Every brain at once: 7-way free-for-all', onclick: () => { lineup = ['ariadne', 'sentinel', 'magnet', 'oracle', 'darwin', 'vendetta', 'monkey']; renderChips(); start(); } }, '⚔ All 7 FFA'))),
    opt('SEED', seedInput),
    h('div.stack.setup-opt', { style: 'gap:6px;flex-basis:100%' }, h('span.dim', { style: 'font-size:12px' }, 'MODE'), rulesSel),
    h('div.stack.setup-opt', { style: 'gap:6px;flex-basis:100%' }, h('span.dim', { style: 'font-size:12px' }, 'MUTATORS (stack any number on top of the mode)'), mutSel),
    h('div.row', { style: 'align-self:flex-end' }, runBtn, diceBtn, shareBtn, setupToggle),
    setupSummary,
    h('div.setup-opt', { style: 'flex-basis:100%' }, rulesBlurb),
  );
  const grid = h('div.arena-grid', { 'data-tab': panelTab },
    h('div.a-main', {},
      stage,
      h('div.transport', {},
        h('button', { title: 'Back 1 s', 'aria-label': 'Back 1 second', onclick: () => seek(index - 30) }, '⏪'),
        playBtn,
        h('button', { title: 'Step one tick (→)', 'aria-label': 'Step one tick', onclick: () => { playing = false; seek(index + 1); } }, '⏭'),
        speedSel,
        overlaysBtn,
        timeline,
        clockEl,
      ),
      toggles,
    ),
    tabs,
    h('div.p-minds', {}, h('div.dim.minds-hint', {}, 'MINDS: what each brain is thinking right now (tap a card or a tank to focus)'), minds),
    h('div.card.p-comm', {}, h('h3', {}, '🎙 Commentary'), feed),
    h('div.card.p-moments', {}, h('h3', {}, '⭐ Key moments'), h('div.dim', { style: 'font-size:12px;margin-bottom:8px' }, 'Slow-motion replays of the moments that decided the match. Spoiler-free: they appear once you have watched them.'), highlights),
  );
  root.replaceChildren(setup, grid);

  function setPanelTab(t: typeof panelTab) {
    panelTab = t;
    grid.dataset.tab = t;
    for (const [k, b] of Object.entries(tabBtns)) {
      b.classList.toggle('on', k === t);
      b.setAttribute('aria-selected', String(k === t));
    }
  }
  setPanelTab(panelTab);
  const isStacked = () => window.matchMedia('(max-width: 899px)').matches;

  const toggle = (label: string, get: () => boolean, set: (v: boolean) => void, title: string) => {
    const cb = h('input', { type: 'checkbox', checked: get(), onchange: (e: Event) => { set((e.target as HTMLInputElement).checked); draw(); } });
    return h('label', { title }, cb, label);
  };
  toggles.append(
    h('span', {}, 'Overlays:'),
    toggle('Planned paths', () => opts.paths, (v) => (opts.paths = v), 'A* routes and patrol paths'),
    toggle('Aim & targets', () => opts.aim, (v) => (opts.aim = v), 'Where each cannon is trying to hit'),
    toggle('Force vectors', () => opts.forces, (v) => (opts.forces = v), 'Potential-field forces'),
    toggle('Predictions', () => opts.ghosts, (v) => (opts.ghosts = v), 'Minimax lookahead ghosts'),
    toggle('All speech bubbles', () => opts.bubbles === 'all', (v) => (opts.bubbles = v ? 'all' : 'focus'), 'Show every intent at once'),
    toggle('Motion FX (shake, hit-stop, kill-cam)', () => motion, (v) => { motion = v; setMotion(v); }, 'Off by default if your system asks for reduced motion'),
    toggle('Show all key-moment markers (spoilers)', () => showAllMarkers, (v) => { showAllMarkers = v; renderMarkers(); renderHighlights(); }, 'Reveal where the action is'),
  );

  // ---- Setup controls -------------------------------------------------------
  function renderChips() {
    renderSummary();
    chips.replaceChildren(
      ...BRAINS.map((b) => {
        const n = lineup.filter((id) => id === b.id).length;
        return h(`span.chip${n ? '.on' : ''}`, {
          style: `color:${b.color}`,
          title: `${b.algorithm}: ${b.description}\nClick to add/remove. Shift-click or long-press adds a duplicate.`,
          role: 'button',
          // Long-press on touch (and right-click on desktop) fires contextmenu: add a clone.
          oncontextmenu: (e: MouseEvent) => {
            e.preventDefault();
            if (lineup.length < MAX_ENTRANTS) lineup.push(b.id);
            renderChips();
          },
          onclick: (e: MouseEvent) => {
            const i = lineup.lastIndexOf(b.id);
            if (e.shiftKey) {
              if (lineup.length < MAX_ENTRANTS) lineup.push(b.id);
            } else if (i >= 0) {
              if (lineup.length > 2) lineup.splice(i, 1);
            } else if (lineup.length < MAX_ENTRANTS) lineup.push(b.id);
            renderChips();
          },
        }, h('span.dot', { style: `background:${b.color}` }), h('span', { style: 'color:var(--text)' }, b.name), h('span.count', {}, n > 1 ? `×${n}` : b.chassis ? `${b.chassis.name} · ${WEAPONS[b.chassis.weapon].name}` : b.algorithm));
      }),
    );
  }
  function renderModes() {
    rulesSel.replaceChildren(
      ...PRESETS.map((p) =>
        h(`button.mode${p.id === rules ? '.on' : ''}`, { type: 'button', role: 'radio', 'aria-checked': String(p.id === rules), title: p.blurb, onclick: () => {
          rules = p.id;
          rulesBlurb.textContent = p.blurb;
          renderModes();
          renderSummary();
        } }, h('span.icon', {}, p.icon), p.name),
      ),
    );
  }
  renderModes();
  function renderMutators() {
    mutSel.replaceChildren(
      ...MUTATORS.map((m) => {
        const on = mutators.includes(m.id);
        return h(`button.mode.mut${on ? '.on' : ''}`, { type: 'button', role: 'switch', 'aria-checked': String(on), style: `--mc:${m.color}`, title: m.blurb, onclick: () => {
          mutators = normalizeMutators(on ? mutators.filter((x) => x !== m.id) : [...mutators, m.id]);
          rulesBlurb.textContent = on ? getPreset(rules).blurb : m.blurb;
          renderMutators();
          renderSummary();
        } }, h('span.icon', {}, m.icon), m.name);
      }),
      h('button.mode.chaos', { type: 'button', title: 'Chaos roll: two mutators picked from the seed', onclick: () => {
        mutators = chaosRoll(Number(seedInput.value) >>> 0);
        rulesBlurb.textContent = `Chaos roll for seed ${seedInput.value}: ${mutators.map((id) => getMutator(id)!.name).join(' + ')}.`;
        renderMutators();
        renderSummary();
      } }, h('span.icon', {}, '🎰'), 'Chaos roll'),
      ...(mutators.length ? [h('button.mode', { type: 'button', title: 'Remove all mutators', onclick: () => { mutators = []; renderMutators(); renderSummary(); } }, 'Clear')] : []),
    );
  }
  renderMutators();
  seedInput.oninput = () => renderSummary();
  function renderSummary() {
    const names = lineup.map((id) => BRAINS.find((b) => b.id === id)!.name);
    const muts = mutators.map((id) => getMutator(id)!.tag).join(' + ');
    setupSummary.textContent = `${names.join(' · ')} — seed ${seedInput.value} — ${getPreset(rules).name}${muts ? ` + ${muts}` : ''}`;
  }
  function renderBadges() {
    badges.replaceChildren(...mutators.map((id) => {
      const m = getMutator(id)!;
      return h('span.mut-badge', { style: `--mc:${m.color}`, title: m.blurb }, `${m.icon} ${m.tag}`);
    }));
  }
  rulesBlurb.textContent = getPreset(rules).blurb;
  playBtn.onclick = () => togglePlay();
  speedSel.onchange = () => {
    speed = Number(speedSel.value);
    slowmoUntil = null;
  };
  scrub.oninput = () => {
    playing = false;
    seek(Number(scrub.value));
  };
  canvas.onclick = (ev) => {
    if (!loaded) return;
    const p = renderer.toWorld(ev, loaded.match.map);
    const f = loaded.frames[index];
    let best: number | null = null;
    // Hit radius: 0.9 tiles, but at least ~22 CSS px so a fingertip can hit a tank on a small screen.
    let bd = Math.max(0.9, 22 / renderer.tileSize);
    for (const t of f.tanks) {
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (d < bd) {
        bd = d;
        best = t.id;
      }
    }
    setFocus(best === focus ? null : best);
    if (focus !== null && isStacked()) setPanelTab('minds');
  };

  // ---- Match lifecycle ------------------------------------------------------
  function start() {
    seed = Number(seedInput.value) >>> 0;
    if (lineup.length < 2) return;
    const entrants = lineup.map((id) => entrantFor(id, genome));
    const t0 = performance.now();
    const match = new Match({ seed, entrants, config: withMutators(getPreset(rules).config, mutators), record: true });
    renderBadges();
    const result = match.run();
    const meta: TankMeta[] = match.tanks.map((t, i) => {
      const f = getBrain(lineup[i]);
      return { name: t.name, algorithm: f.algorithm, color: f.color, lessons: f.lessons };
    });
    const comments = commentate(match.frames, meta, match.map, seed, result);
    let finalKill: Loaded['finalKill'] = null;
    if (result.reason === 'elimination') {
      for (let k = match.events.length - 1; k >= 0; k--) {
        const e = match.events[k];
        if (e.type === 'kill') {
          if (result.ticks - e.tick < 90) finalKill = { tick: e.tick, victim: e.victim };
          break;
        }
      }
    }
    loaded = { match, frames: match.frames, result, meta, comments, moments: keyMoments(comments), finalKill };
    renderer.setMatch(match.map, match.frames, match.config.crate.hp);
    stage.dataset.theme = renderer.themeName;
    killcam = finalKill ? { from: finalKill.tick - 20, to: finalKill.tick + 40, x: match.frames[finalKill.tick].tanks[finalKill.victim].x, y: match.frames[finalKill.tick].tanks[finalKill.victim].y, done: false } : null;
    canvas.style.setProperty('--ar', String(match.map.cols / match.map.rows));
    console.info(`[tankflow] simulated ${result.ticks} ticks in ${(performance.now() - t0).toFixed(0)} ms, hash ${result.hash}`);
    history.replaceState(null, '', arenaLink({ seed, lineup, rules, mutators, genome }));
    index = 0;
    maxSeen = 0;
    focus = null;
    slowmoUntil = null;
    feedCount = -1;
    scrub.max = String(match.frames.length - 1);
    buildMinds();
    renderMarkers();
    renderHighlights();
    prediction = undefined;
    playing = false;
    if (autoplay && !raf) {
      prediction = null;
      playing = true;
      overlay.style.display = 'none';
    } else askPrediction();
    draw();
  }

  function askPrediction() {
    if (!loaded) return;
    const L = loaded;
    const boss = L.match.config.mode === 'boss';
    const coins = getCoins();
    stake = Math.min(stake || 10, coins);
    const odds = boss ? 2 : L.match.tanks.length;
    const stakeRow = h('div.stakes', {});
    const renderStakes = () =>
      stakeRow.replaceChildren(
        h('span.dim', {}, `🪙 ${coins} · stake`),
        ...[0, 10, 25, 50, coins].filter((v, i, a) => v <= coins && a.indexOf(v) === i).map((v) =>
          h(`button.stake${v === stake ? '.on' : ''}`, { type: 'button', onclick: () => { stake = v; renderStakes(); } }, v === 0 ? 'free' : v === coins && v > 50 ? `all-in ${v}` : String(v)),
        ),
        h('span.dim', {}, `pays ${odds}×`),
      );
    renderStakes();
    overlay.style.display = '';
    overlay.replaceChildren(
      h('div.box', {},
        h('h2.neon', {}, boss ? 'Titan or swarm? Bet on it.' : 'Who wins? Place your bet.'),
        h('div.dim.desc', {}, 'Same seed, same match, every time. Read the chassis, the weapon, the map, then call it.'),
        stakeRow,
        h('div.picks', {}, ...L.match.tanks.map((t, i) => {
          const spec = t.spec;
          return h('button.pick', { style: `--c:${L.meta[i].color}`, onclick: () => { prediction = i; go(); } },
            h('b', {}, t.name), h('span.small', {}, `${spec.name} · ${WEAPONS[spec.weapon].name} · ${Math.round(spec.maxHp)} HP`));
        })),
        h('button.primary', { onclick: () => { prediction = null; stake = 0; go(); } }, 'Just watch ▶'),
      ),
    );
    const go = () => {
      if (stake > 0) setCoins(getCoins() - stake);
      overlay.style.display = 'none';
      playing = true;
    };
  }

  function showResult() {
    if (!loaded) return;
    const r = loaded.result;
    const w = r.winner;
    const boss = loaded.match.config.mode === 'boss';
    let called = '';
    if (prediction !== null && prediction !== undefined) {
      const won = boss ? loaded.match.tanks[prediction].team === r.winnerTeam : prediction === w;
      const odds = boss ? 2 : loaded.match.tanks.length;
      if (won) {
        if (stake > 0) setCoins(getCoins() + stake * odds);
        called = `✅ You called it!${stake ? ` +${stake * odds} 🪙` : ''}`;
      } else called = `❌ You picked ${loaded.match.tanks[prediction].name}.${stake ? ` −${stake} 🪙` : ''}`;
      if (getCoins() <= 0) {
        setCoins(100);
        called += ' Bankrupt: the house spots you 100 🪙.';
      }
      called += ` Wallet: ${getCoins()} 🪙`;
      prediction = undefined;
      stake = 0;
    }
    const title = w === null ? 'Draw!' : boss ? (r.winnerTeam === 0 ? `The Titan ${loaded.match.tanks[w].name} survives!` : 'The swarm brings down the Titan!') : `${loaded.match.tanks[w].name} wins!`;
    const sub = w === null ? 'Nobody survived, or HP was tied at the final whistle.' : r.reason === 'hill' ? 'King of the Hill: held the centre long enough.' : r.reason === 'timeout' ? 'On remaining HP at the final whistle.' : 'Last tank standing.';
    overlay.style.display = '';
    overlay.replaceChildren(
      h('div.box', {},
        h('h2.neon', { style: w !== null ? `color:${loaded.meta[w].color};--c:${loaded.meta[w].color}` : '' }, title),
        h('div.dim', {}, sub),
        called ? h('div', { style: 'margin-top:8px;font-weight:600' }, called) : null,
        h('div.dim.mono', { style: 'margin-top:8px;font-size:12px' }, `seed ${r.seed} · ${clock(r.ticks)} · state hash ${r.hash}`),
        h('div.picks', {},
          h('button', { onclick: () => { overlay.style.display = 'none'; playHighlight(0); } }, '⭐ Replay key moments'),
          h('button', { onclick: () => { overlay.style.display = 'none'; if (killcam) killcam.done = false; seek(0); playing = true; } }, '↺ Watch again'),
          h('button.primary', { onclick: () => { seedInput.value = String(Math.floor(Math.random() * 1e6)); start(); } }, 'Rematch on a new map'),
        ),
        h('button.close', { title: 'Close', 'aria-label': 'Close', onclick: () => (overlay.style.display = 'none') }, '✕'),
      ),
    );
  }

  function share() {
    const url = location.href.split('#')[0] + arenaLink({ seed, lineup, rules, mutators, genome });
    navigator.clipboard?.writeText(url).then(
      () => shareBtn.replaceChildren('✓', h('span.long', {}, ' Link copied')),
      () => prompt('Copy this link:', url),
    );
    setTimeout(() => shareBtn.replaceChildren('🔗', h('span.long', {}, ' Share')), 1500);
  }

  // ---- Playback -------------------------------------------------------------
  function togglePlay() {
    if (!loaded) return;
    if (index >= loaded.frames.length - 1) seek(0);
    playing = !playing;
    overlay.style.display = 'none';
  }

  function seek(i: number) {
    if (!loaded) return;
    index = Math.max(0, Math.min(loaded.frames.length - 1, Math.round(i)));
    acc = 0;
    if (killcam && loaded.frames[index].tick < killcam.from) killcam.done = false;
    draw();
  }

  function setFocus(id: number | null) {
    focus = id;
    draw();
  }

  function playHighlight(k: number) {
    if (!loaded) return;
    const m = loaded.moments[k];
    if (!m) return;
    seek(m.tick - 75);
    slowmoUntil = m.tick + 20;
    speed = 0.25;
    speedSel.value = '0.25';
    if (m.tanks.length) focus = m.tanks[0];
    playing = true;
  }

  function loop(now: number) {
    const dt = Math.min(100, now - last);
    last = now;
    if (loaded && playing && now >= holdUntil) {
      let sp = speed;
      const tick = loaded.frames[index].tick;
      const kc = killcam && motion && !killcam.done && slowmoUntil === null && tick >= killcam.from && tick < killcam.to ? killcam : null;
      if (kc) sp = Math.min(sp, 0.2);
      acc += (dt / 1000) * 30 * sp;
      const steps = Math.floor(acc);
      if (steps > 0) {
        acc -= steps;
        index = Math.min(loaded.frames.length - 1, index + steps);
        if (killcam && loaded.frames[index].tick >= killcam.to) killcam.done = true;
        if (slowmoUntil !== null && loaded.frames[index].tick >= slowmoUntil) {
          slowmoUntil = null;
          speed = 1;
          speedSel.value = '1';
          playing = false;
        }
        if (index >= loaded.frames.length - 1) {
          playing = false;
          if (killcam) killcam.done = true;
          showResult();
        }
      }
      draw();
      const hs = renderer.takeHitStop();
      if (hs && motion && speed <= 2) holdUntil = now + hs;
    } else if (loaded && motion && now - lastPaint > 33) {
      // Paused: keep particles/smoke settling and the camera easing (render-only).
      draw();
    }
    raf = requestAnimationFrame(loop);
  }
  let lastPaint = 0;

  function draw() {
    if (!loaded) return;
    const f = loaded.frames[index];
    if (index > maxSeen) {
      const grew = loaded.moments.some((m) => m.tick > loaded!.frames[maxSeen].tick && m.tick <= f.tick);
      maxSeen = index;
      if (grew) {
        renderMarkers();
        renderHighlights();
      }
    }
    const now = performance.now();
    const tdt = index !== lastDrawIndex || acc !== lastDrawAcc ? Math.max(0, index - lastDrawIndex + acc - lastDrawAcc) : 0;
    lastDrawIndex = index;
    lastDrawAcc = acc;
    lastPaint = now;
    const kc = killcam && motion && !killcam.done && f.tick >= killcam.from && f.tick < killcam.to ? killcam : null;
    renderer.draw(loaded.match.map, loaded.frames, index, loaded.meta, opts, focus, {
      dt: playing ? Math.min(8, tdt) : 0,
      alpha: playing && speed < 1 ? acc : kc ? acc : 0,
      motion,
      camera: kc ? { x: kc.x, y: kc.y, zoom: 1.9 } : null,
    });
    scrub.value = String(index);
    playBtn.textContent = playing ? '⏸' : '▶';
    clockEl.textContent = `${clock(f.tick)} / ${clock(loaded.result.ticks)}`;
    stage.classList.toggle('killcam', !!kc);
    updateMinds(f);
    renderFeed(f.tick);
  }

  // ---- Mind panels ---------------------------------------------------------
  let mindEls: { root: HTMLElement; update: (f: Frame) => void }[] = [];
  function buildMinds() {
    if (!loaded) return;
    mindEls = loaded.match.tanks.map((t, i) => {
      const m = loaded!.meta[i];
      const badge = h('span.badge');
      const hp = h('div');
      const intent = h('div.intent');
      const body = h('div');
      const stats = h('div.stats');
      const spec = t.spec;
      const w = WEAPONS[spec.weapon];
      const kit = h('div.kit', { title: w.blurb },
        h('span', {}, `${spec.name}${t.boss ? ' 👑' : ''}`),
        h('span', {}, `⚔ ${w.name}`),
        h('span', {}, `♥ ${Math.round(spec.maxHp)}`),
        h('span', {}, `⚡ ${(spec.maxSpeed * 30).toFixed(1)} t/s`),
        spec.armor ? h('span', {}, `⛨ ${Math.round(spec.armor * 100)}%`) : null,
        h('span', {}, `⌀ ${(spec.radius * 2).toFixed(2)}`),
      );
      const root = h('div.mind', { style: `--c:${m.color}`, role: 'button', tabindex: 0, 'aria-label': `Focus ${t.name}`, onclick: () => setFocus(focus === i ? null : i), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') setFocus(focus === i ? null : i); } },
        h('div.head', {}, h('span.name', {}, t.name), h('span.algo', {}, m.algorithm), badge),
        kit,
        h('div.hp', {}, hp),
        intent,
        body,
        stats,
      );
      let lastThought: Thought | null | undefined;
      let lastAlive: boolean | undefined;
      let lastHp = -1;
      const update = (f: Frame) => {
        const tv = f.tanks[i];
        root.classList.toggle('focus', focus === i);
        root.classList.toggle('dead', !tv.alive);
        if (tv.hp !== lastHp) {
          hp.style.width = `${Math.max(0, (100 * tv.hp) / tv.spec.maxHp)}%`;
          lastHp = tv.hp;
        }
        const th = f.thoughts[i];
        const s = statsAt(f.tick, i);
        stats.textContent = `HP ${Math.ceil(tv.hp)} · shots ${s.shots} · hits ${s.hits} · kills ${s.kills}${f.hill ? ` · hill ${(tv.score / 30).toFixed(1)}s` : ''}`;
        root.classList.toggle('jammed', tv.jammed > 0);
        if (th === lastThought && tv.alive === lastAlive) return;
        lastThought = th;
        lastAlive = tv.alive;
        if (!tv.alive) {
          badge.textContent = 'DESTROYED';
          intent.textContent = th ? `Last thought: ${th.intent}` : '';
          body.replaceChildren();
          return;
        }
        badge.textContent = th?.state ?? '…';
        intent.textContent = th ? th.intent : 'Waiting for first decision…';
        body.replaceChildren(...renderThoughtDetails(th));
      };
      return { root, update };
    });
    minds.replaceChildren(...mindEls.map((m) => m.root));
  }

  // Cumulative stats at a tick, derived from the event log (so scrubbing works).
  const statsCache = new Map<number, { shots: number; hits: number; kills: number }[]>();
  function statsAt(tick: number, id: number) {
    if (!loaded) return { shots: 0, hits: 0, kills: 0 };
    let s = statsCache.get(tick);
    if (!s) {
      s = loaded.match.tanks.map(() => ({ shots: 0, hits: 0, kills: 0 }));
      for (const e of loaded.match.events) {
        if (e.tick >= tick) break;
        if (e.type === 'shot') s[e.tank].shots++;
        else if (e.type === 'hit') s[e.shooter].hits++;
        else if (e.type === 'kill' && e.killer !== null) s[e.killer].kills++;
      }
      if (statsCache.size > 200) statsCache.clear();
      statsCache.set(tick, s);
    }
    return s[id];
  }

  function updateMinds(f: Frame) {
    for (const m of mindEls) m.update(f);
  }

  // ---- Commentary & highlights --------------------------------------------
  function renderFeed(tick: number) {
    if (!loaded) return;
    const visible = loaded.comments.filter((c) => c.tick <= tick);
    if (visible.length === feedCount) return;
    const fresh = visible.length > feedCount && feedCount >= 0;
    const prevCount = feedCount;
    feedCount = visible.length;
    feed.replaceChildren(
      ...visible
        .slice(-60)
        .reverse()
        .map((c, i) =>
          h(`div.line.k-${c.kind}.i${c.importance}${fresh && i < visible.length - prevCount ? '.fresh' : ''}`, { title: 'Jump here', onclick: () => { playing = false; seek(Math.max(0, c.tick - 45)); } },
            h('span.t', {}, clock(c.tick)),
            ...colorNames(c.text),
          ),
        ),
    );
  }

  function colorNames(text: string): (Node | string)[] {
    if (!loaded) return [text];
    let html = esc(text);
    loaded.meta.forEach((m) => {
      html = html.split(esc(m.name)).join(`<b style="color:${m.color}">${esc(m.name)}</b>`);
    });
    const span = h('span', { html });
    return [span];
  }

  function visibleMoments() {
    if (!loaded) return [];
    const seenTick = loaded.frames[maxSeen].tick;
    return loaded.moments.map((m, k) => ({ m, k })).filter(({ m }) => showAllMarkers || m.tick <= seenTick);
  }

  function renderMarkers() {
    if (!loaded) return;
    const total = loaded.frames.length - 1;
    markers.replaceChildren(
      ...visibleMoments().map(({ m, k }) => {
        const c = m.tanks.length ? loaded!.meta[m.tanks[0]].color : '#fff';
        return h('div.marker', { style: `left:${(100 * Math.min(total, m.tick)) / total}%;background:${c}`, title: `${clock(m.tick)} ${m.text}`, onclick: () => playHighlight(k) });
      }),
    );
  }

  function renderHighlights() {
    const vm = visibleMoments();
    tabBtns.moments.querySelector('.n')!.textContent = vm.length ? String(vm.length) : '';
    highlights.replaceChildren(
      ...(vm.length
        ? vm.map(({ m, k }) => h('button', { onclick: () => playHighlight(k) }, h('span.mono.dim', {}, `▶ ${clock(m.tick)} `), m.text))
        : [h('div.dim', {}, 'Nothing decisive yet…')]),
    );
  }

  // ---- Keyboard -----------------------------------------------------------
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'range') return;
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.code === 'ArrowRight') {
      playing = false;
      seek(index + (e.shiftKey ? 30 : 1));
    } else if (e.code === 'ArrowLeft') {
      playing = false;
      seek(index - (e.shiftKey ? 30 : 1));
    }
  };
  window.addEventListener('keydown', onKey);
  // Fold/unfold, rotation, split-screen and DPR changes: re-fit the canvas and
  // redraw the current frame. Match state lives in this closure, so nothing resets.
  const onResize = () => draw();
  window.addEventListener('resize', onResize);
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => draw()) : null;
  ro?.observe(stage);

  renderChips();
  start();
  raf = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    ro?.disconnect();
  };
}

/** Generic rendering of the optional Thought fields. Works for any brain. */
export function renderThoughtDetails(th: Thought | null): HTMLElement[] {
  if (!th) return [];
  const out: HTMLElement[] = [];
  if (th.tree?.length) {
    out.push(h('div.section-label', {}, 'Minimax tree (my move → their worst reply)'));
    out.push(h('div.tree', { html: treeSvg(th.tree) }));
  }
  if (th.fsm) {
    out.push(h('div.section-label', {}, 'State machine'));
    out.push(h('div.fsm', {}, ...th.fsm.states.map((s) => h(`span${s === th.fsm!.current ? '.on' : ''}`, {}, s))));
    if (th.fsm.transition) out.push(h('div.why', {}, `Last switch: ${th.fsm.transition}`));
  }
  if (th.options?.length) {
    const scores = th.options.map((o) => o.score);
    const lo = Math.min(0, ...scores);
    const hi = Math.max(...scores);
    const span = hi - lo || 1;
    out.push(h('div.section-label', {}, optionsTitle(th)));
    out.push(
      h('div.opts', {},
        ...th.options.slice(0, 6).flatMap((o) => [
          h(`span.l${o.chosen ? '.on' : ''}`, { title: o.note ?? '' }, `${o.chosen ? '▸ ' : ''}${o.label}`),
          h('div.b', { title: o.note ?? '' }, h(`div${o.chosen ? '.on' : ''}`, { style: `width:${Math.max(3, ((o.score - lo) / span) * 100)}%` })),
          h('span.v', { title: o.note ?? '' }, o.score.toFixed(2)),
        ]),
      ),
    );
    const notes = th.options.find((o) => o.chosen)?.note;
    if (notes) out.push(h('div.why', {}, notes));
  }
  if (th.vectors?.length) {
    out.push(h('div.section-label', {}, 'Forces (potential field)'));
    const forces = th.vectors.filter((v) => v.label !== 'resultant').sort((a, b) => Math.hypot(b.dx, b.dy) - Math.hypot(a.dx, a.dy)).slice(0, 5);
    const max = Math.max(0.01, ...forces.map((v) => Math.hypot(v.dx, v.dy)));
    out.push(
      h('div.opts', {},
        ...forces.flatMap((v) => [
          h('span.l', { style: `color:${v.color}` }, v.label),
          h('div.b', {}, h('div.on', { style: `width:${(Math.hypot(v.dx, v.dy) / max) * 100}%;background:${v.color}` })),
          h('span.v', {}, Math.hypot(v.dx, v.dy).toFixed(2)),
        ]),
      ),
    );
  }
  if (th.gauges) {
    const entries = Object.entries(th.gauges);
    out.push(h('div.section-label', {}, entries.length > 4 ? 'Genome (evolved weights)' : 'Mood'));
    out.push(
      h('div.opts', {},
        ...entries.flatMap(([k, v]) => [h('span.l', {}, k), h('div.b', {}, h('div.on', { style: `width:${Math.max(2, v * 100)}%` })), h('span.v', {}, v.toFixed(2))]),
      ),
    );
  }
  return out;
}

function optionsTitle(th: Thought): string {
  switch (th.state) {
    case 'MINIMAX':
      return 'Minimax: worst-case value of each move';
    case 'HUNT':
    case 'SHOOT':
      return 'Target ranking (A* path cost + HP)';
    default:
      if (th.gauges && 'anger' in th.gauges) return 'Grudge ledger (damage owed)';
      if (th.gauges) return 'Utility of each behaviour';
      return 'Options considered';
  }
}

/** Oracle's search tree as a tiny SVG: root → my moves → their replies, leaves coloured by value. */
function treeSvg(tree: NonNullable<Thought['tree']>): string {
  const W = 300;
  const H = 92;
  const all = tree.flatMap((n) => n.replies.map((r) => r.score));
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const col = (v: number) => {
    const k = hi > lo ? (v - lo) / (hi - lo) : 0.5;
    return `hsl(${Math.round(k * 120)},100%,55%)`;
  };
  const leafN = tree.reduce((a, n) => a + n.replies.length, 0) || 1;
  const parts: string[] = [];
  const rx = W / 2;
  let li = 0;
  tree.forEach((n, i) => {
    const cx = ((i + 0.5) / tree.length) * W;
    parts.push(`<line x1="${rx}" y1="8" x2="${cx}" y2="40" stroke="${n.chosen ? 'var(--c)' : '#ffffff30'}" stroke-width="${n.chosen ? 2.5 : 1}"/>`);
    for (const r of n.replies) {
      const lx = ((li++ + 0.5) / leafN) * W;
      parts.push(`<line x1="${cx}" y1="40" x2="${lx}" y2="76" stroke="${r.worst ? '#ff3131' : '#ffffff18'}" stroke-width="${r.worst ? 1.6 : 1}"/>`);
      parts.push(`<circle cx="${lx}" cy="78" r="${r.worst ? 3.6 : 2.4}" fill="${col(r.score)}"><title>${esc(n.label)} → ${esc(r.label)}: ${r.score.toFixed(2)}</title></circle>`);
    }
    parts.push(`<circle cx="${cx}" cy="40" r="${n.chosen ? 6 : 4}" fill="${n.chosen ? 'var(--c)' : '#2a2140'}" stroke="var(--c)"><title>${esc(n.label)}: worst case ${n.score.toFixed(2)}</title></circle>`);
    parts.push(`<text x="${cx}" y="${n.chosen ? 28 : 30}" fill="${n.chosen ? '#fff' : '#9d8fc0'}" font-size="9" text-anchor="middle">${esc(n.label)}</text>`);
  });
  parts.push(`<circle cx="${rx}" cy="8" r="5" fill="#fff"/>`);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Minimax tree">${parts.join('')}</svg>`;
}
