import { random } from '../engine/rng.ts'

// A wide, hand-drawn title card. This private stream only paints the scenery.
export function skyline() {
  const rand = random(842)
  const repeat = (n: number, paint: (i: number) => string) =>
    Array.from({ length: n }, (_, i) => paint(i)).join('')
  const buildings = repeat(68, (i) => {
    const x = i * 12,
      h = (10 + rand() * 60) * Math.min(1, 0.28 + Math.abs(x - 365) / 180)
    return `<g transform="translate(${x} ${136 - h})">
      <path fill="#230c51" d="M0 0h16v${h}H0zM5 0v-7h4v7zM7 -6v-12h1v12z"/>
      <path stroke="#bc328b" d="M0 ${h}V0h16M7 -18v-2"/>
      ${repeat(Math.floor(h / 5), (j) => `<path stroke="${rand() > 0.6 ? '#ff7281' : '#6135ae'}" stroke-width="2" d="M${rand() * 7} ${4 + 5 * j}h${2 + rand() * 4}"/>`)}
    </g>`
  })
  return `<svg class="sky" viewBox="0 0 800 190" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="#280961"/><stop offset=".32" stop-color="#7622c6"/><stop offset=".60" stop-color="#ff367f"/><stop offset=".75" stop-color="#ff8939"/>
    </linearGradient>
    <linearGradient id="sun" x2="0" y2="1"><stop stop-color="#fff77b"/><stop offset=".4" stop-color="#ffbc35"/><stop offset="1" stop-color="#ff2081"/></linearGradient>
    <radialGradient id="blaze"><stop stop-color="#ffdb52"/><stop offset=".5" stop-color="#ff3655" stop-opacity=".85"/><stop offset="1" stop-color="#ee0f98" stop-opacity="0"/></radialGradient>
    <linearGradient id="steel" x2=".3" y2="1"><stop stop-color="#afffff"/><stop offset=".36" stop-color="#00c9fa"/><stop offset="1" stop-color="#1749c4"/></linearGradient>
    <clipPath id="bands"><path d="M270 0h190v57H270z${repeat(8, (i) => `M270 ${59 + i * 10}h190v${9 - i}H270z`)}"/></clipPath>
  </defs>
  <path fill="url(#sky)" d="M0 0h800v190H0z"/>
  <ellipse fill="url(#blaze)" cx="365" cy="95" rx="220" ry="170"/>
  ${repeat(100, () => `<circle cx="${rand() * 800}" cy="${rand() * 97}" r="${rand() * 0.98}" fill="#fec6ff"/>`)}
  ${repeat(26, () => `<path fill="#ff64d5" opacity=".56" d="M${rand() * 800} ${rand() * 125}l${rand() * 115} -4 -75 6z"/>`)}
  <circle cx="365" cy="86" r="74" fill="url(#sun)" clip-path="url(#bands)"/>
  <path fill="#79248c" stroke="#ff74a7" d="M0 88L200 48l51 50 42-21 50 35 46-14 20 8 88-58 29 27 77 22 125-55 80 13v110H0z"/>
  ${buildings}
  <path fill="#160a39" stroke="#ff40bd" stroke-width="2" d="M0 133H800v66H0z"/>
  <g stroke="#b421ad" opacity=".85">${repeat(28, (i) => `<path d="M365 125L${i * 45 - 200} 191"/>`)}
  ${repeat(7, (i) => `<path d="M0 ${134 + i * i * 1.5}h800"/>`)}</g>
  <g fill="#140934" stroke="#500f87" stroke-width="2">
  ${[210, 728, 775]
    .map(
      (x, i) => `<g transform="translate(${x} 135) scale(${i === 0 ? -0.8 : i === 1 ? 0.83 : 1.18} 1)">
    <path d="M0 0q11-37-6-84Q17-55 9 0z"/>
    ${repeat(7, (j) => `<path transform="translate(-5 -80) rotate(${-225 + j * 43})" d="M0 0Q30-34 61-1L45-7l3 6-15-7 2 5-14-4 1 3z"/>`)}
  </g>`,
    )
    .join('')}</g>
  <path fill="#ff2fa1" d="M470 106l330-36-130 29 130-7-145 28 145-5-157 21 153 2-227 20-103 26-126-3z"/>
  <path fill="#ffb629" d="M590 119l188-25-139 29 83 2-143 22 184 2-251 16z"/>
  <path fill="#080724" d="M351 177l120-28 290 3-195 25z"/>
  <g transform="translate(413 8)" stroke="#11082b" stroke-width="4" stroke-linejoin="round">
    <path fill="#201046" stroke="#ff439f" d="M45 97l184-14 11 39-33 29-91 13-88-11-17-35z"/>
    <path fill="#44278c" d="M93 110l132-16 9 24-28 28-92 14-19-14z"/>
    <path fill="#120c3a" stroke="#9958fb" stroke-width="2" d="M113 119l110-14 2 14-23 20-80 12z"/>
    ${repeat(5, (i) => `<g transform="translate(${123 + i * 20} ${136 - i * 3 - (i === 4 ? 6 : 0)})"><circle r="12" fill="#513594"/><circle r="7" fill="#201248" stroke="#ff35b1" stroke-width="2"/><circle r="3" fill="#12daff" stroke="none"/></g>`)}
    <path fill="url(#steel)" d="M23 94l69-23 116 5 35 20-16 14-112 19-108-13z"/>
    <path fill="#1964cc" d="M6 115l109 11-13 21-84-8z"/>
    <path fill="#241647" d="M7 111l40 5 9 32-30 1-15-13zM83 120l33 4 8 34-29-2-13-18z"/>
    <path stroke="#926ae7" d="M13 120l34 4m-30 4 33 4m-27 4 27 4m36-10 30 3m-28 5 30 3m-25 6 26 3"/>
    <path fill="#203999" d="M116 103l113-16 13 9-16 14-111 17z"/>
    <path fill="none" stroke="#00eaff" d="M116 104l112-16M118 124l109-17"/>
    <path stroke="#080a29" d="M139 100l-7 22m35-26-7 21m35-25-7 21m35-25-7 21"/>
    <path fill="#0e1f74" d="M66 82l16-32 48-11 55 5 32 31-7 13-94 13z"/>
    <path fill="url(#steel)" d="M62 82l21-33 51 5-18 46z"/>
    <path fill="#1573c7" d="M131 54l55-9 17 27-83 15z"/>
    <path fill="#00e5ff" d="M81 49l38-13 64 6-52 13z"/>
    <path fill="#473695" d="M118 34l7-8 34 2 6 11zM173 46l14-19 19 5-7 23z"/>
    <path stroke="#4afaff" stroke-width="2" d="M194 29l7-34m-4 39 21-31M87 48l34-11 36 2"/>
    <path stroke="#ff4da5" d="M212 73l-12-19 6-22M244 95l-16-12"/>
    <path fill="#ffff3b" stroke="none" d="M149 55l-12 20 12-3-8 16 29-26-14 3 12-14z"/>
    <path fill="#17103d" d="M73 56l41 4-11 18-40-5z"/>
    <path stroke="#ffff83" stroke-width="6" d="M81 64l22 2M26 105l19 2m45 5 17 2"/>
    <path stroke="#fff" stroke-width="2" d="M81 63l22 2M26 104l19 2m45 5 17 2"/>
    <g transform="rotate(14 74 72)">
      <path fill="#145bc0" d="M-68 65H66v15H-68z"/>
      <path fill="url(#steel)" d="M33 58h39l13 9v15l-49 2-9-10zM-67 60h28l9 8v13h-39z"/>
      <path stroke="#57ffff" d="M-34 67h59M39 61h31"/>
      <path stroke="#090825" d="M-59 65v11m9-11v11M43 60v22m9-22v22"/>
      <path stroke="#fff865" d="M-69 62v15"/>
    </g>
  </g>
  <path fill="#ffec43" d="M358 43l-38-25 22 20-63-2 52 10-50 15 57-8-13 15z"/>
  <path fill="white" d="M358 45l-40-4 19 5-13 6z"/>
  ${repeat(50, () => `<path fill="#ffdf52" d="M${360 + rand() * 420} ${100 + rand() * 90}l${rand() * 32} -6 -8 5z"/>`)}
  </svg>`
}
