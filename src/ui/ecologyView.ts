import { BRAINS, getBrain } from '../brains';
import { Ecology, rulesetName, type Duel, type EcoEvent, type Generation, type Ruleset } from '../modes/ecology';
import { MUTATORS, normalizeMutators } from '../modes/mutators';
import { getPreset, PRESETS } from '../modes/presets';
import { arenaLink, entrantFor, h, pct } from './dom';

const SPEEDS = { slow: 1400, normal: 500, fast: 0 } as const;
type Speed = keyof typeof SPEEDS;

const EVENT_ICON: Record<EcoEvent['kind'], string> = {
  lead: '👑',
  extinct: '💀',
  comeback: '🌱',
  shock: '⚡',
  cycle: '🔄',
  upset: '🔥',
  stable: '⚖',
};

/**
 * Strategy Ecology tab (ported from the Astra prototype onto the Glass Box
 * engine): the brains as species, a payoff matrix built from real duels,
 * replicator dynamics, rule shocks and a forecasting game.
 */
export function mountEcology(root: HTMLElement, params: URLSearchParams): () => void {
  let seed = Number(params.get('seed')) || 1042;
  let ids = (params.get('species') ?? BRAINS.filter((b) => b.id !== 'monkey').map((b) => b.id).join(','))
    .split(',')
    .filter((id) => BRAINS.some((b) => b.id === id));
  if (ids.length < 3) ids = BRAINS.filter((b) => b.id !== 'monkey').map((b) => b.id);
  const initial: Ruleset = { rules: getPreset(params.get('rules')).id, mutators: normalizeMutators(params.get('mut')) };
  const maxGens = Math.max(5, Math.min(500, Number(params.get('gens')) || 80));

  let eco = makeEco();
  let playing = true;
  let busy = false;
  let speed: Speed = 'normal';
  let timer = 0;
  let disposed = false;
  let hoverGen: number | null = null;
  let pending: Ruleset = { ...initial, mutators: [...initial.mutators] };
  let prediction: { pick: number; gen: number } | null = null;
  let predScore = { right: 0, total: 0 };
  let lastVerdict = '';

  function makeEco() {
    return new Ecology({ ids, seed, ruleset: initial, resolve: (id) => entrantFor(id) });
  }

  // ---- Layout ----------------------------------------------------------------
  const genEl = h('span.eco-gen');
  const headline = h('div.eco-headline');
  const playBtn = h('button.primary', { onclick: () => setPlaying(!playing) }) as HTMLButtonElement;
  const stepBtn = h('button', { title: 'Run one generation', onclick: () => { setPlaying(false); void runGeneration(); } }, '⏭ Step');
  const resetBtn = h('button', { title: 'Restart the season with the same seed', onclick: () => reset() }, '↺ Restart');
  const speedSel = h('select', { title: 'Pause between generations' }, ...(['slow', 'normal', 'fast'] as Speed[]).map((s) => h('option', { value: s, selected: s === speed }, s[0].toUpperCase() + s.slice(1)))) as HTMLSelectElement;
  const seedInput = h('input', { type: 'number', value: seed, title: 'Season seed', style: 'width:110px' }) as HTMLInputElement;
  const progress = h('div');
  const chart = h('canvas.eco-chart') as HTMLCanvasElement;
  const tip = h('div.eco-tip', { style: 'display:none' });
  const legend = h('div.eco-legend');
  const matrixEl = h('div');
  const fitnessEl = h('div.eco-fitness');
  const feed = h('div.feed.eco-feed');
  const predictEl = h('div.eco-predict');
  const shockRules = h('select', {}, ...PRESETS.filter((p) => p.config.mode !== 'boss').map((p) => h('option', { value: p.id, selected: p.id === pending.rules }, `${p.icon} ${p.name}`))) as HTMLSelectElement;
  const shockMuts = h('div.modes');
  const shockBtn = h('button.shock', { onclick: () => applyShock() }, '⚡ Shock');
  const speciesChips = h('div.chips');
  const rulesNow = h('div.dim', { style: 'font-size:12px' });

  root.replaceChildren(
    h('div.callout', {},
      h('b', {}, 'Which algorithm is best? It depends on who else is out there. '),
      'Every generation, each pair of brains duels on fresh seeded maps. The results build a payoff matrix, and ',
      h('b', {}, 'replicator dynamics'),
      ' grow the brains that beat whatever is common and shrink the rest. Hit the population with a rule shock and watch the food chain re-sort itself. Every duel is reproducible: click a matrix cell to watch one.',
    ),
    h('div.card.eco-top', {},
      h('div.row', { style: 'gap:10px;flex-wrap:wrap;align-items:center' },
        h('span.eco-live', {}, '● LIVE'), genEl, headline,
        h('div.row', { style: 'margin-left:auto;gap:6px;flex-wrap:wrap' }, playBtn, stepBtn, speedSel, resetBtn, seedInput),
      ),
      h('div.progress', { style: 'margin-top:10px' }, progress),
    ),
    h('div.eco-grid', {},
      h('div.card.eco-pop', {}, h('h3', {}, '📈 Population share'), h('div.eco-chart-wrap', {}, chart, tip), legend),
      h('div.stack.eco-side', {},
        h('div.card', {}, h('h3', {}, '⚡ Shock the arena'),
          h('div.dim', { style: 'font-size:12px;margin-bottom:8px' }, 'Change the rules from the next generation on. A new rulebook means a new payoff matrix: the brains have to prove themselves again.'),
          rulesNow,
          h('div.row', { style: 'gap:6px;margin:8px 0;flex-wrap:wrap' }, shockRules, shockBtn),
          shockMuts,
        ),
        h('div.card', {}, h('h3', {}, '🔮 Forecast'), predictEl),
      ),
      h('div.card.eco-matrix', {}, h('h3', {}, '⚔ Payoff matrix'), h('div.dim', { style: 'font-size:12px;margin-bottom:8px' }, 'Row brain\'s expected score against the column brain under the current rules (win 1, draw ½), smoothed toward 50% until enough duels are in. Click a cell to watch the latest duel.'), matrixEl),
      h('div.card', {}, h('h3', {}, '💪 Fitness'), h('div.dim', { style: 'font-size:12px;margin-bottom:8px' }, 'Expected score against the current population. Above the mean grows; below shrinks.'), fitnessEl),
      h('div.card', {}, h('h3', {}, '📰 Event feed'), feed),
      h('div.card', {}, h('h3', {}, '🧬 Species'), h('div.dim', { style: 'font-size:12px;margin-bottom:8px' }, 'Pick at least three brains, then restart the season.'), speciesChips),
    ),
  );

  // ---- Controls -------------------------------------------------------------------
  function setPlaying(v: boolean) {
    playing = v;
    playBtn.textContent = playing ? '⏸ Pause' : '▶ Play';
    clearTimeout(timer);
    if (playing) schedule(0);
  }
  speedSel.onchange = () => (speed = speedSel.value as Speed);
  seedInput.onchange = () => {
    seed = Number(seedInput.value) >>> 0;
    reset();
  };

  function reset() {
    clearTimeout(timer);
    eco = makeEco();
    pending = { rules: initial.rules, mutators: [...initial.mutators] };
    shockRules.value = pending.rules;
    prediction = null;
    predScore = { right: 0, total: 0 };
    lastVerdict = '';
    hoverGen = null;
    history.replaceState(null, '', `#/ecology?${new URLSearchParams({ seed: String(seed), species: ids.join(',') }).toString()}`);
    renderAll();
    if (playing) schedule(0);
  }

  function applyShock() {
    pending = { rules: shockRules.value, mutators: [...pending.mutators] };
    if (eco.shock(pending)) {
      shockBtn.textContent = '⚡ Queued';
      setTimeout(() => (shockBtn.textContent = '⚡ Shock'), 1200);
    }
    renderShock();
  }

  function renderShock() {
    rulesNow.replaceChildren('Now: ', h('b', {}, rulesetName(eco.ruleset)));
    shockMuts.replaceChildren(
      ...MUTATORS.map((m) => {
        const on = pending.mutators.includes(m.id);
        return h(`button.mode.mut${on ? '.on' : ''}`, { type: 'button', style: `--mc:${m.color}`, title: m.blurb, onclick: () => {
          pending.mutators = normalizeMutators(on ? pending.mutators.filter((x) => x !== m.id) : [...pending.mutators, m.id]);
          renderShock();
        } }, h('span.icon', {}, m.icon), m.name);
      }),
    );
  }

  function renderSpecies() {
    speciesChips.replaceChildren(
      ...BRAINS.map((b) =>
        h(`span.chip${ids.includes(b.id) ? '.on' : ''}`, { style: `color:${b.color}`, role: 'button', onclick: () => {
          if (ids.includes(b.id)) {
            if (ids.length > 3) ids = ids.filter((x) => x !== b.id);
          } else ids = BRAINS.map((x) => x.id).filter((x) => x === b.id || ids.includes(x));
          renderSpecies();
          reset();
        } }, h('span.dot', { style: `background:${b.color}` }), h('span', { style: 'color:var(--text)' }, b.name), h('span.count', {}, b.algorithm)),
      ),
    );
  }

  // ---- Simulation loop (sliced so the page stays responsive) ------------------------
  function schedule(delay: number) {
    clearTimeout(timer);
    timer = window.setTimeout(() => void runGeneration().then(() => {
      if (playing && !disposed && eco.gen < maxGens) schedule(SPEEDS[speed]);
      else if (eco.gen >= maxGens) setPlaying(false);
    }), delay);
  }

  async function runGeneration() {
    if (busy || disposed) return;
    busy = true;
    const fixtures = eco.fixtures();
    const duels: Duel[] = [];
    let i = 0;
    const owner = eco;
    while (i < fixtures.length) {
      const t0 = performance.now();
      while (i < fixtures.length && performance.now() - t0 < 24) duels.push(owner.playFixture(fixtures[i++]));
      progress.style.width = `${(100 * i) / fixtures.length}%`;
      await new Promise((r) => setTimeout(r, 0));
      if (disposed || owner !== eco) {
        busy = false;
        return;
      }
    }
    const g = eco.commit(duels);
    scorePrediction(g);
    busy = false;
    renderAll();
  }

  function scorePrediction(g: Generation) {
    if (!prediction || prediction.gen !== g.gen) return;
    const delta = g.after.map((x, k) => x - g.before[k]);
    const best = delta.indexOf(Math.max(...delta));
    const right = best === prediction.pick;
    predScore.total++;
    if (right) predScore.right++;
    lastVerdict = right
      ? `✅ Gen ${g.gen}: ${name(best)} grew the most (+${(delta[best] * 100).toFixed(1)} pts). You called it.`
      : `❌ Gen ${g.gen}: you picked ${name(prediction.pick)} (${delta[prediction.pick] >= 0 ? '+' : ''}${(delta[prediction.pick] * 100).toFixed(1)} pts); ${name(best)} grew the most (+${(delta[best] * 100).toFixed(1)}).`;
    prediction = null;
  }

  // ---- Rendering -------------------------------------------------------------------
  const name = (i: number) => getBrain(eco.ids[i]).name;
  const color = (i: number) => getBrain(eco.ids[i]).color;

  function renderAll() {
    genEl.textContent = `GEN ${String(eco.gen).padStart(2, '0')} / ${maxGens}`;
    const all = eco.history.flatMap((g) => g.events);
    const ev = [...all].reverse().find((e) => e.kind !== 'upset') ?? all[all.length - 1];
    headline.replaceChildren(...(ev ? [h('span.eco-tag', {}, ev.kind.toUpperCase()), ev.text] : [h('span.dim', {}, 'Every species starts with an equal share.')]));
    playBtn.textContent = playing ? '⏸ Pause' : '▶ Play';
    renderShock();
    renderChart();
    renderLegend();
    renderMatrix();
    renderFitness();
    renderFeed();
    renderPredict();
  }

  function renderLegend() {
    const last = eco.history[eco.history.length - 1];
    legend.replaceChildren(
      ...eco.ids.map((_, i) => {
        const d = last ? last.after[i] - last.before[i] : 0;
        return h('div.eco-leg', { style: `--c:${color(i)}` },
          h('span.dot', { style: `background:${color(i)}` }),
          h('b', {}, name(i)),
          h('span.dim', {}, getBrain(eco.ids[i]).algorithm),
          h('span.mono', { style: 'margin-left:auto' }, `${(eco.shares[i] * 100).toFixed(1)}%`),
          h(`span.mono.${d >= 0 ? 'up' : 'down'}`, {}, `${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)}`),
        );
      }),
    );
  }

  function renderMatrix() {
    const { value, games } = eco.matrix();
    const lastDuel = (a: string, b: string): Duel | undefined => {
      for (let k = eco.history.length - 1; k >= 0; k--) {
        const d = eco.history[k].duels.find((x) => x.lineup.includes(a) && x.lineup.includes(b));
        if (d) return d;
      }
      return undefined;
    };
    const cell = (i: number, j: number) => {
      if (i === j) return h('td.eco-cell.diag', {}, '·');
      const v = value[i][j];
      const hue = Math.round(v * 120);
      const d = lastDuel(eco.ids[i], eco.ids[j]);
      const href = d ? arenaLink({ seed: d.seed, lineup: d.lineup, rules: eco.ruleset.rules, mutators: eco.ruleset.mutators, autoplay: true }) : undefined;
      const inner = `${Math.round(v * 100)}`;
      return h('td.eco-cell', { style: `background:hsl(${hue} 85% 45% / ${0.2 + 0.6 * Math.abs(v - 0.5) * 2})`, title: `${name(i)} vs ${name(j)}: ${pct(v)} expected score over ${games[i][j]} duels${d ? `\nClick to watch seed ${d.seed}` : ''}` },
        href ? h('a', { href }, inner) : inner);
    };
    matrixEl.replaceChildren(
      h('div.hscroll', {}, h('table.eco-table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'vs'), ...eco.ids.map((_, j) => h('th', { style: `color:${color(j)}` }, name(j).slice(0, 4))))),
        h('tbody', {}, ...eco.ids.map((_, i) => h('tr', {}, h('th', { style: `color:${color(i)};text-align:left` }, name(i)), ...eco.ids.map((__, j) => cell(i, j))))),
      )),
    );
  }

  function renderFitness() {
    const last = eco.history[eco.history.length - 1];
    if (!last) {
      fitnessEl.replaceChildren(h('div.dim', {}, 'Waiting for the first generation…'));
      return;
    }
    const order = eco.ids.map((_, i) => i).sort((a, b) => last.fitness[b] - last.fitness[a]);
    fitnessEl.replaceChildren(
      ...order.map((i) => {
        const f = last.fitness[i];
        const rel = f - last.mean;
        return h('div.eco-fit', {},
          h('span', { style: `color:${color(i)};width:80px` }, name(i)),
          h('div.eco-bar', {}, h('div', { style: `width:${Math.round(f * 100)}%;background:${color(i)}` }), h('i', { style: `left:${Math.round(last.mean * 100)}%` })),
          h(`span.mono.${rel >= 0 ? 'up' : 'down'}`, { style: 'width:48px;text-align:right' }, `${f.toFixed(2)}`),
        );
      }),
      h('div.dim.mono', { style: 'font-size:11px;margin-top:4px' }, `population mean ${last.mean.toFixed(2)} · ${last.duels.length} duels this generation`),
    );
  }

  function renderFeed() {
    const events = eco.history.flatMap((g) => g.events).reverse().slice(0, 60);
    feed.replaceChildren(
      ...(events.length ? events : []).map((e) =>
        h(`div.c.eco-ev.${e.kind}`, {},
          h('span.t', {}, `G${String(e.gen).padStart(2, '0')}`),
          h('span', {}, `${EVENT_ICON[e.kind]} ${e.text} `, e.duel ? h('a', { href: arenaLink({ seed: e.duel.seed, lineup: e.duel.lineup, rules: eco.history[e.gen]?.ruleset.rules, mutators: eco.history[e.gen]?.ruleset.mutators, autoplay: true }) }, 'Watch ▶') : null),
        ),
      ),
    );
    if (!events.length) feed.replaceChildren(h('div.dim', {}, 'Lead changes, extinctions, comebacks, cycles and upsets will show up here.'));
  }

  function renderPredict() {
    const nextGen = eco.gen;
    predictEl.replaceChildren(
      h('div.dim', { style: 'font-size:12px;margin-bottom:8px' }, `Which brain will grow the most in generation ${nextGen}? Read the fitness bars: who beats what is common right now?`),
      h('div.chips', {},
        ...eco.ids.map((_, i) =>
          h(`span.chip${prediction?.pick === i ? '.on' : ''}`, { style: `color:${color(i)}`, role: 'button', onclick: () => {
            prediction = { pick: i, gen: nextGen };
            renderPredict();
          } }, h('span.dot', { style: `background:${color(i)}` }), h('span', { style: 'color:var(--text)' }, name(i))),
        ),
      ),
      ...(lastVerdict ? [h('div', { style: 'margin-top:8px;font-size:13px' }, lastVerdict)] : []),
      ...(predScore.total ? [h('div.dim.mono', { style: 'margin-top:6px;font-size:12px' }, `Forecast record: ${predScore.right}/${predScore.total}`)] : []),
    );
  }

  // Stacked area chart with shock markers and a hover readout.
  function renderChart() {
    const wrap = chart.parentElement!;
    const W = Math.max(200, wrap.clientWidth);
    const H = Math.max(180, Math.min(340, Math.round(W * 0.45)));
    const dpr = window.devicePixelRatio || 1;
    if (chart.width !== Math.round(W * dpr) || chart.height !== Math.round(H * dpr)) {
      chart.width = Math.round(W * dpr);
      chart.height = Math.round(H * dpr);
      chart.style.height = `${H}px`;
    }
    const ctx = chart.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const padL = 34;
    const padB = 18;
    const pw = W - padL - 6;
    const ph = H - padB - 6;
    const series = [eco.history[0]?.before ?? eco.shares, ...eco.history.map((g) => g.after)];
    const n = series.length;
    const span = Math.max(10, n - 1);
    const X = (k: number) => padL + (pw * k) / span;
    const Y = (v: number) => 6 + ph * (1 - v);
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = '#9a8fb0';
    ctx.strokeStyle = '#ffffff14';
    ctx.lineWidth = 1;
    for (const v of [0, 0.25, 0.5, 0.75, 1]) {
      ctx.beginPath();
      ctx.moveTo(padL, Y(v));
      ctx.lineTo(padL + pw, Y(v));
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(`${v * 100}%`, padL - 4, Y(v) + 3);
    }
    ctx.textAlign = 'center';
    for (let k = 0; k <= span; k += Math.max(1, Math.round(span / 8))) ctx.fillText(String(k), X(k), H - 4);
    // Areas, bottom to top.
    const base = new Array<number>(n).fill(0);
    eco.ids.forEach((_, i) => {
      const top = base.map((b, k) => b + series[k][i]);
      ctx.beginPath();
      ctx.moveTo(X(0), Y(top[0]));
      for (let k = 1; k < n; k++) ctx.lineTo(X(k), Y(top[k]));
      for (let k = n - 1; k >= 0; k--) ctx.lineTo(X(k), Y(base[k]));
      ctx.closePath();
      ctx.fillStyle = color(i);
      ctx.globalAlpha = 0.82;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#07020f';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X(0), Y(top[0]));
      for (let k = 1; k < n; k++) ctx.lineTo(X(k), Y(top[k]));
      ctx.stroke();
      for (let k = 0; k < n; k++) base[k] = top[k];
    });
    // Shock markers.
    for (const g of eco.history) {
      if (!g.events.some((e) => e.kind === 'shock')) continue;
      const x = X(g.gen);
      ctx.strokeStyle = '#fff';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, 6);
      ctx.lineTo(x, 6 + ph);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff';
      ctx.fillText('⚡', x, 16);
    }
    if (hoverGen !== null && hoverGen < n) {
      ctx.strokeStyle = '#ffffffaa';
      ctx.beginPath();
      ctx.moveTo(X(hoverGen), 6);
      ctx.lineTo(X(hoverGen), 6 + ph);
      ctx.stroke();
    }
    chart.onmousemove = (ev) => {
      const r = chart.getBoundingClientRect();
      const k = Math.round(((ev.clientX - r.left - padL) / pw) * span);
      if (k < 0 || k >= n) return hideTip();
      hoverGen = k;
      const s = series[k];
      const shock = eco.history[k - 1]?.ruleset;
      tip.style.display = '';
      tip.style.left = `${Math.min(W - 170, Math.max(0, X(k) + 8))}px`;
      tip.replaceChildren(
        h('b', {}, k === 0 ? 'Start' : `After gen ${k - 1}`),
        ...eco.ids.map((_, i) => ({ i, v: s[i] })).sort((a, b) => b.v - a.v).map(({ i, v }) => h('div', {}, h('span', { style: `color:${color(i)}` }, name(i)), ` ${(v * 100).toFixed(1)}%`)),
        ...(shock ? [h('div.dim', { style: 'margin-top:4px' }, rulesetName(shock))] : []),
      );
      renderChart();
    };
    chart.onmouseleave = () => hideTip();
  }
  function hideTip() {
    tip.style.display = 'none';
    if (hoverGen !== null) {
      hoverGen = null;
      renderChart();
    }
  }

  const ro = new ResizeObserver(() => renderChart());
  ro.observe(chart.parentElement!);
  renderSpecies();
  renderAll();
  setPlaying(params.get('play') !== '0');

  return () => {
    disposed = true;
    clearTimeout(timer);
    ro.disconnect();
  };
}
