import { brain } from '../brains/registry.ts'
import { HZ } from '../engine/physics.ts'
import type { State } from '../engine/physics.ts'
import { drops } from '../engine/arena.ts'
import { ammoNames } from '../engine/traits.ts'
import { icon, badge } from '../ui/icons.ts'
import { $ } from '../ui/layout.ts'

export const time = (tick: number) =>
  [Math.floor(tick / HZ / 60), Math.floor(tick / HZ) % 60].map((v) => String(v).padStart(2, '0')).join(':')

export function hud(s: State) {
  const call = $('#drop-call')
  const d = s.lastDrop
  call.hidden = !d || s.tick - d.tick > 150
  if (!call.hidden && d)
    call.textContent = drops[d.kind] + (d.recipient ? ' · ' + brain(d.recipient).name : '')
  $('time').textContent = time(s.tick)
  $('#alive').textContent = s.tanks.filter((t) => t.hp).length + ' / ' + s.tanks.length + ' alive'
  const roster = $('#brains')
  const key = s.arena.format + s.tanks.map((t) => t.id).join()
  if (roster.dataset.lineup !== key) {
    roster.dataset.lineup = key
    roster.innerHTML = s.tanks
      .map(({ id, weapon, hull }) => {
        const b = brain(id)
        return `<div class="row" style="--team:${b.color}" title="${b.algorithm}" data-brain="${id}">
        <div class="avatar">${badge(id)}</div><div class="info"><div class="name">${b.name}<span></span></div>
        <div class="algorithm">${hull} · ${ammoNames[weapon]} <b></b></div></div></div>`
      })
      .join('')
  }
  s.tanks.forEach((t, i) => {
    const row = roster.children[i]
    row.classList.toggle('dead', !t.hp)
    if (s.arena.format === 'crown')
      row.querySelector('b')!.textContent = ' · ' + (t.points / 60).toFixed(1) + 's'
    const hp = row.querySelector('span')!
    if (hp.dataset.hp !== String(t.hp)) {
      hp.dataset.hp = String(t.hp)
      hp.title = t.hp + ' / ' + t.maxHp + ' health'
      hp.innerHTML = t.hp ? '<i></i>'.repeat(t.hp) + '<i class="empty"></i>'.repeat(t.maxHp - t.hp) : 'OUT'
    }
  })
  const name = (id: string) =>
    id === 'terrain' ? 'Hazard' : `<b style="color:${brain(id).color}">${brain(id).name}</b>`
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
