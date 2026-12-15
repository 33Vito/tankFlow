export const ammoNames = {
  rail: 'Piercing rail',
  bank: 'Ricochet',
  mine: 'Proximity mine',
  seeker: 'Homing missile',
  scatter: 'Scattershot',
  laser: 'Charge beam',
}
export type Ammo = keyof typeof ammoNames
export interface Body {
  hull: string
  radius: number
  speed: number
  turn: number
  maxHp: number
  weapon: Ammo
}
function body(hull: string, radius: number, speed: number, turn: number, maxHp: number, weapon: Ammo): Body {
  return { hull, radius, speed, turn, maxHp, weapon }
}

export const bodies: Record<string, Body> = {
  cartographer: body('Dart', 15, 1.52, 0.079, 5, 'rail'),
  banker: body('Fortress', 24, 0.94, 0.052, 9, 'bank'),
  coward: body('Skimmer', 13, 1.85, 0.093, 4, 'mine'),
  flocker: body('Twin fin', 17, 1.65, 0.071, 6, 'seeker'),
  gambler: body('Bruiser', 22, 1.32, 0.06, 8, 'scatter'),
  prism: body('Diamond', 19, 1.13, 0.065, 7, 'laser'),
  custom: body('Dart', 16, 1.5, 0.075, 6, 'rail'),
}
export const bodyFor = (id: string) => bodies[id] ?? body('Fortress', 16, 1.08, 0.063, 5, 'bank')
export const reload = { rail: 53, bank: 73, mine: 82, seeker: 92, scatter: 139, laser: 150 }

// Long Arena matches have more open approaches, three slots and timed drops.
// Keep the short ecology timings (also used by mutant discipline) independent.
export const arenaReload = { rail: 63, bank: 83, mine: 35, seeker: 96, scatter: 150, laser: 138 }
