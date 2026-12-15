/** Motion-effects preference (shake, hit-stop, flashes, kill-cam). Defaults to the OS reduced-motion setting. */
const KEY = 'tankflow.motion';

export function getMotion(): boolean {
  try {
    const v = localStorage.getItem(KEY);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {
    /* storage blocked (file://, private mode) */
  }
  return !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
}

export function setMotion(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* ignore */
  }
}
