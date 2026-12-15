import { BRAINS, getBrain } from '../brains';
import { CHAMPION_GENOME, GENES, type Genome } from '../brains/darwin';
import { DEFAULT_EVOLUTION, Evolution, type GenerationStats } from '../modes/evolution';
import { arenaLink, h, pct } from './dom';

export function mountLab(root: HTMLElement): () => void {
  let evo: Evolution | null = null;
  let running = false;
  let stopped = false;
  let progress = 0;

  const popSel = h('select', {}, ...[8, 12, 16, 24].map((n) => h('option', { value: n, selected: n === 12 }, `${n} genomes`))) as HTMLSelectElement;
  const gensInput = h('input', { type: 'number', value: 15, min: 1, max: 200 }) as HTMLInputElement;
  const seedInput = h('input', { type: 'number', value: 2026 }) as HTMLInputElement;
  const fixedCb = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const startBtn = h('button.primary', { onclick: () => (running ? pause() : start()) }, 'Start evolving') as HTMLButtonElement;
  const resetBtn = h('button', { onclick: () => reset() }, 'Reset');
  const bar = h('div');
  const status = h('span.dim.mono', { style: 'font-size:12px' }, 'Generation 0');
  const chart = h('canvas.chart') as HTMLCanvasElement;
  const dna = h('canvas.dna') as HTMLCanvasElement;
  const genes = h('div.genes');
  const insight = h('div.callout', { style: 'margin-top:10px' });
  const oppSel = h('select', {}, ...BRAINS.filter((b) => b.id !== 'darwin').map((b) => h('option', { value: b.id, selected: b.id === 'vendetta' }, b.name))) as HTMLSelectElement;
  const watchLink = h('a', { href: '#' }, h('button.primary', {}, 'Watch champion ▶')) as HTMLAnchorElement;
  const gauntletNames = DEFAULT_EVOLUTION.gauntlet.map((id) => getBrain(id).name).join(', ');

  root.replaceChildren(
    h('div.callout', {},
      h('b', {}, 'Watch a brain being bred, not written. '),
      `Darwin is a utility AI with 12 "genes" (aggression, preferred range, dodge reflex…). Each generation, every genome fights ${gauntletNames} on fresh maps. `,
      'The fittest reproduce (crossover plus mutation). The ',
      h('b', {}, 'validation'),
      ' line replays the champion on maps it has never seen. Tick ',
      h('b', {}, '"fixed training maps"'),
      ' and evolution can memorise those maps: training fitness climbs while validation stalls. That is ',
      h('b', {}, 'overfitting'),
      ', the same failure that haunts AI benchmarks.',
    ),
    h('div.card', { style: 'margin-top:14px' },
      h('div.setup', { style: 'margin:0' },
        h('div.stack', { style: 'gap:6px' }, h('span.dim', { style: 'font-size:12px' }, 'POPULATION'), popSel),
        h('div.stack', { style: 'gap:6px' }, h('span.dim', { style: 'font-size:12px' }, 'GENERATIONS'), gensInput),
        h('div.stack', { style: 'gap:6px' }, h('span.dim', { style: 'font-size:12px' }, 'SEED'), seedInput),
        h('label.row', { style: 'align-self:flex-end;gap:6px;cursor:pointer' }, fixedCb, 'Fixed training maps (overfitting demo)'),
        h('div.row', { style: 'align-self:flex-end;flex:1' }, startBtn, resetBtn, h('div.progress', {}, bar), status),
      ),
    ),
    h('div.lab-grid', {},
      h('div.stack', {},
        h('div.card', {}, h('h3', {}, 'Fitness over generations'), h('div.hscroll', {}, chart), legend(), insight),
        h('div.card', {}, h('h3', {}, 'Population DNA (columns = genomes ranked by fitness, rows = genes)'), h('div.hscroll', {}, dna), h('div.dim', { style: 'font-size:12px;margin-top:6px' }, 'Bright = high gene value. Watch the columns converge as evolution settles on a strategy, and as diversity collapses.')),
      ),
      h('div.card', {},
        h('h3', {}, 'Current champion genome'),
        genes,
        h('div.row', { style: 'margin-top:14px' }, h('span.dim', {}, 'vs'), oppSel, watchLink),
        h('div.dim', { style: 'font-size:12px;margin-top:8px' }, 'Opens the arena with this exact genome encoded in the URL, so you can share an evolved brain as a link.'),
      ),
    ),
  );

  function reset() {
    pause();
    evo = new Evolution(
      {
        ...DEFAULT_EVOLUTION,
        seed: Number(seedInput.value) >>> 0,
        populationSize: Number(popSel.value),
        fixedTrainingSeeds: fixedCb.checked,
      },
      (id) => ({ factory: getBrain(id) }),
    );
    progress = 0;
    renderAll();
  }

  async function start() {
    if (!evo || evo.spec.fixedTrainingSeeds !== fixedCb.checked || evo.spec.populationSize !== Number(popSel.value) || evo.spec.seed !== Number(seedInput.value) >>> 0) {
      if (!evo || evo.generation === 0) reset();
    }
    running = true;
    stopped = false;
    startBtn.textContent = 'Pause';
    const target = Number(gensInput.value);
    while (running && evo!.generation < target) {
      const it = evo!.generationSteps();
      const per = evo!.matchesPerGeneration();
      let n = 0;
      for (;;) {
        const t0 = performance.now();
        let r = it.next();
        n++;
        while (!r.done && performance.now() - t0 < 25) {
          r = it.next();
          n++;
        }
        progress = Math.min(1, n / per);
        bar.style.width = `${progress * 100}%`;
        status.textContent = `Generation ${evo!.generation} · match ${Math.min(n, per)}/${per}`;
        if (r.done) break;
        await new Promise((res) => setTimeout(res, 0));
        if (stopped) return; // generation abandoned (reset)
      }
      renderAll();
      await new Promise((res) => setTimeout(res, 0));
    }
    pause();
  }

  function pause() {
    running = false;
    stopped = true;
    startBtn.textContent = evo && evo.generation > 0 ? 'Continue' : 'Start evolving';
  }

  function champion(): Genome {
    const last = evo?.history.at(-1);
    return last ? last.champion : CHAMPION_GENOME;
  }

  function renderAll() {
    const g = champion();
    const last = evo?.history.at(-1);
    status.textContent = `Generation ${evo?.generation ?? 0}${last ? ` · best ${last.bestFitness.toFixed(2)} · validation ${last.validationFitness.toFixed(2)} (${pct(last.validationWinRate)} wins)` : ''}`;
    genes.replaceChildren(
      ...(last ? [] : [h('div.dim', { style: 'grid-column:1/-1;font-size:12px;margin-bottom:6px' }, 'Showing the shipped champion (evolved offline with npm run evolve). Press Start to evolve your own from random genomes.')]),
      ...GENES.flatMap((gene, i) => [h('span', {}, gene.label), h('div.b', {}, h('div', { style: `width:${g[i] * 100}%` })), h('span.mono.dim', {}, g[i].toFixed(2))]),
    );
    const updateLink = () => (watchLink.href = arenaLink({ seed: Math.floor(Math.random() * 1e6), lineup: ['darwin', oppSel.value], genome: g }));
    updateLink();
    oppSel.onchange = updateLink;
    drawChart(chart, evo?.history ?? []);
    drawDna(dna, evo);
    insight.replaceChildren(...insightText(evo));
  }

  // Redraw charts when the window changes size (fold/unfold, rotation); evolution state is kept.
  const onResize = () => renderAll();
  window.addEventListener('resize', onResize);
  reset();
  return () => {
    pause();
    window.removeEventListener('resize', onResize);
  };
}

function legend() {
  const item = (c: string, t: string, dash = false) => h('span.row', { style: 'gap:6px;font-size:12px' }, h('span', { style: `width:18px;height:0;border-top:2px ${dash ? 'dashed' : 'solid'} ${c}` }), t);
  return h('div.row', { style: 'gap:16px;margin-top:6px' }, item('#f472b6', 'best (training)'), item('#64748b', 'population mean'), item('#22d3ee', 'champion on unseen maps (validation)', true));
}

function insightText(evo: Evolution | null): (Node | string)[] {
  const hst = evo?.history ?? [];
  if (!evo || hst.length === 0) return [h('b', {}, 'Ready. '), 'Generation 0 is pure random noise. Most random genomes already beat the Monkey; can evolution beat hand-written FSMs and minimax?'];
  const last = hst.at(-1)!;
  const first = hst[0];
  const out: (Node | string)[] = [];
  const gap = last.bestFitness - last.validationFitness;
  if (evo.spec.fixedTrainingSeeds && hst.length >= 3 && gap > 0.15) out.push(h('b', {}, '⚠ Overfitting signal. '), `Training fitness ${last.bestFitness.toFixed(2)} vs ${last.validationFitness.toFixed(2)} on unseen maps. The champion has learned these particular maps rather than tank combat in general. `);
  else out.push(h('b', {}, `Generation ${last.generation}: `), `best fitness ${first.bestFitness.toFixed(2)} → ${last.bestFitness.toFixed(2)}, mean ${first.meanFitness.toFixed(2)} → ${last.meanFitness.toFixed(2)}. `);
  if (last.diversity < 0.1) out.push(`Diversity is down to ${last.diversity.toFixed(2)}: the population has converged, so mutation is now the main source of new ideas. `);
  const g = last.champion;
  const lead = g[GENES.findIndex((x) => x.key === 'lead')];
  const dodge = g[GENES.findIndex((x) => x.key === 'dodge')];
  if (dodge > 0.7) out.push('Evolution values dodging highly. ');
  if (lead < 0.25) out.push('Note the low "aim lead": against opponents that keep dodging, leading your shots does not pay.');
  return out;
}

function drawChart(canvas: HTMLCanvasElement, hist: GenerationStats[]) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 600;
  const hgt = canvas.clientHeight || 260;
  canvas.width = w * dpr;
  canvas.height = hgt * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, hgt);
  const pad = { l: 40, r: 12, t: 10, b: 26 };
  const n = Math.max(2, hist.length);
  const vals = hist.flatMap((s) => [s.bestFitness, s.meanFitness, s.validationFitness]);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(1.5, ...vals);
  const x = (i: number) => pad.l + (i / (n - 1)) * (w - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (hgt - pad.t - pad.b);
  ctx.strokeStyle = '#22304d';
  ctx.fillStyle = '#8392ad';
  ctx.font = '11px system-ui';
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.l, y(v));
    ctx.lineTo(w - pad.r, y(v));
    ctx.stroke();
    ctx.fillText(v.toFixed(1), 6, y(v) + 4);
  }
  ctx.fillText('generation →', w - 90, hgt - 6);
  if (!hist.length) {
    ctx.fillText('No generations yet: press Start.', pad.l + 12, hgt / 2);
    return;
  }
  const line = (key: 'bestFitness' | 'meanFitness' | 'validationFitness', color: string, dash: number[]) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(dash);
    ctx.beginPath();
    hist.forEach((s, i) => (i ? ctx.lineTo(x(i), y(s[key])) : ctx.moveTo(x(i), y(s[key]))));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    hist.forEach((s, i) => {
      ctx.beginPath();
      ctx.arc(x(i), y(s[key]), 2.5, 0, Math.PI * 2);
      ctx.fill();
    });
  };
  line('meanFitness', '#64748b', []);
  line('bestFitness', '#f472b6', []);
  line('validationFitness', '#22d3ee', [6, 4]);
}

function drawDna(canvas: HTMLCanvasElement, evo: Evolution | null) {
  // Keep every genome column >= 12 px wide; on phones the canvas scrolls inside its container.
  canvas.style.minWidth = `${130 + (evo?.population.length ?? 12) * 12}px`;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 600;
  const hgt = canvas.clientHeight || 150;
  canvas.width = w * dpr;
  canvas.height = hgt * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, hgt);
  const scored = evo?.lastScored.length ? evo.lastScored.map((s) => s.genome) : evo?.population ?? [];
  if (!scored.length) return;
  const labelW = 130;
  const cw = (w - labelW) / scored.length;
  const ch = hgt / GENES.length;
  ctx.font = '10px system-ui';
  GENES.forEach((g, r) => {
    ctx.fillStyle = '#8392ad';
    ctx.fillText(g.label, 4, r * ch + ch * 0.7);
    scored.forEach((genome, c) => {
      const v = genome[r];
      ctx.fillStyle = `hsl(${320 - v * 140}, 80%, ${12 + v * 50}%)`;
      ctx.fillRect(labelW + c * cw + 1, r * ch + 1, cw - 2, ch - 2);
    });
  });
}
