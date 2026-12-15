import type { Generation, Shock } from '../ecology/index.ts'
import { teamShare } from '../ecology/alliances.ts'
import type { Side } from '../ecology/payoff.ts'
import type { Species } from '../ecology/population.ts'
import type { Moment } from '../ecology/events.ts'
import { ammoNames } from '../engine/traits.ts'
import { icon, badge } from './icons.ts'
import { $ } from './layout.ts'

const pct = (x: number) => (x * 100).toFixed(1) + '%'
const short = (s: Side) => ('born' in s && s.born ? s.id.toUpperCase() : s.name)
const share = (pop: Species[], id: string) => pop.find((s) => s.id === id)?.share ?? 0

const legend = (pop: Species[]) =>
  pop
    .map(
      (s) =>
        `<span style="--team:${s.color}" title="${s.name} · ${s.body.hull} · ${ammoNames[s.body.weapon]}">${badge(s.base, s.body)}${short(s)} <b>${pct(s.share)}</b></span>`,
    )
    .join('')

export function ticks(end: number) {
  const axis = $('#axis')
  const count = Math.max(1, Math.min(8, Math.floor(axis.clientWidth / 42), end))
  axis.innerHTML = Array.from({ length: end ? count + 1 : 1 }, (_, k) => {
    const i = Math.round((k * end) / count)
    return `<span class="xlabel" style="left:${end ? (100 * i) / end : 0}%">${i}</span>`
  }).join('')
}

export function area(history: Species[][], shocks: Shock[], fast: boolean) {
  const end = history.length - 1
  const all = new Map(history.flat().map((s) => [s.id, s]))
  const rows = end ? history : [history[0], history[0]]
  const x = (i: number) => Math.round((i * 100000) / (rows.length - 1)) / 100
  const y = rows.map(() => 200)
  const animate = end > 1 && end <= 100 && !fast && !matchMedia('(prefers-reduced-motion: reduce)').matches
  // Start each new segment collapsed on the previous endpoint. The older samples
  // slide left together, retaining shared boundaries throughout the transition.
  function tween(d: string) {
    if (!animate) return ''
    const start = d.replace(
      /([\d.]+),([\d.]+)/g,
      (_, x, y) => Math.min(1000, (Number(x) * end) / (end - 1)) + ',' + y,
    )
    return `<animate attributeName="d" from="${start}" to="${d}" dur=".45s"/>`
  }
  // Shared cubic boundaries have horizontal tangents and cannot cross between samples.
  function line(ys: number[], start: number, reverse: boolean) {
    const coords = ys.map((v, i) => [x(i + start), Math.round(v * 100) / 100])
    if (reverse) coords.reverse()
    return coords
      .map(([u, v], i) => {
        if (!i) return (reverse ? 'L' : 'M') + u + ',' + v
        const [a, b] = coords[i - 1]
        const c = Math.round((a + (u - a) * 0.38) * 100) / 100
        return `C${c},${b} ${(a + u - c).toFixed(2)},${v} ${u},${v}`
      })
      .join('')
  }
  let shapes = ''
  for (const s of all.values()) {
    // Only draw the interval where this species existed, including its zero endpoints.
    const start = Math.max(0, s.born - 1)
    const lost = rows.findIndex((pop, i) => i >= s.born && !share(pop, s.id))
    const stop = lost === -1 ? rows.length : lost + 1
    const bottom = line(y.slice(start, stop), start, true)
    for (let i = start; i < stop; i++) y[i] -= 200 * share(rows[i], s.id)
    const top = line(y.slice(start, stop), start, false)
    shapes += `<linearGradient id="fill-${s.id}" x2="0" y2="1"><stop stop-color="${s.color}" stop-opacity="1"/><stop offset="1" stop-color="${s.color}" stop-opacity=".72"/></linearGradient>
      <path d="${top + bottom}Z" fill="url(#fill-${s.id})"><title>${s.name}</title>${tween(top + bottom + 'Z')}</path>
      <path d="${top}" stroke="#100927" stroke-width="1.4" fill="none" vector-effect="non-scaling-stroke">${tween(top)}</path>`
  }
  const markers = [...new Set(shocks.filter((s) => s.generation <= end).map((s) => s.generation))].map(
    (g) =>
      `<div class="marker" style="left:${x(g) / 10}%" title="${shocks
        .filter((s) => s.generation === g)
        .map((s) => s.key + ' ' + s.value)
        .join(', ')}">${icon('bolt')}</div>`,
  )
  const plot = $('#plot')
  plot.innerHTML = `<svg role="img" aria-label="Population shares through generation ${end}" preserveAspectRatio="none" viewBox="0 0 1000 200">${shapes}</svg>
    ${[0, 25, 50, 75, 100].map((n) => `<div class="gridline" style="bottom:${n}%"><span>${n}%</span></div>`).join('')}
    <div id="axis"></div>
    ${markers.join('')}<div id="cursor" hidden><div class="key"></div></div>`
  ticks(end)
  const key = $('#legend')
  const cursor = $('#cursor')
  function inspect(i?: number) {
    cursor.hidden = i === undefined
    if (i === undefined) {
      delete plot.dataset.selected
      key.innerHTML = legend(history[end])
      return
    }
    cursor.style.left = (end ? x(i) / 10 : 0) + '%'
    const changes = shocks
      .filter((s) => s.generation === i)
      .map((s) => ' · ⚡ ' + s.key + ' ' + s.value)
      .join('')
    const details = '<b>Generation ' + i + changes + '</b>' + legend(history[i])
    if (plot.dataset.selected) {
      // Put touch details below the plot so a finger never covers the values.
      $('#cursor .key').hidden = true
      key.innerHTML = '<button id="latest">Live shares</button>' + details
      $('#latest').onclick = () => inspect()
    } else {
      cursor.classList.toggle('flip', i > end / 2)
      $('#cursor .key').hidden = false
      $('#cursor .key').innerHTML = details
    }
  }
  function at(e: MouseEvent) {
    const rect = plot.getBoundingClientRect()
    return Math.max(0, Math.min(end, Math.round(((e.clientX - rect.left) / rect.width) * end)))
  }
  const selected = Number(plot.dataset.selected)
  inspect(end > 0 && selected <= end ? selected : undefined)
  plot.onclick = (e) => {
    const i = at(e)
    plot.dataset.selected = String(i)
    inspect(i)
  }
  plot.onpointermove = (e) => {
    if (e.pointerType === 'mouse' && !plot.dataset.selected) inspect(at(e))
  }
  plot.onpointerleave = () => {
    if (!plot.dataset.selected) inspect()
  }
}

export function scoreboard(r: Generation) {
  if (!r.alliances) return
  $('#alliances').innerHTML = r.alliances
    .map((a) => {
      const total = teamShare(a, r.population)
      const names = a.members
        .map((s) => `<span style="color:${s.color}">${badge(s.base, s.body)}${s.name}</span>`)
        .join('')
      return `<div style="--team:${a.color}"><strong>${a.name}</strong><b>${pct(total)}</b>
      <div>${names}</div></div>`
    })
    .join('')
}

export function matrix(r: Generation) {
  const sides = r.alliances ?? r.entrants
  const el = $('#matrix')
  const team = (s: Side, row = false) =>
    'members' in s
      ? `<span style="color:${s.color}">${s.name}</span>`
      : `<span title="${s.name}" style="color:${s.color}">${s.born && !row ? short(s) : badge(s.base, s.body)}</span>`
  el.style.setProperty('--n', String(sides.length))
  el.innerHTML =
    '<small>vs</small>' +
    sides.map((s) => team(s)).join('') +
    r.matrix
      .map(
        (row, i) =>
          `<div>${team(sides[i], true)}${short(sides[i])}</div>` +
          row
            .map((v, j) => {
              const tint = v < 0.5 ? '#ff2676' : '#14f6ca'
              const title =
                sides[i].name +
                ' vs ' +
                sides[j].name +
                ' · ' +
                pct(v) +
                ' over ' +
                r.counts[i][j] +
                (r.counts[i][j] === 1 ? ' match' : ' matches')
              return `<button data-cell="${i},${j}" title="${title}" aria-label="Play ${title}"
        ><svg aria-hidden="true"><rect width="100%" height="100%" rx="5" style="fill:color-mix(in srgb,${tint} ${Math.abs(v - 0.5) * 175}%,#2a2348)"/>
        <text x="50%" y="50%" text-anchor="middle" dy=".35em" fill="${v > 0.78 ? '#071920' : '#fff'}">${Math.round(v * 100)}</text></svg></button>`
            })
            .join(''),
      )
      .join('')
}

export function fitness(r: Generation, previous: Species[]) {
  const sides = r.alliances ?? r.entrants
  $('#fitness').innerHTML = sides
    .map((s, i) => ({ s, f: r.fitness[i] }))
    .sort((a, b) => b.f - a.f)
    .map(({ s, f }) => {
      const delta =
        'members' in s
          ? teamShare(s, r.population) - s.share
          : share(r.population, s.id) - share(previous, s.id)
      const mark = 'members' in s ? icon('teams') : badge(s.base, s.body)
      return `<button style="--team:${s.color}" title="${s.name} · fitness ${pct(f)}">
      <span>${mark}${short(s)}</span><svg class="bar" aria-hidden="true">
        <rect width="100%" y="5" height="10" rx="3" fill="#253041"/>
        <rect width="${f * 100}%" y="5" height="10" rx="3" fill="${s.color}"/>
        <line x1="50%" x2="50%" y2="20" stroke="#ffffff90" stroke-dasharray="3 2"/>
      </svg>
      <b>${f.toFixed(2)}</b><em class="${delta >= 0 ? 'gain' : 'loss'}">${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)}</em></button>`
    })
    .join('')
}

export function simplex(history: Species[][]) {
  const current = history.at(-1)!
  // Preserve vertex identity across lead changes.
  const leaders = [...current].sort((a, b) => b.share - a.share).slice(0, 3)
  const trio = current.filter((s) => leaders.includes(s))
  const plot = $('#triangle')
  if (trio.length < 3) {
    plot.textContent = 'Waiting for a third species'
    return
  }
  $('#dominants').textContent =
    current.filter((s) => s.share >= 0.1).length === 3 ? 'Three dominant species' : 'Top three · rescaled'
  const vertices = [
    [160, 30],
    [52, 212],
    [268, 212],
  ]
  function point(values: number[]) {
    const sum = values.reduce((a, b) => a + b, 0)
    return [0, 1].map((axis) => values.reduce((t, v, i) => t + vertices[i][axis] * v, 0) / sum)
  }
  let grid = ''
  for (let i = 0; i < 3; i++)
    for (let k = 1; k < 5; k++) {
      const at = (j: number) => point(vertices.map((_, n) => (n === i ? k : n === j ? 5 - k : 0)))
      grid += `<path d="M${at((i + 1) % 3)}L${at((i + 2) % 3)}" stroke="#34445b"/>`
    }
  const points = history
    .filter((pop) => trio.every((s) => share(pop, s.id) > 0))
    .map((pop) => point(trio.map((s) => share(pop, s.id))))
  plot.innerHTML = `<svg viewBox="0 0 320 244" role="img" aria-label="Ternary population trajectory">
    <polygon points="${vertices.join(' ')}" fill="#0c1420" stroke="#657997"/>${grid}
    <polyline points="${points.join(' ')}" stroke="#bcfa63" stroke-width="2" fill="none"/>
    ${points.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i === points.length - 1 ? 5 : 2.5}" fill="${i === points.length - 1 ? 'white' : '#bcfa63'}"/>`).join('')}
    ${trio.map((s, i) => `<text x="${vertices[i][0]}" y="${i ? 235 : 17}" text-anchor="middle" font-size="13" fill="${s.color}">${short(s)}</text>`).join('')}</svg>`
}

const labels = {
  shock: 'Policy shock',
  extinction: 'Extinction',
  dominance: 'Lead change',
  cycle: 'Cycle detected',
  ess: 'Possible ESS',
  invasion: 'Invasion',
  success: 'Invasion succeeded',
  failure: 'Invasion failed',
  upset: 'Record upset',
  start: 'Season opened',
  draft: 'Alliance draft',
}
export function feed(events: Moment[]) {
  const list = $('#moments')
  if (list.children.length === events.length) return
  list.insertAdjacentHTML(
    'afterbegin',
    events
      .slice(list.children.length)
      .reverse()
      .map(
        (e) =>
          `<div class="${e.type}"><small>G${String(e.generation).padStart(2, '0')}</small><i></i><div><b>${labels[e.type]}${e.type === 'upset' ? `<button data-upset="${e.generation}" title="Play upset" aria-label="Play generation ${e.generation} upset">${icon('play')}</button>` : ''}</b>${e.message}</div></div>`,
      )
      .join(''),
  )
}

export function genomes(pop: Species[]) {
  $('#genes').innerHTML = pop
    .map(
      (s) => `<tr><td style="color:${s.color}">${s.name}</td><td>${pct(s.share)}</td>
    <td>${s.body.hull}</td><td>${ammoNames[s.body.weapon]}</td><td>${s.body.maxHp}</td><td>${s.body.radius}</td><td>${s.body.speed.toFixed(2)}</td><td>${s.body.turn.toFixed(3)}</td>
    <td>${s.genome.aggression.toFixed(2)}×</td><td>${s.genome.ricochet}</td><td>${s.genome.caution}</td><td>${s.genome.discipline}</td></tr>`,
    )
    .join('')
}
