/**
 * Public bot contract. A competitor is a factory that returns this shape.
 *
 * @typedef {'N'|'E'|'S'|'W'} Dir
 *
 * @typedef {object} PublicTank
 * @property {string} id
 * @property {string} name
 * @property {string} color
 * @property {number} x
 * @property {number} y
 * @property {Dir} dir
 * @property {number} hp
 * @property {number} maxHp
 * @property {number} cooldown
 * @property {number} score
 * @property {number} scrambled
 * @property {number} overcharge
 * @property {string} ammo
 * @property {number} scale
 * @property {string} weapon
 *
 * @typedef {object} PublicBullet
 * @property {string} ownerId
 * @property {number} x
 * @property {number} y
 * @property {Dir} dir
 * @property {string} [kind]
 *
 * @typedef {object} BotView
 * @property {PublicTank} self
 * @property {PublicTank[]} enemies
 * @property {PublicBullet[]} bullets
 * @property {{x:number,y:number,ownerId:string}[]} mines
 * @property {{x:number,y:number}[]} crates
 * @property {number[][]} grid
 * @property {number} width
 * @property {number} height
 * @property {number} tick
 * @property {string} mode
 * @property {number} stormInset
 * @property {() => number} rng  0..1 exclusive, private to this bot
 *
 * @typedef {object} BotIntent
 * @property {string} label  short chip on the tank
 * @property {string} reason one sentence for the feed
 * @property {string | null} aimId
 * @property {{x:number,y:number}[]} path
 *
 * @typedef {object} BotAction
 * @property {Dir | 'stay'} move
 * @property {Dir} [face]
 * @property {boolean} fire
 * @property {BotIntent} intent
 *
 * @typedef {object} Bot
 * @property {string} id  catalog id, stable
 * @property {string} name  display name
 * @property {string} title
 * @property {string} motto
 * @property {string} color
 * @property {(view: BotView) => BotAction} step
 *
 * @typedef {(opts: { seed: number, slot: number, rng: () => number, getCommand?: Function }) => Bot} BotFactory
 */

export {};
