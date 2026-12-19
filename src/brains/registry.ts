import type { BrainFactory } from "../engine/types";
import { createBayes } from "./bayes";
import { createBlitz } from "./blitz";
import { createFlow } from "./flow";
import { createMini } from "./mini";
import { createPath } from "./path";
import { createPilot } from "./pilot";
import { createRoll } from "./roll";

export const FACTORIES: Record<string, BrainFactory> = {
  path: createPath,
  flow: createFlow,
  roll: createRoll,
  bayes: createBayes,
  blitz: createBlitz,
  mini: createMini,
  pilot: createPilot,
};

export const CATALOG = Object.values(FACTORIES).map((factory) => factory({ seed: 1, slot: 0, rng: () => 0.5 }).meta);

export const BRAIN_IDS = CATALOG.filter((m) => m.id !== "pilot").map((m) => m.id);
