import type { LabFxEntry } from "../kit";
import { LAB_FX as C1 } from "./C1";
import { LAB_FX as C2 } from "./C2";
import { LAB_FX as C3 } from "./C3";
import { LAB_FX as C4 } from "./C4";
import { LAB_FX as C5 } from "./C5";
import { LAB_FX as C6 } from "./C6";
import { LAB_FX as C7 } from "./C7";
import { LAB_FX as C8 } from "./C8";
import { LAB_FX as C9 } from "./C9";
import { LAB_FX as C10 } from "./C10";
import { LAB_FX as C11 } from "./C11";
import { LAB_FX as C12 } from "./C12";
import { LAB_FX as C13 } from "./C13";
import { LAB_FX as C14 } from "./C14";
import { LAB_FX as C17 } from "./C17";
import { LAB_FX as IC1 } from "./IC1";
import { LAB_FX as IC2 } from "./IC2";
import { LAB_FX as IC3 } from "./IC3";
import { LAB_FX as IC4 } from "./IC4";
import { LAB_FX as IC5 } from "./IC5";
import { LAB_FX as IC6 } from "./IC6";
import { LAB_FX as IC7 } from "./IC7";
import { LAB_FX as IC8 } from "./IC8";

/**
 * Every Lab ability's painted effect, by ability id (its monster's id): the
 * 15 surface abilities and the Infernal Lab's 8. Each is its own file,
 * `./<id>.ts`; one with no kit yet keeps today's look. Building an ability
 * means editing only its own file (and adding its sheet and tests), never
 * this table.
 */
export const LAB_FX_ABILITIES: readonly LabFxEntry[] = [
  C1,
  C2,
  C3,
  C4,
  C5,
  C6,
  C7,
  C8,
  C9,
  C10,
  C11,
  C12,
  C13,
  C14,
  C17,
  IC1,
  IC2,
  IC3,
  IC4,
  IC5,
  IC6,
  IC7,
  IC8,
];

const BY_ID: ReadonlyMap<string, LabFxEntry> = new Map(LAB_FX_ABILITIES.map((entry) => [entry.id, entry]));

/** The ability's effect, or undefined for a monster with no Lab ability. */
export const labFxAbility = (id: string): LabFxEntry | undefined => BY_ID.get(id);
