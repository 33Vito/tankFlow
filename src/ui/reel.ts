import type { Duel } from '../ecology/payoff.ts'
import { armour, lineup, members, recording } from '../ecology/payoff.ts'
import { ammoNames } from '../engine/traits.ts'
import { HZ } from '../engine/physics.ts'
import { Replay } from '../engine/replay.ts'
import { Broadcast } from '../render/draw.ts'
import { $, button } from './layout.ts'
import { icon } from './icons.ts'

export const reelMarkup = `
  <div class="panel" id="reel">
    <h2>${icon('reel')}<span id="reel-name">Highlight reel</span>
      <small id="clip-gen"></small>
      ${button('earlier', 'left', 'Previous highlight')}${button('later', 'right', 'Next highlight')}
      ${button('enlarge', 'expand', 'Expand highlight')}${button('shrink', 'close', 'Close replay')}
    </h2>
    <div id="match-score" hidden></div>
    <div id="clip-field"><canvas data-testid="highlight" aria-label="Match replay"></canvas>
      <div id="slow" hidden>Slow motion</div>
      <div id="clip-line"></div>
    </div>
    <div id="lower"><button id="clip-toggle" aria-label="Pause highlight">${icon('pause')}</button><b id="clip-head">Scouting the opening matches…</b><span id="clip-why"></span></div>
    <div id="cell-summary" hidden></div>
    <input type="range" aria-label="Highlight timeline" min="0" value="0" id="scrub">
  </div>`

export function reel() {
  const archive: Duel[] = []
  const card = $('#reel')
  const dialog = $<HTMLDialogElement>('#theater')
  const slider = $<HTMLInputElement>('#scrub')
  let view: Broadcast,
    replay: Replay | undefined,
    index = 0,
    elapsed = 0,
    knockout = false,
    running = true
  function toggle(play: boolean) {
    running = play
    $('#clip-toggle').innerHTML = icon(play ? 'pause' : 'play')
    $('#clip-toggle').ariaLabel = play ? 'Pause highlight' : 'Play highlight'
  }
  // Preserve playback time while avoiding offscreen canvas and HUD work.
  let visible = true
  const canvas = $<HTMLCanvasElement>('#reel canvas')
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
  }).observe(canvas)
  const score = $('#match-score')
  function updateScore() {
    if (!replay || score.hidden) return
    const { tanks } = replay.state
    const values = score.querySelectorAll('b')
    for (let i = 0; i < 2; i++) {
      const value = Math.round(100 * armour(tanks.slice(2 * i, 2 * i + 2))) + '% HP'
      if (values[i].textContent !== value) values[i].textContent = value
    }
  }
  function select(i: number, game?: Duel) {
    const d = game ?? archive[i]
    if (!d) return
    knockout = d.knockout
    index = i
    const [a, b] = d.pair
    const other = a.id === b.id ? { name: b.name + ' II', color: '#e0e8ff' } : b
    const { slots, arena } = lineup(d.pair)
    score.hidden = !arena.sides
    score.innerHTML = arena.sides
      ? [a, other]
          .map(
            (side, i) =>
              `<div style="--team:${side.color}"><strong>${side.name}</strong><b></b><span>${members(
                d.pair[i],
              )
                .map((s) => s.name)
                .join(' + ')}</span></div>`,
          )
          .join('')
      : ''
    const labels = new Map(
      slots.map(({ id, s, side, mirror }) => {
        const label = mirror ? other : side
        return [
          id,
          {
            color: label.color,
            name: arena.sides ? label.name[0] + (mirror ? 'Ⅱ' : '') + ' · ' + s.name : label.name,
          },
        ]
      }),
    )
    view = new Broadcast(canvas, (id) => labels.get(id)!)
    replay = new Replay(recording(d))
    updateScore()
    for (const b of card.querySelectorAll('button')) b.disabled = false
    elapsed = 0
    slider.max = String(d.ticks)
    $('#cell-summary').hidden = true
    $('#reel-name').textContent = game ? 'Matrix replay' : 'Highlight reel'
    $('#clip-gen').textContent = 'Gen ' + (i + 1)
    $('#clip-head').textContent = d.headline
    const reason =
      d.upset > 0.05
        ? 'Underdog win · ' + (d.upset * 100).toFixed(1) + ' pp share gap'
        : d.bank
          ? 'Decisive bank shot'
          : d.score === 0.5
            ? 'Level on health'
            : 'Armour gap · ' + Math.round(Math.abs(d.score - 0.5) * 200) + ' pp'
    $('#clip-why').textContent = reason + ' · ' + (d.ticks / HZ).toFixed(1) + ' s'
    $('#clip-head').title = d.pair
      .map((side) =>
        members(side)
          .map((s) => s.name + ' · ' + ammoNames[s.body.weapon])
          .join(' + '),
      )
      .join(' vs ')
    $('#lower').style.setProperty('--team', (d.score >= 0.5 ? a : other).color)
    $<HTMLButtonElement>('#earlier').disabled = i === 0
    $<HTMLButtonElement>('#later').disabled = i === archive.length - 1
    toggle(true)
  }
  function expand() {
    if (!replay || dialog.open) return
    dialog.append(card)
    dialog.showModal()
  }
  dialog.onclose = () => {
    $('#reel-slot').append(card)
    select(archive.length - 1)
  }
  $('#enlarge').onclick = expand
  $('#shrink').onclick = () => dialog.close()
  $('#earlier').onclick = () => {
    expand()
    select(index - 1)
  }
  $('#later').onclick = () => {
    expand()
    select(index + 1)
  }
  $('#clip-toggle').onclick = () => {
    expand()
    toggle(!running)
  }
  $('#reel canvas').onclick = () => (dialog.open ? toggle(!running) : expand())
  slider.oninput = () => {
    toggle(false)
    elapsed = slider.valueAsNumber
  }
  return {
    get state() {
      return replay?.state
    },
    get archive() {
      return archive.slice()
    },
    restore(clips: Duel[]) {
      archive.length = 0
      archive.push(...clips)
      select(archive.length - 1)
    },
    clear() {
      archive.length = 0
      replay = undefined
      score.hidden = $('#slow').hidden = true
      $('#clip-line').style.width = '0'
      for (const b of card.querySelectorAll('button')) b.disabled = true
      $('#clip-head').textContent = 'Scouting the opening matches…'
      $('#clip-why').textContent = $('#clip-gen').textContent = ''
      const ctx = canvas.getContext('2d')
      ctx?.resetTransform()
      ctx?.clearRect(0, 0, canvas.width, canvas.height)
    },
    add(d: Duel) {
      archive.push(d)
      if (!dialog.open && (!replay || index < 2)) select(archive.length - 1)
      $<HTMLButtonElement>('#later').disabled = index === archive.length - 1
    },
    open(game: Duel, i: number, summary?: string) {
      select(i, game)
      if (summary) {
        $('#cell-summary').textContent = summary
        $('#cell-summary').hidden = false
      } else $('#reel-name').textContent = 'Record upset'
      expand()
    },
    redraw() {
      if (replay) view.draw(replay.state, false, true, 0)
    },
    draw(dt: number) {
      if (!replay) return
      const length = replay.log.frames.length
      const slow =
        knockout &&
        elapsed > length - 34 &&
        elapsed < length &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches
      if ($('#slow').hidden === slow) $('#slow').hidden = !slow
      if (running) elapsed += dt * HZ * (slow ? 0.38 : dialog.open ? 1 : 2)
      if (elapsed > length + 30) {
        if (!dialog.open && index < archive.length - 1) select(archive.length - 1)
        else elapsed = 0
      }
      replay.seek(elapsed)
      if (!visible && !dialog.open) return
      updateScore()
      slider.value = String(replay.state.tick)
      $('#clip-line').style.width = (replay.state.tick / replay.log.frames.length) * 100 + '%'
      view.draw(replay.state, false, true, dt)
    },
  }
}
