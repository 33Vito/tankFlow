import type { ConfigOverrides } from '../engine/config';

/** Rule variants and game modes: the same brains behave very differently under different rules. */
export interface RulePreset {
  id: string;
  name: string;
  /** Emoji shown in selectors. */
  icon: string;
  blurb: string;
  config: ConfigOverrides;
}

export const PRESETS: RulePreset[] = [
  { id: 'standard', name: 'Deathmatch', icon: '💥', blurb: 'Last tank standing. Procedural map, destructible crates, EMP pickups; the zone closes after 60 s.', config: {} },
  { id: 'koth', name: 'King of the Hill', icon: '👑', blurb: 'Hold the glowing centre ALONE for 12 s (total) to win. Contested hills score nothing. Watch which algorithms even notice the objective.', config: { mode: 'koth', zone: { enabled: false }, layout: 'fortress' } },
  { id: 'boss', name: 'Boss rush', icon: '🦖', blurb: 'The FIRST brain in the lineup becomes a Titan (more HP per enemy, bigger, harder-hitting) at the centre. Everyone else is one team. Survive the timer to win as the boss.', config: { mode: 'boss', layout: 'pillars', zone: { enabled: false }, maxTicks: 30 * 100 } },
  { id: 'royale', name: 'Battle royale', icon: '🌀', blurb: 'The zone starts closing after 8 s and squeezes everyone into the middle. More pickups, more EMPs.', config: { zone: { startTick: 240, endTick: 30 * 50, minRadius: 2 }, pickup: { interval: 150, max: 3, empChance: 0.5 } } },
  { id: 'maze', name: 'Labyrinth', icon: '🧩', blurb: 'Long corridors and dead ends. Pathfinding matters; potential fields suffer; mortars love it.', config: { layout: 'maze', obstacleDensity: 7 } },
  { id: 'crates', name: 'Crate island', icon: '📦', blurb: 'Almost all cover is destructible. By the end, the map is rubble.', config: { layout: 'islands', crateDensity: 8 } },
  { id: 'open', name: 'Open field', icon: '🌾', blurb: 'Almost no cover. Dodging and aim decide everything.', config: { layout: 'open', crateDensity: 1 } },
  { id: 'glass', name: 'Glass cannon', icon: '🔪', blurb: 'All weapons deal 2.5× damage. One mistake and you are out.', config: { damageScale: 2.5 } },
  { id: 'blitz', name: 'Blitz', icon: '⚡', blurb: 'Zone starts at 10 s, match over at 60 s. No time to think twice.', config: { maxTicks: 1800, zone: { startTick: 300, endTick: 1200 } } },
  { id: 'nozone', name: 'No zone', icon: '🕊', blurb: 'No shrinking zone; the match ends on time (HP % decides).', config: { zone: { enabled: false } } },
  { id: 'crowd', name: 'Crowd jam', icon: '◉', blurb: 'At 20 seconds the audience jams every surviving tank for a moment. The interruption is part of the replay.', config: { crowdJamTick: 600 } },
  { id: 'chaos', name: 'Chaos roll', icon: '✦', blurb: 'The seed selects two modifiers: higher damage, more pickups, an early zone or dense crates. A crowd jam strikes at 20 seconds.', config: { chaos: true } },
  { id: 'classic', name: 'Classic (v1)', icon: '📼', blurb: 'The v1 rules: everyone drives the same standard tank with the same cannon, block maps, no crates, no EMPs. Pure algorithm vs algorithm.', config: { classic: true, layout: 'blocks', crateDensity: 0, pickup: { empChance: 0 } } },
];

export const getPreset = (id: string | null | undefined): RulePreset => PRESETS.find((p) => p.id === id) ?? PRESETS[0];
