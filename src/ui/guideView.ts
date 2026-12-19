import { BRAINS } from '../brains';
import { WEAPONS } from '../engine/weapons';
import { PRESETS } from '../modes/presets';
import { MUTATORS } from '../modes/mutators';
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
          b.chassis ? h('div.kit', { style: 'margin-top:8px' },
            h('span', {}, b.chassis.name),
            h('span', {}, `⚔ ${WEAPONS[b.chassis.weapon].name}`),
            h('span', {}, `♥ ${b.chassis.maxHp}`),
            h('span', {}, `⚡ ${(b.chassis.maxSpeed * 30).toFixed(1)} tiles/s`),
            h('span', {}, `⌀ ${(b.chassis.radius * 2).toFixed(2)} tiles`),
            b.chassis.armor ? h('span', {}, `⛨ ${Math.round(b.chassis.armor * 100)}% frontal`) : null,
          ) : null,
          b.chassis ? h('div.tell', {}, h('b', {}, `${WEAPONS[b.chassis.weapon].name}: `), WEAPONS[b.chassis.weapon].blurb) : null,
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
          h('div.sw', { style: 'border-top:2px dashed #00e5ff;height:0' }), h('span', {}, 'Shot path: ricochet bank shots (white dots = bounces), laser line, mortar arc'),
          h('div.sw', { style: 'background:#ff3131;height:3px;box-shadow:0 0 6px #ff3131' }), h('span', {}, 'Red dashed line from a tank: a charge lance is about to fire. Get out of it.'),
          h('div', { style: 'text-align:center;color:#ffb800' }, '◎'), h('span', {}, 'Mortar landing ring: the shell is telegraphed; it flies over walls'),
          h('div', { style: 'text-align:center;color:#e0ffff' }, '◗'), h('span', {}, 'Bright arc on a tank\'s nose: frontal armour'),
          h('div', { style: 'text-align:center;color:#ffb800' }, '☒'), h('span', {}, 'Crate: destructible cover. When it breaks, every brain\'s map updates'),
          h('div.sw', { style: 'background:#ff2bd655;height:12px' }), h('span', {}, 'Shrinking zone: damage outside the circle'),
          h('div', { style: 'text-align:center;color:#39ff14' }, '✚'), h('span', {}, 'Repair kit (+HP)'),
          h('div', { style: 'text-align:center;color:#00e5ff' }, '⚡'), h('span', {}, 'EMP: jams nearby enemy brains (no Thought, no shots; their overlay turns to static)'),
          h('div', { style: 'text-align:center' }, '👑'), h('span', {}, 'King of the Hill / the Titan in Boss rush'),
        ),
      ),
      h('div.card', {},
        h('h3', {}, 'Modes'),
        h('div.legend', {}, ...PRESETS.flatMap((p) => [h('div', { style: 'text-align:center;font-size:18px' }, p.icon), h('span', {}, h('b', {}, p.name), ` · ${p.blurb}`)])),
        h('div', { style: 'margin-top:10px' }, h('b', {}, '🎮 Pilot: '), 'drive a tank yourself against 1–4 algorithms (joystick + tap-to-aim on phones, WASD + mouse on desktop).'),
      ),
      h('div.card', {},
        h('h3', {}, 'Mutators'),
        h('div.dim', { style: 'font-size:12px;margin-bottom:8px' }, 'Stack any number on top of any mode, in the Arena, the League or as a shock in Ecology. 🎰 Chaos roll picks two from the seed.'),
        h('div.legend', {}, ...MUTATORS.flatMap((m) => [h('div', { style: 'text-align:center;font-size:18px' }, m.icon), h('span', {}, h('b', { style: `color:${m.color}` }, m.name), ` · ${m.blurb}`)])),
        h('div', { style: 'margin-top:10px' }, h('b', {}, '🌍 Ecology: '), 'the brains as species. Duels build a payoff matrix, replicator dynamics move the population, and a rule shock can flip the whole food chain.'),
      ),
      h('div.card', {},
        h('h3', {}, 'Fair play'),
        h('ul', { style: 'margin:0;padding-left:18px' },
          h('li', {}, 'All brains decide at the same rate (every 3 ticks = 10 Hz) and see the same information (under Fog of war: the same radius).'),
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
