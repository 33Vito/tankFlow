import { BRAIN_IDS, FACTORIES } from "../brains/registry";
import { createMatch, fingerprint, runMatch } from "./match";
import type { ModeId } from "./types";

export interface LeagueCell {
  row: string;
  col: string;
  wins: number;
  draws: number;
  games: number;
}

export interface LeagueResult {
  seeds: number[];
  mode: ModeId;
  ids: string[];
  matrix: LeagueCell[];
  wins: Record<string, number>;
  games: Record<string, number>;
}

/** Pairwise 1v1 payoff: row score vs column, draws count as half. */
export function runLeague(opts: { seeds?: number[]; mode?: ModeId; ids?: string[] } = {}): LeagueResult {
  const seeds = opts.seeds ?? [7, 42];
  const mode = opts.mode ?? "shatter";
  const ids = opts.ids ?? BRAIN_IDS;
  const matrix: LeagueCell[] = [];
  const wins: Record<string, number> = {};
  const games: Record<string, number> = {};
  for (const id of ids) {
    wins[id] = 0;
    games[id] = 0;
  }
  for (const row of ids) {
    for (const col of ids) {
      let cellWins = 0;
      let draws = 0;
      let cellGames = 0;
      if (row === col) {
        matrix.push({ row, col, wins: 0, draws: 0, games: 0 });
        continue;
      }
      for (const seed of seeds) {
        for (const loadout of [
          [row, col],
          [col, row],
        ]) {
          const match = runMatch(createMatch({ seed, mode, loadout }, FACTORIES));
          const winner = match.state.tanks.find((t) => t.id === match.state.winnerId);
          const winnerBrain = winner ? loadout[winner.slot] : null;
          cellGames += 1;
          games[row] += 1;
          if (!winnerBrain) {
            draws += 1;
            wins[row] += 0.5;
          } else if (winnerBrain === row) {
            cellWins += 1;
            wins[row] += 1;
          }
        }
      }
      matrix.push({ row, col, wins: cellWins, draws, games: cellGames });
    }
  }
  return { seeds, mode, ids, matrix, wins, games };
}

export function leagueFingerprint(result: LeagueResult): string {
  return result.matrix.map((c) => `${c.row}>${c.col}:${c.wins}/${c.games}`).join("|");
}

export function matchOnce(seed: number, mode: string, loadout: string[]) {
  const match = runMatch(createMatch({ seed, mode, loadout }, FACTORIES));
  return { winner: match.state.winnerId, tick: match.state.tick, hash: fingerprint(match.state) };
}
