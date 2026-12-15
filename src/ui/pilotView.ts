import { BRAINS, getBrain } from '../brains';
import { livePilot, PILOT_COLOR, type PilotInput, type PilotLog } from '../brains/human';
import { Match } from '../engine/match';
import type { Chassis } from '../engine/types';
import { CHASSIS, WEAPONS } from '../engine/weapons';
import { clock } from '../narrate/commentator';
import { getPreset } from '../modes/presets';
import { h } from './dom';
import { getMotion } from './motion';
import { ArenaRenderer, type RenderMeta, type RenderOptions } from './render';
import { renderThoughtDetails } from './arenaView';

const GARAGE: { id: string; chassis: Chassis; note: string }[] = [
  { id: 'pathfinder', chassis: CHASSIS.pathfinder, note: 'Fast and tiny. Bank shots off walls.' },
  { id: 'bulwark', chassis: CHASSIS.bulwark, note: 'Armoured brick. Get close, then boom.' },
  { id: 'tesla', chassis: CHASSIS.tesla, note: 'Missiles that steer themselves.' },
  { id: 'seer', chassis: CHASSIS.seer, note: 'Charge, aim, one big beam.' },
  { id: 'mutant', chassis: CHASSIS.mutant, note: 'Lob shells over walls at your finger.' },
  { id: 'berserker', chassis: CHASSIS.berserker, note: 'Heavy, armoured, flamethrower.' },
];
const PILOT_MODES = ['standard', 'koth', 'royale', 'crates', 'boss'];

/**
 * Human vs algorithm. The match is simulated live (30 ticks/s) instead of
 * up front; the renderer is the same. Every sampled input is logged, so the
 * match is still reproducible from (seed, opponents, input log).
 */
export function mountPilot(root: HTMLElement, params: URLSearchParams): () => void {
  let chassisId = params.get('chassis') ?? 'pathfinder';
  let opponents = (params.get('vs') ?? 'sentinel').split(',').filter((id) => BRAINS.some((b) => b.id === id)).slice(0, 4);
  if (!opponents.length) opponents = ['sentinel'];
  let rules = PILOT_MODES.includes(params.get('rules') ?? '') ? params.get('rules')! : 'standard';
  let seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e6);

  const input: PilotInput = { dx: 0, dy: 0, aim: null, fire: false };
  let log: PilotLog = [];
  let match: Match | null = null;
  let meta: RenderMeta[] = [];
  let running = false;
  let acc = 0;
  let last = performance.now();
  let raf = 0;
  let lastMinds = 0;
  const keys = new Set<string>();
  const opts: RenderOptions = { paths: true, aim: true, forces: true, ghosts: true, bubbles: 'none' };

  const canvas = h('canvas') as HTMLCanvasElement;
  const renderer = new ArenaRenderer(canvas);
  const overlay = h('div.overlay');
  const stage = h('div.stage.pilot-stage', {}, canvas, overlay);
  const hud = h('div.hud');
  const knob = h('div.knob');
  const pad = h('div.joypad', { 'aria-label': 'Drive joystick' }, knob);
  const fireBtn = h('button.firebtn', { type: 'button', 'aria-label': 'Fire' }, 'FIRE');
  const controls = h('div.pilot-controls', {}, pad, h('div.dim.pilot-help', {}, 'Left stick drives. Touch the arena to aim + fire. Keyboard: WASD / arrows + mouse, Space or click fires.'), fireBtn);
  const minds = h('div.minds');
  const setupEl = h('div.card.pilot-setup');
  root.replaceChildren(
    setupEl,
    h('div.pilot-grid', {}, h('div', {}, stage, hud, controls), h('div', {}, h('div.dim.minds-hint', {}, 'THEIR MINDS: the algorithms explain themselves. You do not have to.'), minds)),
  );

  // ---- Setup screen ---------------------------------------------------------
  function showSetup(title = 'Pilot: you vs the algorithms') {
    running = false;
    const garage = h('div.garage', {}, ...GARAGE.map((g) => {
      const w = WEAPONS[g.chassis.weapon];
      return h(`button.car${g.id === chassisId ? '.on' : ''}`, { type: 'button', onclick: () => { chassisId = g.id; showSetup(title); } },
        h('b', {}, g.chassis.name), h('span', {}, `⚔ ${w.name}`), h('span.small', {}, `♥${g.chassis.maxHp} ⚡${(g.chassis.maxSpeed * 30).toFixed(1)} ${g.chassis.armor ? `⛨${Math.round(g.chassis.armor * 100)}%` : ''}`), h('span.small.dim', {}, g.note));
    }));
    const opp = h('div.chips', {}, ...BRAINS.map((b) => {
      const on = opponents.includes(b.id);
      return h(`span.chip${on ? '.on' : ''}`, { role: 'button', style: `color:${b.color}`, onclick: () => {
        if (on) { if (opponents.length > 1) opponents = opponents.filter((x) => x !== b.id); } else if (opponents.length < 4) opponents.push(b.id);
        showSetup(title);
      } }, h('span.dot', { style: `background:${b.color}` }), h('span', { style: 'color:var(--text)' }, b.name));
    }));
    const modes = h('div.modes', {}, ...PILOT_MODES.map((id) => {
      const p = getPreset(id);
      return h(`button.mode${id === rules ? '.on' : ''}`, { type: 'button', title: p.blurb, onclick: () => { rules = id; showSetup(title); } }, h('span.icon', {}, p.icon), p.name);
    }));
    hud.replaceChildren();
    setupEl.style.display = '';
    setupEl.replaceChildren(
      h('div.pilot-box', {},
        h('h2.neon', {}, title),
        h('div.section-label', {}, 'Your tank'), garage,
        h('div.section-label', {}, 'Opponents (1–4)'), opp,
        h('div.section-label', {}, 'Mode'), modes,
        h('div.picks', { style: 'justify-content:center' }, h('button.primary', { type: 'button', onclick: () => start() }, '▶ Launch'), h('button', { type: 'button', onclick: () => { seed = Math.floor(Math.random() * 1e6); start(); } }, '🎲 New map')),
      ),
    );
  }

  function start() {
    const g = GARAGE.find((x) => x.id === chassisId) ?? GARAGE[0];
    log = [];
    Object.assign(input, { dx: 0, dy: 0, aim: null, fire: false });
    const entrants = [{ factory: livePilot(input, log, g.chassis), chassis: g.chassis }, ...opponents.map((id) => ({ factory: getBrain(id) }))];
    // Boss mode: the human is the Titan.
    match = new Match({ seed, entrants, config: getPreset(rules).config, record: true });
    meta = match.tanks.map((t, i) => ({ name: t.name, color: i === 0 ? PILOT_COLOR : getBrain(opponents[i - 1]).color }));
    renderer.setMatch(match.map, match.frames, match.config.crate.hp);
    canvas.style.setProperty('--ar', String(match.map.cols / match.map.rows));
    history.replaceState(null, '', `#/pilot?seed=${seed}&chassis=${chassisId}&vs=${opponents.join(',')}${rules !== 'standard' ? `&rules=${rules}` : ''}`);
    overlay.style.display = 'none';
    setupEl.style.display = 'none';
    buildMinds();
    stage.scrollIntoView({ block: 'nearest' });
    running = true;
    acc = 0;
  }

  function finish() {
    if (!match?.result) return;
    running = false;
    const r = match.result;
    const me = match.tanks[0];
    const won = r.winnerTeam !== null && r.winnerTeam === me.team;
    console.info(`[tankflow] pilot match seed ${seed}, ${log.length} inputs, hash ${r.hash}`);
    overlay.style.display = '';
    overlay.replaceChildren(h('div.box', {}, h('h2.neon', {}, won ? '🏆 YOU WIN' : r.winner === null ? 'DRAW' : 'DESTROYED'), h('div.dim.mono', { style: 'font-size:12px' }, `seed ${seed} · ${log.length} inputs logged · hash ${r.hash}`), h('div.picks', {}, h('button.primary', { type: 'button', onclick: () => start() }, '↺ Again'), h('button', { type: 'button', onclick: () => { overlay.style.display = 'none'; setupEl.scrollIntoView({ block: 'start' }); } }, '⚙ Change setup'))));
    showSetup(won ? `🏆 You beat the algorithms! (${clock(r.ticks)})` : r.winner === null ? 'Draw.' : `${match.tanks[r.winner].name} wins. The algorithm was better this time.`);
  }

  // ---- Minds (opponents only) -------------------------------------------------
  let mindEls: { body: HTMLElement; intent: HTMLElement; hp: HTMLElement; badge: HTMLElement; root: HTMLElement }[] = [];
  function buildMinds() {
    if (!match) return;
    mindEls = match.tanks.slice(1).map((t, k) => {
      const color = meta[k + 1].color;
      const badge = h('span.badge');
      const hp = h('div');
      const intent = h('div.intent');
      const body = h('div');
      const root = h('div.mind', { style: `--c:${color}` }, h('div.head', {}, h('span.name', {}, t.name), h('span.algo', {}, `${t.spec.name} · ${WEAPONS[t.spec.weapon].name}`), badge), h('div.hp', {}, hp), intent, body);
      return { body, intent, hp, badge, root };
    });
    minds.replaceChildren(...mindEls.map((m) => m.root));
  }
  function updateMinds() {
    if (!match) return;
    const f = match.frames[match.frames.length - 1];
    mindEls.forEach((m, k) => {
      const t = f.tanks[k + 1];
      const th = f.thoughts[k + 1];
      m.hp.style.width = `${Math.max(0, (100 * t.hp) / t.spec.maxHp)}%`;
      m.root.classList.toggle('dead', !t.alive);
      m.root.classList.toggle('jammed', t.jammed > 0);
      m.badge.textContent = t.alive ? th?.state ?? '…' : 'DESTROYED';
      m.intent.textContent = th?.intent ?? '';
      m.body.replaceChildren(...(t.alive ? renderThoughtDetails(th).slice(0, 4) : []));
    });
    const me = f.tanks[0];
    hud.replaceChildren(...[
      h('span', { style: 'color:#fff;font-weight:700' }, `YOU · ${me.spec.name}`),
      h('span.hpbar', {}, h('span', { style: `width:${Math.max(0, (100 * me.hp) / me.spec.maxHp)}%` })),
      h('span.mono', {}, `${Math.ceil(Math.max(0, me.hp))} HP`),
      me.jammed > 0 ? h('span', { style: 'color:#7df9ff' }, '▓ JAMMED ▓') : null,
      f.hill ? h('span.mono', {}, `👑 ${(me.score / 30).toFixed(1)}/${(f.hill.goal / 30).toFixed(0)}s`) : null,
      h('span.mono.dim', { style: 'margin-left:auto' }, clock(f.tick)),
    ].filter((x): x is HTMLElement => x !== null));
  }

  // ---- Input -------------------------------------------------------------------
  const keyDrive = () => {
    if (!keys.size) return;
    const x = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    const y = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
    const l = Math.hypot(x, y) || 1;
    input.dx = x / l;
    input.dy = y / l;
    input.fire = keys.has(' ') || mouseFire || touchFire || padFire;
  };
  let mouseFire = false;
  let touchFire = false;
  let padFire = false;
  const onKey = (down: boolean) => (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (!['w', 'a', 's', 'd', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) return;
    e.preventDefault();
    if (down) keys.add(k);
    else keys.delete(k);
    if (!keys.size && !padActive) input.dx = input.dy = 0;
    keyDrive();
    input.fire = keys.has(' ') || mouseFire || touchFire || padFire;
  };
  const kd = onKey(true);
  const ku = onKey(false);
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);

  // Aim: pointer on the arena. Touch: holding a finger on the arena aims and fires.
  canvas.addEventListener('pointermove', (e) => {
    if (!match) return;
    input.aim = renderer.toWorld(e, match.map);
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!match) return;
    input.aim = renderer.toWorld(e, match.map);
    if (e.pointerType === 'mouse') mouseFire = true;
    else touchFire = true;
    canvas.setPointerCapture(e.pointerId);
    input.fire = true;
  });
  const up = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') mouseFire = false;
    else touchFire = false;
    input.fire = keys.has(' ') || mouseFire || touchFire || padFire;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.style.touchAction = 'none';

  // Virtual joystick.
  let padActive = false;
  pad.style.touchAction = 'none';
  const padMove = (e: PointerEvent) => {
    const r = pad.getBoundingClientRect();
    const R = r.width / 2;
    let x = (e.clientX - (r.left + R)) / R;
    let y = (e.clientY - (r.top + R)) / R;
    const l = Math.hypot(x, y);
    if (l > 1) (x /= l), (y /= l);
    input.dx = x;
    input.dy = y;
    knob.style.transform = `translate(${x * R * 0.6}px, ${y * R * 0.6}px)`;
  };
  pad.addEventListener('pointerdown', (e) => {
    padActive = true;
    pad.setPointerCapture(e.pointerId);
    padMove(e);
  });
  pad.addEventListener('pointermove', (e) => padActive && padMove(e));
  const padUp = () => {
    padActive = false;
    input.dx = input.dy = 0;
    knob.style.transform = '';
  };
  pad.addEventListener('pointerup', padUp);
  pad.addEventListener('pointercancel', padUp);
  fireBtn.style.touchAction = 'none';
  fireBtn.addEventListener('pointerdown', (e) => {
    padFire = true;
    input.fire = true;
    fireBtn.setPointerCapture(e.pointerId);
    // Fire button without a finger on the arena: aim straight ahead of the hull.
    if (match && !input.aim) {
      const me = match.tanks[0];
      input.aim = { x: me.x + Math.cos(me.turret) * 4, y: me.y + Math.sin(me.turret) * 4 };
    }
  });
  const fireUp = () => {
    padFire = false;
    input.fire = keys.has(' ') || mouseFire || touchFire;
  };
  fireBtn.addEventListener('pointerup', fireUp);
  fireBtn.addEventListener('pointercancel', fireUp);

  // ---- Loop -----------------------------------------------------------------------
  function loop(now: number) {
    const dt = Math.min(100, now - last);
    last = now;
    if (match) {
      let steps = 0;
      if (running) {
        acc += (dt / 1000) * 30;
        while (acc >= 1 && running) {
          acc -= 1;
          steps++;
          if (!match.step()) {
            running = false;
            setTimeout(finish, 900);
          }
        }
      }
      const idx = match.frames.length - 1;
      renderer.draw(match.map, match.frames, idx, meta, opts, null, { dt: steps, alpha: 0, motion: getMotion() });
      if (now - lastMinds > 200) {
        lastMinds = now;
        updateMinds();
      }
    }
    raf = requestAnimationFrame(loop);
  }

  // Draw an idle arena behind the setup screen.
  const preview = new Match({ seed, entrants: [{ factory: getBrain('sentinel') }, { factory: getBrain(opponents[0]) }], config: getPreset(rules).config, record: true });
  match = preview;
  meta = preview.tanks.map((t) => ({ name: t.name, color: getBrain(t.brainId).color }));
  canvas.style.setProperty('--ar', String(preview.map.cols / preview.map.rows));
  overlay.style.display = 'none';
  showSetup();
  raf = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', kd);
    window.removeEventListener('keyup', ku);
  };
}
