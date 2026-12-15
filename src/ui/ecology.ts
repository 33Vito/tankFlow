import TournamentWorker from './tournament.worker.ts?worker'
import { tryWorker } from './worker.ts'
import { runGeneration } from './generation.ts'
import { builtins, custom } from '../brains/registry.ts'
import { DRAFT_INTERVAL, teamShare } from '../ecology/alliances.ts'
import { levers, parseShocks, rulesAt } from '../ecology/index.ts'
import type { Generation, Shock } from '../ecology/index.ts'
import type { Moment } from '../ecology/events.ts'
import type { Duel } from '../ecology/payoff.ts'
import { brier, founders, growth } from '../ecology/population.ts'
import { area, feed, fitness, genomes, matrix, scoreboard, simplex, ticks } from './charts.ts'
import { $, button } from './layout.ts'
import { skyline } from './skyline.ts'
import { icon } from './icons.ts'
import { reel, reelMarkup } from './reel.ts'
import './ecology.css'

const markup = `
  <div class="masthead">
    ${skyline()}
    <div class="on-air"><span id="live"></span><div id="gen">Gen <b data-testid="generation">0</b><span></span></div></div>
    <h1>Strategy <em>Ecology</em></h1>
    <div id="headline" aria-live="polite"></div>
  </div>
  <div class="deck">
    <div id="transport">
      <button id="eco-seed"></button>
      ${button('eco-reset', 'restart', 'Restart season with the same shocks')}
      <button id="eco-play" class="square primary"></button>
      ${button('eco-step', 'next', 'Run one generation')}
      <select id="pace" aria-label="Generation speed"><option value="slow">Slow</option><option value="normal">Normal</option><option value="fast">Fast</option></select>
    </div>
    <div id="policies">
      <button id="shock">${icon('bolt')} Shock</button>
      <button id="predict">${icon('predict')} Predict</button>
    </div>
  </div>
  <article class="panel" id="scoreboard" hidden>
    <h2>${icon('teams')}2v2 alliances<small id="draft"></small></h2>
    <div id="alliances"></div>
  </article>
  <div id="eco-grid">
    <article class="panel" id="shares">
      <h2>${icon('chart')}Population share<small id="census"></small></h2>
      <div id="plot" data-testid="population"></div>
      <div id="legend" class="key"></div>
    </article>
    <div id="reel-slot">${reelMarkup}</div>
    <article class="panel" id="payoff">
      <h2>${icon('matrix')}Payoff matrix<small>Row score %</small></h2>
      <div id="matrix" data-testid="matrix"></div>
      <footer><span>0</span><i></i><span>100</span><small>${icon('play')} Select a match</small></footer>
    </article>
    <article class="panel" id="ranking">
      <h2>${icon('fitness')}Fitness<small>Δ share (pp)</small></h2>
      <div id="fitness" data-testid="fitness"></div>
      <footer><span></span>Population mean <b>0.50</b></footer>
    </article>
    <article class="panel" id="news"><h2>${icon('feed')}Event feed<small id="event-total"></small></h2><div id="moments"></div></article>
    <article class="panel" id="gene-table"><h2>${icon('lab')}Species genomes<small>Current population</small></h2>
      <div><table><thead><tr><th>Species</th><th>Share</th><th>Hull</th><th>Ammo</th><th>HP</th><th>Radius</th><th>Speed</th><th>Turn</th><th>Aggression</th><th>Ricochet</th><th>Caution</th><th>Discipline</th></tr></thead><tbody id="genes"></tbody></table></div>
    </article>
    <article class="panel" id="simplex"><h2>${icon('simplex')}Simplex<small id="dominants"></small></h2><div id="triangle"></div></article>
  </div>
  <dialog id="theater" aria-label="Match replay"></dialog>
  <dialog id="policy"><form id="policy-form">
    <div class="heading"><h2>Policy shock</h2><button type="button" aria-label="Close">${icon('close')}</button></div>
    <p id="apply-at"></p>
    <div id="levers"></div>
    <button class="primary">Apply shock ${icon('bolt')}</button>
  </form></dialog>
  <dialog id="forecast"><form id="forecast-form">
    <div class="heading"><h2>Predict growth</h2><button type="button" aria-label="Close">${icon('close')}</button></div>
    <p id="question"></p><label>Species<select id="pick"></select></label>
    <label>Confidence<select id="confidence">${[50, 60, 70, 80, 90, 100].map((n) => `<option value="${n}">${n}%</option>`).join('')}</select></label>
    <p id="score"></p><p>Lower Brier scores are better. The remaining probability is split equally among other species.</p>
    <button class="primary">Lock prediction & run ${icon('play')}</button>
  </form></dialog>
  <dialog id="season"><form id="season-form">
    <div class="heading"><h2>New season</h2><button type="button" aria-label="Close">${icon('close')}</button></div>
    <label>Seed<input id="new-seed" type="number" min="0" max="4294967295" required></label>
    <label>Generations<input id="gens" type="number" min="1" max="500" required></label>
    <p>Start with the built-in species. Clear predictions and shocks.</p>
    <button class="primary">Start season</button>
  </form></dialog>`

export function ecology(params: URLSearchParams, initialSeed: number, toast: (message: string) => void) {
  const section = $('#ecology')
  section.innerHTML = markup
  const clip = reel()
  const pace = $<HTMLSelectElement>('#pace')
  if (['fast', 'slow'].includes(params.get('speed')!)) pace.value = params.get('speed')!
  else pace.value = 'normal'
  let seed = initialSeed,
    limit = Math.min(500, Math.max(1, Math.trunc(Number(params.get('gens'))) || 100))
  let shocks = parseShocks(params.getAll('shock').join(','))
  let history = [founders(builtins)]
  let events: Moment[] = []
  let teams = params.get('mode') === 'teams'
  let records = new Map<number, Duel>()
  let upsetRecord = 0
  let result: Generation | undefined
  let worker: Worker | undefined
  let timer = 0,
    watchdog = 0,
    busy = false,
    running = true,
    active = false
  let source = '',
    score = 0,
    predictions = 0,
    matches = 0
  let pick: { id: string; probability: number } | undefined
  const generation = () => history.length - 1
  const pop = () => history.at(-1)!
  const complete = () => generation() >= limit
  const btn = (id: string) => $<HTMLButtonElement>('#' + id)
  function url() {
    const timeline = shocks.map((s) => s.key + ':' + s.value + '@' + s.generation).join(',')
    return (
      (teams ? 'mode=teams&seed=' : 'mode=ecology&seed=') +
      seed +
      '&gens=' +
      limit +
      '&speed=' +
      pace.value +
      (timeline ? '&shock=' + timeline : '')
    )
  }
  function status() {
    if (active && location.hash !== '#' + url()) window.history.replaceState(null, '', '#' + url())
    const play = btn('eco-play')
    play.title = play.ariaLabel = complete() ? 'Restart season' : running ? 'Pause ecology' : 'Run ecology'
    play.innerHTML = icon(running ? 'pause' : 'play')
    $('#live').textContent = complete() ? 'Final' : running ? 'Live' : 'Paused'
    $('#live').classList.toggle('on', running)
    $('#gen b').textContent = String(generation()).padStart(2, '0')
    $('#gen span').textContent = '/ ' + limit
    $('#eco-seed').textContent = 'Seed #' + seed
    btn('eco-seed').title = 'Change seed and season length'
    btn('eco-step').disabled = complete()
    btn('shock').disabled = complete()
    btn('predict').disabled = complete() || !!pick
    $('#predict').innerHTML =
      icon('predict') + (predictions ? 'Predict · ' + (score / predictions).toFixed(2) : 'Predict')
  }
  function display() {
    status()
    const latest = events.at(-1)!
    const bulletin =
      events
        .slice()
        .reverse()
        .find(
          (e) => e.generation === latest.generation && ['invasion', 'extinction', 'shock'].includes(e.type),
        ) ?? latest
    let tag =
      bulletin.type === 'dominance' ? 'Lead change' : bulletin.type === 'start' ? 'Kickoff' : bulletin.type
    let message = bulletin.message
    if (complete() || generation() - latest.generation > 1) {
      const field = result?.alliances?.map((a) => ({ name: a.name, share: teamShare(a, pop()) })) ?? pop()
      const best = Math.max(...field.map((s) => s.share))
      const leaders = field.filter((s) => s.share === best)
      tag = complete() ? 'Final' : 'Leader'
      message =
        leaders.map((s) => s.name).join(' + ') +
        (leaders.length > 1 ? ' tie at ' : complete() ? ' finishes first at ' : ' leads with ') +
        (best * 100).toFixed(1) +
        '% of the population'
    }
    const h = $('#headline')
    if (h.dataset.event !== tag + message) {
      h.dataset.event = tag + message
      h.innerHTML = '<strong>' + tag + '</strong><span>' + message + '</span>'
    }
    area(history, shocks, pace.value === 'fast')
    feed(events)
    simplex(history)
    genomes(pop())
    $('#census').textContent =
      pop().length + ' species  ·  ' + matches.toLocaleString('en-US') + (teams ? ' matches' : ' duels')
    $('#event-total').textContent = events.length === 1 ? '1 event' : events.length + ' events'
    if (teams) {
      const next = Math.ceil(Math.max(1, generation()) / DRAFT_INTERVAL) * DRAFT_INTERVAL + 1
      $('#draft').textContent = complete() || next > limit ? 'Final lineups' : 'Next draft · Gen ' + next
    }
    if (result) {
      scoreboard(result)
      matrix(result)
      fitness(result, history.at(-2)!)
    } else {
      $('#alliances').innerHTML = '<p>The opening draft pairs the six founders in generation 1.</p>'
      $('#matrix').innerHTML = $('#fitness').innerHTML = '<p>Results appear after the first generation.</p>'
      clip.clear()
    }
  }
  function cancel() {
    clearTimeout(timer)
    clearTimeout(watchdog)
    if (busy) {
      worker?.terminate()
      worker = undefined
      busy = false
    }
  }
  function schedule(delay = 0) {
    clearTimeout(timer)
    if (active && running && !complete() && !section.querySelector('dialog[open]'))
      timer = window.setTimeout(step, delay)
  }
  function fail(message: string) {
    cancel()
    running = false
    pick = undefined
    status()
    toast(message)
  }
  function accept(r: Generation) {
    clearTimeout(watchdog)
    busy = false
    if (pick) {
      const best = growth(pop(), r.population)
      score += brier(pop().length, pick.probability, pick.id === best.id)
      predictions++
      toast(
        best.name + ' grew most · Mean Brier ' + (score / predictions).toFixed(3) + ' over ' + predictions,
      )
      pick = undefined
    }
    if (r.upset.upset > upsetRecord) {
      records.set(r.generation, r.upset)
      upsetRecord = r.upset.upset
    }
    clip.add(r.highlight)
    result = r
    events.push(...r.events)
    matches += r.matches
    history.push(r.population)
    if (complete()) running = false
    display()
    schedule(pace.value === 'fast' ? 60 : pace.value === 'slow' ? 4000 : generation() < 5 ? 180 : 1350)
  }
  function step() {
    if (busy || complete() || !active || section.querySelector('dialog[open]')) return
    busy = true
    const request = {
      job: { seed, teams, generation: generation() + 1, history: history.slice(-32), shocks, upsetRecord },
      source,
    }
    worker ??= tryWorker(TournamentWorker)
    if (!worker) {
      try {
        accept(runGeneration(request))
      } catch (error) {
        fail(String(error))
      }
      return
    }
    worker.onmessage = ({ data }) => (data.error ? fail(data.error) : accept(data))
    worker.onerror = () => fail('Generation interrupted')
    watchdog = window.setTimeout(
      () => fail('Generation timed out. Check Lab code or start a new season.'),
      10000,
    )
    worker.postMessage(request)
  }
  function reset(code = source) {
    cancel()
    source = code
    history = [founders(code ? [...builtins, custom] : builtins)]
    result = pick = undefined
    records = new Map()
    upsetRecord = matches = score = predictions = 0
    events = [
      { generation: 0, type: 'start', message: pop().length + ' species at equal shares · Seed #' + seed },
    ]
    running = true
    $('#moments').replaceChildren()
    display()
    schedule()
  }
  function modal(id: string) {
    cancel()
    $<HTMLDialogElement>(id).showModal()
  }
  for (const d of section.querySelectorAll('dialog')) {
    d.addEventListener('close', () => schedule())
    const close = d.querySelector('button[type=button]')
    close?.addEventListener('click', () => d.close())
  }
  $('#eco-play').onclick = () => {
    if (complete()) return reset()
    running = !running
    if (running) schedule()
    else cancel()
    status()
  }
  $('#eco-reset').onclick = () => reset()
  $('#eco-step').onclick = () => {
    running = false
    clearTimeout(timer)
    status()
    step()
  }
  pace.onchange = () => {
    status()
    schedule()
  }
  $('#eco-seed').onclick = () => {
    $<HTMLInputElement>('#new-seed').value = String(seed)
    $<HTMLInputElement>('#gens').value = String(limit)
    modal('#season')
  }
  $('#season-form').onsubmit = (e) => {
    e.preventDefault()
    seed = $<HTMLInputElement>('#new-seed').valueAsNumber
    limit = $<HTMLInputElement>('#gens').valueAsNumber
    shocks = []
    $<HTMLDialogElement>('#season').close()
    reset('')
  }
  const keys = Object.keys(levers) as Shock['key'][]
  $('#shock').onclick = () => {
    const n = generation() + 1
    const current = rulesAt(shocks, n)
    $('#apply-at').textContent =
      'Changes take effect in generation ' + n + ' and persist until changed again.'
    $('#levers').innerHTML = keys
      .map((k) => {
        const [label, min, max] = levers[k]
        return `<label>${label}<input id="lever-${k}" ${k === 'selfHit' ? 'type="checkbox" ' + (current[k] ? 'checked' : '') : `type="number" required min="${min}" max="${max}" value="${current[k]}"`}></label>`
      })
      .join('')
    modal('#policy')
  }
  $('#policy-form').onsubmit = (e) => {
    e.preventDefault()
    const n = generation() + 1
    const current = rulesAt(shocks, n)
    for (const key of keys) {
      const el = $<HTMLInputElement>('#lever-' + key)
      const value = key === 'selfHit' ? Number(el.checked) : el.valueAsNumber
      if (value === Number(current[key])) continue
      shocks = shocks.filter((s) => s.generation !== n || s.key !== key)
      shocks.push({ key, value, generation: n })
    }
    shocks.sort((a, b) => a.generation - b.generation)
    status()
    $<HTMLDialogElement>('#policy').close()
    if (!running) step()
  }
  $('#predict').onclick = () => {
    $('#question').textContent =
      'Which current species gains the most share in generation ' + (generation() + 1) + '?'
    $('#pick').innerHTML = pop()
      .map((s) => `<option value="${s.id}">${s.name}</option>`)
      .join('')
    $('#score').textContent = predictions
      ? 'Mean Brier ' + (score / predictions).toFixed(3) + ' · ' + predictions + ' predictions'
      : 'No predictions yet'
    modal('#forecast')
  }
  $('#forecast-form').onsubmit = (e) => {
    e.preventDefault()
    pick = {
      id: $<HTMLSelectElement>('#pick').value,
      probability: Number($<HTMLSelectElement>('#confidence').value) / 100,
    }
    $<HTMLDialogElement>('#forecast').close()
    status()
    step()
  }
  $('#moments').onclick = (e) => {
    const event = (e.target as Element).closest<HTMLElement>('[data-upset]')
    if (!event) return
    const n = Number(event.dataset.upset)
    cancel()
    clip.open(records.get(n)!, n - 1)
  }
  $('#fitness').onclick = (e) => {
    const row = (e.target as Element).closest('button')
    if (row) toast(row.title)
  }
  $('#matrix').onclick = (e) => {
    const cell = (e.target as Element).closest<HTMLElement>('[data-cell]')
    if (!cell || !result) return
    const [i, j] = cell.dataset.cell!.split(',').map(Number)
    cancel()
    clip.open(result.representatives[i][j], result.generation - 1, cell.title)
  }
  $('#reel').addEventListener('click', () => {
    if ($<HTMLDialogElement>('#theater').open) cancel()
  })
  function setFormat() {
    $('#scoreboard').hidden = !teams
    $('#ecology h1').innerHTML = (teams ? 'Team' : 'Strategy') + ' <em>Ecology</em>'
    $('#ranking h2').innerHTML =
      icon('fitness') + (teams ? 'Team fitness' : 'Fitness') + '<small>Δ share (pp)</small>'
    $('#payoff h2').innerHTML =
      icon('matrix') + (teams ? 'Team payoffs' : 'Payoff matrix') + '<small>Row score %</small>'
    delete $('#plot').dataset.selected
    $('#moments').replaceChildren()
  }

  // Both seasons share one dashboard and worker, but keep independent results.
  function save() {
    return {
      seed,
      limit,
      shocks,
      history,
      events,
      records,
      upsetRecord,
      result,
      running,
      source,
      score,
      predictions,
      matches,
      pick,
      speed: pace.value,
      clips: clip.archive,
    }
  }
  let other: ReturnType<typeof save> | undefined
  function switchSeason() {
    cancel()
    const saved = other
    other = save()
    teams = !teams
    setFormat()
    if (!saved) {
      shocks = shocks.slice()
      reset('')
      return
    }
    ;({
      seed,
      limit,
      shocks,
      history,
      events,
      records,
      upsetRecord,
      result,
      running,
      source,
      score,
      predictions,
      matches,
      pick,
    } = saved)
    pace.value = saved.speed
    clip.restore(saved.clips)
    display()
  }
  setFormat()
  reset()
  new ResizeObserver(() => ticks(generation())).observe($('#plot'))
  return {
    activate(on: boolean, teamMode: boolean) {
      active = on
      if (on && teams !== teamMode) switchSeason()
      if (on) schedule()
      else cancel()
    },
    enter(code: string) {
      reset(code)
    },
    get custom() {
      return !!source
    },
    get seed() {
      return seed
    },
    get snapshot() {
      return {
        generation: generation(),
        alliances: result?.alliances?.map((a) => ({
          name: a.name,
          members: a.members.map((s) => s.id),
          share: teamShare(a, pop()),
        })),
        shares: Object.fromEntries(pop().map((s) => [s.id, s.share])),
        events,
      }
    },
    get playing() {
      return running
    },
    get state() {
      return clip.state
    },
    url,
    draw: clip.draw,
    redraw: clip.redraw,
  }
}
