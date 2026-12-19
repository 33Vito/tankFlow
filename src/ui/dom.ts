import { CHAMPION_GENOME, Darwin, type Genome } from '../brains/darwin';
import { getBrain } from '../brains';
import type { Entrant } from '../engine/types';

type Attrs = Record<string, string | number | boolean | ((ev: any) => void) | undefined>;

/** Tiny hyperscript helper: h('div.card', { onclick }, child, 'text'). */
export function h(tag: string, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElement {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.setAttribute('style', String(v));
    else if (k === 'html') el.innerHTML = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Parse "#/arena?seed=1&lineup=a,b" into route + params. */
export function parseHash(): { route: string; params: URLSearchParams } {
  const raw = location.hash.replace(/^#\/?/, '');
  const [route, query] = raw.split('?');
  return { route: route || 'arena', params: new URLSearchParams(query ?? '') };
}

export function arenaLink(opts: { seed: number; lineup: string[]; rules?: string; mutators?: readonly string[]; genome?: Genome; autoplay?: boolean }): string {
  const p = new URLSearchParams();
  p.set('seed', String(opts.seed));
  p.set('lineup', opts.lineup.join(','));
  if (opts.rules && opts.rules !== 'standard') p.set('rules', opts.rules);
  if (opts.mutators?.length) p.set('mut', opts.mutators.join(','));
  if (opts.genome) p.set('genome', opts.genome.map((g) => g.toFixed(2)).join(','));
  if (opts.autoplay) p.set('play', '1');
  return `#/arena?${p.toString()}`;
}

export function parseGenome(s: string | null): Genome | undefined {
  if (!s) return undefined;
  const g = s.split(',').map(Number);
  return g.length && g.every((x) => Number.isFinite(x)) ? g : undefined;
}

/** Resolve a brain id into a match entrant (Darwin can carry a custom genome). */
export function entrantFor(id: string, genome?: Genome): Entrant {
  if (id === 'darwin' && genome && genome.join() !== CHAMPION_GENOME.join()) {
    return { factory: Darwin, params: { genome }, name: 'Darwin·lab' };
  }
  return { factory: getBrain(id) };
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;
