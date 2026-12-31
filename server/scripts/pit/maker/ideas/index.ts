import type { Design, Idea } from "../board.js";
import { bait } from "./bait.js";
import { bastions } from "./bastions.js";
import { camps } from "./camps.js";
import { chain } from "./chain.js";
import { cross } from "./cross.js";
import { decoy } from "./decoy.js";
import { fork } from "./fork.js";
import { gatehouse } from "./gatehouse.js";
import { islands } from "./islands.js";
import { keep } from "./keep.js";
import { longFort } from "./longFort.js";
import { maze } from "./maze.js";
import { minefield } from "./minefield.js";
import { palace } from "./palace.js";
import { pyramid } from "./pyramid.js";
import { road } from "./road.js";
import { shield } from "./shield.js";
import { spiral } from "./spiral.js";
import { terraces } from "./terraces.js";
import { thinSide } from "./thinSide.js";
import { vaults } from "./vaults.js";
import { wedge } from "./wedge.js";
import { wings } from "./wings.js";

export const IDEAS: readonly Idea[] = [bait, shield, fork, vaults, cross, spiral, camps, road, maze, keep, bastions, decoy, thinSide, minefield, islands, terraces, wedge, longFort, wings, pyramid, chain, palace, gatehouse];

export interface Named { readonly idea: Idea; readonly design: Design }

/** Every design, by its full name `idea/design`. */
export const DESIGNS: ReadonlyMap<string, Named> = new Map(IDEAS.flatMap((idea) => idea.designs.map((design) => [`${idea.name}/${design.name}`, { idea, design }] as const)));
