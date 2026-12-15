import { builtins, registry } from '../brains/registry.ts'
import { formats, maps, drops } from '../engine/arena.ts'
import { ammoNames, bodyFor } from '../engine/traits.ts'
import { icon, badge } from './icons.ts'

export const modes = ['ecology', 'teams', 'arena', 'tournament', 'replay', 'lab', 'learn']
export const speeds = [0.5, 1, 2, 4, 8]
export const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!
export const button = (id: string, symbol: string, title: string) =>
  `<button id="${id}" class="square" aria-label="${title}" title="${title}">${icon(symbol)}</button>`

export function layout() {
  const options = (obj: Record<string, string>) =>
    Object.entries(obj)
      .map(([k, v]) => `<option value="${k}">${v}</option>`)
      .join('')
  const logo = $<HTMLLinkElement>('link[rel="icon"]').href
  $('#app').innerHTML = `
  <header><div class="wrap">
    <div class="brand"><img src="${logo}" alt="">tank<span>Flow</span></div>
    <nav>${modes.map((m) => `<button data-mode="${m}" ${m === 'teams' ? 'aria-label="Team Ecology" title="Team Ecology"' : ''}>${icon(m)}${m === 'ecology' ? 'Ecosystem' : m}</button>`).join('')}</nav>
    <div class="tools">${button('audio', 'muted', 'Enable sound')}<button id="share">${icon('share')} Share</button></div>
  </div></header>
  <main class="wrap">
    <section id="ecology" hidden></section>
    <section id="broadcast">
      <div class="heading">
        <h1>Arena</h1><span id="status"></span>
        <div id="timer">${icon('clock')} <time>00:00</time></div>
        <div class="settings">
          <div class="seed">Seed <b></b>${button('shuffle', 'shuffle', 'Random seed')}</div>
          <button id="setup">${icon('setup')}Match setup</button>
        </div>
      </div>
      <div class="arena-deck">
        <label>Mode<select id="format">${options(formats)}</select></label>
        <label>Map<select id="map">${options(maps)}</select></label>
        <div id="drops">${Object.entries(drops)
          .map(([k, v]) => `<button data-drop="${k}">${icon('bolt')}${v}</button>`)
          .join('')}</div>
      </div>
      <div id="objective"></div>
      <div class="stage">
        <div class="screen panel">
          <div class="field">
            <canvas data-testid="arena" aria-label="Live tank arena"></canvas>
            <div id="drop-call" hidden></div>
            <div id="banner" hidden><div>${icon('tournament')}<small>MATCH COMPLETE</small>
              <strong></strong><button class="primary" id="again"></button></div></div>
          </div>
          <div class="timeline" hidden>
            ${button('prev', 'prev', 'Previous frame')}${button('next', 'next', 'Next frame')}
            <input aria-label="Replay timeline" type="range" min="0" value="0"><output></output>
          </div>
          <div class="controls">
            ${button('play', 'pause', 'Pause')}${button('restart', 'restart', 'Restart match')}
            <div id="speed">${speeds.map((s) => `<button data-speed="${s}">${s}×</button>`).join('')}</div>
            <button id="mind" title="Toggle danger heatmap (M)">${icon('mind')}X-ray<i></i></button>
            <button id="follow" title="Follow living tanks">${icon('follow')}Follow<i></i></button>
            ${button('fullscreen', 'expand', 'Fullscreen')}
          </div>
        </div>
        <aside>
          <article class="panel roster"><h2>${icon('mind')}Lineup <small id="alive"></small></h2><div id="brains"></div></article>
          <article class="panel events"><h2>${icon('feed')}Match feed</h2><div id="events"></div></article>
        </aside>
      </div>
      <div class="shortcuts"><kbd>Space</kbd> Play / pause <kbd>M</kbd> X-ray <kbd>1–4</kbd> Speed <kbd>F</kbd> Fullscreen</div>
    </section>
    <section id="tournament" hidden></section>
    <section id="lab" hidden><div class="heading"><h1>Strategy Lab</h1>
      <button id="enter" class="primary">${icon('ecology')} Enter ecosystem</button><button id="fight" class="primary">${icon('play')} Load & fight</button></div>
      <div class="columns"><article class="panel"><h2>${icon('custom')} My Brain <button id="reset">Restore template</button></h2>
      <textarea spellcheck="false" autocapitalize="off" autocorrect="off" aria-label="JavaScript brain"></textarea><p id="error" role="alert"></p></article>
      <article class="panel instructions"><h2>${icon('lab')} Brain API</h2>
        <p>Write the body of <code>think(o, memory, helpers)</code>. Each decision lasts six ticks, or 100 ms of match time.</p>
        <p><code>o</code> contains self, enemies, maze, bullets, seed and tick. Save state on <code>memory</code> between decisions.</p>
        <p>Return throttle and turn from −1 to 1, a boolean fire command and a thought. Thought data is retained for compatibility and stays off the field.</p>
        <p>Enter ecosystem starts a fresh population with your code. Load & fight enters My Brain against your selected rivals, up to six. My Brain gets a Dart with 6 HP and piercing rail ammo. Use Match setup to change the lineup.</p>
        <p class="warning">Only run code you trust. JavaScript runs locally with network and origin access. If workers are unavailable it runs on the page, where an infinite loop can freeze the app. Code stays out of shared links.</p>
      </article></div>
    </section>
    <section id="learn" hidden><div class="heading"><h1>Strategy Ecology</h1><button id="back" class="primary">Watch ecosystem ${icon('arrow')}</button></div>
      <p>Every generation, short duels measure how each strategy fares against the others. Matrix cells show mean score from the fraction of armour remaining. Fitness weights each score by the opponent’s share. A species above the 50% mean grows before mutation. Every seven generations a mutant can enter.</p>
      <p>Try a shock, then predict which species will gain the most percentage points. A low Brier score rewards accurate confidence. Click a matrix cell to see a duel behind the numbers.</p>
      <p>Team Ecology pairs the six founders into three alliances. Every five generations the most common species pairs with the rarest, then the next most common with the next rarest. Each side scores on average armour left. Partners share the same fitness and keep their individual shares between drafts.</p>
      <p>Brawl rewards the last survivor. In King of the hill, hold the centre for ten seconds. Battle royale closes a damaging ring around the survivors. After 90 seconds, tied matches end in a draw. Arena events arrive every eight seconds after the first at four seconds. Drop an extra event to intervene.</p>
      <p>Mint arrows boost speed and reload, orange pools burn while lit, and paired purple gates teleport tanks. A shield absorbs three seconds of damage. Meteor circles warn of incoming strikes. Each species has three active volleys in Arena. Rebound can hit itself.</p>
      <p>X-ray shows nearby danger from tanks and shots. Every tenth of a second the brains see the same world and choose their next move.</p>
      <div class="guides">${builtins
        .map(
          (b) => `<article class="panel" style="--team:${b.color}">
        <h2>${badge(b.id)} ${b.name}</h2>
        <div class="kit">${bodyFor(b.id).hull} · ${bodyFor(b.id).maxHp} HP · ${ammoNames[bodyFor(b.id).weapon]}</div><b>${b.algorithm}</b><p>${b.description}</p></article>`,
        )
        .join('')}</div>
    </section>
  </main>
  <dialog><form id="config">
    <div class="heading"><h2>Match setup</h2><button type="button" id="close" aria-label="Close">${icon('close')}</button></div>
    <label>Seed<input type="number" min="0" max="4294967295" required></label>
    <p>Choose 2–7 brains</p>
    ${registry.map((b) => `<label style="--team:${b.color}"><input type="checkbox" value="${b.id}">${badge(b.id)}${b.name}<small>${b.algorithm}</small></label>`).join('')}
    <button class="primary">Start match ${icon('arrow')}</button>
  </form></dialog>
  <div id="toast" role="status" hidden></div>`
}
