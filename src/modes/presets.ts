import type { ConfigOverrides } from '../engine/config';

/** Rule variants: the same brains behave very differently under different physics. */
export interface RulePreset {
  id: string;
  name: string;
  blurb: string;
  config: ConfigOverrides;
}

export const PRESETS: RulePreset[] = [
  { id: 'standard', name: 'Standard', blurb: 'Balanced rules: 5 hits to kill, zone closes after 60 s.', config: {} },
  { id: 'maze', name: 'Labyrinth', blurb: 'Dense walls. Pathfinding matters; potential fields suffer.', config: { obstacleDensity: 9 } },
  { id: 'open', name: 'Open field', blurb: 'Almost no cover. Dodging and aim decide everything.', config: { obstacleDensity: 1 } },
  { id: 'glass', name: 'Glass cannon', blurb: 'Shells deal 50 damage. Two hits and you are out. Caution pays.', config: { bullet: { damage: 50 } } },
  { id: 'blitz', name: 'Blitz', blurb: 'Zone starts at 10 s. No time to think twice.', config: { maxTicks: 1800, zone: { startTick: 300, endTick: 1200 } } },
  { id: 'nozone', name: 'No zone', blurb: 'No shrinking zone; the match ends on time (HP decides).', config: { zone: { enabled: false } } },
];

export const getPreset = (id: string | null | undefined): RulePreset => PRESETS.find((p) => p.id === id) ?? PRESETS[0];
