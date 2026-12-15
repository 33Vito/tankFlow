import TournamentWorker from './tournament.worker.ts?worker'
import { tryWorker } from './worker.ts'
import { brain, builtins } from '../brains/registry.ts'
import { roundRobin, type Result } from '../engine/tournament.ts'
import type { Recording } from '../engine/match.ts'
import { maps } from '../engine/arena.ts'
import { icon } from './icons.ts'

const results: Result[] = []
let stop: (() => void) | undefined
let total = 0
export function tournament(getSeed: () => number, watch: (log: Recording) => void) {
  let seed = getSeed()
  const section = document.querySelector<HTMLElement>('#tournament')!
  section.innerHTML = `<div class="heading"><h1>Tournament</h1>
    <form><label>Seeds <input type="number" min="1" max="10" value="3" required></label>
    <button class="primary">${icon('play')} Run league</button></form></div>
    <p>Round robin · Maps rotate each seed · All ${builtins.length} brains · Starting seed <b id="start-seed">#${seed}</b></p>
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
    if (!results.length)
      games.innerHTML = '<p>' + (stop ? 'Playing the opening match…' : 'No matches recorded.') + '</p>'
    form.querySelector('button')!.disabled = !!stop
  }
  function appendGame({ log, winner }: Result, i: number) {
    if (!i) games.replaceChildren()
    games.insertAdjacentHTML(
      'beforeend',
      `<button data-game="${i}">
      <small>#${log.seed}<br>${maps[log.arena.map]}</small><span>${log.ids.map((id) => brain(id).name).join(' vs ')}</span>
      <b style="color:${winner ? brain(winner).color : 'inherit'}">${winner ? brain(winner).name : 'Draw'}</b>${icon('play')}</button>`,
    )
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
    const worker = tryWorker(TournamentWorker)
    function finish() {
      stop?.()
      stop = undefined
    }
    function accept(result: Result) {
      appendGame(result, results.length)
      results.push(result)
      if (results.length === total) finish()
      update()
    }
    if (worker) {
      stop = () => worker.terminate()
      worker.onmessage = ({ data }) => accept(data)
      worker.onerror = () => {
        finish()
        update()
        section.querySelector('#progress')!.textContent = 'League interrupted'
      }
      worker.postMessage({ count, seed })
    } else {
      // Yield between matches so navigation and cancellation stay responsive.
      const matches = roundRobin(builtins, seed, count)
      const timer = setInterval(() => {
        const next = matches.next()
        if (!next.done) accept(next.value)
      }, 0)
      stop = () => clearInterval(timer)
    }
    update()
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    run()
  }
  return {
    open() {
      if (seed !== getSeed()) {
        stop?.()
        run()
      } else if (!total) run()
      else update()
    },
  }
}
