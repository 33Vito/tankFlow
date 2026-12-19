import { BRAINS, getBrain } from '../brains';
import { LeagueTable, playFixture, schedule, seedsFrom, type Fixture, type LeagueFormat } from '../modes/league';
import { getPreset, PRESETS } from '../modes/presets';
import { MUTATORS, normalizeMutators, withMutators } from '../modes/mutators';
import type { MatchResult } from '../engine/types';
import { arenaLink, entrantFor, h, pct } from './dom';

export function mountLeague(root: HTMLElement): () => void {
  let selected = new Set(BRAINS.map((b) => b.id));
  let running = false;
  let cancelled = false;
  let table: LeagueTable | null = null;
  let fixtures: Fixture[] = [];
  let rules = 'standard';
  let muts: string[] = [];
  let runMuts: string[] = [];
  const mutRow = h('div.modes');

  const chips = h('div.chips');
  const formatSel = h('select', {}, h('option', { value: 'duel' }, '1v1 round-robin'), h('option', { value: 'ffa' }, 'Free-for-all')) as HTMLSelectElement;
  const seedsInput = h('input', { type: 'number', value: 4, min: 1, max: 50 }) as HTMLInputElement;
  const baseInput = h('input', { type: 'number', value: 1 }) as HTMLInputElement;
  const rulesSel = h('select', {}, ...PRESETS.map((p) => h('option', { value: p.id }, p.name))) as HTMLSelectElement;
  const runBtn = h('button.primary', { onclick: () => (running ? (cancelled = true) : run()) }, 'Run league') as HTMLButtonElement;
  const bar = h('div');
  const status = h('span.dim.mono', { style: 'font-size:12px' });
  const standings = h('div');
  const matrix = h('div');
  const detail = h('div.list');
  const upsets = h('div.list');

  root.replaceChildren(
    h('div.callout', {},
      h('b', {}, 'One match is an anecdote. A league is a benchmark. '),
      'Every pairing is played on many seeded maps with spawn sides swapped, so luck averages out. Read the ',
      h('b', {}, 'confidence interval'),
      ', not just the rank: when two bars overlap, the data cannot yet tell those brains apart. Every result is reproducible, so click any cell to watch the actual matches.',
    ),
    h('div.card', { style: 'margin-top:14px' },
      h('div.setup', { style: 'margin:0' },
        h('div.stack', { style: 'gap:6px' }, h('span.dim', { style: 'font-size:12px' }, 'ENTRANTS'), chips),
        h('div.stack', { style: 'gap:6px' }, h('span.dim', { style: 'font-size:12px' }, 'FORMAT'), formatSel),
        h('div.stack', { style: 'gap:6px' }, h('span.dim', { style: 'font-size:12px' }, 'MAPS (SEEDS)'), seedsInput),
        h('div.stack', { style: 'gap:6px' }, h('span.dim', { style: 'font-size:12px' }, 'BASE SEED'), baseInput),
        h('div.stack', { style: 'gap:6px' }, h('span.dim', { style: 'font-size:12px' }, 'RULES'), rulesSel),
        h('div.stack', { style: 'gap:6px;flex-basis:100%' }, h('span.dim', { style: 'font-size:12px' }, 'MUTATORS'), mutRow),
        h('div.row', { style: 'align-self:flex-end;flex:1' }, runBtn, h('div.progress', {}, bar), status),
      ),
    ),
    h('div.league-grid', {},
      h('div.card', {}, h('h3', {}, 'Standings'), standings),
      h('div.stack', {},
        h('div.card', {}, h('h3', {}, 'Head-to-head (row vs column score)'), matrix, h('div', { style: 'margin-top:10px' }, detail)),
        h('div.card', {}, h('h3', {}, '🔥 Upsets worth watching'), h('div.dim', { style: 'font-size:12px;margin-bottom:6px' }, 'Matches where the lower-rated brain won: the best place to learn how a strong algorithm fails.'), upsets),
      ),
    ),
  );

  function renderMuts() {
    mutRow.replaceChildren(...MUTATORS.map((m) => {
      const on = muts.includes(m.id);
      return h(`button.mode.mut${on ? '.on' : ''}`, { type: 'button', style: `--mc:${m.color}`, title: m.blurb, onclick: () => {
        muts = normalizeMutators(on ? muts.filter((x) => x !== m.id) : [...muts, m.id]);
        renderMuts();
      } }, h('span.icon', {}, m.icon), m.name);
    }));
  }
  renderMuts();

  function renderChips() {
    chips.replaceChildren(
      ...BRAINS.map((b) =>
        h(`span.chip${selected.has(b.id) ? '.on' : ''}`, {
          style: `color:${b.color}`,
          onclick: () => {
            if (running) return;
            if (selected.has(b.id)) {
              if (selected.size > 2) selected.delete(b.id);
            } else selected.add(b.id);
            selected = new Set(BRAINS.map((x) => x.id).filter((id) => selected.has(id)));
            renderChips();
          },
        }, h('span.dot', { style: `background:${b.color}` }), h('span', { style: 'color:var(--text)' }, b.name)),
      ),
    );
  }

  async function run() {
    const ids = [...selected];
    const format = formatSel.value as LeagueFormat;
    rules = rulesSel.value;
    runMuts = [...muts];
    const config = withMutators(getPreset(rules).config, runMuts);
    fixtures = schedule({ brainIds: ids, seeds: seedsFrom(Number(baseInput.value) >>> 0, Math.max(1, Number(seedsInput.value))), format });
    table = new LeagueTable(ids, format);
    running = true;
    cancelled = false;
    runBtn.textContent = 'Stop';
    detail.replaceChildren();
    const t0 = performance.now();
    let i = 0;
    while (i < fixtures.length && !cancelled) {
      const sliceStart = performance.now();
      while (i < fixtures.length && performance.now() - sliceStart < 30) {
        const f = fixtures[i++];
        table.add(f, playFixture(f, (id) => entrantFor(id), config));
      }
      bar.style.width = `${(100 * i) / fixtures.length}%`;
      status.textContent = `${i}/${fixtures.length} matches · ${((performance.now() - t0) / 1000).toFixed(1)}s`;
      render();
      await new Promise((r) => setTimeout(r, 0));
    }
    running = false;
    runBtn.textContent = 'Run league';
    status.textContent += cancelled ? ' (stopped)' : ' ✓';
    render();
  }

  function render() {
    if (!table) return;
    const rows = table.standings();
    standings.replaceChildren(
      h('div.hscroll', {}, h('table.standings', {},
        h('thead', {}, h('tr', {}, ...['#', 'Brain', 'Algorithm', 'P', 'W', 'D', 'L', 'Pts', 'Elo', 'Score [95% CI]', '', 'Acc', 'Dmg'].map((x) => h('th', {}, x)))),
        h('tbody', {},
          ...rows.map((r, i) => {
            const b = getBrain(r.id);
            return h('tr', {},
              h('td', {}, String(i + 1)),
              h('td', {}, h('b', { style: `color:${b.color}` }, b.name)),
              h('td.dim', {}, b.algorithm),
              h('td', {}, String(r.played)),
              h('td', {}, String(r.wins)),
              h('td', {}, String(r.draws)),
              h('td', {}, String(r.losses)),
              h('td', {}, h('b', {}, String(r.points))),
              h('td', {}, String(Math.round(r.elo))),
              h('td', {}, `${pct(r.winRate)} [${pct(r.ciLow)}–${pct(r.ciHigh)}]`),
              h('td', {}, h('span.ci', { title: '95% Wilson interval. The grey tick is 50%.' }, h('span.half'), h('span.range', { style: `left:${r.ciLow * 100}%;width:${(r.ciHigh - r.ciLow) * 100}%;background:${b.color}` }), h('span.pt', { style: `left:${r.winRate * 100}%` }))),
              h('td', {}, pct(r.accuracy)),
              h('td', {}, r.damageDealt.toFixed(0)),
            );
          }),
        ),
      )),
      h('div.dim', { style: 'font-size:12px;margin-top:8px' }, table.format === 'duel' ? 'Points: win 3, draw 1. Score = (wins + draws/2) / played. Elo updated match by match (K=24).' : 'FFA points: (entrants − placement) per match. Elo uses every pair of tanks in each match.', ' Bars: 95% Wilson interval; white tick = score, grey line = 50%. Scroll the table sideways on small screens.'),
    );

    const ids = table.ids;
    matrix.replaceChildren(
      h('div.dim', { style: 'font-size:12px;margin-bottom:6px' }, 'Tap a cell to list and watch those matches.'),
      h('div.hscroll', {}, h('table.matrix', {},
        h('tr', {}, h('th'), ...ids.map((id) => h('th', { style: `color:${getBrain(id).color}` }, getBrain(id).name.slice(0, 4)))),
        ...ids.map((a) =>
          h('tr', {},
            h('th', { style: `color:${getBrain(a).color};text-align:right` }, getBrain(a).name),
            ...ids.map((b) => {
              if (a === b) return h('td', { style: 'background:#0b1222;cursor:default' }, '');
              const c = table!.h2h[a][b];
              if (!c.games) return h('td', { style: 'background:#0b1222' }, '·');
              const s = c.score / c.games;
              return h('td', { style: `background:${heat(s)}`, title: `${getBrain(a).name} vs ${getBrain(b).name}: ${c.score}/${c.games}`, onclick: () => showPair(a, b) }, pct(s));
            }),
          ),
        ),
      )),
    );

    // Upsets: winner's final Elo well below the loser's.
    if (table.format === 'duel') {
      const elo = new Map(rows.map((r) => [r.id, r.elo]));
      const ups = table.results
        .filter(({ result }) => result.winner !== null)
        .map(({ fixture, result }) => {
          const w = fixture.lineup[result.winner!];
          const l = fixture.lineup[1 - result.winner!];
          return { fixture, result, w, l, gap: elo.get(l)! - elo.get(w)! };
        })
        .filter((u) => u.gap > 40)
        .sort((a, b) => b.gap - a.gap)
        .slice(0, 6);
      upsets.replaceChildren(...(ups.length ? ups.map((u) => matchItem(u.fixture, u.result, `${getBrain(u.w).name} beat ${getBrain(u.l).name} (Elo gap ${Math.round(u.gap)})`)) : [h('div.dim', {}, 'No upsets (yet).')]));
    } else upsets.replaceChildren(h('div.dim', {}, 'Upsets are computed for 1v1 leagues.'));
  }

  function showPair(a: string, b: string) {
    if (!table) return;
    const idx = new Set(table.h2h[a][b].fixtures);
    const items = table.results.filter(({ fixture }) => idx.has(fixture.index));
    detail.replaceChildren(
      h('div.dim', { style: 'font-size:12px' }, `${getBrain(a).name} vs ${getBrain(b).name}: score ${table.h2h[a][b].score}/${table.h2h[a][b].games} over ${items.length} matches. Watch any of them.`),
      ...items.map(({ fixture, result }) => matchItem(fixture, result)),
    );
  }

  function matchItem(fixture: Fixture, result: MatchResult, label?: string) {
    const w = result.winner === null ? 'draw' : result.tanks[result.winner].name;
    return h('div.item', {},
      h('span.mono.dim', {}, `seed ${fixture.seed}`),
      h('span.grow', {}, label ?? `${fixture.lineup.map((id) => getBrain(id).name).join(' vs ')} → ${w} (${result.reason})`),
      h('a', { href: arenaLink({ seed: fixture.seed, lineup: fixture.lineup, rules, mutators: runMuts }) }, 'Watch ▶'),
    );
  }

  renderChips();
  return () => {
    cancelled = true;
  };
}

function heat(s: number): string {
  // Below 50%: red, above: green; opacity grows with the margin.
  const a = (0.12 + Math.abs(s - 0.5) * 1.5).toFixed(2);
  return s >= 0.5 ? `rgba(34,197,94,${a})` : `rgba(239,68,68,${a})`;
}
