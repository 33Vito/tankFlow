import type { BrainFactory } from "../engine/types";

/** Placeholder brain. The match loop injects stick/keyboard commands for this slot. */
export const createPilot: BrainFactory = () => ({
  meta: {
    id: "pilot",
    name: "YOU",
    title: "Human pilot",
    algorithm: "Human",
    motto: "No overlay. You are the policy.",
    color: "#38bdf8",
    kitId: "pilot",
    lesson: "Pilot mode shows what the glass box looks like from inside a hull.",
  },
  think() {
    return {
      move: "stay",
      fire: false,
      thought: { intent: "Waiting for the stick.", state: "PILOT" },
    };
  },
});
