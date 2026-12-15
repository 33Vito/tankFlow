/**
 * Crisp Inline SVG & Canvas 2D Vector Icon Helpers for tankFlow: OVERDRIVE.
 * Eliminates all OS-dependent emoji/pictograph glyph fallbacks across DOM & Canvas.
 * Pure presentation layer — zero external assets, zero dependencies.
 */

const SVG_PATHS = Object.freeze({
  settings:
    '<line x1="2" y1="4" x2="14" y2="4"/><circle cx="5.5" cy="4" r="1.6" fill="currentColor" stroke="none"/><line x1="2" y1="8" x2="14" y2="8"/><circle cx="10.5" cy="8" r="1.6" fill="currentColor" stroke="none"/><line x1="2" y1="12" x2="14" y2="12"/><circle cx="6.5" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  sliders:
    '<line x1="2" y1="4" x2="14" y2="4"/><circle cx="5.5" cy="4" r="1.6" fill="currentColor" stroke="none"/><line x1="2" y1="8" x2="14" y2="8"/><circle cx="10.5" cy="8" r="1.6" fill="currentColor" stroke="none"/><line x1="2" y1="12" x2="14" y2="12"/><circle cx="6.5" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  dice:
    '<rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.4"/><circle cx="5.5" cy="5.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="10.5" cy="5.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="5.5" cy="10.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="10.5" cy="10.5" r="1.1" fill="currentColor" stroke="none"/>',
  clapper:
    '<rect x="2" y="6.2" width="12" height="7.6" rx="1.4"/><path d="M2.2 6.2L13.5 3.2L14.2 5.6L2.8 8.4"/><line x1="5.6" y1="5.3" x2="7.2" y2="7.3"/><line x1="9.6" y1="4.3" x2="11.2" y2="6.3"/>',
  play:
    '<polygon points="4,2.8 13.4,8 4,13.2" fill="currentColor" stroke="none"/>',
  pause:
    '<rect x="3.5" y="2.8" width="3.2" height="10.4" rx="0.8" fill="currentColor" stroke="none"/><rect x="9.3" y="2.8" width="3.2" height="10.4" rx="0.8" fill="currentColor" stroke="none"/>',
  stop:
    '<rect x="3.5" y="3.5" width="9" height="9" rx="1.2" fill="currentColor" stroke="none"/>',
  restart:
    '<path d="M13 8a5 5 0 1 1-1.4-3.5"/><polyline points="13.2,2.4 13.2,5.6 10,5.6"/>',
  bolt:
    '<polygon points="9.2,1.6 3.5,8.6 7.8,8.6 6.8,14.4 12.5,7.4 8.2,7.4" fill="currentColor" stroke="none"/>',
  expand:
    '<polyline points="2.5,6 2.5,2.5 6,2.5"/><polyline points="10,2.5 13.5,2.5 13.5,6"/><polyline points="13.5,10 13.5,13.5 10,13.5"/><polyline points="6,13.5 2.5,13.5 2.5,10"/>',
  compress:
    '<polyline points="6,2.5 6,6 2.5,6"/><polyline points="13.5,6 10,6 10,2.5"/><polyline points="10,13.5 10,10 13.5,10"/><polyline points="2.5,10 6,10 6,13.5"/>',
  share:
    '<circle cx="11.8" cy="3.6" r="1.9"/><circle cx="4.2" cy="8" r="1.9"/><circle cx="11.8" cy="12.4" r="1.9"/><line x1="5.9" y1="7" x2="10.1" y2="4.6"/><line x1="5.9" y1="9" x2="10.1" y2="11.4"/>',
  crown:
    '<path d="M2.2 12.4L3.2 5.2L6.2 8.2L8 3.6L9.8 8.2L12.8 5.2L13.8 12.4Z" fill="currentColor" stroke="none"/>',
  crossed:
    '<line x1="3" y1="3" x2="13" y2="13"/><line x1="13" y1="3" x2="3" y2="13"/><line x1="2.4" y1="10.6" x2="5.4" y2="13.6"/><line x1="13.6" y1="10.6" x2="10.6" y2="13.6"/>',
  star:
    '<polygon points="8,1.8 9.8,5.8 14.2,6.2 10.9,9.1 11.9,13.4 8,11.1 4.1,13.4 5.1,9.1 1.8,6.2 6.2,5.8" fill="currentColor" stroke="none"/>',
  hazard:
    '<polygon points="8,2.2 14.2,13.2 1.8,13.2"/><line x1="8" y1="6.4" x2="8" y2="9.6"/><circle cx="8" cy="11.4" r="0.85" fill="currentColor" stroke="none"/>',
  shield:
    '<path d="M8 2L13 4.2V8.2C13 11.2 10.8 13.2 8 14.2C5.2 13.2 3 11.2 3 8.2V4.2L8 2Z"/>',
  diamond:
    '<polygon points="8,2 13.5,8 8,14 2.5,8" fill="currentColor" stroke="none"/>',
  check:
    '<polyline points="2.8,8.4 6.4,12 13.2,4.4"/>',
  close:
    '<line x1="3.5" y1="3.5" x2="12.5" y2="12.5"/><line x1="12.5" y1="3.5" x2="3.5" y2="12.5"/>',
  ray:
    '<circle cx="8" cy="8" r="2.2" fill="currentColor" stroke="none"/><path d="M1.8 8C3.5 4.8 5.6 3.5 8 3.5C10.4 3.5 12.5 4.8 14.2 8C12.5 11.2 10.4 12.5 8 12.5C5.6 12.5 3.5 11.2 1.8 8Z"/>',
  arena:
    '<rect x="2.2" y="3.2" width="11.6" height="9.6" rx="1.6"/><circle cx="8" cy="8" r="2.1"/><line x1="8" y1="3.2" x2="8" y2="5.9"/><line x1="8" y1="10.1" x2="8" y2="12.8"/>',
  trophy:
    '<path d="M4.5 2.6H11.5V6.6C11.5 8.8 10 10.2 8 10.2C6 10.2 4.5 8.8 4.5 6.6V2.6Z"/><path d="M4.5 4.2H2.4V5.8C2.4 7.1 3.3 8 4.5 8"/><path d="M11.5 4.2H13.6V5.8C13.6 7.1 12.7 8 11.5 8"/><line x1="8" y1="10.2" x2="8" y2="13.2"/><line x1="5.2" y1="13.2" x2="10.8" y2="13.2"/>',
  brain:
    '<circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="1.8" fill="currentColor" stroke="none"/><line x1="8" y1="2.5" x2="8" y2="5.2"/><line x1="8" y1="10.8" x2="8" y2="13.5"/><line x1="2.5" y1="8" x2="5.2" y2="8"/><line x1="10.8" y1="8" x2="13.5" y2="8"/>',
  info:
    '<circle cx="8" cy="8" r="5.8"/><line x1="8" y1="7.2" x2="8" y2="11.2"/><circle cx="8" cy="4.9" r="0.9" fill="currentColor" stroke="none"/>',
});

/**
 * Render an inline SVG icon string for HTML/DOM buttons, badges, and HUD strips.
 * @param {keyof typeof SVG_PATHS | string} name
 * @param {{ size?: number, className?: string }} [opts]
 * @returns {string}
 */
export function renderIcon(name, opts = {}) {
  const size = opts.size || 14;
  const cls = opts.className ? `ui-icon ${opts.className}` : 'ui-icon';
  const body = SVG_PATHS[name] || SVG_PATHS.diamond;
  return `<svg class="${cls}" viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/**
 * Draw a crisp vector icon on Canvas 2D centered at (cx, cy).
 * Used for broadcast announcer banners, KOTH badges, storm alerts, and Boss tags.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} iconId
 * @param {number} cx
 * @param {number} cy
 * @param {number} size
 * @param {string} color
 */
export function drawCanvasIcon(ctx, iconId, cx, cy, size, color) {
  if (!iconId) return;
  const r = size * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.3, size * 0.13);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (iconId === 'bolt') {
    ctx.beginPath();
    ctx.moveTo(r * 0.18, -r * 0.95);
    ctx.lineTo(-r * 0.62, r * 0.08);
    ctx.lineTo(-r * 0.04, r * 0.08);
    ctx.lineTo(-r * 0.18, r * 0.95);
    ctx.lineTo(r * 0.62, -r * 0.08);
    ctx.lineTo(r * 0.04, -r * 0.08);
    ctx.closePath();
    ctx.fill();
  } else if (iconId === 'trophy') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, -r * 0.78);
    ctx.lineTo(r * 0.55, -r * 0.78);
    ctx.lineTo(r * 0.42, r * 0.08);
    ctx.quadraticCurveTo(0, r * 0.45, -r * 0.42, r * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, r * 0.25);
    ctx.lineTo(0, r * 0.78);
    ctx.moveTo(-r * 0.45, r * 0.78);
    ctx.lineTo(r * 0.45, r * 0.78);
    ctx.stroke();
  } else if (iconId === 'flame') {
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.95);
    ctx.quadraticCurveTo(r * 0.75, -r * 0.2, r * 0.55, r * 0.45);
    ctx.quadraticCurveTo(r * 0.35, r * 0.92, 0, r * 0.92);
    ctx.quadraticCurveTo(-r * 0.55, r * 0.9, -r * 0.6, r * 0.35);
    ctx.quadraticCurveTo(-r * 0.65, -r * 0.2, 0, -r * 0.95);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFF5CC';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.15);
    ctx.quadraticCurveTo(r * 0.28, r * 0.28, 0, r * 0.62);
    ctx.quadraticCurveTo(-r * 0.28, r * 0.28, 0, -r * 0.15);
    ctx.closePath();
    ctx.fill();
  } else if (iconId === 'crown') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.85, r * 0.62);
    ctx.lineTo(-r * 0.72, -r * 0.42);
    ctx.lineTo(-r * 0.28, r * 0.08);
    ctx.lineTo(0, -r * 0.68);
    ctx.lineTo(r * 0.28, r * 0.08);
    ctx.lineTo(r * 0.72, -r * 0.42);
    ctx.lineTo(r * 0.85, r * 0.62);
    ctx.closePath();
    ctx.fill();
  } else if (iconId === 'hazard') {
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.85);
    ctx.lineTo(r * 0.88, r * 0.75);
    ctx.lineTo(-r * 0.88, r * 0.75);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.25);
    ctx.lineTo(0, r * 0.22);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, r * 0.48, Math.max(1.1, r * 0.14), 0, Math.PI * 2);
    ctx.fill();
  } else if (iconId === 'flag') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, r * 0.82);
    ctx.lineTo(-r * 0.55, -r * 0.82);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.48, -r * 0.78);
    ctx.lineTo(r * 0.75, -r * 0.34);
    ctx.lineTo(-r * 0.48, r * 0.12);
    ctx.closePath();
    ctx.fill();
  } else if (iconId === 'eye') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.9, 0);
    ctx.quadraticCurveTo(0, -r * 0.75, r * 0.9, 0);
    ctx.quadraticCurveTo(0, r * 0.75, -r * 0.9, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  } else if (iconId === 'prism') {
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.88);
    ctx.lineTo(r * 0.78, 0);
    ctx.lineTo(0, r * 0.88);
    ctx.lineTo(-r * 0.78, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.42);
    ctx.lineTo(r * 0.38, 0);
    ctx.lineTo(0, r * 0.42);
    ctx.lineTo(-r * 0.38, 0);
    ctx.closePath();
    ctx.fill();
  } else if (iconId === 'shield-reflect') {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, -Math.PI * 0.7, Math.PI * 0.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.3, 0);
    ctx.lineTo(r * 0.75, 0);
    ctx.lineTo(r * 0.35, -r * 0.38);
    ctx.moveTo(r * 0.75, 0);
    ctx.lineTo(r * 0.35, r * 0.38);
    ctx.stroke();
  } else if (iconId === 'crossed') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.7, -r * 0.7);
    ctx.lineTo(r * 0.7, r * 0.7);
    ctx.moveTo(r * 0.7, -r * 0.7);
    ctx.lineTo(-r * 0.7, r * 0.7);
    ctx.stroke();
  } else if (iconId === 'star') {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const rr = i % 2 === 0 ? r * 0.88 : r * 0.38;
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    // 'rec' or fallback solid glowing dot
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
