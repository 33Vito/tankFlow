# Founder balance · run 5

The target was a 45–55% mean payoff for each founder against the other five. All six reached it in each seed block and in the combined league.

## Reproduce the league

```sh
npm run tournament -- --balance 201 1042 7001
```

The command runs the same round robin as the Tournament tab. Each seed covers all 15 unordered pairs once, in registry order. The seed determines the maze, starting positions, drops and stochastic decisions. Neon Circuit, Solar Forge and Warp District rotate once per seed, starting with Neon Circuit in each block. That gives 67 seeds per map per block. Matches use Arena Brawl rules, automatic drops and the 90-second limit. No manual interventions, Lab entries or mutants participate.

The first block covers 1042–1242 and overlaps the tuning runs. The second uses separate seeds 7001–7201. Together they give **402 matches per pairing**, 2,010 appearances per founder and 6,030 matches. The script pools counts before rounding. To reproduce just one column, supply only its starting seed after the count.

Tournament payoff is `(wins + 0.5 × draws) / played`. Each opponent has equal weight. Elo depends on match order and is reported separately in the ordinary CLI. The ecology matrix uses fractional armour remaining for a different question, including at timeout.

| Founder | Wins | Draws | Losses | 1042–1242 | 7001–7201 | Combined payoff |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Helix | 1,068 | 6 | 936 | 51.99% | 54.58% | 53.28% |
| Orbit | 1,010 | 25 | 975 | 51.00% | 50.75% | 50.87% |
| Riot | 988 | 49 | 973 | 50.55% | 50.20% | 50.37% |
| Vector | 979 | 19 | 1,012 | 49.85% | 48.51% | 49.18% |
| Viper | 967 | 11 | 1,032 | 47.06% | 49.70% | 48.38% |
| Rebound | 953 | 20 | 1,037 | 49.55% | 46.27% | 47.91% |

## Tuning

On the original 200 seeds starting at 1042, Viper scored 31.10% and Vector 60.90%. Trials with different armour allocations traded one large disadvantage for another. Shortening Viper’s reload helped in Arena, but applying the same change to ten-second ecology encounters made Viper too strong there. The final tuning keeps the founder bodies, policies and short-match timings. It adjusts [Arena reloads](../src/engine/traits.ts) across all maps and Arena formats.

| Founder | Original and ecology ticks | Run 5 Arena ticks |
| --- | ---: | ---: |
| Vector | 53 | 63 |
| Rebound | 73 | 83 |
| Viper | 82 | 35 |
| Orbit | 92 | 96 |
| Riot | 139 | 150 |
| Helix | 150 | 138 |

The [regression test](../tests/tournament.test.ts) plays 12 fixed seeds, 1042–1053, and checks 35–65% over 60 appearances per founder. This small sample catches large shifts. Use the full command for tuning. Individual counters, team compositions, other Arena objectives and policy shocks can produce very different outcomes.
