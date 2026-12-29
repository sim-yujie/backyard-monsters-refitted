import type { Design, Idea } from "../board.js";
import { bait } from "./bait.js";
import { bastions } from "./bastions.js";
import { camps } from "./camps.js";
import { cross } from "./cross.js";
import { decoy } from "./decoy.js";
import { fork } from "./fork.js";
import { keep } from "./keep.js";
import { maze } from "./maze.js";
import { minefield } from "./minefield.js";
import { road } from "./road.js";
import { shield } from "./shield.js";
import { spiral } from "./spiral.js";
import { thinSide } from "./thinSide.js";
import { vaults } from "./vaults.js";

export const IDEAS: readonly Idea[] = [bait, shield, fork, vaults, cross, spiral, camps, road, maze, keep, bastions, decoy, thinSide, minefield];

export interface Named { readonly idea: Idea; readonly design: Design }

/** Every design, by its full name `idea/design`. */
export const DESIGNS: ReadonlyMap<string, Named> = new Map(IDEAS.flatMap((idea) => idea.designs.map((design) => [`${idea.name}/${design.name}`, { idea, design }] as const)));
