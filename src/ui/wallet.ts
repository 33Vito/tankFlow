/** Play-money wallet for match predictions (render/UI only; never touches the simulation). */
const KEY = 'tankflow.coins';
let mem = 100;

export function getCoins(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    if (localStorage.getItem(KEY) !== null && Number.isFinite(v)) return Math.max(0, Math.floor(v));
  } catch {
    return mem;
  }
  return mem;
}

export function setCoins(n: number) {
  mem = Math.max(0, Math.floor(n));
  try {
    localStorage.setItem(KEY, String(mem));
  } catch {
    /* ignore */
  }
}
