import type { ModeId, Point, Tile } from "./types";

export const TILE = { EMPTY: 0 as Tile, WALL: 1 as Tile, STEEL: 2 as Tile };

const SHATTER = `
###############
#S  ++   ++  S#
#   ++   ++   #
#             #
#++   + +   ++#
#     + +     #
#  +       +  #
#     + +     #
#++   + +   ++#
#             #
#   ++   ++   #
#S  ++   ++  S#
#S           S#
###############
`.trim();

const OPEN = `
###############
#S    #   #  S#
#     #   #   #
#             #
###         ###
#      +      #
#  #       #  #
#      +      #
###         ###
#             #
#     #   #   #
#S    #   #  S#
#S           S#
###############
`.trim();

export function parseMap(ascii: string): { grid: number[][]; width: number; height: number; spawns: Point[] } {
  const rows = ascii
    .trim()
    .split("\n")
    .map((line) => line.trimEnd());
  const height = rows.length;
  const width = rows[0].length;
  const grid: number[][] = [];
  const spawns: Point[] = [];
  for (let y = 0; y < height; y += 1) {
    if (rows[y].length !== width) {
      throw new Error(`map row ${y} width ${rows[y].length} != ${width}`);
    }
    const row: number[] = [];
    for (let x = 0; x < width; x += 1) {
      const ch = rows[y][x];
      if (ch === "#") row.push(TILE.STEEL);
      else if (ch === "+") row.push(TILE.WALL);
      else if (ch === "S") {
        row.push(TILE.EMPTY);
        spawns.push({ x, y });
      } else row.push(TILE.EMPTY);
    }
    grid.push(row);
  }
  return { grid, width, height, spawns };
}

export function mapForMode(mode: ModeId) {
  return parseMap(mode === "shatter" ? SHATTER : OPEN);
}
