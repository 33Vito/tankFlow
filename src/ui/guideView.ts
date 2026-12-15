import { BRAINS } from '../brains';
import { arenaLink, h } from './dom';

/** What to look for on screen for each brain: its visual "tell". */
const TELLS: Record<string, string> = {
  ariadne: 'Watch the dashed line: that is its A* route, recomputed 10× per second. The mind panel ranks every enemy by path cost + HP. It never dodges.',
  sentinel: 'Watch the state chips: PATROL → ENGAGE → EVADE → RETREAT. Each switch prints its reason. Predictable by design.',
  magnet: 'Watch the arrows: every force acting on it, plus the white resultant. When the arrows cancel out, it is stuck in a local minimum.',
  oracle: 'Watch the ghost circles: where it will be in 0.5 s, and the opponent reply it fears most. The panel lists the worst-case value of each move.',
  darwin: 'Watch the utility bars: six behaviours compete each tick. The gauges are its genes, values no human chose.',
  vendetta: 'Watch the mood gauges and the grudge ledger. Hit it once, and it may chase you across the map.',
  monkey: 'Watch it lose. If your brain cannot beat the Monkey, it is not a brain.',
};

export function mountGuide(root: HTMLElement): () => void {
  root.replaceChildren(
    h('div.callout', {},
      h('b', {}, 'How to watch. '),
      'Every tank is driven by a different algorithm, and every algorithm must publish a ',
      h('b', {}, 'Thought'),
      ' with each decision: a sentence of intent, plus whatever structure it has (paths, scores, forces, moods). The arena draws these on the battlefield, and the commentator reads them out. Click a tank (or its mind card) to focus it and see its speech bubble.',
    ),
    h('div.guide-grid', { style: 'margin-top:14px' },
      ...BRAINS.map((b) =>
        h('div.card.brain-card', { style: `--c:${b.color}` },
          h('h2', {}, b.name),
          h('div.algo', {}, b.algorithm),
          h('div', {}, b.description),
          h('div.tell', {}, h('b', {}, 'What to watch: '), TELLS[b.id] ?? ''),
          b.lessons.onDeath ? h('div.tell.dim', {}, h('b', {}, 'Typical weakness: '), b.lessons.onDeath) : null,
          h('div', { style: 'margin-top:10px' }, h('a', { href: arenaLink({ seed: 7, lineup: [b.id, b.id === 'oracle' ? 'sentinel' : 'oracle'] }) }, `Watch ${b.name} duel ▶`)),
        ),
      ),
    ),
    h('div.guide-grid', { style: 'margin-top:14px' },
      h('div.card', {},
        h('h3', {}, 'Overlay legend'),
        h('div.legend', {},
          h('div.sw', { style: 'border-top:2px dashed #38bdf8;height:0' }), h('span', {}, 'Planned path (A*, patrol, retreat routes)'),
          h('div', { style: 'text-align:center;color:#34d399' }, '⊕'), h('span', {}, 'Aim point: where the shell should meet the target (with lead)'),
          h('div', { style: 'text-align:center;color:#a78bfa' }, '→'), h('span', {}, 'Force vector (potential fields); white = resultant'),
          h('div', { style: 'text-align:center;color:#34d399' }, '◌'), h('span', {}, 'Ghost: predicted future position (minimax)'),
          h('div.sw', { style: 'background:#f8717155;height:12px' }), h('span', {}, 'Shrinking zone: 7.5 HP/s outside the circle'),
          h('div', { style: 'text-align:center;color:#4ade80' }, '✚'), h('span', {}, 'Repair kit (+30 HP)'),
        ),
      ),
      h('div.card', {},
        h('h3', {}, 'Fair play'),
        h('ul', { style: 'margin:0;padding-left:18px' },
          h('li', {}, 'All brains decide at the same rate (every 3 ticks = 10 Hz) and see the same information.'),
          h('li', {}, 'Maps are mirror-symmetric in both axes; leagues swap spawn sides.'),
          h('li', {}, 'Brains get a seeded RNG; Math.random is banned. Same seed means the same match, on any machine.'),
          h('li', {}, 'A brain that crashes just idles. A brain that explains nothing shows "?".'),
        ),
      ),
      h('div.card', { style: 'grid-column: 1 / -1' },
        h('h3', {}, 'Write your own brain (≈20 lines)'),
        h('pre.code', {}, `import type { BrainFactory } from '../engine/types';
import { aimToward, hasLos, leadPoint, nearest, onTarget, planPath, followPath } from './kit';
import { angleTo } from '../engine/geometry';

export const Hunter: BrainFactory = {
  id: 'hunter', name: 'Hunter', algorithm: 'Greedy chase', color: '#22d3ee',
  description: 'Drives at the nearest enemy and shoots on sight.',
  lessons: { style: 'greedy: always the nearest target', onDeath: 'Greedy choices ignore danger.' },
  create: () => ({
    think(obs) {
      const foe = nearest(obs.self, obs.enemies);
      if (!foe) return { action: { move: 0, turn: 0, aim: 0, fire: false }, thought: { intent: 'Victory lap.' } };
      const plan = planPath(obs, foe);
      const aim = leadPoint(obs, foe);
      const see = hasLos(obs, obs.self, foe);
      return {
        action: { ...followPath(obs, plan?.path ?? [foe]), aim: aimToward(obs, angleTo(obs.self, aim)), fire: see && onTarget(obs, aim) },
        thought: { intent: \`Chasing \${foe.name}\`, state: 'CHASE', targetId: foe.id, path: plan?.path, aimPoint: see ? aim : undefined },
      };
    },
  }),
};
// then add it to BRAINS in src/brains/index.ts. It appears in the Arena, League and tests.`),
      ),
    ),
  );
  return () => {};
}
