/**
 * Deterministic arena generation, map presets, grid helpers, and DDA raycasting / LOS.
 * Zero DOM dependencies.
 */

import {
  ARENA_COLS,
  ARENA_ROWS,
  BRICK_MAX_HP,
  DEFAULT_FOG_RADIUS,
  TILE_BRICK,
  TILE_EMPTY,
  TILE_SIZE,
  TILE_STEEL,
} from './constants.js';
import { deriveRng } from './prng.js';

/**
 * @typedef {object} MapPresetMeta
 * @property {string} id
 * @property {string} name
 * @property {string} description
 * @property {number} defaultFogRadius
 */

/** @type {readonly MapPresetMeta[]} */
export const MAP_PRESETS = Object.freeze([
  {
    id: 'open-yard',
    name: 'Open Yard',
    description: 'Spacious center with light steel pillars and destructible brick cover clusters.',
    defaultFogRadius: Infinity,
  },
  {
    id: 'destructible-maze',
    name: 'Destructible Maze',
    description: 'Corridors partitioned by breachable brick barricades and steel corner anchors.',
    defaultFogRadius: Infinity,
  },
  {
    id: 'crossfire-pillars',
    name: 'Crossfire Pillars',
    description: 'Crisp firing lanes, symmetrical steel pillars, and contested brick bunkers.',
    defaultFogRadius: Infinity,
  },
  {
    id: 'fog-labyrinth',
    name: 'Fog Labyrinth',
    description: 'Sightline-breaking alcoves under fog-of-war radar limits.',
    defaultFogRadius: DEFAULT_FOG_RADIUS,
  },
]);

export const MAP_IDS = Object.freeze(MAP_PRESETS.map((m) => m.id));

/**
 * Look up map preset metadata (falls back to 'open-yard' if unknown).
 * @param {string} mapId
 * @returns {MapPresetMeta}
 */
export function getMapPreset(mapId) {
  return MAP_PRESETS.find((m) => m.id === mapId) || MAP_PRESETS[0];
}

/**
 * Convert world coordinates to tile grid coordinates.
 * @param {number} x
 * @param {number} y
 * @param {number} [tileSize]
 * @returns {{ col: number, row: number }}
 */
export function worldToTile(x, y, tileSize = TILE_SIZE) {
  return {
    col: Math.floor(x / tileSize),
    row: Math.floor(y / tileSize),
  };
}

/**
 * Convert tile grid coordinates to tile center world coordinates.
 * @param {number} col
 * @param {number} row
 * @param {number} [tileSize]
 * @returns {{ x: number, y: number }}
 */
export function tileToWorld(col, row, tileSize = TILE_SIZE) {
  return {
    x: (col + 0.5) * tileSize,
    y: (row + 0.5) * tileSize,
  };
}

/**
 * Read tile at (col, row); out-of-bounds is treated as indestructible steel.
 * @param {Uint8Array} tiles
 * @param {number} cols
 * @param {number} rows
 * @param {number} col
 * @param {number} row
 * @returns {import('./constants.js').TileType}
 */
export function getTile(tiles, cols, rows, col, row) {
  if (col < 0 || row < 0 || col >= cols || row >= rows) return TILE_STEEL;
  return /** @type {import('./constants.js').TileType} */ (tiles[row * cols + col]);
}

/**
 * @param {number} tile
 * @returns {boolean}
 */
export function isSolidTile(tile) {
  return tile !== TILE_EMPTY;
}

/**
 * Exact Amanatides-Woo DDA grid raycast.
 * Stops on first solid tile (steel or brick) or at maxDist.
 * @param {Uint8Array} tiles
 * @param {number} cols
 * @param {number} rows
 * @param {number} tileSize
 * @param {number} x0
 * @param {number} y0
 * @param {number} angle
 * @param {number} maxDist
 * @returns {{ hit: boolean, dist: number, x: number, y: number, col: number, row: number, tile: number }}
 */
export function castRay(tiles, cols, rows, tileSize, x0, y0, angle, maxDist) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);

  let col = Math.floor(x0 / tileSize);
  let row = Math.floor(y0 / tileSize);

  const startTile = getTile(tiles, cols, rows, col, row);
  if (isSolidTile(startTile)) {
    return { hit: true, dist: 0, x: x0, y: y0, col, row, tile: startTile };
  }

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;

  const tDeltaX = dx !== 0 ? Math.abs(tileSize / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(tileSize / dy) : Infinity;

  let tMaxX = Infinity;
  if (dx > 0) {
    tMaxX = ((col + 1) * tileSize - x0) / dx;
  } else if (dx < 0) {
    tMaxX = (col * tileSize - x0) / dx;
  }

  let tMaxY = Infinity;
  if (dy > 0) {
    tMaxY = ((row + 1) * tileSize - y0) / dy;
  } else if (dy < 0) {
    tMaxY = (row * tileSize - y0) / dy;
  }

  let dist = 0;
  const maxSteps = cols + rows + 4;
  for (let i = 0; i < maxSteps; i++) {
    if (tMaxX < tMaxY) {
      dist = tMaxX;
      tMaxX += tDeltaX;
      col += stepX;
    } else {
      dist = tMaxY;
      tMaxY += tDeltaY;
      row += stepY;
    }

    if (dist > maxDist) {
      return {
        hit: false,
        dist: maxDist,
        x: x0 + dx * maxDist,
        y: y0 + dy * maxDist,
        col,
        row,
        tile: TILE_EMPTY,
      };
    }

    const tile = getTile(tiles, cols, rows, col, row);
    if (isSolidTile(tile)) {
      return {
        hit: true,
        dist,
        x: x0 + dx * dist,
        y: y0 + dy * dist,
        col,
        row,
        tile,
      };
    }
  }

  return {
    hit: false,
    dist: maxDist,
    x: x0 + dx * maxDist,
    y: y0 + dy * maxDist,
    col,
    row,
    tile: TILE_EMPTY,
  };
}

/**
 * Check clear line-of-sight between two world points.
 * @param {Uint8Array} tiles
 * @param {number} cols
 * @param {number} rows
 * @param {number} tileSize
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {boolean}
 */
export function hasLineOfSight(tiles, cols, rows, tileSize, x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return true;
  const res = castRay(tiles, cols, rows, tileSize, x0, y0, Math.atan2(dy, dx), dist);
  return !res.hit || res.dist >= dist - 1e-3;
}

/**
 * Six well-distributed canonical spawn anchors (tile coordinates) around the 24x16 arena.
 * Ensures balanced spacing for 2 to 6 tanks.
 */
const CANONICAL_SPAWN_TILES = Object.freeze([
  { col: 2, row: 2 },   // NW
  { col: 21, row: 13 }, // SE (directly opposite NW for fair 1v1!)
  { col: 21, row: 2 },  // NE
  { col: 2, row: 13 },  // SW
  { col: 11, row: 2 },  // N-mid
  { col: 12, row: 13 }, // S-mid
]);

/**
 * Helper to set a tile symmetrically (180-degree rotational symmetry) for fair arenas.
 * @param {Uint8Array} tiles
 * @param {number} cols
 * @param {number} rows
 * @param {number} col
 * @param {number} row
 * @param {import('./constants.js').TileType} value
 */
function setSymTile(tiles, cols, rows, col, row, value) {
  if (col > 0 && col < cols - 1 && row > 0 && row < rows - 1) {
    tiles[row * cols + col] = value;
  }
  const mCol = cols - 1 - col;
  const mRow = rows - 1 - row;
  if (mCol > 0 && mCol < cols - 1 && mRow > 0 && mRow < rows - 1) {
    tiles[mRow * cols + mCol] = value;
  }
}

/**
 * Ensure a clear empty pocket around a tile coordinate.
 * @param {Uint8Array} tiles
 * @param {number} cols
 * @param {number} rows
 * @param {number} centerCol
 * @param {number} centerRow
 * @param {number} radius
 */
function clearPocket(tiles, cols, rows, centerCol, centerRow, radius = 1) {
  for (let dr = -radius; dr <= radius; dr++) {
    for (let dc = -radius; dc <= radius; dc++) {
      const c = centerCol + dc;
      const r = centerRow + dr;
      if (c > 0 && c < cols - 1 && r > 0 && r < rows - 1) {
        tiles[r * cols + c] = TILE_EMPTY;
      }
    }
  }
}

/**
 * Guarantee all spawn tiles are reachable from one another without passing through steel
 * (bricks may be traversed/breached; also clears an empty path if completely steel-walled).
 * @param {Uint8Array} tiles
 * @param {number} cols
 * @param {number} rows
 * @param {readonly { col: number, row: number }[]} spawnTiles
 */
function ensureConnectivity(tiles, cols, rows, spawnTiles) {
  const start = spawnTiles[0];
  const visited = new Uint8Array(cols * rows);
  const queue = [start.row * cols + start.col];
  visited[queue[0]] = 1;

  for (let q = 0; q < queue.length; q++) {
    const idx = queue[q];
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const neighbors = [
      [c + 1, r],
      [c - 1, r],
      [c, r + 1],
      [c, r - 1],
    ];
    for (let i = 0; i < neighbors.length; i++) {
      const nc = neighbors[i][0];
      const nr = neighbors[i][1];
      if (nc <= 0 || nc >= cols - 1 || nr <= 0 || nr >= rows - 1) continue;
      const nIdx = nr * cols + nc;
      if (visited[nIdx]) continue;
      // Treat EMPTY and BRICK as passable for strategic connectivity
      if (tiles[nIdx] !== TILE_STEEL) {
        visited[nIdx] = 1;
        queue.push(nIdx);
      }
    }
  }

  // If any spawn is disconnected by steel, carve an L-shaped corridor of empty/brick tiles to center
  const centerC = Math.floor(cols / 2);
  const centerR = Math.floor(rows / 2);
  for (const sp of spawnTiles) {
    if (visited[sp.row * cols + sp.col]) continue;
    let c = sp.col;
    let r = sp.row;
    while (c !== centerC) {
      if (tiles[r * cols + c] === TILE_STEEL) tiles[r * cols + c] = TILE_EMPTY;
      c += c < centerC ? 1 : -1;
    }
    while (r !== centerR) {
      if (tiles[r * cols + c] === TILE_STEEL) tiles[r * cols + c] = TILE_EMPTY;
      r += r < centerR ? 1 : -1;
    }
  }
}

/**
 * Generate a deterministic arena from a seed and map preset ID.
 * @param {string | number} seed
 * @param {string} [mapId='open-yard']
 * @param {{ cols?: number, rows?: number, tileSize?: number, spawnRotation?: number }} [options]
 */
export function generateArena(seed, mapId = 'open-yard', options = {}) {
  const preset = getMapPreset(mapId);
  const cols = options.cols ?? ARENA_COLS;
  const rows = options.rows ?? ARENA_ROWS;
  const tileSize = options.tileSize ?? TILE_SIZE;
  const spawnRotation = options.spawnRotation ?? 0;

  const tiles = new Uint8Array(cols * rows);
  const brickHp = new Uint8Array(cols * rows);

  // Steel perimeter border
  for (let c = 0; c < cols; c++) {
    tiles[c] = TILE_STEEL;
    tiles[(rows - 1) * cols + c] = TILE_STEEL;
  }
  for (let r = 0; r < rows; r++) {
    tiles[r * cols] = TILE_STEEL;
    tiles[r * cols + (cols - 1)] = TILE_STEEL;
  }

  const rng = deriveRng(seed, `map:${preset.id}`, 0);

  if (preset.id === 'open-yard') {
    // 4 classic inner steel anchors with slight seeded offset
    const ox = rng.int(0, 1);
    const oy = rng.int(0, 1);
    setSymTile(tiles, cols, rows, 6 + ox, 5 + oy, TILE_STEEL);
    setSymTile(tiles, cols, rows, 6 + ox, 10 - oy, TILE_STEEL);

    // Seeded destructible brick barricades (L-shapes and short walls)
    const clusters = 7;
    for (let i = 0; i < clusters; i++) {
      const c = rng.int(3, Math.floor(cols / 2));
      const r = rng.int(2, rows - 3);
      const horizontal = rng.chance(0.5);
      const len = rng.int(2, 3);
      for (let k = 0; k < len; k++) {
        const tc = horizontal ? c + k : c;
        const tr = horizontal ? r : r + k;
        setSymTile(tiles, cols, rows, tc, tr, TILE_BRICK);
      }
    }
  } else if (preset.id === 'destructible-maze') {
    // Ribbed corridor walls with steel pillars and breachable brick partitions
    for (let c = 4; c <= cols - 5; c += 4) {
      const gapRow = rng.int(3, rows - 4);
      for (let r = 2; r <= rows - 3; r++) {
        if (Math.abs(r - gapRow) <= 1) continue;
        const isAnchor = r === 4 || r === rows - 5;
        setSymTile(tiles, cols, rows, c, r, isAnchor ? TILE_STEEL : TILE_BRICK);
      }
    }
    // Horizontal cross-ribs (including concave pockets that challenge greedy bots)
    for (let r = 4; r <= rows - 5; r += 4) {
      const startC = rng.int(5, 8);
      for (let c = startC; c < startC + 4; c++) {
        if (tiles[r * cols + c] === TILE_EMPTY) {
          setSymTile(tiles, cols, rows, c, r, TILE_BRICK);
        }
      }
    }
    // Central brick vault with doorway
    const doorSide = rng.int(0, 1);
    for (let dc = -2; dc <= 2; dc++) {
      const c = Math.floor(cols / 2) + dc;
      if (doorSide === 0 && dc === 0) continue;
      setSymTile(tiles, cols, rows, c, 6, TILE_BRICK);
    }
  } else if (preset.id === 'crossfire-pillars') {
    // Crisp grid of steel pillars creating sightline lanes
    for (let c = 5; c <= cols - 6; c += 4) {
      for (let r = 4; r <= rows - 5; r += 3) {
        setSymTile(tiles, cols, rows, c, r, TILE_STEEL);
      }
    }
    // Seeded brick cover slabs flanking pillars
    for (let c = 5; c <= Math.floor(cols / 2); c += 4) {
      for (let r = 4; r <= rows - 5; r += 3) {
        const dir = rng.int(0, 3);
        const dc = dir === 0 ? 1 : dir === 1 ? -1 : 0;
        const dr = dir === 2 ? 1 : dir === 3 ? -1 : 0;
        setSymTile(tiles, cols, rows, c + dc, r + dr, TILE_BRICK);
        if (rng.chance(0.55)) {
          setSymTile(tiles, cols, rows, c + dc * 2, r + dr * 2, TILE_BRICK);
        }
      }
    }
    // Contested central brick bunker
    const midC = Math.floor(cols / 2);
    const midR = Math.floor(rows / 2);
    if (rng.chance(0.5)) {
      setSymTile(tiles, cols, rows, midC - 1, midR - 1, TILE_BRICK);
      setSymTile(tiles, cols, rows, midC, midR - 1, TILE_BRICK);
    } else {
      setSymTile(tiles, cols, rows, midC - 1, midR, TILE_BRICK);
      setSymTile(tiles, cols, rows, midC - 1, midR - 1, TILE_BRICK);
    }
  } else if (preset.id === 'fog-labyrinth') {
    // Sightline-breaking steel baffles + rich brick cover alcoves
    const baffles = 9;
    for (let i = 0; i < baffles; i++) {
      const c = rng.int(3, Math.floor(cols / 2));
      const r = rng.int(2, rows - 3);
      const isSteel = i < 4;
      setSymTile(tiles, cols, rows, c, r, isSteel ? TILE_STEEL : TILE_BRICK);
      const extC = c + (rng.chance(0.5) ? 1 : -1);
      const extR = r + (rng.chance(0.5) ? 1 : -1);
      setSymTile(tiles, cols, rows, extC, r, TILE_BRICK);
      setSymTile(tiles, cols, rows, c, extR, TILE_BRICK);
    }
    // Additional scattered cover bricks to create ambush corners
    for (let i = 0; i < 12; i++) {
      const c = rng.int(3, Math.floor(cols / 2));
      const r = rng.int(2, rows - 3);
      if (tiles[r * cols + c] === TILE_EMPTY) {
        setSymTile(tiles, cols, rows, c, r, TILE_BRICK);
      }
    }
  }

  // Slight seeded spawn jitter (keeps symmetry while varying exact start geometry per seed)
  const jx = rng.int(0, 1);
  const jy = rng.int(0, 1);
  const spawnTiles = CANONICAL_SPAWN_TILES.map((sp, idx) => {
    let col = sp.col;
    let row = sp.row;
    if (idx === 0) {
      col += jx;
      row += jy;
    } else if (idx === 1) {
      col -= jx;
      row -= jy;
    } else if (idx === 2) {
      col -= jx;
      row += jy;
    } else if (idx === 3) {
      col += jx;
      row -= jy;
    }
    return {
      col: Math.max(2, Math.min(cols - 3, col)),
      row: Math.max(2, Math.min(rows - 3, row)),
    };
  });

  // Always clear a comfortable 3x3 pocket around each spawn point & the very center
  for (const sp of spawnTiles) {
    clearPocket(tiles, cols, rows, sp.col, sp.row, 1);
  }
  clearPocket(tiles, cols, rows, Math.floor(cols / 2), Math.floor(rows / 2), 0);

  // Guarantee connectivity across all spawns
  ensureConnectivity(tiles, cols, rows, spawnTiles);

  // Populate brickHp for every brick tile
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === TILE_BRICK) {
      brickHp[i] = BRICK_MAX_HP;
    }
  }

  const width = cols * tileSize;
  const height = rows * tileSize;
  const centerX = width / 2;
  const centerY = height / 2;

  // Apply deterministic spawn rotation (used by tournament runner to remove slot bias)
  const rot = ((spawnRotation % spawnTiles.length) + spawnTiles.length) % spawnTiles.length;
  const rotatedSpawns = [];
  for (let i = 0; i < spawnTiles.length; i++) {
    const sp = spawnTiles[(i + rot) % spawnTiles.length];
    const world = tileToWorld(sp.col, sp.row, tileSize);
    const heading = Math.atan2(centerY - world.y, centerX - world.x);
    rotatedSpawns.push({ x: world.x, y: world.y, heading, col: sp.col, row: sp.row });
  }

  return {
    mapId: preset.id,
    mapName: preset.name,
    width,
    height,
    tileSize,
    cols,
    rows,
    tiles,
    brickHp,
    spawnPoints: rotatedSpawns,
    defaultFogRadius: preset.defaultFogRadius,
  };
}
