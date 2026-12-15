/**
 * Headless CLI runner for tankFlow: Mindfield (OVERDRIVE).
 * Usage:
 *   npm run sim
 *   npm run sim -- --mode koth --seed neon-7 --map reactor-foundry
 *   npm run sim -- --mode ctf --mutators hyper-turbo,ammo-frenzy
 *   npm run sim -- --mode battle-royale --map warp-nexus --mutators meteor-shower
 *   npm run sim -- --mode boss-raid --boss threat-minimax
 *   npm run sim -- --mode ffa --mutators parity-classic
 *   npm run sim -- --mode ffa --seeds 12
 *   npm run sim -- --mode duel --seeds 1
 */

import { TICK_RATE } from '../src/core/constants.js';
import { runMatch } from '../src/core/engine.js';
import { MAP_IDS } from '../src/core/maps.js';
import { MODE_IDS } from '../src/core/modes.js';
import { MUTATOR_IDS } from '../src/core/mutators.js';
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
  console.log(`tankFlow: Mindfield (OVERDRIVE) — Headless Simulation CLI

Options:
  --mode <id>               Game mode (${MODE_IDS.join(', ')}) or tournament (match, circuit, duel)
  --mutators <m1,m2,...>    Comma-separated mutators (${MUTATOR_IDS.join(', ')}, chaos-roll)
  --parity                  Shortcut for --mutators parity-classic (Round 1 baseline parity)
  --boss <strategyId>       Choose Boss pilot for boss-raid mode
  --seed <string>           Match seed (default: mindfield-42)
  --seeds <number>          Number of seeds for tournament circuit / duel mode
  --map <id>                Map preset (${MAP_IDS.join(', ')})
  --bots <id1,id2,...>      Comma-separated strategy IDs (default: all 6 built-ins)
  --fog <number>            Override radar/fog range (0 = off)
  --max-ticks <number>      Max simulation ticks (mode default: 1800, boss-raid: 2100)
`);
}

function formatMatchTable(result) {
  const showTeam = result.gameMode === 'ctf' || result.gameMode === 'boss-raid';
  const showScore = result.gameMode === 'koth' || result.gameMode === 'ctf';
  const header =
    '#  Tank            Weapon     ' +
    (showTeam ? 'Team     ' : '') +
    'Status     ' +
    (showScore ? 'Score  ' : '') +
    'HP    Kills  Dmg    Shots   Acc%   Surv(s)';
  const divider = '-'.repeat(header.length);
  const lines = [header, divider];

  for (let i = 0; i < result.placements.length; i++) {
    const p = result.placements[i];
    const rk = String(p.rank).padEnd(2);
    const name = p.name.slice(0, 14).padEnd(15);
    const weap = String(p.weaponId || 'standard').toUpperCase().slice(0, 9).padEnd(10);
    const team = showTeam
      ? String(p.isBoss ? 'BOSS' : p.teamId || '-').toUpperCase().slice(0, 8).padEnd(9)
      : '';
    const status = (
      p.alive
        ? 'ALIVE'
        : p.eliminationCause === 'storm'
          ? 'STORM'
          : p.eliminationCause === 'lava'
            ? 'LAVA'
            : p.eliminationCause === 'meteor'
              ? 'METEOR'
              : 'KO'
    ).padEnd(8);
    const scoreStr = showScore
      ? String(result.gameMode === 'ctf' ? p.captures : p.score).padStart(5) + '  '
      : '';
    const hp = p.hp.toFixed(0).padStart(4);
    const kills = String(p.kills).padStart(6);
    const dmg = p.damageDealt.toFixed(0).padStart(6);
    const shots = `${p.shotsHit}/${p.shotsFired}`.padStart(7);
    const acc = `${(p.accuracy * 100).toFixed(0)}%`.padStart(6);
    const surv = `${(p.survivalTicks / TICK_RATE).toFixed(1)}s`.padStart(8);
    lines.push(`${rk} ${name} ${weap} ${team}${status} ${scoreStr}${hp} ${kills} ${dmg} ${shots} ${acc} ${surv}`);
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
  const mutators = typeof opts.mutators === 'string' ? opts.mutators : undefined;
  const parityMode = opts.parity === true;
  const bossStrategy = typeof opts.boss === 'string' ? opts.boss : undefined;

  const rawMode = typeof opts.mode === 'string' ? opts.mode.trim().toLowerCase() : null;
  const hasSeedsFlag = opts.seeds !== undefined;

  // Dispatch cleanly between single game-mode match, multi-seed circuit, and 1v1 duel
  const isDuel = rawMode === 'duel';
  const isCircuit =
    rawMode === 'circuit' ||
    (!rawMode && hasSeedsFlag) ||
    (rawMode !== null && MODE_IDS.includes(rawMode) && hasSeedsFlag);

  const t0 = performance.now();

  if (isDuel) {
    const seedsPerPair = opts.seeds ? Number(opts.seeds) : 1;
    const maps = typeof opts.map === 'string' ? [opts.map] : undefined;
    const tourney = runRoundRobinTournament({
      entrants,
      seedsPerPair,
      maps,
      mutators,
      parityMode,
      fogRadius,
      maxTicks,
      seedPrefix: typeof opts.seed === 'string' ? opts.seed : 'mindfield-duel',
    });
    const elapsedMs = (performance.now() - t0).toFixed(1);

    console.log(`\n=== tankFlow: OVERDRIVE — 1v1 Round-Robin (${tourney.totalMatches} duels) ===`);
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
    return;
  }

  if (isCircuit) {
    const gameMode = rawMode && MODE_IDS.includes(rawMode) ? rawMode : 'ffa';
    const seeds = opts.seeds ? Number(opts.seeds) : 8;
    const maps = typeof opts.map === 'string' ? [opts.map] : undefined;
    const tourney = runFfaTournament({
      entrants,
      seeds,
      maps,
      gameMode,
      mutators,
      bossStrategy,
      parityMode,
      fogRadius,
      maxTicks,
      seedPrefix: typeof opts.seed === 'string' ? opts.seed : `mindfield-${gameMode}`,
    });
    const elapsedMs = (performance.now() - t0).toFixed(1);

    console.log(`\n=== tankFlow: OVERDRIVE — ${gameMode.toUpperCase()} Circuit (${tourney.totalMatches} matches) ===`);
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
    return;
  }

  // Single match in any of the 5 game modes (default: 'ffa')
  const gameMode =
    !rawMode || rawMode === 'match'
      ? 'ffa'
      : MODE_IDS.includes(rawMode)
        ? rawMode
        : null;

  if (!gameMode) {
    console.error(
      `Unknown mode: "${rawMode}". Use ${MODE_IDS.join(', ')}, match, circuit, or duel.`
    );
    process.exitCode = 1;
    return;
  }

  const seed = typeof opts.seed === 'string' ? opts.seed : 'mindfield-42';
  const mapId = typeof opts.map === 'string' ? opts.map : 'open-yard';
  const result = runMatch({
    seed,
    mapId,
    gameMode,
    mutators,
    parityMode,
    bossStrategy,
    entrants,
    fogRadius,
    maxTicks,
    collectDebug: false,
  });
  const elapsedMs = (performance.now() - t0).toFixed(1);

  console.log(`\n=== tankFlow: OVERDRIVE — ${result.modeName} (${result.gameMode}) ===`);
  console.log(
    `Seed: ${result.seed} | Map: ${result.mapName} (${result.mapId}) | Ticks: ${result.ticks}/${result.maxTicks} (${(result.ticks / TICK_RATE).toFixed(1)}s) | End: ${result.endReason}`
  );
  if (result.activeMutators.length > 0) {
    console.log(`Mutators: ${result.activeMutators.join(', ')}`);
  }
  if (result.gameMode === 'ctf' && result.modeSummary?.teamScores) {
    console.log(
      `Team Score: CYAN ${result.modeSummary.teamScores.cyan} — ${result.modeSummary.teamScores.crimson} CRIMSON`
    );
  }
  if (result.gameMode === 'boss-raid' && result.modeSummary) {
    console.log(
      `Boss: ${result.modeSummary.bossId} (Phase ${result.modeSummary.bossPhase}, HP ${Math.round(result.modeSummary.bossHp)}/${result.modeSummary.bossMaxHp}) | Raider Lives Left: ${result.modeSummary.raiderLivesRemaining}`
    );
  }
  console.log('');
  console.log(formatMatchTable(result));
  console.log('');
  console.log(
    `Winner:           ${result.winnerId || 'Draw'}${result.winnerTeam ? ` (Team: ${result.winnerTeam.toUpperCase()})` : ''}`
  );
  console.log(`Final State Hash: ${result.stateHash}`);
  console.log(`Replay Query:     ?${encodeMatchConfig(result.config)}`);
  console.log(`Elapsed:          ${elapsedMs} ms\n`);
}

main();
