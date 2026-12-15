import type { BrainFactory } from '../engine/types';
import { Ariadne } from './ariadne';
import { Darwin } from './darwin';
import { Magnet } from './magnet';
import { Monkey } from './monkey';
import { Oracle } from './oracle';
import { Sentinel } from './sentinel';
import { Vendetta } from './vendetta';

/**
 * The brain registry. To add a brain: write a BrainFactory and add it here.
 * Order matters only for display.
 */
export const BRAINS: BrainFactory<any>[] = [Ariadne, Sentinel, Magnet, Oracle, Darwin, Vendetta, Monkey];

export function getBrain(id: string): BrainFactory<any> {
  const b = BRAINS.find((x) => x.id === id);
  if (!b) throw new Error(`Unknown brain "${id}". Known: ${BRAINS.map((x) => x.id).join(', ')}`);
  return b;
}

export { Ariadne, Darwin, Magnet, Monkey, Oracle, Sentinel, Vendetta };
