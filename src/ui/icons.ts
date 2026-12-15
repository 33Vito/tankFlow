import { bodyFor, type Body } from '../engine/traits.ts'
const paths: Record<string, string> = {
  teams: 'M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M1 21v-2a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v2M16 3a4 4 0 0 1 0 8m2 3a6 6 0 0 1 5 6v1',
  ecology: 'M3 19V5m0 14h18M6 14l5-6 4 4 6-8M6 18l5-5 4 3 6-6',
  chart: 'M3 4v16h18M4 15l5-6 5 3 6-8M4 19l5-5 5 3 6-6',
  matrix: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  fitness: 'M3 4v16M7 6h14M7 12h10M7 18h6',
  simplex: 'M12 3 2 20h20zM7 12h10M7 12l5 8 5-8',
  predict: 'M3 12a9 9 0 1 1 18 0 9 9 0 1 1-18 0M8 12a4 4 0 1 1 8 0 4 4 0 1 1-8 0M12 12l9-9',
  reel: 'M3 5h18v14H3zM10 9l5 3-5 3z',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  arena: 'M3 12h5m8 0h5M12 3v5m0 8v5M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M11 12h2',
  tournament: 'M7 3h10v6a5 5 0 0 1-10 0zM7 5H3v2q0 5 5 5m9-7h4v2q0 5-5 5m-4 2v5m-4 2h8',
  replay: 'M3 4v6h6M4 9a9 9 0 1 1 0 7m7-8 5 4-5 4z',
  lab: 'M9 3h6m-5 0v7l-6 9q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8',
  learn: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  share:
    'M8 10l8-5M8 14l8 5M2 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0M16 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M16 19a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  sound: 'M3 9v6h4l5 4V5L7 9zM16 8q4 4 0 8m3-11q7 7 0 14',
  muted: 'M3 9v6h4l5 4V5L7 9zM16 10l5 5m0-5-5 5',
  clock: 'M4 13a8 8 0 1 0 16 0 8 8 0 1 0-16 0M10 2h4m-2 7v5l3 1m3-8 2-2',
  setup:
    'M4 7h6m5 0h5M4 17h3m5 0h8M10 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M7 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  shuffle: 'M4 6h2q3 0 6 6t6 6h3m-3-3 3 3-3 3M4 18h2q2 0 4-3m4-6q2-3 4-3h3m-3-3 3 3-3 3',
  mind: 'M12 6a3 3 0 0 0-6 0q-4 1-2 6-3 4 1 6 1 5 7 2 6 3 7-2 4-2 1-6 2-5-2-6a3 3 0 0 0-6 0v14M6 6l1 2m11-2-1 2M4 12h3m13 0h-3M9 16l3-3 3 3',
  feed: 'M2 12h5l3-9 4 18 3-9h5',
  play: 'M6 4v16l13-8z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  restart: 'M3 4v6h6M4 9a9 9 0 1 1 0 7',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  follow: 'M3 9V5h4m10 0h4v4m0 6v4h-4M7 19H3v-4m5-3a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  cartographer: 'M2 6l6-3 8 3 6-3v15l-6 3-8-3-6 3zM8 3v15m8-12v15',
  banker: 'M3 18 11 4l9 14m-6-1 6 1 1-6M8 4h6',
  coward: 'M12 2 4 5v6q0 6 8 11 8-5 8-11V5zM8 12l3 3 5-6',
  flocker: 'M12 2l4 8-4-2-4 2zM6 12l4 8-4-2-4 2zm12 0 4 8-4-2-4 2z',
  gambler: 'M9 4h6q5 0 5 5v6q0 5-5 5H9q-5 0-5-5V9q0-5 5-5zM8 8h.5m7.5 0h.5M12 12h.5M8 16h.5m7.5 0h.5',
  prism: 'M12 2 2 12l10 10 10-10zM12 7l5 5-5 5-5-5z',
  custom: 'M7 7l-5 5 5 5m10 0 5-5-5-5M14 4l-4 16',
  prev: 'M5 5v14m13-14L8 12l10 7z',
  next: 'M19 5v14M6 5l10 7-10 7z',
  close: 'M5 5l14 14M5 19 19 5',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  arrow: 'M3 12h18m-6-6 6 6-6 6',
  hash: 'M10 3 6 21m12-18-4 18M4 9h17M3 15h17',
}
export function icon(name: string) {
  const fill = ['play', 'pause'].includes(name) ? 'currentColor' : 'none'
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
}

// Side profiles for the broadcast scorecards. Hulls and turrets are independent.
const silhouettes: Record<string, string> = {
  Dart: 'M4 17l6-7h13l10 7zM7 10V5l7 6z',
  Fortress: 'M3 18V9h5V5h16v5h4v8z',
  Skimmer: 'M3 16l3-3 4-8 5 7h10l6 4z',
  'Twin fin': 'M4 16V5l9 6h12l6 6zM14 13V4l6 9z',
  Bruiser: 'M4 18V8h15l4 3h5l5 7z',
  Diamond: 'M2 17 14 3h5l10 14z',
}
const turrets = {
  rail: 'M16 10h24v2H16zM32 9h5v5h-5z',
  bank: 'M18 8h17v5H18zM32 6h6v9h-6z',
  mine: 'M14 14l5-9h7l-3 9z',
  seeker: 'M18 7h12l4 2-4 2H18zM18 12h14l4 2-4 2H18z',
  scatter: 'M17 6h17v3H17zM21 11h14v3H21z',
  laser: 'M17 8h19l-4 3H17zM17 15h19l-4-3H17z',
}
export function badge(id: string, body: Body = bodyFor(id)) {
  return `<svg class="badge" aria-hidden="true" viewBox="0 0 40 28" fill="currentColor">
    <path d="${silhouettes[body.hull]}"/><path d="${turrets[body.weapon]}"/>
    <path d="M2 18h31l-5 8H6z" fill="#100c25" stroke="currentColor" stroke-width="2"/>
    <path d="M8 20h4v4H8zm7 0h4v4h-4zm7 0h4v4h-4z"/>
    <path d="M8 13h9l-2 3H6z" fill="#2f185e"/><path d="M11 10h5v2h-5z" fill="#fff"/>
  </svg>`
}
