import { brain, builtins } from '../brains/registry.ts'
import type { Result } from '../engine/tournament.ts'
import type { Recording } from '../engine/match.ts'
import { icon } from './icons.ts'

const results: Result[] = []
let worker: Worker | undefined
let total = 0
export function tournament(getSeed: () => number, watch: (log: Recording) => void) {
  let seed = getSeed()
  const section = document.querySelector<HTMLElement>('#tournament')!
  section.innerHTML = `<div class="heading"><h1>Tournament</h1>
    <form><label>Seeds <input type="number" min="1" max="10" value="3" required></label>
    <button class="primary">${icon('play')} Run league</button></form></div>
    <p>Round-robin duels · All ${builtins.length} brains · Starting seed <b id="start-seed">#${seed}</b></p>
    <div class="columns"><article class="panel"><h2>${icon('tournament')} Standings <small id="progress"></small></h2>
    <table><thead><tr><th>Brain</th><th>Elo</th><th>Played</th><th>Wins</th><th>Draws</th><th>K/D</th></tr></thead><tbody></tbody></table>
    </article><article class="panel"><h2>${icon('replay')} Match replays</h2><div id="games"></div></article></div>`
  const form = section.querySelector('form')!
  const games = section.querySelector<HTMLElement>('#games')!
  function update() {
    const data =
      results.at(-1)?.standings ??
      builtins.map(({ id }) => ({ id, elo: 1200, played: 0, wins: 0, draws: 0, kills: 0, deaths: 0 }))
    section.querySelector('#progress')!.textContent = total ? results.length + ' / ' + total + ' matches' : ''
    section.querySelector('tbody')!.innerHTML = data
      .map(
        (t) => `<tr><td style="color:${brain(t.id).color}">${brain(t.id).name}</td>
      <td>${Math.round(t.elo)}</td><td>${t.played}</td><td>${t.wins}</td><td>${t.draws}</td><td>${t.kills}/${t.deaths}</td></tr>`,
      )
      .join('')
    games.innerHTML =
      results
        .map(
          ({ log, winner }, i) => `<button data-game="${i}">
      <small>#${log.seed}</small><span>${log.ids.map((id) => brain(id).name).join(' vs ')}</span>
      <b style="color:${winner ? brain(winner).color : 'inherit'}">${winner ? brain(winner).name : 'Draw'}</b>${icon('play')}</button>`,
        )
        .join('') || '<p>Record a league to watch its matches here.</p>'
    form.querySelector('button')!.disabled = !!worker
  }
  games.onclick = (event) => {
    const el = (event.target as Element).closest<HTMLElement>('[data-game]')
    if (el) watch(results[Number(el.dataset.game)].log)
  }
  function run() {
    seed = getSeed()
    section.querySelector('#start-seed')!.textContent = '#' + seed
    const count = Number(section.querySelector('input')!.value)
    results.length = 0
    total = (count * builtins.length * (builtins.length - 1)) / 2
    worker = new Worker(new URL('./tournament.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      results.push(data)
      if (results.length === total) {
        worker?.terminate()
        worker = undefined
      }
      update()
    }
    worker.onerror = () => {
      worker?.terminate()
      worker = undefined
      update()
      section.querySelector('#progress')!.textContent = 'League interrupted'
    }
    worker.postMessage({ count, seed })
    update()
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    run()
  }
  return {
    open() {
      if (seed !== getSeed()) {
        worker?.terminate()
        worker = undefined
        run()
      } else if (!total) run()
      else update()
    },
  }
}
