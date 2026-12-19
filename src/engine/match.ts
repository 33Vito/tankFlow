import { circleHitsWall, CRATE, FLOOR, generateArena, isSolid, isWall, isWallAt } from './arena';
import { makeConfig, type ArenaConfig, type ConfigOverrides } from './config';
import { angleTo, clamp, wrapAngle } from './geometry';
import { hashString, mixSeed, Rng } from './rng';
import type {
  Action,
  ArenaMap,
  Brain,
  BulletView,
  Chassis,
  DamageSource,
  Entrant,
  Frame,
  GameEvent,
  HillView,
  MatchEndReason,
  MeteorView,
  MatchResult,
  Observation,
  PickupView,
  TankStats,
  TankSummary,
  TankView,
  Thought,
  WeaponKind,
  ZoneView,
} from './types';
import { DMath } from './dmath';
import { CHAOS_POOL, standardChassis, weaponFor, WEAPONS } from './weapons';

export interface MatchSetup {
  seed: number;
  entrants: Entrant[];
  config?: ConfigOverrides;
  /** Keep a per-tick Frame log for replay/rendering (costs memory). */
  record?: boolean;
}

export const MAX_ENTRANTS = 8;

interface Tank extends TankView {
  color: string;
  brain: Brain;
  rng: Rng;
  /** Weapon randomness (flame jitter, chaos rolls): separate stream so brains can't perturb it. */
  wrng: Rng;
  action: Action;
  thought: Thought | null;
  stats: TankStats;
  deathTick: number | null;
  killedBy: number | null;
  eventCursor: number;
  privateMap: ArenaMap;
  mapVersion: number;
  damageMul: number;
  jamAction: Action;
  /** Fog of war: visible to everyone until this tick (muzzle flash). */
  revealUntil: number;
  /** Fog of war: last known view of each rival. */
  memory: Map<number, TankView>;
}

interface Bullet extends BulletView {
  life: number;
  weapon: WeaponKind;
  closest: Map<number, number>;
  /** Mortar: launch point and total flight ticks. */
  ox: number;
  oy: number;
  flight: number;
}

const IDLE: Action = { move: 0, turn: 0, aim: 0, fire: false };
const FLAME_DRAG = 0.95;
const JAM_THOUGHT: Thought = { intent: '▓▒░ SIGNAL LOST ░▒▓ An EMP scrambled this brain. No thoughts, no shots.', state: 'JAMMED' };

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
  private readonly empRng: Rng;
  private nextBulletId = 1;
  private nextPickupId = 1;
  private tickEvents: GameEvent[] = [];
  private frozenConfig: ArenaConfig;
  private crateHp: Float64Array;
  private mapVersion = 0;
  private wallsSnap: Uint8Array;
  private crateSnap: Uint8Array;
  private crateDirty = false;
  private hillState: HillView | null = null;
  private meteors: MeteorView[] = [];
  private nextMeteorId = 1;
  private readonly meteorRng: Rng;

  constructor(setup: MatchSetup) {
    if (setup.entrants.length < 2 || setup.entrants.length > MAX_ENTRANTS) {
      throw new Error(`A match needs between 2 and ${MAX_ENTRANTS} entrants`);
    }
    this.seed = setup.seed >>> 0;
    this.config = makeConfig(setup.config);
    this.frozenConfig = deepFreeze(structuredClone(this.config));
    this.record = !!setup.record;
    this.map = generateArena(this.config, this.seed);
    this.pickupRng = new Rng(mixSeed(this.seed, 'pickups'));
    this.empRng = new Rng(mixSeed(this.seed, 'emp'));
    this.meteorRng = new Rng(mixSeed(this.seed, 'meteors'));
    this.crateHp = new Float64Array(this.map.walls.length);
    for (let i = 0; i < this.map.walls.length; i++) if (this.map.walls[i] === CRATE) this.crateHp[i] = this.config.crate.hp;
    this.wallsSnap = this.map.walls.slice();
    this.crateSnap = this.crateBytes();

    const boss = this.config.mode === 'boss';
    const names = new Map<string, number>();
    const cx = this.config.cols / 2;
    const cy = this.config.rows / 2;
    const n = setup.entrants.length;
    this.tanks = setup.entrants.map((e, id) => {
      const base = e.name ?? e.factory.name;
      const k = (names.get(base) ?? 0) + 1;
      names.set(base, k);
      const isBoss = boss && id === 0;
      let spec: Chassis = this.config.classic ? standardChassis(this.config) : (e.chassis ?? e.factory.chassis ?? standardChassis(this.config));
      const tune = this.config.tune;
      if (tune.speed !== 1 || tune.turn !== 1 || tune.hp !== 1) {
        spec = {
          ...spec,
          maxSpeed: spec.maxSpeed * tune.speed,
          turnRate: spec.turnRate * tune.turn,
          turretTurnRate: spec.turretTurnRate * tune.turn,
          maxHp: Math.max(1, Math.round(spec.maxHp * tune.hp)),
        };
      }
      if (isBoss) {
        spec = {
          ...spec,
          name: `${spec.name} Titan`,
          radius: Math.max(spec.radius, this.config.boss.radius),
          maxHp: Math.round(spec.maxHp * this.config.boss.hpPerEnemy * (n - 1)),
          maxSpeed: spec.maxSpeed * this.config.boss.speed,
        };
      }
      const spawn = isBoss ? { x: cx, y: cy } : this.map.spawns[boss ? id - 1 : id];
      const heading = isBoss ? 0 : angleTo(spawn, { x: cx, y: cy });
      const tank: Tank = {
        id,
        name: k > 1 ? `${base} #${k}` : base,
        brainId: e.factory.id,
        color: e.factory.color,
        x: spawn.x,
        y: spawn.y,
        heading,
        turret: heading,
        vx: 0,
        vy: 0,
        hp: spec.maxHp,
        alive: true,
        cooldown: 0,
        lastHitBy: null,
        spec: Object.freeze({ ...spec }),
        team: boss ? (isBoss ? 0 : 1) : id,
        charge: 0,
        jammed: 0,
        score: 0,
        boss: isBoss,
        brain: e.factory.create(e.params),
        rng: new Rng(mixSeed(this.seed, `brain:${id}:${e.factory.id}`)),
        wrng: new Rng(mixSeed(this.seed, `weapon:${id}`)),
        action: { ...IDLE },
        thought: null,
        stats: { shots: 0, hits: 0, damageDealt: 0, damageTaken: 0, kills: 0, pickups: 0, distance: 0, armored: 0 },
        deathTick: null,
        killedBy: null,
        eventCursor: 0,
        privateMap: { ...this.map, walls: this.map.walls.slice(), spawns: this.map.spawns.map((s) => ({ ...s })) },
        mapVersion: 0,
        damageMul: isBoss ? this.config.boss.damage : 1,
        jamAction: { ...IDLE },
        revealUntil: 0,
        memory: new Map(),
      };
      return tank;
    });
    if (this.config.fog.enabled) {
      // Everyone starts knowing where everyone spawned; after that, only what they see.
      for (const t of this.tanks) for (const o of this.tanks) if (o.team !== t.team) t.memory.set(o.id, { ...this.view(o), seen: 0 });
    }
    if (this.config.mode === 'koth') this.hillState = { x: cx, y: cy, radius: this.config.hill.radius, holder: null, contested: false, goal: this.config.hill.goal };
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

  /** Edit a tile before (or during) a match: tests, scenario setups. Keeps crate HP and snapshots consistent. */
  setTile(c: number, r: number, kind: number) {
    const i = r * this.map.cols + c;
    this.map.walls[i] = kind;
    this.crateHp[i] = kind === CRATE ? this.config.crate.hp : 0;
    this.mapVersion++;
    this.wallsSnap = this.map.walls.slice();
    this.crateDirty = true;
  }

  hill(): HillView | null {
    return this.hillState ? { ...this.hillState } : null;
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
    this.stepMeteors();
    this.scoreHill();
    for (const t of this.tanks) if (t.jammed > 0) t.jammed--;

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
      spec: t.spec,
      team: t.team,
      charge: t.charge,
      jammed: t.jammed,
      score: t.score,
      boss: t.boss,
    };
  }

  private bulletView(b: Bullet): BulletView {
    const v: BulletView = { id: b.id, owner: b.owner, x: b.x, y: b.y, vx: b.vx, vy: b.vy, kind: b.kind, damage: b.damage };
    if (b.kind === 'mortar') {
      v.tx = b.tx;
      v.ty = b.ty;
      v.eta = b.eta;
      v.t = b.t;
    }
    if (b.kind === 'ricochet' || (b.kind === 'shell' && b.bounces)) v.bounces = b.bounces;
    return v;
  }

  private think() {
    const zone = this.zone();
    const hill = this.hill();
    for (const t of this.tanks) {
      if (!t.alive) continue;
      if (t.jammed > 0) {
        t.action = t.jamAction;
        t.thought = JAM_THOUGHT;
        continue;
      }
      if (t.mapVersion !== this.mapVersion) {
        t.privateMap.walls.set(this.map.walls);
        t.mapVersion = this.mapVersion;
      }
      const fog = this.config.fog.enabled;
      const obs: Observation = {
        tick: this.tick,
        self: this.view(t),
        enemies: this.tanks.filter((o) => o.alive && o.team !== t.team).map((o) => (fog ? this.sense(t, o) : this.view(o))),
        allies: this.tanks.filter((o) => o.alive && o.team === t.team && o.id !== t.id).map((o) => this.view(o)),
        bullets: (fog ? this.bullets.filter((b) => b.kind === 'mortar' || this.tanks[b.owner].team === t.team || DMath.hypot(b.x - t.x, b.y - t.y) <= this.config.fog.radius) : this.bullets).map((b) => this.bulletView(b)),
        pickups: this.pickups.map((p) => ({ ...p })),
        zone: { ...zone },
        hill: hill ? { ...hill } : null,
        meteors: this.meteors.map((m) => ({ ...m })),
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

  /** Fog of war: what tank `t` knows about rival `o` right now. */
  private visible(t: Tank, o: Tank): boolean {
    return this.tick < o.revealUntil || DMath.hypot(o.x - t.x, o.y - t.y) <= this.config.fog.radius + o.spec.radius;
  }

  private sense(t: Tank, o: Tank): TankView {
    if (this.visible(t, o)) {
      const v = this.view(o);
      t.memory.set(o.id, { ...v, seen: this.tick });
      return v;
    }
    const m = t.memory.get(o.id);
    return m ? { ...m } : { ...this.view(o), seen: 0 };
  }

  /** Meteors mutator: telegraph salvos, then land them. */
  private stepMeteors() {
    const cfg = this.config.meteors;
    if (!cfg.enabled) return;
    const keep: MeteorView[] = [];
    for (const m of this.meteors) {
      m.eta--;
      if (m.eta > 0) {
        keep.push(m);
        continue;
      }
      const victims: number[] = [];
      for (const t of this.tanks) {
        if (!t.alive) continue;
        const d = DMath.hypot(t.x - m.x, t.y - m.y);
        const reach = m.radius + t.spec.radius;
        if (d < reach) victims.push(t.id);
      }
      this.emit({ type: 'meteor', tick: this.tick, meteor: m.id, x: m.x, y: m.y, radius: m.radius, victims });
      for (const id of victims) {
        const t = this.tanks[id];
        const d = DMath.hypot(t.x - m.x, t.y - m.y);
        const falloff = 1 - 0.4 * clamp(d / (m.radius + t.spec.radius), 0, 1);
        if (t.alive) this.damage(t, cfg.damage * falloff * this.config.damageScale, null, 'meteor');
      }
      const { cols, rows } = this.map;
      for (let r = Math.max(0, Math.floor(m.y - m.radius)); r <= Math.min(rows - 1, Math.floor(m.y + m.radius)); r++) {
        for (let c = Math.max(0, Math.floor(m.x - m.radius)); c <= Math.min(cols - 1, Math.floor(m.x + m.radius)); c++) {
          if (this.map.walls[r * cols + c] !== CRATE) continue;
          if (DMath.hypot(clamp(m.x, c, c + 1) - m.x, clamp(m.y, r, r + 1) - m.y) < m.radius) this.hitCrate(r * cols + c, this.config.crate.hp);
        }
      }
    }
    this.meteors = keep;
    if (this.tick === 0 || this.tick % cfg.interval !== 0) return;
    // A salvo: one strike near each of a few random living tanks (where they are NOW,
    // so moving targets dodge), the rest anywhere on open floor.
    const alive = this.tanks.filter((t) => t.alive);
    for (let k = 0; k < cfg.count; k++) {
      let x = 0;
      let y = 0;
      let ok = false;
      for (let attempt = 0; attempt < 20 && !ok; attempt++) {
        if (k < cfg.count - 1 && alive.length) {
          const target = alive[this.meteorRng.int(0, alive.length - 1)];
          x = target.x + this.meteorRng.range(-1.2, 1.2);
          y = target.y + this.meteorRng.range(-1.2, 1.2);
        } else {
          x = this.meteorRng.range(1, this.map.cols - 1);
          y = this.meteorRng.range(1, this.map.rows - 1);
        }
        ok = x > 0.5 && y > 0.5 && x < this.map.cols - 0.5 && y < this.map.rows - 0.5 && !isWall(this.map, Math.floor(x), Math.floor(y));
      }
      if (!ok) continue;
      const m: MeteorView = { id: this.nextMeteorId++, x, y, radius: cfg.radius, eta: cfg.telegraph };
      this.meteors.push(m);
      this.emit({ type: 'meteorWarn', tick: this.tick, meteor: m.id, x, y, eta: m.eta });
    }
  }

  private moveTanks() {
    for (const t of this.tanks) {
      if (!t.alive) {
        t.vx = t.vy = 0;
        continue;
      }
      const s = t.spec;
      const a = t.action;
      const turretRate = s.turretTurnRate * (t.charge > 0 ? (WEAPONS.laser.chargeTurretFactor ?? 1) : 1);
      t.turret = wrapAngle(t.turret + a.aim * turretRate);
      t.heading = wrapAngle(t.heading + a.turn * s.turnRate);
      const speed = a.move * s.maxSpeed;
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
    const r = t.spec.radius;
    if (circleHitsWall(this.map, x, y, r)) return false;
    for (const o of this.tanks) {
      if (o === t || !o.alive) continue;
      const rr = r + o.spec.radius;
      const d2 = (o.x - x) * (o.x - x) + (o.y - y) * (o.y - y);
      // Allow moves that increase separation even if already overlapping.
      if (d2 < rr * rr && d2 < (o.x - t.x) * (o.x - t.x) + (o.y - t.y) * (o.y - t.y)) return false;
    }
    return true;
  }

  private fire() {
    for (const t of this.tanks) {
      if (!t.alive) continue;
      if (t.cooldown > 0) t.cooldown--;
      if (t.charge > 0) {
        if (t.jammed > 0) {
          t.charge = 0; // EMP cancels a charging laser
          continue;
        }
        if (--t.charge === 0) this.fireBeam(t);
        continue;
      }
      if (!t.action.fire || t.cooldown > 0 || t.jammed > 0) continue;
      let kind = t.spec.weapon;
      if (kind === 'chaos') kind = t.wrng.pick(CHAOS_POOL);
      const w = weaponFor(kind, this.config);
      if (w.projectile === 'beam') {
        t.charge = w.charge ?? 1;
        t.cooldown = w.cooldown + t.charge;
        t.revealUntil = this.tick + t.charge + this.config.fog.revealTicks;
        this.emit({ type: 'charge', tick: this.tick, tank: t.id });
        continue;
      }
      t.cooldown = t.spec.weapon === 'chaos' ? weaponFor('chaos', this.config).cooldown : w.cooldown;
      t.revealUntil = this.tick + this.config.fog.revealTicks;
      t.stats.shots++;
      const id = this.nextBulletId++;
      this.emit({ type: 'shot', tick: this.tick, tank: t.id, bullet: id, weapon: kind });
      const damage = w.damage * this.config.damageScale * t.damageMul;
      const muzzle = t.spec.radius + 0.12;
      const mk = (bid: number, angle: number, speed: number, extra: Partial<Bullet> = {}): Bullet => ({
        id: bid,
        owner: t.id,
        x: t.x + DMath.cos(angle) * muzzle,
        y: t.y + DMath.sin(angle) * muzzle,
        vx: DMath.cos(angle) * speed,
        vy: DMath.sin(angle) * speed,
        kind: w.projectile as Bullet['kind'],
        damage,
        life: w.life,
        weapon: kind,
        closest: new Map(),
        ox: t.x,
        oy: t.y,
        flight: 0,
        ...extra,
      });
      const push = (b: Bullet) => {
        if (!isWallAt(this.map, b.x, b.y)) this.bullets.push(b); // muzzle inside a wall: wasted
      };
      switch (w.projectile) {
        case 'pellet': {
          const n = w.pellets ?? 1;
          t.stats.shots += n - 1; // every pellet counts as a shot, so accuracy stays <= 100%
          for (let i = 0; i < n; i++) {
            const a = t.turret + (w.spread ?? 0) * (n > 1 ? i / (n - 1) - 0.5 : 0);
            push(mk(i === 0 ? id : this.nextBulletId++, a, w.speed));
          }
          break;
        }
        case 'flame': {
          const a = t.turret + (t.wrng.next() - 0.5) * (w.spread ?? 0);
          push(mk(id, a, w.speed * (0.85 + 0.3 * t.wrng.next())));
          break;
        }
        case 'mortar': {
          const range = clamp(t.action.range ?? w.maxRange ?? 8, w.minRange ?? 0, w.maxRange ?? 10);
          const flight = Math.max(1, Math.ceil(range / w.speed));
          const tx = t.x + DMath.cos(t.turret) * range;
          const ty = t.y + DMath.sin(t.turret) * range;
          // Shells fly over everything; they start at the hull and land at (tx, ty).
          this.bullets.push(mk(id, t.turret, 0, { x: t.x, y: t.y, vx: (tx - t.x) / flight, vy: (ty - t.y) / flight, tx, ty, eta: flight, t: 0, flight, life: flight + 1 }));
          break;
        }
        case 'ricochet':
          push(mk(id, t.turret, w.speed, { bounces: w.bounces ?? 0 }));
          break;
        default:
          push(mk(id, t.turret, w.speed, w.bounces ? { bounces: w.bounces } : {}));
      }
    }
  }

  /** Laser: instant ray from the muzzle along the turret, stopped by the first tank or wall. */
  private fireBeam(t: Tank) {
    const w = weaponFor('laser', this.config);
    t.stats.shots++;
    const dx = DMath.cos(t.turret);
    const dy = DMath.sin(t.turret);
    const muzzle = t.spec.radius + 0.12;
    const x0 = t.x + dx * muzzle;
    const y0 = t.y + dy * muzzle;
    const range = w.range ?? 15;
    // Wall distance by fine marching (rare event, simple and exact enough).
    let wallD = range;
    let wallTile = -1;
    for (let d = 0; d <= range; d += 0.04) {
      const x = x0 + dx * d;
      const y = y0 + dy * d;
      if (isWallAt(this.map, x, y)) {
        wallD = d;
        wallTile = Math.floor(y) * this.map.cols + Math.floor(x);
        break;
      }
    }
    let victim: Tank | null = null;
    let hitD = wallD;
    for (const o of this.tanks) {
      if (!o.alive || o.team === t.team) continue;
      const rx = o.x - x0;
      const ry = o.y - y0;
      const proj = rx * dx + ry * dy;
      if (proj < 0) continue;
      const perp2 = rx * rx + ry * ry - proj * proj;
      const r = o.spec.radius + w.radius;
      if (perp2 > r * r) {
        const miss = Math.sqrt(Math.max(0, perp2)) - o.spec.radius;
        if (proj < wallD && miss < 0.45) this.emit({ type: 'nearMiss', tick: this.tick, shooter: t.id, tank: o.id, distance: miss });
        continue;
      }
      const d = proj - Math.sqrt(r * r - perp2);
      if (d < hitD) {
        hitD = Math.max(0, d);
        victim = o;
      }
    }
    const x1 = x0 + dx * hitD;
    const y1 = y0 + dy * hitD;
    this.emit({ type: 'beam', tick: this.tick, tank: t.id, x0, y0, x1, y1, victim: victim?.id ?? null });
    const dmg = w.damage * this.config.damageScale * t.damageMul;
    if (victim) this.damage(victim, dmg, t.id, 'laser', dx, dy);
    else if (wallTile >= 0) this.hitCrate(wallTile, dmg);
  }

  private moveBullets() {
    const SUB = 3;
    const survivors: Bullet[] = [];
    for (const b of this.bullets) {
      let dead = false;
      if (b.kind === 'mortar') {
        b.x += b.vx;
        b.y += b.vy;
        b.t = Math.min(1, (b.t ?? 0) + 1 / b.flight);
        b.eta = (b.eta ?? 1) - 1;
        if (b.eta <= 0) {
          this.explode(b, b.tx!, b.ty!, WEAPONS.mortar.splash ?? 1);
          dead = true;
        }
        if (!dead) survivors.push(b);
        continue;
      }
      if (b.kind === 'missile') this.steerMissile(b);
      if (b.kind === 'flame') {
        b.vx *= FLAME_DRAG;
        b.vy *= FLAME_DRAG;
      }
      const owner = this.tanks[b.owner];
      for (let s = 0; s < SUB && !dead; s++) {
        const px = b.x;
        const py = b.y;
        b.x += b.vx / SUB;
        b.y += b.vy / SUB;
        if (isWallAt(this.map, b.x, b.y)) {
          const c = Math.floor(b.x);
          const r = Math.floor(b.y);
          if ((b.kind === 'ricochet' || b.kind === 'shell') && (b.bounces ?? 0) > 0 && isSolid(this.map, c, r)) {
            // Reflect off the face we crossed.
            const xWall = isWall(this.map, c, Math.floor(py));
            const yWall = isWall(this.map, Math.floor(px), r);
            if (xWall || !yWall) b.vx = -b.vx;
            if (yWall || !xWall) b.vy = -b.vy;
            b.x = px;
            b.y = py;
            b.bounces = (b.bounces ?? 0) - 1;
            this.emit({ type: 'bounce', tick: this.tick, bullet: b.id, x: px, y: py });
            continue;
          }
          if (this.map.walls[r * this.map.cols + c] === CRATE) this.hitCrate(r * this.map.cols + c, b.damage);
          if (b.kind === 'missile') this.explode(b, px, py, 0);
          dead = true;
          break;
        }
        for (const t of this.tanks) {
          if (!t.alive || t.team === owner.team) continue;
          const d = DMath.hypot(t.x - b.x, t.y - b.y);
          const hitR = t.spec.radius + WEAPONS[b.weapon === 'chaos' ? 'cannon' : b.weapon].radius;
          if (b.kind !== 'flame' && b.kind !== 'pellet') {
            const prev = b.closest.get(t.id);
            if (prev === undefined || d < prev) b.closest.set(t.id, d);
          }
          if (d < hitR) {
            this.damage(t, b.damage, b.owner, b.weapon, b.vx, b.vy);
            if (b.kind === 'missile') this.explode(b, b.x, b.y, 0);
            b.closest.delete(t.id);
            dead = true;
            break;
          }
        }
      }
      if (!dead && --b.life <= 0) dead = true;
      if (dead) {
        for (const [tankId, d] of b.closest) {
          const tk = this.tanks[tankId];
          if (d < tk.spec.radius + 0.55 && tk.alive) {
            this.emit({ type: 'nearMiss', tick: this.tick, shooter: b.owner, tank: tankId, distance: Math.max(0, d - tk.spec.radius) });
          }
        }
      } else {
        survivors.push(b);
      }
    }
    // Explosions may have appended nothing; keep order deterministic.
    this.bullets = survivors;
  }

  /** Missiles turn (at most homingTurn per tick) toward the nearest enemy inside their lock cone. */
  private steerMissile(b: Bullet) {
    const w = WEAPONS.homing;
    const owner = this.tanks[b.owner];
    const heading = DMath.atan2(b.vy, b.vx);
    let best: Tank | null = null;
    let bd = Infinity;
    for (const t of this.tanks) {
      if (!t.alive || t.team === owner.team) continue;
      const a = DMath.atan2(t.y - b.y, t.x - b.x);
      if (Math.abs(wrapAngle(a - heading)) > (w.lockCone ?? 1)) continue;
      const d = DMath.hypot(t.x - b.x, t.y - b.y);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    if (!best) return;
    const want = DMath.atan2(best.y - b.y, best.x - b.x);
    const turn = clamp(wrapAngle(want - heading), -(w.homingTurn ?? 0), w.homingTurn ?? 0);
    const sp = DMath.hypot(b.vx, b.vy);
    b.vx = DMath.cos(heading + turn) * sp;
    b.vy = DMath.sin(heading + turn) * sp;
  }

  /** Area damage (mortar) or a purely visual burst (radius 0: missiles already dealt direct damage). */
  private explode(b: Bullet, x: number, y: number, radius: number) {
    this.emit({ type: 'blast', tick: this.tick, owner: b.owner, x, y, radius: radius || (WEAPONS[b.weapon]?.splash ?? 0.4) });
    if (radius <= 0) return;
    const owner = this.tanks[b.owner];
    for (const t of this.tanks) {
      if (!t.alive || t.team === owner.team) continue;
      const d = DMath.hypot(t.x - x, t.y - y);
      const reach = radius + t.spec.radius;
      if (d < reach) {
        const falloff = 1 - 0.5 * clamp(d / reach, 0, 1);
        this.damage(t, b.damage * falloff, b.owner, b.weapon, t.x - x, t.y - y);
      } else if (d < reach + 0.8) {
        this.emit({ type: 'nearMiss', tick: this.tick, shooter: b.owner, tank: t.id, distance: d - reach });
      }
    }
    const { cols, rows } = this.map;
    for (let r = Math.max(0, Math.floor(y - radius)); r <= Math.min(rows - 1, Math.floor(y + radius)); r++) {
      for (let c = Math.max(0, Math.floor(x - radius)); c <= Math.min(cols - 1, Math.floor(x + radius)); c++) {
        if (this.map.walls[r * cols + c] !== CRATE) continue;
        const nx = clamp(x, c, c + 1);
        const ny = clamp(y, r, r + 1);
        if (DMath.hypot(nx - x, ny - y) < radius) this.hitCrate(r * cols + c, b.damage * 0.75);
      }
    }
  }

  private hitCrate(tile: number, amount: number) {
    if (this.map.walls[tile] !== CRATE) return;
    this.crateHp[tile] -= amount;
    this.crateDirty = true;
    if (this.crateHp[tile] <= 0) {
      this.crateHp[tile] = 0;
      this.map.walls[tile] = FLOOR;
      this.mapVersion++;
      this.wallsSnap = this.map.walls.slice();
      const c = tile % this.map.cols;
      const r = (tile - c) / this.map.cols;
      this.emit({ type: 'crateBreak', tick: this.tick, tile, x: c + 0.5, y: r + 0.5 });
    } else {
      this.emit({ type: 'crateHit', tick: this.tick, tile, hp: this.crateHp[tile] });
    }
  }

  /**
   * Apply damage. (dirX, dirY) is the direction the damage travels; hits that
   * arrive on the hull's nose (within ±60°) are reduced by frontal armour.
   */
  private damage(t: Tank, amount: number, by: number | null, source: DamageSource, dirX = 0, dirY = 0) {
    let armored = false;
    if (t.spec.armor > 0 && (dirX !== 0 || dirY !== 0)) {
      const l = DMath.hypot(dirX, dirY);
      const facing = -(dirX * DMath.cos(t.heading) + dirY * DMath.sin(t.heading)) / l;
      if (facing > 0.5) {
        const soaked = amount * t.spec.armor;
        amount -= soaked;
        t.stats.armored += soaked;
        armored = true;
      }
    }
    const dealt = Math.min(t.hp, amount);
    t.hp -= amount;
    t.stats.damageTaken += dealt;
    if (by !== null) {
      t.lastHitBy = by;
      const shooter = this.tanks[by];
      shooter.stats.hits++;
      shooter.stats.damageDealt += dealt;
      this.emit({ type: 'hit', tick: this.tick, shooter: by, victim: t.id, damage: dealt, hpLeft: Math.max(0, t.hp), weapon: source, armored });
    }
    if (t.hp <= 0) {
      t.hp = 0;
      t.alive = false;
      t.charge = 0;
      t.deathTick = this.tick;
      t.killedBy = by;
      if (by !== null) this.tanks[by].stats.kills++;
      this.emit({ type: 'kill', tick: this.tick, killer: by, victim: t.id, cause: by !== null ? 'weapon' : source === 'meteor' ? 'meteor' : 'zone', weapon: source });
    }
  }

  private collectPickups() {
    const { pickup, emp } = this.config;
    for (const t of this.tanks) {
      if (!t.alive) continue;
      const idx = this.pickups.findIndex((p) => (p.kind === 'emp' || t.hp < t.spec.maxHp) && DMath.hypot(p.x - t.x, p.y - t.y) < pickup.radius + t.spec.radius);
      if (idx < 0) continue;
      const p = this.pickups[idx];
      this.pickups.splice(idx, 1);
      t.stats.pickups++;
      if (p.kind === 'repair') {
        const healed = Math.min(pickup.heal, t.spec.maxHp - t.hp);
        t.hp += healed;
        this.emit({ type: 'pickup', tick: this.tick, tank: t.id, kind: 'repair', healed, hp: t.hp });
      } else {
        this.emit({ type: 'pickup', tick: this.tick, tank: t.id, kind: 'emp', healed: 0, hp: t.hp });
        const jammed: number[] = [];
        for (const o of this.tanks) {
          if (!o.alive || o.team === t.team || DMath.hypot(o.x - t.x, o.y - t.y) > emp.radius) continue;
          jammed.push(o.id);
          o.jammed = emp.jamTicks;
          o.charge = 0;
          o.jamAction = { move: this.empRng.range(-0.6, 0.6), turn: this.empRng.range(-1, 1), aim: this.empRng.range(-1, 1), fire: false };
        }
        this.emit({ type: 'emp', tick: this.tick, tank: t.id, x: t.x, y: t.y, radius: emp.radius, jammed });
        for (const id of jammed) {
          const o = this.tanks[id];
          if (o.alive) this.damage(o, emp.damage * this.config.damageScale, t.id, 'emp', o.x - t.x, o.y - t.y);
        }
      }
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
      const kind = this.pickupRng.chance(pickup.empChance) ? 'emp' : 'repair';
      this.pickups.push({ id, x, y, kind });
      this.emit({ type: 'pickupSpawn', tick: this.tick, pickup: id, x, y, kind });
      return;
    }
  }

  private applyZone() {
    const { zone } = this.config;
    if (!zone.enabled || this.tick < zone.startTick) return;
    if (this.tick === zone.startTick) this.emit({ type: 'zoneStart', tick: this.tick });
    const z = this.zone();
    for (const t of this.tanks) {
      if (t.alive && DMath.hypot(t.x - z.cx, t.y - z.cy) > z.radius) this.damage(t, zone.damagePerTick, null, 'zone');
    }
  }

  /** King of the Hill: a team scores while it is the only one on the hill. */
  private scoreHill() {
    const h = this.hillState;
    if (!h) return;
    const inside = this.tanks.filter((t) => t.alive && DMath.hypot(t.x - h.x, t.y - h.y) < h.radius);
    const teams = new Set(inside.map((t) => t.team));
    const holder = teams.size === 1 ? inside[0].id : null;
    const contested = teams.size > 1;
    if (holder !== h.holder || contested !== h.contested) {
      h.holder = holder;
      h.contested = contested;
      this.emit({ type: 'hill', tick: this.tick, holder, contested });
    }
    if (holder !== null) for (const t of inside) t.score++;
  }

  private checkEnd() {
    const alive = this.tanks.filter((t) => t.alive);
    const teams = [...new Set(alive.map((t) => t.team))];
    const frac = (t: Tank) => t.hp / t.spec.maxHp;
    const bestOf = (ts: Tank[]) => [...ts].sort((a, b) => frac(b) - frac(a) || a.id - b.id)[0];
    let winner: number | null = null;
    let reason: MatchEndReason | null = null;
    const hillKing = this.hillState ? alive.find((t) => t.score >= this.config.hill.goal) : undefined;
    if (hillKing) {
      winner = hillKing.id;
      reason = 'hill';
    } else if (teams.length === 1) {
      winner = bestOf(alive.filter((t) => t.team === teams[0])).id;
      reason = 'elimination';
    } else if (alive.length === 0) {
      reason = 'draw';
    } else if (this.tick >= this.config.maxTicks) {
      reason = 'timeout';
      if (this.config.mode === 'boss') {
        // The swarm had its chance: a surviving boss wins on time.
        const boss = alive.find((t) => t.boss);
        winner = boss ? boss.id : bestOf(alive).id;
      } else {
        const key = (t: Tank) => (this.hillState ? t.score * 10 + frac(t) : frac(t));
        const best = Math.max(...alive.map(key));
        const leaders = alive.filter((t) => key(t) === best);
        if (leaders.length === 1) winner = leaders[0].id;
        else reason = 'draw';
      }
    }
    if (reason === null) return;
    const team = winner !== null ? this.tanks[winner].team : undefined;
    this.emit({ type: 'end', tick: this.tick, winner, reason, team });
    this.result = {
      seed: this.seed,
      winner,
      winnerTeam: team ?? null,
      reason,
      ticks: this.tick,
      tanks: this.summaries(winner),
      hash: this.fingerprint(),
    };
  }

  private summaries(winner: number | null): TankSummary[] {
    const wTeam = winner !== null ? this.tanks[winner].team : null;
    const frac = (t: Tank) => t.hp / t.spec.maxHp;
    const order = [...this.tanks].sort((a, b) => {
      if (a.id === winner) return -1;
      if (b.id === winner) return 1;
      if ((a.team === wTeam) !== (b.team === wTeam)) return a.team === wTeam ? -1 : 1;
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (a.score !== b.score) return b.score - a.score;
      if (a.alive) return frac(b) - frac(a);
      return (b.deathTick ?? 0) - (a.deathTick ?? 0);
    });
    const placement = new Map<number, number>();
    order.forEach((t, i) => {
      const prev = order[i - 1];
      const tied = prev && prev.id !== winner && prev.alive === t.alive && prev.score === t.score && (t.alive ? frac(prev) === frac(t) : prev.deathTick === t.deathTick);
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
      team: t.team,
      score: t.score,
      stats: { ...t.stats },
    }));
  }

  /** Fingerprint of the full simulation state. */
  fingerprint(): string {
    return hashString(
      JSON.stringify({
        tick: this.tick,
        tanks: this.tanks.map((t) => [t.x, t.y, t.heading, t.turret, t.hp, t.alive, t.cooldown, t.charge, t.jammed, t.score, t.stats]),
        bullets: this.bullets.map((b) => [b.id, b.kind, b.x, b.y, b.vx, b.vy, b.life]),
        pickups: this.pickups,
        walls: Array.from(this.map.walls).join(''),
        events: this.events.length,
        // Mutator state joins the fingerprint only when it exists, so plain matches keep their old hashes.
        ...(this.config.meteors.enabled ? { meteors: this.meteors.map((m) => [m.id, m.x, m.y, m.eta]) } : {}),
      }),
    );
  }

  private crateBytes(): Uint8Array {
    const out = new Uint8Array(this.crateHp.length);
    for (let i = 0; i < out.length; i++) out[i] = Math.ceil(this.crateHp[i]);
    return out;
  }

  snapshot(): Frame {
    if (this.crateDirty) {
      this.crateSnap = this.crateBytes();
      this.crateDirty = false;
    }
    return {
      tick: this.tick,
      tanks: this.tanks.map((t) => this.view(t)),
      bullets: this.bullets.map((b) => this.bulletView(b)),
      pickups: this.pickups.map((p) => ({ ...p })),
      zone: this.zone(),
      hill: this.hill(),
      meteors: this.meteors.map((m) => ({ ...m })),
      fog: this.config.fog.enabled
        ? this.tanks.map((t) => (t.alive ? [...t.memory.values()].filter((v) => this.tanks[v.id].alive && !this.visible(t, this.tanks[v.id])).map((v) => ({ id: v.id, x: v.x, y: v.y, seen: v.seen ?? 0 })) : null))
        : null,
      walls: this.wallsSnap,
      crateHp: this.crateSnap,
      thoughts: this.tanks.map((t) => t.thought),
      events: this.tickEvents,
    };
  }
}

function sanitize(a: Partial<Action> | undefined): Action {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, -1, 1) : 0);
  const out: Action = { move: num(a?.move), turn: num(a?.turn), aim: num(a?.aim), fire: !!a?.fire };
  if (typeof a?.range === 'number' && Number.isFinite(a.range)) out.range = clamp(a.range, 0, 30);
  return out;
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
