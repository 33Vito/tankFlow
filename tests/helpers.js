export function stillBot(name = "STILL") {
	return {
		id: "still",
		name,
		title: "Fixture",
		motto: "do not move",
		color: "#9aa7b5",
		step() {
			return {
				move: "stay",
				fire: false,
				intent: { label: "hold", reason: "fixture", aimId: null, path: [] },
			};
		},
	};
}

export function laneShooter(name = "GUN") {
	return {
		id: "gun",
		name,
		title: "Fixture",
		motto: "shoot east",
		color: "#ff8a5b",
		step(view) {
			const target = view.enemies[0];
			return {
				move: "stay",
				face: "E",
				fire: true,
				intent: {
					label: "shoot",
					reason: "fixture lane",
					aimId: target ? target.id : null,
					path: [],
				},
			};
		},
	};
}
