import './styles.css';
import { mountArena } from './arenaView';
import { parseHash } from './dom';
import { mountGuide } from './guideView';
import { mountLab } from './labView';
import { mountEcology } from './ecologyView';
import { mountLeague } from './leagueView';
import { mountPilot } from './pilotView';

const app = document.getElementById('app')!;
let unmount: (() => void) | null = null;
let current = '';

function route() {
  const { route, params } = parseHash();
  const tab = ['arena', 'pilot', 'league', 'ecology', 'lab', 'guide'].includes(route) ? route : 'arena';
  // Arena handles its own URL updates (replaceState), so only remount on tab change or explicit links.
  const key = `${tab}?${params.toString()}`;
  if (key === current) return;
  current = key;
  unmount?.();
  document.querySelectorAll<HTMLAnchorElement>('#tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  const mount = { arena: mountArena, pilot: mountPilot, league: mountLeague, ecology: mountEcology, lab: mountLab, guide: mountGuide }[tab]!;
  unmount = mount(app, params);
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
route();
