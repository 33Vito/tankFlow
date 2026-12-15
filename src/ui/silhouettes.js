/**
 * Procedural SVG Archetype Hull Silhouettes for Scoreboard Cards & Brain Lab.
 * Mirrors the exact Canvas 2D geometry of every Overdrive chassis, scaled
 * proportionally to its hitbox radius so small darts vs. siege bastions vs.
 * colossal Boss Dreadnoughts read at a glance.
 */

/**
 * Render an inline SVG string for an Overdrive archetype silhouette.
 * @param {string} hullShape - 'diamond-wedge' | 'delta-dart' | 'hex-cruiser' | 'recon-strider' | 'brawler-tusks' | 'siege-octagon' | 'boss-dreadnought' | 'classic'
 * @param {{ primary?: string, core?: string, accent?: string, halo?: string } | string} paletteOrColor
 * @param {{ size?: number, radius?: number, isBoss?: boolean, className?: string }} [opts]
 * @returns {string}
 */
export function renderArchetypeSvg(hullShape, paletteOrColor, opts = {}) {
  const primary =
    typeof paletteOrColor === 'string'
      ? paletteOrColor
      : paletteOrColor?.primary || '#00F5FF';
  const core =
    typeof paletteOrColor === 'string'
      ? '#ffffff'
      : paletteOrColor?.core || '#ffffff';
  const accent =
    typeof paletteOrColor === 'string'
      ? primary
      : paletteOrColor?.accent || primary;

  const size = opts.size || 34;
  const cls = opts.className ? ` class="${opts.className}"` : '';

  // Proportional visual scale reflecting the real 1.8x–2.6x hitbox disparity!
  const radius = opts.radius || (hullShape === 'boss-dreadnought' ? 28 : 14);
  const scale = opts.isBoss || hullShape === 'boss-dreadnought'
    ? 1.0
    : Math.max(0.62, Math.min(0.98, 0.5 + (radius / 20) * 0.46));

  let body = '';

  if (hullShape === 'diamond-wedge') {
    // A-Star PATHBREAKER: angular diamond wedge + split front prongs + prism rail barrel
    body = `
      <polygon points="10,-12 20,-7 15,-4 15,4 20,7 10,12 -14,11 -18,0 -14,-11" fill="#091529" stroke="${primary}" stroke-width="2" stroke-linejoin="round"/>
      <polygon points="8,-7 14,0 8,7 -10,6 -12,0 -10,-6" fill="${primary}" fill-opacity="0.16" stroke="${accent}" stroke-width="1"/>
      <circle cx="-13" cy="-9" r="1.8" fill="${core}"/>
      <circle cx="-13" cy="9" r="1.8" fill="${core}"/>
      <circle cx="9" cy="-10" r="1.8" fill="${core}"/>
      <circle cx="9" cy="10" r="1.8" fill="${core}"/>
      <rect x="2" y="-3.2" width="19" height="6.4" rx="2" fill="#06101f" stroke="${primary}" stroke-width="1.6"/>
      <line x1="5" y1="0" x2="19" y2="0" stroke="${core}" stroke-width="1.6"/>
      <polygon points="6,0 0,6 -6,0 0,-6" fill="#071324" stroke="${primary}" stroke-width="1.8"/>
    `;
  } else if (hullShape === 'delta-dart') {
    // FlowField SLIPSTREAM: sleek tri-wing hover-dart + swept seeker pods + rear lime thrusters
    body = `
      <polygon points="-14,-6 -21,-9 -17,-3" fill="${accent}" fill-opacity="0.8"/>
      <polygon points="-14,6 -21,9 -17,3" fill="${accent}" fill-opacity="0.8"/>
      <polygon points="20,0 -8,-14 -14,-9 -10,0 -14,9 -8,14" fill="#081a12" stroke="${primary}" stroke-width="2" stroke-linejoin="round"/>
      <rect x="-4" y="-12.5" width="10" height="4" rx="1.5" fill="#0a2417" stroke="${accent}" stroke-width="1.3"/>
      <rect x="-4" y="8.5" width="10" height="4" rx="1.5" fill="#0a2417" stroke="${accent}" stroke-width="1.3"/>
      <polygon points="15,0 3,-4.5 1,0 3,4.5" fill="${core}" fill-opacity="0.85"/>
      <circle cx="0" cy="0" r="4.8" fill="#071a12" stroke="${primary}" stroke-width="1.8"/>
    `;
  } else if (hullShape === 'hex-cruiser') {
    // MonteCarlo GAMBIT: broad hexagonal casino-tech cruiser + twin scatter barrels + octahedron core
    body = `
      <polygon points="14,-11 19,0 14,11 -11,13 -18,5 -18,-5 -11,-13" fill="#170a2b" stroke="${primary}" stroke-width="2" stroke-linejoin="round"/>
      <rect x="3" y="-7" width="17" height="4.8" rx="1.5" fill="#110722" stroke="${primary}" stroke-width="1.5"/>
      <rect x="3" y="2.2" width="17" height="4.8" rx="1.5" fill="#110722" stroke="${primary}" stroke-width="1.5"/>
      <line x1="17" y1="-4.6" x2="20" y2="-4.6" stroke="${accent}" stroke-width="2"/>
      <line x1="17" y1="4.6" x2="20" y2="4.6" stroke="${accent}" stroke-width="2"/>
      <polygon points="8,0 0,8 -8,0 0,-8" fill="#1d0936" stroke="${accent}" stroke-width="1.8"/>
      <polygon points="4,0 0,4 -4,0 0,-4" fill="${core}" fill-opacity="0.9"/>
    `;
  } else if (hullShape === 'recon-strider') {
    // BayesHunter PHANTOM ORACLE: razor-slim strider + oversized split rail barrel + rear radar fins
    body = `
      <path d="M-13,-8 L-19,-13 L-11,-12 Z" fill="${primary}" fill-opacity="0.55" stroke="${primary}" stroke-width="1.2"/>
      <path d="M-13,8 L-19,13 L-11,12 Z" fill="${primary}" fill-opacity="0.55" stroke="${primary}" stroke-width="1.2"/>
      <polygon points="14,-5 17,0 14,5 -14,8 -17,0 -14,-8" fill="#210619" stroke="${primary}" stroke-width="1.9" stroke-linejoin="round"/>
      <rect x="2" y="-3.8" width="21" height="2.4" rx="1" fill="${primary}"/>
      <rect x="2" y="1.4" width="21" height="2.4" rx="1" fill="${primary}"/>
      <line x1="4" y1="0" x2="23" y2="0" stroke="${core}" stroke-width="1.3"/>
      <circle cx="-1" cy="0" r="5.5" fill="#1a0514" stroke="${accent}" stroke-width="1.8"/>
      <circle cx="-1" cy="0" r="2.2" fill="${core}"/>
    `;
  } else if (hullShape === 'brawler-tusks') {
    // GreedyBlitz OVERCLOCK: wide street-brawler + jagged front ramming tusks + dual Vulcan barrels
    body = `
      <rect x="-15" y="-14" width="28" height="5.5" rx="2" fill="#1c0d04" stroke="${primary}" stroke-width="1.4"/>
      <rect x="-15" y="8.5" width="28" height="5.5" rx="2" fill="#1c0d04" stroke="${primary}" stroke-width="1.4"/>
      <polygon points="12,-12 22,-8 14,-5" fill="${accent}" stroke="${core}" stroke-width="1"/>
      <polygon points="12,12 22,8 14,5" fill="${accent}" stroke="${core}" stroke-width="1"/>
      <polygon points="13,-10 15,0 13,10 -14,10 -16,0 -14,-10" fill="#230e04" stroke="${primary}" stroke-width="2"/>
      <rect x="3" y="-5.2" width="16" height="3.2" rx="1.2" fill="#180a02" stroke="${accent}" stroke-width="1.4"/>
      <rect x="3" y="2" width="16" height="3.2" rx="1.2" fill="#180a02" stroke="${accent}" stroke-width="1.4"/>
      <circle cx="-1" cy="0" r="6.8" fill="#1b0a03" stroke="${primary}" stroke-width="2"/>
      <circle cx="-1" cy="0" r="2.8" fill="${accent}"/>
    `;
  } else if (hullShape === 'siege-octagon') {
    // ThreatMinimax AEGIS BASTION: massive chamfered octagon + reactive armor skirts + heavy mortar drum
    body = `
      <polygon points="12,-17 19,-10 19,10 12,17 -12,17 -19,10 -19,-10 -12,-17" fill="#22050c" stroke="${primary}" stroke-width="2.2" stroke-linejoin="round"/>
      <polygon points="8,-12 13,-7 13,7 8,12 -8,12 -13,7 -13,-7 -8,-12" fill="${primary}" fill-opacity="0.16" stroke="${primary}" stroke-width="1.1"/>
      <rect x="-17" y="-5" width="4" height="10" rx="1.5" fill="${accent}" fill-opacity="0.8"/>
      <rect x="2" y="-5.5" width="16" height="11" rx="2.5" fill="#170408" stroke="${primary}" stroke-width="1.8"/>
      <circle cx="0" cy="0" r="8.5" fill="#160409" stroke="${primary}" stroke-width="2.1"/>
      <circle cx="0" cy="0" r="4" fill="${core}" fill-opacity="0.9"/>
    `;
  } else if (hullShape === 'boss-dreadnought') {
    // APEX BOSS DREADNOUGHT: colossal crown armored fortress + outer threat halo
    body = `
      <circle cx="0" cy="0" r="22" fill="none" stroke="${primary}" stroke-width="1.3" stroke-dasharray="5 3" opacity="0.8"/>
      <polygon points="14,-19 22,-9 22,9 14,19 -14,19 -22,9 -22,-9 -14,-19" fill="#240410" stroke="${primary}" stroke-width="2.4" stroke-linejoin="round"/>
      <polygon points="9,-13 15,-6 15,6 9,13 -9,13 -15,6 -15,-6 -9,-13" fill="${primary}" fill-opacity="0.24" stroke="#FFD700" stroke-width="1.3"/>
      <rect x="3" y="-6.5" width="20" height="5" rx="2" fill="#120408" stroke="${primary}" stroke-width="1.6"/>
      <rect x="3" y="1.5" width="20" height="5" rx="2" fill="#120408" stroke="${primary}" stroke-width="1.6"/>
      <circle cx="0" cy="0" r="9.5" fill="#18040a" stroke="#FFD700" stroke-width="2"/>
      <polygon points="-5,3 -5,-4 -1.5,0 0,-5 1.5,0 5,-4 5,3" fill="#FFD700"/>
    `;
  } else {
    // Classic Parity / Standard tank
    body = `
      <rect x="-14" y="-12" width="28" height="5" rx="2" fill="#0a1324" stroke="${primary}" stroke-width="1.3"/>
      <rect x="-14" y="7" width="28" height="5" rx="2" fill="#0a1324" stroke="${primary}" stroke-width="1.3"/>
      <polygon points="13,-8 15,0 13,8 -13,8 -15,0 -13,-8" fill="#121f38" stroke="${primary}" stroke-width="1.9"/>
      <rect x="3" y="-2.8" width="16" height="5.6" rx="1.8" fill="#0a1324" stroke="${primary}" stroke-width="1.5"/>
      <circle cx="0" cy="0" r="7" fill="#0b1426" stroke="${primary}" stroke-width="1.9"/>
      <circle cx="0" cy="0" r="3" fill="${core}" fill-opacity="0.8"/>
    `;
  }

  return `<svg${cls} viewBox="-26 -26 52 52" width="${size}" height="${size}" aria-hidden="true"><g transform="scale(${scale.toFixed(3)})">${body}</g></svg>`;
}
