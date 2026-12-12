import type { BaseLoadResponse, Resources } from "@/api/types";
import type { WastelandState } from "@/api/wasteland";
import type { WastelandLanded } from "@/api/wastelandAttack";
import type { FrostmawMoment } from "@/game/raid/frostmawLines";

/**
 * The hand-over from the yard to the Frozen Wasteland's map room
 * (`app/scenes/WastelandScene.ts`): the own yard's load (for the attack's
 * army and its checks, so the room need not load the yard again) and a word
 * to show on arrival (a Wasteland attack's landing). Taken once.
 */
export interface RoomEntry {
  readonly save: BaseLoadResponse | null;
  readonly notice: string | null;
  /** The Wasteland attack just landed (back from it), for Frostmaw's word on it (`frostmawVoice.ts`); absent otherwise. */
  readonly landed?: WastelandLanded | null;
  /** Whose map to open: null for the player's own, else the friend's they went to help. */
  readonly owner: number | null;
  /** The own pool and Shiny for a yard's View's top bar, when `save` is not handed over (back from a View). */
  readonly own?: { readonly resources: Resources | null; readonly credits?: number | undefined } | undefined;
  /** The yard to pick on arrival (back from its View), or null. */
  readonly pick?: string | null;
  /** DEV only (the layout check, pictures): a map to show instead of the server's, and the yard to pick on it. */
  readonly preview?: {
    readonly state: WastelandState;
    readonly pick: string | null;
    /** Frostmaw's line to say on arrival, staying till closed (his speaker box's layout check). */
    readonly say?: FrostmawMoment | null;
  };
}

let pending: RoomEntry | null = null;

export const handToRoom = (entry: RoomEntry): void => {
  pending = entry;
};

export const takeRoomEntry = (): RoomEntry | null => {
  const entry = pending;
  pending = null;
  return entry;
};
