/**
 * Seeded balance batch: npm run balance -- [--n 60] [--out file.json]
 * Runs N matches per mode (maps rotate) and reports win rate per archetype and match-length stats.
 */
import { TICK_RATE } from '../src/core/constants.js';
import { runMatch } from '../src/core/engine.js';
import { MAP_IDS } from '../src/core/maps.js';
import { MODE_IDS } from '../src/core/modes.js';
import { BUILTIN_STRATEGY_IDS } from '../src/strategies/index.js';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (k, d) => (args.includes('--' + k) ? args[args.indexOf('--' + k) + 1] : d);
const N = Number(arg('n', 60));
const out = arg('out', '');
const modes = arg('modes', MODE_IDS.join(',')).split(',');
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0; };

const report = {};
for (const mode of modes) {
  const wins = Object.fromEntries(BUILTIN_STRATEGY_IDS.map((id) => [id, 0]));
  const secs = [];
  let draws = 0, raidWins = 0, bossWins = 0;
  for (let i = 0; i < N; i++) {
    const mapId = MAP_IDS[i % MAP_IDS.length];
    const r = runMatch({ seed: 'bal-' + mode + '-' + i, mapId, gameMode: mode, entrants: Array.from(BUILTIN_STRATEGY_IDS), collectDebug: false });
    secs.push(r.ticks / TICK_RATE);
    const w = r.winnerStrategyId ?? r.winnerId;
    if (w && wins[w] !== undefined) wins[w]++; else draws++;
    if (mode === 'boss-raid') { if (r.endReason === 'boss_defeated') raidWins++; else bossWins++; }
  }
  report[mode] = {
    n: N, medianSec: +median(secs).toFixed(1), p10Sec: +pct(secs, 0.1).toFixed(1), p90Sec: +pct(secs, 0.9).toFixed(1),
    under10s: +(secs.filter((s) => s < 10).length / N * 100).toFixed(0),
    in30to90: +(secs.filter((s) => s >= 30 && s <= 90).length / N * 100).toFixed(0),
    winPct: Object.fromEntries(Object.entries(wins).map(([k, v]) => [k, +(v / N * 100).toFixed(0)])), noWinner: draws,
    ...(mode === 'boss-raid' ? { raidersWinPct: +(raidWins / N * 100).toFixed(0) } : {}),
  };
}
console.log(JSON.stringify(report, null, 1));
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
