import { describe, expect, it } from 'vitest';
import { getBrain } from '../src/brains';
import { LeagueTable, playFixture, schedule, seedsFrom, wilson } from '../src/modes/league';

describe('League', () => {
  it('schedules every pair on every seed with sides swapped', () => {
    const f = schedule({ brainIds: ['a', 'b', 'c', 'd'], seeds: [1, 2, 3], format: 'duel' });
    expect(f).toHaveLength(6 * 2 * 3);
    expect(f.filter((x) => x.lineup.join() === 'a,b')).toHaveLength(3);
    expect(f.filter((x) => x.lineup.join() === 'b,a')).toHaveLength(3);
    const ffa = schedule({ brainIds: ['a', 'b', 'c'], seeds: [1, 2, 3], format: 'ffa' });
    expect(ffa.map((x) => x.lineup[0])).toEqual(['a', 'b', 'c']);
  });

  it('Wilson interval behaves', () => {
    const [lo, hi] = wilson(5, 10);
    expect(lo).toBeLessThan(0.5);
    expect(hi).toBeGreaterThan(0.5);
    expect(wilson(0, 0)).toEqual([0, 1]);
    const [lo2, hi2] = wilson(50, 100);
    expect(hi2 - lo2).toBeLessThan(hi - lo); // more data, tighter interval
  });

  it('table is consistent and Elo is zero-sum', () => {
    const ids = ['sentinel', 'magnet', 'monkey'];
    const fixtures = schedule({ brainIds: ids, seeds: seedsFrom(1, 2), format: 'duel' });
    const table = new LeagueTable(ids, 'duel');
    for (const f of fixtures) table.add(f, playFixture(f, (id) => ({ factory: getBrain(id) })));
    const s = table.standings();
    expect(s.reduce((a, r) => a + r.played, 0)).toBe(fixtures.length * 2);
    expect(s.reduce((a, r) => a + r.elo, 0)).toBeCloseTo(3000, 6);
    expect(s.reduce((a, r) => a + r.wins, 0) + s.reduce((a, r) => a + r.draws, 0) / 2).toBeCloseTo(fixtures.length, 6);
    expect(table.h2h.sentinel.monkey.games).toBe(4);
    expect(s.at(-1)!.id).toBe('monkey');
  });
});
