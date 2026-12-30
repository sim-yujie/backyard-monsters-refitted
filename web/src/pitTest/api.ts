import { get, postJson } from "@/api/http";
import type { PitAttackStart } from "@/api/inferno";
import type { ApiEnvelope } from "@/api/types";
import type { FlingLog } from "@/game/combat/rules";
import type { KeptFloor } from "./floorLog";
import type { Counts } from "./setup";

/**
 * The Pit test page's three routes (`server/src/controllers/pitTest/pitTest.ts`):
 * local servers with `PIT_PLAYTEST=on` only, 404 anywhere else. They keep
 * nothing and ask for no sign-in; the page never sends one.
 */

const PREFIX = "/api/:apiVersion/dev/pit-test";

export interface FloorList extends ApiEnvelope {
  /** The damage that clears a floor, percent. */
  readonly win: number;
  readonly floors: readonly { readonly floor: number; readonly label: string }[];
}

export interface AttackBody {
  readonly floor: number;
  readonly kept: KeptFloor | null;
  readonly army: Counts;
  readonly levels: Counts;
  readonly room: number;
}

export interface Landed extends ApiEnvelope {
  readonly won: boolean;
  readonly damage: number;
  readonly kept: KeptFloor | null;
  readonly flung: Counts;
  readonly died: Counts;
  readonly refused: number;
}

export const loadFloors = (): Promise<FloorList> => get<FloorList>(`${PREFIX}/floors`);

export const startTest = (body: AttackBody): Promise<PitAttackStart> =>
  postJson<PitAttackStart>(`${PREFIX}/start`, { ...body });

export const landTest = (body: AttackBody & { readonly flinglog: FlingLog; readonly tick: number }): Promise<Landed> =>
  postJson<Landed>(`${PREFIX}/land`, { ...body });
