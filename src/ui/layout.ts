import { builtins, registry } from '../brains/registry.ts'
import { icon } from './icons.ts'

export const modes = ['arena', 'tournament', 'replay', 'lab', 'learn']
export const speeds = [0.5, 1, 2, 4, 8]
export const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!
export const button = (id: string, symbol: string, title: string) =>
  `<button id="${id}" class="square" aria-label="${title}" title="${title}">${icon(symbol)}</button>`

export function layout() {
  $('#app').innerHTML = `
  <header><div class="wrap">
    <div class="brand"><img src="./tank.svg" alt="">tank<span>Flow</span></div>
    <nav>${modes.map((m) => `<button data-mode="${m}">${icon(m)}${m}</button>`).join('')}</nav>
    <div class="tools">${button('audio', 'muted', 'Enable sound')}<button id="share">${icon('share')} Share</button></div>
  </div></header>
  <main class="wrap">
    <section id="broadcast">
      <div class="heading">
        <h1>Glass-Box Arena</h1><span id="status"></span>
        <div id="timer">${icon('clock')} <time>00:00</time></div>
        <div class="settings">
          <div class="seed">Seed <b></b>${button('shuffle', 'shuffle', 'Random seed')}</div>
          <button id="setup">${icon('setup')}Match setup</button>
        </div>
      </div>
      <div class="stage">
        <div class="screen panel">
          <div class="field">
            <canvas data-testid="arena" aria-label="Live tank arena"></canvas>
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
            <button id="mind" title="Toggle Mind View (M)">${icon('mind')}Mind View<i></i></button>
            <button id="follow" title="Follow living tanks">${icon('follow')}Follow<i></i></button>
            ${button('fullscreen', 'expand', 'Fullscreen')}
          </div>
        </div>
        <aside>
          <article class="panel roster"><h2>${icon('mind')}Brain feed <small id="alive"></small></h2><div id="brains"></div></article>
          <article class="panel events"><h2>${icon('feed')}Match feed</h2><div id="events"></div></article>
        </aside>
      </div>
      <div class="shortcuts"><kbd>Space</kbd> Play / pause <kbd>M</kbd> Mind View <kbd>1–4</kbd> Speed <kbd>F</kbd> Fullscreen</div>
    </section>
    <section id="tournament" hidden></section>
    <section id="lab" hidden><div class="heading"><h1>Strategy Lab</h1>
      <button id="fight" class="primary">${icon('play')} Load & fight</button></div>
      <div class="columns"><article class="panel"><h2>${icon('custom')} My Brain <button id="reset">Restore template</button></h2>
      <textarea spellcheck="false" aria-label="JavaScript brain"></textarea><p id="error" role="alert"></p></article>
      <article class="panel instructions"><h2>${icon('lab')} Brain API</h2>
        <p>Write the body of <code>think(o, memory, helpers)</code>. Each decision lasts six ticks, or 100 ms of match time.</p>
        <p><code>o</code> contains self, enemies, maze, bullets, seed and tick. Save state on <code>memory</code> between decisions.</p>
        <p>Return throttle and turn from −1 to 1, a boolean fire command and a thought. Overlays can be path, ray, heat, circle or target.</p>
        <p>Load & fight enters My Brain against your selected rivals, up to four. Use Match setup to change the lineup.</p>
        <p class="warning">Only run code you trust. JavaScript runs locally via new Function in a worker with network access. It can read origin data. The 12 ms budget and a termination timer are performance guards, not security boundaries. Code stays out of shared links.</p>
      </article></div>
    </section>
    <section id="learn" hidden><div class="heading"><h1>Read the arena</h1><button id="back" class="primary">Watch arena ${icon('arrow')}</button></div>
      <p>Five health segments per tank. Three shots in flight per tank. A reflected shot can hit its owner. Last survivor wins, or the match ends in a draw at 90 seconds.</p>
      <p>Mind View draws predictions from each strategy. Every tenth of a second the brains see the same world and choose their next move.</p>
      <div class="guides">${builtins
        .map(
          (b) => `<article class="panel" style="--team:${b.color}">
        <h2>${icon(b.id)} ${b.name}</h2><b>${b.algorithm}</b><p>${b.description}</p></article>`,
        )
        .join('')}</div>
    </section>
  </main>
  <dialog><form id="config">
    <div class="heading"><h2>Match setup</h2><button type="button" id="close" aria-label="Close">${icon('close')}</button></div>
    <label>Seed<input type="number" min="0" max="4294967295" required></label>
    <p>Choose 2–5 brains</p>
    ${registry.map((b) => `<label style="--team:${b.color}"><input type="checkbox" value="${b.id}">${icon(b.id)}${b.name}<small>${b.algorithm}</small></label>`).join('')}
    <button class="primary">Start match ${icon('arrow')}</button>
  </form></dialog>
  <div id="toast" role="status" hidden></div>`
}
