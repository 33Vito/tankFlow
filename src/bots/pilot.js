import { DIRS } from "../sim/geo.js";

/**
 * Human slot. The UI passes getCommand, which returns a snapshot of keys.
 * @param {{ getCommand: () => { move: 'stay'|'N'|'E'|'S'|'W', fire: boolean } }} opts
 */
export function createPilot({ getCommand }) {
	return {
		id: "pilot",
		name: "YOU",
		title: "Pilot",
		motto: "On-screen stick or WASD. Fire shoots.",
		color: "#7ec8ff",
		step(view) {
			const cmd = getCommand ? getCommand() : { move: "stay", fire: false };
			const move = cmd && DIRS[cmd.move] ? cmd.move : "stay";
			const fire = Boolean(cmd && cmd.fire);
			return {
				move,
				fire,
				intent: {
					label: fire ? "manual shot" : move === "stay" ? "stick still" : `stick ${move}`,
					reason: "human on the stick",
					aimId: null,
					path: [],
				},
			};
		},
	};
}
