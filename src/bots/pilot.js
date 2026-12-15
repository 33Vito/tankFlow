import { DIRS } from "../sim/geo.js";

/**
 * Human slot. The UI passes getCommand, which returns a snapshot of keys.
 * @param {{ getCommand: () => { move: 'stay'|'N'|'E'|'S'|'W', fire: boolean } }} opts
 */
export function createPilot({ getCommand }) {
	return {
		id: "pilot",
		name: "YOU",
		title: "Seeker pilot",
		motto: "On-screen stick. Fire looses a homing round.",
		color: "#3db9ff",
		step(view) {
			const cmd = getCommand ? getCommand() : { move: "stay", fire: false };
			const move = cmd && DIRS[cmd.move] ? cmd.move : "stay";
			const fire = Boolean(cmd && cmd.fire);
			return {
				move,
				fire,
				intent: {
					label: fire ? "seeker" : move === "stay" ? "stick still" : `stick ${move}`,
					reason: "human on the stick, homing ammo",
					aimId: view.enemies[0] ? view.enemies[0].id : null,
					path: [],
				},
			};
		},
	};
}
