import { circleHitsWall, generateArena, isWallAt } from './arena';
import { makeConfig, type ArenaConfig, type ConfigOverrides } from './config';
import { angleTo, clamp, wrapAngle } from './geometry';
import { hashString, mixSeed, Rng } from './rng';
import type {
  Action,
  ArenaMap,
  Brain,
  BulletView,
  Entrant,
  Frame,
  GameEvent,
  MatchEndReason,
  MatchResult,
  Observation,
  PickupView,
  TankStats,
  TankSummary,
  TankView,
  Thought,
  ZoneView,
} from './types';
import { DMath } from './dmath';

export interface MatchSetup {
  seed: number;
  entrants: Entrant[];
  config?: ConfigOverrides;
  /** Keep a per-tick Frame log for replay/rendering (costs memory). */
  record?: boolean;
}

interface Tank extends TankView {
  color: string;
  brain: Brain;
  rng: Rng;
  action: Action;
  thought: Thought | null;
  stats: TankStats;
  deathTick: number | null;
  killedBy: number | null;
  eventCursor: number;
  privateMap: ArenaMap;
}

interface Bullet extends BulletView {
  life: number;
  closest: Map<number, number>;
}

const IDLE: Action = { move: 0, turn: 0, aim: 0, fire: false };

/**
 * A single deterministic match. Pure simulation, no rendering, no clocks.
 * Same (seed, entrants, config) => identical event log and final state.
 */
export class Match {
  readonly config: ArenaConfig;
  readonly map: ArenaMap;
  readonly seed: number;
  readonly tanks: Tank[];
  readonly events: GameEvent[] = [];
  readonly frames: Frame[] = [];
  bullets: Bullet[] = [];
  pickups: PickupView[] = [];
  tick = 0;
  result: MatchResult | null = null;

  private readonly record: boolean;
  private readonly pickupRng: Rng;
  private nextBulletId = 1;
  private nextPickupId = 1;
  private tickEvents: GameEvent[] = [];
  private frozenConfig: ArenaConfig;

  constructor(setup: MatchSetup) {
    if (setup.entrants.length < 2 || setup.entrants.length > 6) {
      throw new Error('A match needs between 2 and 6 entrants');
    }
    this.seed = setup.seed >>> 0;
    this.config = makeConfig(setup.config);
    this.frozenConfig = deepFreeze(structuredClone(this.config));
    this.record = !!setup.record;
    this.map = generateArena(this.config, this.seed);
    this.pickupRng = new Rng(mixSeed(this.seed, 'pickups'));
    const names = new Map<string, number>();
    const cx = this.config.cols / 2;
    const cy = this.config.rows / 2;
    this.tanks = setup.entrants.map((e, id) => {
      const base = e.name ?? e.factory.name;
      const n = (names.get(base) ?? 0) + 1;
      names.set(base, n);
      const spawn = this.map.spawns[id];
      const heading = angleTo(spawn, { x: cx, y: cy });
      return {
        id,
        name: n > 1 ? `${base} #${n}` : base,
        brainId: e.factory.id,
        color: e.factory.color,
        x: spawn.x,
        y: spawn.y,
        heading,
        turret: heading,
        vx: 0,
        vy: 0,
        hp: this.config.tank.maxHp,
        alive: true,
        cooldown: 0,
        lastHitBy: null,
        brain: e.factory.create(e.params),
        rng: new Rng(mixSeed(this.seed, `brain:${id}:${e.factory.id}`)),
        action: { ...IDLE },
        thought: null,
        stats: { shots: 0, hits: 0, damageDealt: 0, damageTaken: 0, kills: 0, pickups: 0, distance: 0 },
        deathTick: null,
        killedBy: null,
        eventCursor: 0,
        privateMap: { ...this.map, walls: this.map.walls.slice(), spawns: this.map.spawns.map((s) => ({ ...s })) },
      };
    });
    if (this.record) this.frames.push(this.snapshot());
  }

  get over(): boolean {
    return this.result !== null;
  }

  zone(): ZoneView {
    const { cols, rows, zone } = this.config;
    const cx = cols / 2;
    const cy = rows / 2;
    const maxR = DMath.hypot(cx, cy);
    if (!zone.enabled || this.tick < zone.startTick) return { cx, cy, radius: maxR, shrinking: false };
    const t = clamp((this.tick - zone.startTick) / Math.max(1, zone.endTick - zone.startTick), 0, 1);
    return { cx, cy, radius: maxR + (zone.minRadius - maxR) * t, shrinking: true };
  }

  /** Advance one tick. Returns false once the match is over. */
  step(): boolean {
    if (this.result) return false;
    this.tickEvents = [];
    const cfg = this.config;

    if (this.tick % cfg.thinkEvery === 0) this.think();
    this.moveTanks();
    this.fire();
    this.moveBullets();
    this.collectPickups();
    this.spawnPickups();
    this.applyZone();

    this.tick++;
    this.checkEnd();
    if (this.record) this.frames.push(this.snapshot());
    return !this.result;
  }

  /** Run to completion and return the result. */
  run(): MatchResult {
    while (this.step()) {
      /* keep stepping */
    }
    return this.result!;
  }

  // -------------------------------------------------------------------------

  private emit(e: GameEvent) {
    this.events.push(e);
    this.tickEvents.push(e);
  }

  private view(t: Tank): TankView {
    return {
      id: t.id,
      name: t.name,
      brainId: t.brainId,
      x: t.x,
      y: t.y,
      heading: t.heading,
      turret: t.turret,
      vx: t.vx,
      vy: t.vy,
      hp: t.hp,
      alive: t.alive,
      cooldown: t.cooldown,
      lastHitBy: t.lastHitBy,
    };
  }

  private think() {
    const zone = this.zone();
    for (const t of this.tanks) {
      if (!t.alive) continue;
      const obs: Observation = {
        tick: this.tick,
        self: this.view(t),
        enemies: this.tanks.filter((o) => o.alive && o.id !== t.id).map((o) => this.view(o)),
        bullets: this.bullets.map((b) => ({ id: b.id, owner: b.owner, x: b.x, y: b.y, vx: b.vx, vy: b.vy })),
        pickups: this.pickups.map((p) => ({ ...p })),
        zone: { ...zone },
        map: t.privateMap,
        config: this.frozenConfig,
        recentEvents: this.events.slice(t.eventCursor),
      };
      t.eventCursor = this.events.length;
      try {
        const d = t.brain.think(obs, { rng: t.rng, tankId: t.id });
        t.action = sanitize(d?.action);
        t.thought = d?.thought && typeof d.thought.intent === 'string' ? d.thought : { intent: '?' };
      } catch (err) {
        t.action = { ...IDLE };
        t.thought = { intent: 'Brain crashed: idling.', state: 'ERROR' };
        this.emit({ type: 'brainError', tick: this.tick, tank: t.id, message: String((err as Error)?.message ?? err) });
      }
    }
  }

  private moveTanks() {
    const { tank } = this.config;
    for (const t of this.tanks) {
      if (!t.alive) {
        t.vx = t.vy = 0;
        continue;
      }
      const a = t.action;
      t.turret = wrapAngle(t.turret + a.aim * tank.turretTurnRate);
      t.heading = wrapAngle(t.heading + a.turn * tank.turnRate);
      const speed = a.move * tank.maxSpeed;
      const dx = DMath.cos(t.heading) * speed;
      const dy = DMath.sin(t.heading) * speed;
      const ox = t.x;
      const oy = t.y;
      // Axis-separated movement: slide along walls instead of sticking.
      if (dx !== 0 && this.free(t, t.x + dx, t.y)) t.x += dx;
      if (dy !== 0 && this.free(t, t.x, t.y + dy)) t.y += dy;
      t.vx = t.x - ox;
      t.vy = t.y - oy;
      t.stats.distance += DMath.hypot(t.vx, t.vy);
    }
  }

  private free(t: Tank, x: number, y: number): boolean {
    const r = this.config.tank.radius;
    if (circleHitsWall(this.map, x, y, r)) return false;
    for (const o of this.tanks) {
      if (o === t || !o.alive) continue;
      const d2 = (o.x - x) * (o.x - x) + (o.y - y) * (o.y - y);
      // Allow moves that increase separation even if already overlapping.
      if (d2 < 4 * r * r && d2 < (o.x - t.x) * (o.x - t.x) + (o.y - t.y) * (o.y - t.y)) return false;
    }
    return true;
  }

  private fire() {
    const { tank, bullet } = this.config;
    for (const t of this.tanks) {
      if (!t.alive) continue;
      if (t.cooldown > 0) t.cooldown--;
      if (!t.action.fire || t.cooldown > 0) continue;
      t.cooldown = tank.fireCooldown;
      t.stats.shots++;
      const muzzle = tank.radius + 0.12;
      const bx = t.x + DMath.cos(t.turret) * muzzle;
      const by = t.y + DMath.sin(t.turret) * muzzle;
      const id = this.nextBulletId++;
      this.emit({ type: 'shot', tick: this.tick, tank: t.id, bullet: id });
      if (isWallAt(this.map, bx, by)) continue; // muzzle inside a wall: shell is wasted
      this.bullets.push({
        id,
        owner: t.id,
        x: bx,
        y: by,
        vx: DMath.cos(t.turret) * bullet.speed,
        vy: DMath.sin(t.turret) * bullet.speed,
        life: bullet.life,
        closest: new Map(),
      });
    }
  }

  private moveBullets() {
    const { bullet, tank } = this.config;
    const hitR = tank.radius + bullet.radius;
    const SUB = 3;
    const survivors: Bullet[] = [];
    for (const b of this.bullets) {
      let dead = false;
      for (let s = 0; s < SUB && !dead; s++) {
        b.x += b.vx / SUB;
        b.y += b.vy / SUB;
        if (isWallAt(this.map, b.x, b.y)) {
          dead = true;
          break;
        }
        for (const t of this.tanks) {
          if (!t.alive || t.id === b.owner) continue;
          const d = DMath.hypot(t.x - b.x, t.y - b.y);
          const prev = b.closest.get(t.id);
          if (prev === undefined || d < prev) b.closest.set(t.id, d);
          if (d < hitR) {
            this.damage(t, bullet.damage, b.owner);
            b.closest.delete(t.id);
            dead = true;
            break;
          }
        }
      }
      if (!dead && --b.life <= 0) dead = true;
      if (dead) {
        for (const [tankId, d] of b.closest) {
          if (d < hitR + 0.45 && this.tanks[tankId].alive) {
            this.emit({ type: 'nearMiss', tick: this.tick, shooter: b.owner, tank: tankId, distance: d });
          }
        }
      } else {
        survivors.push(b);
      }
    }
    this.bullets = survivors;
  }

  private damage(t: Tank, amount: number, by: number | null) {
    const dealt = Math.min(t.hp, amount);
    t.hp -= amount;
    t.stats.damageTaken += dealt;
    if (by !== null) {
      t.lastHitBy = by;
      const shooter = this.tanks[by];
      shooter.stats.hits++;
      shooter.stats.damageDealt += dealt;
      this.emit({ type: 'hit', tick: this.tick, shooter: by, victim: t.id, damage: dealt, hpLeft: Math.max(0, t.hp) });
    }
    if (t.hp <= 0) {
      t.hp = 0;
      t.alive = false;
      t.deathTick = this.tick;
      t.killedBy = by;
      if (by !== null) this.tanks[by].stats.kills++;
      this.emit({ type: 'kill', tick: this.tick, killer: by, victim: t.id, cause: by === null ? 'zone' : 'shell' });
    }
  }

  private collectPickups() {
    const { pickup, tank } = this.config;
    for (const t of this.tanks) {
      if (!t.alive || t.hp >= tank.maxHp) continue;
      const idx = this.pickups.findIndex((p) => DMath.hypot(p.x - t.x, p.y - t.y) < pickup.radius + tank.radius);
      if (idx < 0) continue;
      const healed = Math.min(pickup.heal, tank.maxHp - t.hp);
      t.hp += healed;
      t.stats.pickups++;
      this.pickups.splice(idx, 1);
      this.emit({ type: 'pickup', tick: this.tick, tank: t.id, healed, hp: t.hp });
    }
  }

  private spawnPickups() {
    const { pickup } = this.config;
    if (this.tick === 0 || this.tick % pickup.interval !== 0 || this.pickups.length >= pickup.max) return;
    const zone = this.zone();
    for (let attempt = 0; attempt < 30; attempt++) {
      const c = this.pickupRng.int(1, this.map.cols - 2);
      const r = this.pickupRng.int(1, this.map.rows - 2);
      if (this.map.walls[r * this.map.cols + c]) continue;
      const x = c + 0.5;
      const y = r + 0.5;
      if (DMath.hypot(x - zone.cx, y - zone.cy) > zone.radius - 1) continue;
      if (this.tanks.some((t) => t.alive && DMath.hypot(t.x - x, t.y - y) < 3)) continue;
      if (this.pickups.some((p) => DMath.hypot(p.x - x, p.y - y) < 3)) continue;
      const id = this.nextPickupId++;
      this.pickups.push({ id, x, y });
      this.emit({ type: 'pickupSpawn', tick: this.tick, pickup: id, x, y });
      return;
    }
  }

  private applyZone() {
    const { zone } = this.config;
    if (!zone.enabled || this.tick < zone.startTick) return;
    if (this.tick === zone.startTick) this.emit({ type: 'zoneStart', tick: this.tick });
    const z = this.zone();
    for (const t of this.tanks) {
      if (t.alive && DMath.hypot(t.x - z.cx, t.y - z.cy) > z.radius) this.damage(t, zone.damagePerTick, null);
    }
  }

  private checkEnd() {
    const alive = this.tanks.filter((t) => t.alive);
    let winner: number | null = null;
    let reason: MatchEndReason | null = null;
    if (alive.length === 1) {
      winner = alive[0].id;
      reason = 'elimination';
    } else if (alive.length === 0) {
      reason = 'draw';
    } else if (this.tick >= this.config.maxTicks) {
      const best = Math.max(...alive.map((t) => t.hp));
      const leaders = alive.filter((t) => t.hp === best);
      if (leaders.length === 1) {
        winner = leaders[0].id;
        reason = 'timeout';
      } else {
        reason = 'draw';
      }
    }
    if (reason === null) return;
    this.emit({ type: 'end', tick: this.tick, winner, reason });
    this.result = {
      seed: this.seed,
      winner,
      reason,
      ticks: this.tick,
      tanks: this.summaries(winner),
      hash: this.fingerprint(),
    };
  }

  private summaries(winner: number | null): TankSummary[] {
    const order = [...this.tanks].sort((a, b) => {
      if (a.id === winner) return -1;
      if (b.id === winner) return 1;
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (a.alive) return b.hp - a.hp;
      return (b.deathTick ?? 0) - (a.deathTick ?? 0);
    });
    const placement = new Map<number, number>();
    order.forEach((t, i) => {
      const prev = order[i - 1];
      const tied = prev && prev.id !== winner && prev.alive === t.alive && (t.alive ? prev.hp === t.hp : prev.deathTick === t.deathTick);
      placement.set(t.id, tied ? placement.get(prev.id)! : i + 1);
    });
    return this.tanks.map((t) => ({
      id: t.id,
      name: t.name,
      brainId: t.brainId,
      hp: t.hp,
      alive: t.alive,
      deathTick: t.deathTick,
      killedBy: t.killedBy,
      placement: placement.get(t.id)!,
      stats: { ...t.stats },
    }));
  }

  /** Fingerprint of the full simulation state. */
  fingerprint(): string {
    return hashString(
      JSON.stringify({
        tick: this.tick,
        tanks: this.tanks.map((t) => [t.x, t.y, t.heading, t.turret, t.hp, t.alive, t.cooldown, t.stats]),
        bullets: this.bullets.map((b) => [b.id, b.x, b.y, b.life]),
        pickups: this.pickups,
        events: this.events.length,
      }),
    );
  }

  snapshot(): Frame {
    return {
      tick: this.tick,
      tanks: this.tanks.map((t) => this.view(t)),
      bullets: this.bullets.map((b) => ({ id: b.id, owner: b.owner, x: b.x, y: b.y, vx: b.vx, vy: b.vy })),
      pickups: this.pickups.map((p) => ({ ...p })),
      zone: this.zone(),
      thoughts: this.tanks.map((t) => t.thought),
      events: this.tickEvents,
    };
  }
}

function sanitize(a: Partial<Action> | undefined): Action {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, -1, 1) : 0);
  return { move: num(a?.move), turn: num(a?.turn), aim: num(a?.aim), fire: !!a?.fire };
}

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

/** Convenience: run a match headlessly. */
export function runMatch(setup: MatchSetup): MatchResult {
  return new Match(setup).run();
}
