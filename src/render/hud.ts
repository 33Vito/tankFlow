import { brain } from '../brains/registry.ts'
import type { Decision } from '../brains/api.ts'
import { HP, HZ } from '../engine/physics.ts'
import type { State } from '../engine/physics.ts'
import { icon } from '../ui/icons.ts'
import { $ } from '../ui/layout.ts'

export const time = (tick: number) =>
  [Math.floor(tick / HZ / 60), Math.floor(tick / HZ) % 60].map((v) => String(v).padStart(2, '0')).join(':')

export function hud(s: State, decisions: Decision[]) {
  $('time').textContent = time(s.tick)
  $('#alive').textContent = s.tanks.filter((t) => t.hp).length + ' / ' + s.tanks.length + ' alive'
  const roster = $('#brains')
  const key = s.tanks.map((t) => t.id).join()
  if (roster.dataset.lineup !== key) {
    roster.dataset.lineup = key
    roster.innerHTML = s.tanks
      .map(({ id }) => {
        const b = brain(id)
        return `<div class="row" style="--team:${b.color}" title="${b.algorithm}" data-brain="${id}">
        <div class="avatar">${icon(id)}</div><div class="info"><div class="name">${b.name}<span></span></div>
        <div class="thought"></div></div></div>`
      })
      .join('')
  }
  s.tanks.forEach((t, i) => {
    const row = roster.children[i]
    row.classList.toggle('dead', !t.hp)
    const thought = row.querySelector('.thought')!
    const phrase = decisions[i].thought.caption
    const caption = t.hp
      ? t.id === 'custom'
        ? phrase
        : phrase.replace(/\b(cartographer|banker|coward|flocker|gambler|custom)\b/g, (id) => brain(id).name)
      : 'Eliminated · ' + t.kills + (t.kills === 1 ? ' kill' : ' kills')
    if (thought.textContent !== caption) thought.textContent = caption
    const hp = row.querySelector('span')!
    if (hp.dataset.hp !== String(t.hp)) {
      hp.dataset.hp = String(t.hp)
      hp.title = t.hp + ' / ' + HP + ' health'
      hp.innerHTML = t.hp ? '<i></i>'.repeat(t.hp) + '<i class="empty"></i>'.repeat(HP - t.hp) : 'OUT'
    }
  })
  const name = (id: string) => `<b style="color:${brain(id).color}">${brain(id).name}</b>`
  const kills = s.impacts.filter((e) => e.killed)
  const events = (kills.length ? kills : s.impacts.slice(-2))
    .reverse()
    .map(
      (e) =>
        `<div>${time(e.tick)}<span>${name(e.owner)} ${e.killed ? icon('arena') : 'hit'} ${e.owner === e.victim ? 'Self-hit' : name(e.victim)}</span></div>`,
    )
  events.push(`<div>00:00<span>Match started</span></div>`)
  const feed = $('#events')
  const keyFeed = events.join('')
  if (feed.dataset.key !== keyFeed) {
    feed.dataset.key = keyFeed
    feed.innerHTML = keyFeed
  }
}
