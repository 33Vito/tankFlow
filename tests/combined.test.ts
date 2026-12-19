import { describe, expect, it } from 'vitest';
import { getBrain } from '../src/brains';
import { makeConfig } from '../src/engine/config';
import { Match } from '../src/engine/match';
import { ecologyFixtures, ecologyScore, equalShares, payoffMatrix, replicate } from '../src/modes/ecology';

describe('combined prototype', () => {
  it('samples all pairs on both sides, with reproducible maps', () => {
    const fs = ecologyFixtures(1042, 1);
    expect(fs).toHaveLength(30);
    expect(fs).toEqual(ecologyFixtures(1042, 1));
    expect(fs[0].seed).toBe(fs[1].seed);
    expect(fs[0].lineup).toEqual([...fs[1].lineup].reverse());
    expect(ecologyFixtures(1042, 2)).not.toEqual(fs);
    const score = ecologyScore(fs[0], 'blitz');
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(1);
    expect(ecologyScore(fs[0], 'blitz')).toBe(score);
  });
  it('produces complementary payoffs and conserves population mass', () => {
    const fs = ecologyFixtures(1, 1, ['ariadne','magnet']);
    const matrix = payoffMatrix(2, fs.map((fixture,i) => ({fixture, score:i===0?0.9:0.3})));
    expect(matrix[0][1]).toBeCloseTo(0.8);
    expect(matrix[1][0]).toBeCloseTo(0.2);
    const round = replicate(equalShares(2),matrix);
    expect(round.shares[0]).toBeGreaterThan(0.5);
    expect(round.shares.reduce((a,b)=>a+b,0)).toBeCloseTo(1);
    expect(round.shares.every(x=>x>0)).toBe(true);
  });
  it('rolls exactly two distinct chaos rules from the seed', () => {
    const results = Array.from({length:12},(_,seed)=>makeConfig({chaos:true},seed));
    for (const c of results) {
      expect([c.damageScale>1,c.pickup.interval===90,c.zone.startTick===300,c.crateDensity===7].filter(Boolean)).toHaveLength(2);
      expect(c.crowdJamTick).toBe(600);
    }
    expect(new Set(results.map(c=>JSON.stringify(c))).size).toBeGreaterThan(1);
    expect(makeConfig({chaos:true},8)).toEqual(makeConfig({chaos:true},8));
  });
  it('applies spectator jam to surviving tanks and replays identically', () => {
    const setup = { seed:13, entrants:['ariadne','magnet'].map(id=>({factory:getBrain(id)})), config:{crowdJamTick:12,maxTicks:120}, record:true };
    const a = new Match(setup), b = new Match(setup);
    a.run(); b.run();
    expect(a.result?.hash).toBe(b.result?.hash);
    expect(a.events).toEqual(b.events);
    expect(a.events.find(e=>e.type==='crowdJam')).toMatchObject({tick:12,jammed:[0,1]});
    expect(a.frames[13].tanks.every(t=>t.jammed>0)).toBe(true);
  });
});
