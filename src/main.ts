import './style.css'
import { ecology } from './ui/ecology.ts'
import { brain, builtins } from './brains/registry.ts'
import { Match } from './engine/match.ts'
import type { Recording } from './engine/match.ts'
import { formats, maps, drops, type Arena, type Drop } from './engine/arena.ts'
import { HZ, THINK } from './engine/physics.ts'
import { Replay } from './engine/replay.ts'
import { Broadcast } from './render/draw.ts'
import { hud } from './render/hud.ts'
import { $, layout, modes, speeds } from './ui/layout.ts'
import { LabRunner, template } from './ui/lab.ts'
import { icon } from './ui/icons.ts'
import { tournament } from './ui/tournament.ts'

layout()
const params = new URLSearchParams(location.hash.slice(1))
const defaultIds = builtins.map((b) => b.id)
const selection = [
  ...new Set(
    params
      .get('brains')
      ?.split(',')
      .filter((id) => defaultIds.includes(id)),
  ),
]
const seed = Number(params.get('seed') ?? 1042) >>> 0
const format = $<HTMLSelectElement>('#format')
const map = $<HTMLSelectElement>('#map')
const arena: Arena = {
  format: (Object.keys(formats).find((x) => x === params.get('format')) as Arena['format']) ?? 'brawl',
  map: (Object.keys(maps).find((x) => x === params.get('map')) as Arena['map']) ?? 'circuit',
  drops: (params.get('drops') ?? '').split(',').flatMap((str) => {
    const [kind, tick] = str.split('@')
    return Object.hasOwn(drops, kind) && Number.isInteger(+tick) && +tick > 0 && +tick <= 5400
      ? [{ kind: kind as Drop['kind'], tick: +tick }]
      : []
  }),
}
let match = new Match(seed, (selection.length >= 2 ? selection : defaultIds).map(brain), undefined, arena)
let replay: Replay | undefined
let speed = speeds.find((s) => s === Number(params.get('speed'))) ?? 1
let mind = params.get('mind') === '1',
  follow = params.get('follow') === '1'
let mode = 'arena',
  playing = true,
  resume = true
let runner: LabRunner | undefined,
  source = ''
let audio: AudioContext | undefined,
  sound = false
let view = new Broadcast($('#broadcast canvas'))
const timeline = $<HTMLInputElement>('.timeline input')
const dialog = $<HTMLDialogElement>('dialog:has(#config)')
const editor = $<HTMLTextAreaElement>('textarea')
editor.value = template
const eco = ecology(params, seed, toast)
const season = () => mode === 'ecology' || mode === 'teams'
const league = tournament(() => match.state.seed, watch)
const current = () => (mode === 'replay' && replay ? replay : match)
Object.defineProperty(window, '__tankflow', {
  get() {
    const state = season() ? eco.state : current().state
    return {
      ...eco.snapshot,
      seed: season() ? eco.seed : current().log.seed,
      tick: state?.tick ?? 0,
      state,
      winner: state?.winner ?? null,
      mode,
      playing: season() ? eco.playing : playing,
      mind,
      speed,
      follow,
    }
  },
})

let toastTimer = 0
function toast(message: string) {
  const t = $('#toast')
  t.textContent = message
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    t.hidden = true
  }, 3200)
}

function sync() {
  const { log } = current()
  const config = log.arena
  const events = config.drops.map((d) => d.kind + '@' + d.tick).join(',')
  const hash = season()
    ? eco.url()
    : `seed=${log.seed}&brains=${log.ids.join(',')}&speed=${speed}&mind=${+mind}&follow=${+follow}&mode=${mode}&format=${config.format}&map=${config.map}&drops=${events}`
  history.replaceState(null, '', '#' + hash)
  for (const el of document.querySelectorAll<HTMLElement>('[data-mode]')) {
    el.classList.toggle('active', el.dataset.mode === mode)
    el.setAttribute('aria-current', el.dataset.mode === mode ? 'page' : 'false')
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-speed]')) {
    el.setAttribute('aria-pressed', String(Number(el.dataset.speed) === speed))
  }
  $('#mind').setAttribute('aria-pressed', String(mind))
  $('#follow').setAttribute('aria-pressed', String(follow))
  $('.seed b').textContent = '#' + log.seed
  format.value = config.format
  map.value = config.map
  format.disabled = map.disabled = $('#drops').hidden = mode === 'replay'
  $('#objective').textContent = {
    brawl: 'Last survivor wins · Drop a power-up on a random survivor or call a meteor shower.',
    crown: 'Hold the gold zone for 10 seconds or eliminate all rivals.',
    collapse: 'Stay inside the shrinking ring · Last survivor wins.',
  }[config.format]
  if (mode === 'replay')
    $('#objective').textContent = 'Recorded match · ' + formats[config.format] + ' / ' + maps[config.map]
  $('#shuffle').hidden = mode === 'replay'
  $('#setup').hidden = mode === 'replay'
  $('.timeline').hidden = mode !== 'replay'
  const status = $('#status')
  status.textContent = mode === 'replay' ? 'Replay' : match.state.done ? 'Final' : playing ? 'Live' : 'Paused'
  status.className = status.textContent.toLowerCase()
  const play = $('#play')
  play.innerHTML = icon(playing ? 'pause' : 'play')
  play.ariaLabel = play.title = playing ? 'Pause' : 'Play'
  showFrame()
}

function showFrame() {
  const { state, log } = current()
  hud(state)
  if (mode === 'replay') {
    timeline.max = String(log.frames.length)
    timeline.value = String(state.tick)
    $('output').textContent = state.tick + ' / ' + log.frames.length
  }
  $('#banner').hidden = !state.done
  if (state.done) {
    const b = state.winner && brain(state.winner)
    const label = $('#banner strong')
    label.style.color = b ? b.color : 'white'
    label.textContent = b ? b.name + ' wins' : 'Draw'
    $('#again').textContent = mode === 'replay' ? 'Play again' : 'Next match'
  }
}
function changeMode(next: string) {
  if (next === 'replay' && !replay) {
    if (!match.log.frames.length && !match.log.ids.includes('custom')) {
      const full = new Match(match.log.seed, match.log.ids.map(brain), undefined, match.log.arena)
      while (!full.state.done) full.step()
      replay = new Replay(full.log)
    } else replay = new Replay(match.log)
  }
  if (mode === 'arena') resume = playing
  if (mode !== next) window.scrollTo(0, 0)
  mode = next
  playing = next === 'arena' ? resume : next === 'replay'
  for (const id of ['ecology', 'tournament', 'lab', 'learn', 'broadcast']) {
    $('#' + id).hidden =
      id === 'ecology'
        ? !season()
        : id !== next && !(id === 'broadcast' && ['arena', 'replay'].includes(next))
  }
  eco.activate(season(), mode === 'teams')
  if (next === 'tournament') league.open()
  view = new Broadcast($('#broadcast canvas'))
  sync()
}
function watch(log: Recording) {
  replay = new Replay(log)
  changeMode('replay')
}

async function start(
  newSeed: number,
  ids = match.log.ids,
  code = source,
  config: Arena = { ...match.log.arena, drops: [] },
) {
  let next: LabRunner | undefined
  if (ids.includes('custom')) {
    next = new LabRunner()
    try {
      await next.load(code)
    } catch (e) {
      $('#error').textContent = String(e)
      toast('Lab code could not load')
      return
    }
    source = code
  }
  runner?.stop()
  runner = next
  match = new Match(newSeed, ids.map(brain), undefined, config)
  replay = undefined
  playing = resume = true
  changeMode('arena')
}
function toggle() {
  const game = current()
  if (!playing && (game.state.done || (game === replay && game.state.tick === game.log.frames.length))) {
    restart()
    return
  }
  playing = !playing
  sync()
}
function restart() {
  if (mode === 'replay') watch(current().log)
  else void start(match.state.seed, match.log.ids, source, match.log.arena)
}
function seek(tick: number) {
  playing = false
  replay!.seek(tick)
  sync()
}
for (const el of document.querySelectorAll<HTMLElement>('[data-mode]'))
  el.onclick = () => {
    if (mode === el.dataset.mode) return
    if (el.dataset.mode === 'replay') replay = undefined
    changeMode(el.dataset.mode!)
  }
for (const el of document.querySelectorAll<HTMLElement>('[data-speed]'))
  el.onclick = () => {
    speed = Number(el.dataset.speed)
    sync()
  }
format.onchange = map.onchange = () =>
  void start(match.state.seed, match.log.ids, source, {
    format: format.value as Arena['format'],
    map: map.value as Arena['map'],
    drops: [],
  })
for (const el of document.querySelectorAll<HTMLButtonElement>('[data-drop]')) {
  el.onclick = () => {
    if (match.state.done) return toast('Start the next match first')
    match.log.arena.drops.push({ kind: el.dataset.drop as Drop['kind'], tick: match.state.tick + 1 })
    if (!playing) toast('Event queued for the next tick')
    sync()
  }
}
$('#play').onclick = toggle
$('#restart').onclick = restart
$('#shuffle').onclick = () => void start(crypto.getRandomValues(new Uint32Array(1))[0])
$('#again').onclick = () => (mode === 'replay' ? restart() : void start((match.state.seed + 1) >>> 0))
$('#mind').onclick = () => {
  mind = !mind
  sync()
}
$('#follow').onclick = () => {
  follow = !follow
  sync()
}
$('#fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await $('.screen').requestFullscreen()
  } catch {
    toast('Fullscreen unavailable')
  }
}
$('#prev').onclick = () => seek(replay!.state.tick - 1)
$('#next').onclick = () => seek(replay!.state.tick + 1)
timeline.oninput = () => seek(timeline.valueAsNumber)
$('#back').onclick = () => changeMode('ecology')
$('#share').onclick = async () => {
  if (season() ? eco.custom : current().log.ids.includes('custom'))
    return toast('Lab code is local and cannot be shared.')
  try {
    await navigator.clipboard.writeText(location.href)
    toast('Link copied')
  } catch {
    window.prompt('Copy this link', location.href)
  }
}
$('#audio').onclick = () => {
  audio ??= new AudioContext()
  void audio.resume()
  sound = !sound
  $('#audio').innerHTML = icon(sound ? 'sound' : 'muted')
  $('#audio').ariaLabel = $('#audio').title = sound ? 'Mute sound' : 'Enable sound'
  tone(500)
}
function tone(frequency: number) {
  if (!audio || !sound) return
  const osc = audio.createOscillator(),
    gain = audio.createGain(),
    t = audio.currentTime
  osc.frequency.value = frequency
  osc.frequency.exponentialRampToValueAtTime(frequency / 3, t + 0.13)
  gain.gain.value = 0.09
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14)
  osc.connect(gain).connect(audio.destination)
  osc.start()
  osc.stop(t + 0.15)
}

const checks = [...dialog.querySelectorAll<HTMLInputElement>('[type=checkbox]')]
const input = $<HTMLInputElement>('#config [type=number]')
const selected = () => checks.filter((el) => el.checked).map((el) => el.value)
function validate() {
  const count = selected().length
  $<HTMLButtonElement>('#config .primary').disabled = count < 2 || count > 7
}
$('#setup').onclick = () => {
  input.value = String(match.state.seed)
  for (const el of checks) {
    el.closest('label')!.hidden = el.value === 'custom' && !source
    el.checked = match.log.ids.includes(el.value)
    el.onchange = validate
  }
  validate()
  dialog.showModal()
}
$('#close').onclick = () => dialog.close()
$('#config').onsubmit = (e) => {
  e.preventDefault()
  dialog.close()
  const ids = selected()
  // Keep the slot order of a shared lineup when changing only its seed.
  const ordered = [
    ...match.log.ids.filter((id) => ids.includes(id)),
    ...ids.filter((id) => !match.log.ids.includes(id)),
  ]
  void start(input.valueAsNumber, ordered)
}
$('#reset').onclick = () => {
  editor.value = template
  $('#error').textContent = ''
}
$('#enter').onclick = async () => {
  const code = editor.value
  const validator = new LabRunner()
  try {
    if (!code.trim()) throw Error('Write a strategy first')
    await validator.load(code)
    $('#error').textContent = ''
    changeMode('ecology')
    eco.enter(code)
  } catch (e) {
    $('#error').textContent = String(e)
  } finally {
    validator.stop()
  }
}
$('#fight').onclick = () => {
  $('#error').textContent = ''
  void start(
    match.state.seed,
    ['custom', ...match.log.ids.filter((id) => id !== 'custom').slice(0, 6)],
    editor.value,
  )
}
window.addEventListener('keydown', (e) => {
  if (
    season() &&
    e.key === ' ' &&
    !e.repeat &&
    e.target === document.body &&
    !document.querySelector('dialog[open]')
  ) {
    e.preventDefault()
    $('#eco-play').click()
    return
  }
  if (
    dialog.open ||
    $('#broadcast').hidden ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLSelectElement ||
    e.repeat
  )
    return
  const k = e.key.toLowerCase()
  if (k === ' ') {
    e.preventDefault()
    toggle()
  }
  if (k === 'm') $('#mind').click()
  if (k === 'f') $('#fullscreen').click()
  if ('1234'.includes(k)) {
    speed = 2 ** (Number(k) - 1)
    sync()
  }
  if (mode === 'replay' && ['arrowleft', 'arrowright'].includes(k))
    seek(replay!.state.tick + (k === 'arrowleft' ? -1 : 1))
})
window.addEventListener('hashchange', () => location.reload())

// Repaint even while paused. Only the animation clock may advance a match.
function redraw() {
  if (season()) eco.redraw()
  else if (!$('#broadcast').hidden) view.draw(current().state, mind, follow, 0)
}
const observer = new ResizeObserver(redraw)
for (const canvas of document.querySelectorAll('canvas')) observer.observe(canvas)
window.addEventListener('resize', redraw)
window.addEventListener('orientationchange', redraw)
window.visualViewport?.addEventListener('resize', redraw)
screen.orientation?.addEventListener('change', redraw)

let last = performance.now(),
  debt = 0
async function animate(now: number) {
  const dt = Math.max(0, Math.min(0.12, (now - last) / 1000))
  last = now
  if (season()) eco.draw(dt)
  if (!$('#broadcast').hidden) {
    const game = current()
    if (playing && !dialog.open) {
      debt += dt * HZ * speed
      const impacts = game.state.impacts.length
      while (debt >= 1 && playing && current() === game) {
        debt--
        if (game instanceof Replay) game.seek(game.state.tick + 1)
        else {
          const i = game.log.ids.indexOf('custom')
          const decision =
            runner && game.state.tanks[i]?.hp && game.state.tick % THINK === 0
              ? await runner.decide(game.observe(i))
              : undefined
          if (current() !== game) break
          game.step(decision)
        }
        if (game.state.done || (game === replay && game.state.tick >= game.log.frames.length)) {
          playing = false
          debt = 0
          sync()
        }
      }
      if (game.state.impacts.length > impacts) tone(game.state.impacts.at(-1)?.killed ? 120 : 290)
      showFrame()
    }
    view.draw(current().state, mind, follow, dt)
  }
  requestAnimationFrame(animate)
}
changeMode(modes.find((m) => m === params.get('mode')) ?? 'ecology')
requestAnimationFrame(animate)
