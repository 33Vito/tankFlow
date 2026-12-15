/**
 * Headless CLI runner for tankFlow: Mindfield.
 * Usage:
 *   npm run sim
 *   npm run sim -- --mode match --seed mindfield-42 --map open-yard
 *   npm run sim -- --mode ffa --seeds 12
 *   npm run sim -- --mode duel --seeds 1
 */

import { TICK_RATE } from '../src/core/constants.js';
import { runMatch } from '../src/core/engine.js';
import { MAP_IDS } from '../src/core/maps.js';
import { encodeMatchConfig } from '../src/core/replay.js';
import { BUILTIN_STRATEGY_IDS } from '../src/strategies/index.js';
import {
  formatLeaderboardTable,
  formatMatchupMatrix,
  runFfaTournament,
  runRoundRobinTournament,
} from '../src/tournament/index.js';

function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        opts[key] = next;
        i++;
      } else {
        opts[key] = true;
      }
    }
  }
  return opts;
}

function printHelp() {
  console.log(`tankFlow: Mindfield — Headless Simulation CLI

Options:
  --mode <match|ffa|duel>   Run a single match (default), FFA circuit, or 1v1 round-robin
  --seed <string>           Match seed (default: mindfield-42)
  --seeds <number>          Number of seeds for tournament mode (default: 8 for ffa, 1 for duel)
  --map <id>                Map preset (${MAP_IDS.join(', ')})
  --bots <id1,id2,...>      Comma-separated strategy IDs (default: all 6 built-ins)
  --fog <number>            Override radar/fog range (0 = off)
  --max-ticks <number>      Max simulation ticks (default: 1800)
`);
}

function formatMatchTable(placements) {
  const header =
    '#  Tank            Status     HP    Kills  Dmg    Shots   Acc%   Surv(s)';
  const divider = '-'.repeat(header.length);
  const lines = [header, divider];

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const rk = String(p.rank).padEnd(2);
    const name = p.name.slice(0, 14).padEnd(15);
    const status = (p.alive ? 'ALIVE' : p.eliminationCause === 'storm' ? 'STORM' : 'KO').padEnd(8);
    const hp = p.hp.toFixed(0).padStart(4);
    const kills = String(p.kills).padStart(6);
    const dmg = p.damageDealt.toFixed(0).padStart(6);
    const shots = `${p.shotsHit}/${p.shotsFired}`.padStart(7);
    const acc = `${(p.accuracy * 100).toFixed(0)}%`.padStart(6);
    const surv = `${(p.survivalTicks / TICK_RATE).toFixed(1)}s`.padStart(8);
    lines.push(`${rk} ${name} ${status} ${hp} ${kills} ${dmg} ${shots} ${acc} ${surv}`);
  }
  return lines.join('\n');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const entrants =
    typeof opts.bots === 'string'
      ? opts.bots.split(',').map((s) => s.trim()).filter(Boolean)
      : Array.from(BUILTIN_STRATEGY_IDS);

  const fogRadius =
    opts.fog !== undefined
      ? Number(opts.fog) > 0
        ? Number(opts.fog)
        : Infinity
      : undefined;

  const maxTicks = opts['max-ticks'] ? Number(opts['max-ticks']) : undefined;
  let mode = typeof opts.mode === 'string' ? opts.mode : null;
  if (!mode) {
    mode = opts.seeds ? 'ffa' : 'match';
  }

  const t0 = performance.now();

  if (mode === 'match') {
    const seed = typeof opts.seed === 'string' ? opts.seed : 'mindfield-42';
    const mapId = typeof opts.map === 'string' ? opts.map : 'open-yard';
    const result = runMatch({
      seed,
      mapId,
      entrants,
      fogRadius,
      maxTicks,
      collectDebug: false,
    });
    const elapsedMs = (performance.now() - t0).toFixed(1);

    console.log(`\n=== tankFlow: Mindfield — Single Match ===`);
    console.log(
      `Seed: ${result.seed} | Map: ${result.mapName} (${result.mapId}) | Ticks: ${result.ticks}/${result.maxTicks} (${(result.ticks / TICK_RATE).toFixed(1)}s) | End: ${result.endReason}`
    );
    console.log('');
    console.log(formatMatchTable(result.placements));
    console.log('');
    console.log(`Winner:           ${result.winnerId || 'None'}`);
    console.log(`Final State Hash: ${result.stateHash}`);
    console.log(`Replay Query:     ?${encodeMatchConfig(result.config)}`);
    console.log(`Elapsed:          ${elapsedMs} ms\n`);
  } else if (mode === 'ffa') {
    const seeds = opts.seeds ? Number(opts.seeds) : 8;
    const maps = typeof opts.map === 'string' ? [opts.map] : undefined;
    const tourney = runFfaTournament({
      entrants,
      seeds,
      maps,
      fogRadius,
      maxTicks,
      seedPrefix: typeof opts.seed === 'string' ? opts.seed : 'mindfield-ffa',
    });
    const elapsedMs = (performance.now() - t0).toFixed(1);

    console.log(`\n=== tankFlow: Mindfield — FFA Circuit (${tourney.totalMatches} matches) ===`);
    console.log(`Maps: ${tourney.maps.join(', ')}`);
    console.log('');
    console.log(formatLeaderboardTable(tourney.leaderboard));
    console.log('');
    console.log(`Elo Sum:          ${tourney.eloSum.toFixed(2)} (expected ${tourney.expectedEloSum.toFixed(2)})`);
    if (tourney.biggestUpset) {
      console.log(
        `Biggest Upset:    ${tourney.biggestUpset.winnerId} on ${tourney.biggestUpset.mapId} (seed=${tourney.biggestUpset.seed}, upset=${tourney.biggestUpset.upsetScore})`
      );
    }
    if (tourney.fastestKillMatch) {
      console.log(
        `Fastest Kill:     tick ${tourney.fastestKillMatch.fastestKillTick} (${(tourney.fastestKillMatch.fastestKillTick / TICK_RATE).toFixed(1)}s) on ${tourney.fastestKillMatch.mapId} (seed=${tourney.fastestKillMatch.seed})`
      );
    }
    console.log(`Tournament Hash:  ${tourney.summaryHash}`);
    console.log(`Elapsed:          ${elapsedMs} ms\n`);
  } else if (mode === 'duel') {
    const seedsPerPair = opts.seeds ? Number(opts.seeds) : 1;
    const maps = typeof opts.map === 'string' ? [opts.map] : undefined;
    const tourney = runRoundRobinTournament({
      entrants,
      seedsPerPair,
      maps,
      fogRadius,
      maxTicks,
      seedPrefix: typeof opts.seed === 'string' ? opts.seed : 'mindfield-duel',
    });
    const elapsedMs = (performance.now() - t0).toFixed(1);

    console.log(`\n=== tankFlow: Mindfield — 1v1 Round-Robin (${tourney.totalMatches} duels) ===`);
    console.log(`Maps: ${tourney.maps.join(', ')}`);
    console.log('');
    console.log(formatLeaderboardTable(tourney.leaderboard));
    console.log('');
    console.log('Pairwise Matrix (W-L):');
    console.log(formatMatchupMatrix(tourney.entrants, tourney.matrix));
    console.log('');
    console.log(`Elo Sum:          ${tourney.eloSum.toFixed(2)} (expected ${tourney.expectedEloSum.toFixed(2)})`);
    console.log(`Tournament Hash:  ${tourney.summaryHash}`);
    console.log(`Elapsed:          ${elapsedMs} ms\n`);
  } else {
    console.error(`Unknown mode: "${mode}". Use match, ffa, or duel.`);
    process.exitCode = 1;
  }
}

main();
