import { getBrain } from '../brains';
import { ecologyFixtures, ecologyScore, equalShares, FOUNDERS, payoffMatrix, replicate, type EcologyFixture } from '../modes/ecology';
import { PRESETS, getPreset } from '../modes/presets';
import { arenaLink, h } from './dom';

export function mountEcology(root: HTMLElement, params: URLSearchParams): () => void {
  const ids = FOUNDERS;
  const brains = ids.map(getBrain);
  const rules = PRESETS.filter(p => !['boss','koth'].includes(p.id));
  const seed = h('input', { type: 'number', value: Number(params.get('seed') ?? 1042), 'aria-label': 'Ecology seed' }) as HTMLInputElement;
  const rule = h('select', { 'aria-label': 'Environment' }, ...rules.map(p => h('option', { value: p.id }, p.name))) as HTMLSelectElement;
  const graph = h('canvas', { 'aria-label': 'Population share history', role: 'img' }) as HTMLCanvasElement;
  const status = h('div.dim.mono', { role: 'status' });
  const roster = h('div.stack.eco-roster');
  const matrix = h('div.eco-matrix');
  const detail = h('div.list');
  const feed = h('div.list');
  const predict = h('select', { 'aria-label': 'Predict biggest population gain' }, h('option', { value: '' }, 'No prediction'), ...brains.map(b => h('option', { value: b.id }, b.name))) as HTMLSelectElement;
  let shares = equalShares(ids.length), history = [shares], generation = 0, running = false, busy = false, dead = false, epoch = 0;
  let activeSeed = Number(seed.value) >>> 0, lastRules = 'standard', scored = 0, correct = 0;
  let events: string[] = [];
  const play = h('button.primary', { onclick: () => { running = !running; renderControls(); if (running) void advance(); } }, 'Run season') as HTMLButtonElement;
  const step = h('button', { onclick: () => void advance() }, 'One generation') as HTMLButtonElement;
  const reset = h('button', { onclick: () => {
    epoch++; running = busy = false; activeSeed = Number(seed.value) >>> 0; generation = scored = correct = 0;
    shares = equalShares(ids.length); history = [shares]; events = []; lastRules = rule.value;
    matrix.replaceChildren(h('p.dim', {}, 'Run a generation to measure matchups.')); detail.replaceChildren(); render();
  } }, 'Reset');
  function renderControls() {
    play.textContent = running ? 'Pause after generation' : 'Run season';
    step.disabled = busy || running; seed.disabled = busy || generation > 0; rule.disabled = busy; predict.disabled = busy;
  }
  function plot() {
    const w = Math.max(1, graph.clientWidth), height = 240, dpr = Math.min(devicePixelRatio, 2);
    graph.width = w * dpr; graph.height = height * dpr;
    const ctx = graph.getContext('2d')!; ctx.scale(dpr,dpr);
    const left = 39, right = w - 10, bottom = height - 25, top = 12;
    ctx.font = '11px system-ui'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = bottom - (bottom - top) * i / 4;
      ctx.strokeStyle = '#34205a'; ctx.beginPath(); ctx.moveTo(left,y); ctx.lineTo(right,y); ctx.stroke();
      ctx.fillStyle = '#b8a9d9'; ctx.fillText(`${i*25}%`, 3, y+4);
    }
    const start = Math.max(0, history.length - 50), length = history.length - start;
    brains.forEach((b, i) => {
      ctx.strokeStyle = b.color; ctx.fillStyle = b.color; ctx.lineWidth = 2.5; ctx.beginPath();
      history.slice(start).forEach((s, k) => {
        const x = left+(right-left)*k/Math.max(1,length-1), y = bottom-(bottom-top)*s[i];
        if (k === 0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
      });
      ctx.stroke();
      const x = length === 1 ? left : right, y = bottom-(bottom-top)*shares[i];
      ctx.beginPath(); ctx.arc(x,y,3,0,Math.PI*2); ctx.fill();
    });
    ctx.fillStyle = '#b8a9d9'; ctx.fillText(`Gen ${start}`,left,height-5);
    if (generation !== start) { const t = `Gen ${generation}`; ctx.fillText(t,right-ctx.measureText(t).width,height-5); }
  }
  function render() {
    status.textContent = `Generation ${generation} · seed ${activeSeed} · predictions ${correct}/${scored}`;
    roster.replaceChildren(...brains.map((b,i) => ({ b,i })).sort((a,b) => shares[b.i]-shares[a.i]).map(({b,i}) =>
      h('div.eco-species', {}, h('div.row', {}, h('b', { style: `color:${b.color}` }, b.name),
        h('span.mono', {}, `${(shares[i]*100).toFixed(1)}%`)), h('div.eco-track', {}, h('div', {style:`width:${shares[i]*100}%;background:${b.color}`})) )));
    feed.replaceChildren(...events.slice(0,8).map(t => h('div.item', {}, t)));
    renderControls(); plot();
  }
  async function advance() {
    if (busy || dead) return;
    busy = true; renderControls();
    const token = epoch, currentRules = rule.value, choice = predict.value;
    if (generation === 0) activeSeed = Number(seed.value) >>> 0;
    if (generation && currentRules !== lastRules) events.unshift(`Gen ${generation+1}: environment changed to ${getPreset(currentRules).name}.`);
    lastRules = currentRules;
    const fixtures = ecologyFixtures(activeSeed,generation+1);
    const results: { fixture: EcologyFixture; score: number }[] = [];
    try {
      for (const fixture of fixtures) {
        if (dead || token !== epoch) return;
        status.textContent = `Generation ${generation+1} · duel ${results.length+1}/${fixtures.length}`;
        await new Promise<void>(r => setTimeout(r,0));
        if (dead || token !== epoch) return;
        results.push({fixture,score:ecologyScore(fixture,currentRules)});
      }
      const prev = shares, oldLeader = prev.indexOf(Math.max(...prev));
      const round = replicate(prev,payoffMatrix(ids.length, results));
      shares = round.shares; history.push(shares); generation++;
      const leader = shares.indexOf(Math.max(...shares));
      const gains = shares.map((s,i) => s-prev[i]), winner = gains.indexOf(Math.max(...gains));
      if (leader !== oldLeader) events.unshift(`Gen ${generation}: ${brains[leader].name} takes the population lead.`);
      events.unshift(`Gen ${generation}: ${brains[winner].name} gains ${(gains[winner]*100).toFixed(2)} percentage points.`);
      if (choice) { scored++; if (choice === ids[winner]) correct++; predict.value = ''; }
      matrix.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'vs'), ...brains.map(b => h('th', { title:b.name }, b.name.slice(0,3))))),
        h('tbody', {}, ...brains.map((b,i) => h('tr', {}, h('th',{style:`color:${b.color}`},b.name),
          ...round.matrix[i].map((s,j) => h('td',{},h('button', { disabled:i===j, title:`${b.name} vs ${brains[j].name}: ${(s*100).toFixed(1)}%`,
            style:`background:${s>=.5?'#12634b':'#651b46'};opacity:${.6+Math.abs(s-.5)*.8}`,
            onclick: () => detail.replaceChildren(...results.filter(r => (r.fixture.row===i&&r.fixture.col===j)||(r.fixture.row===j&&r.fixture.col===i)).map(({fixture,score}) =>
              h('div.item',{}, h('span.grow',{}, `${fixture.lineup.map(id=>getBrain(id).name).join(' vs ')} · ${(score*100).toFixed(1)}% row score`),
                h('a',{ href:arenaLink({seed:fixture.seed,lineup:fixture.lineup,rules:currentRules,autoplay:true}) },'Watch')))) }, Math.round(s*100)+'%'))))))));
      detail.replaceChildren(h('p.dim', {}, 'Select a matchup to replay either spawn order.'));
      busy = false; render();
      if(generation >= 100) { running=false; renderControls(); }
      if(running) setTimeout(() => { if(running && token===epoch && !dead) void advance(); },200);
    } catch (error) { busy=running=false; renderControls(); status.textContent = `Generation failed: ${String(error)}`; }
  }
  root.replaceChildren(h('div.eco-header', {}, h('div', {}, h('h2', {}, 'Strategy Ecology'), h('p.dim', {}, 'Six algorithms compete for population share. Each generation samples every pairing on a shared map, swapping starting sides. Change the environment between generations to test adaptation.')),
    h('div.row', {}, h('label',{},'Seed ',seed), h('label',{},'Environment ',rule), play, step, reset)),
    h('div.eco-grid', {}, h('div.card',{}, h('h3',{},'Population share'),graph,status), h('div.card',{},h('h3',{},'Current species'),roster,h('label',{},'Predict next biggest gain ',predict)),
      h('div.card',{},h('h3',{},'Latest payoff matrix · row health advantage'),matrix,detail), h('div.card',{},h('h3',{},'Season events'),feed)));
  matrix.append(h('p.dim',{},'Run a generation to measure matchups.'));
  const resize = new ResizeObserver(plot); resize.observe(graph);
  render();
  return () => { dead=true; running=false; epoch++; resize.disconnect(); };
}
