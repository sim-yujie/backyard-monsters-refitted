import type { BaseLoadResponse, Resources } from "@/api/types";
import type { WastelandState } from "@/api/wasteland";

/**
 * The hand-over from the yard to the Frozen Wasteland's map room
 * (`app/scenes/WastelandScene.ts`): the own yard's load (for the attack's
 * army and its checks, so the room need not load the yard again) and a word
 * to show on arrival (a Wasteland attack's landing). Taken once.
 */
export interface RoomEntry {
  readonly save: BaseLoadResponse | null;
  readonly notice: string | null;
  /**
   * The room always shows the player's OWN map (owner, 16 Dec 2026: "Don't let players see other players'
   * Frozen Wasteland"). Non-null: the friend whose called yard's card to open over it (back from that yard's View).
   */
  readonly owner: number | null;
  /** The own pool and Shiny for a yard's View's top bar, when `save` is not handed over (back from a View). */
  readonly own?: { readonly resources: Resources | null; readonly credits?: number | undefined } | undefined;
  /** The own map's yard to pick on arrival (back from its View), or null; ignored with a friend's `owner`. */
  readonly pick?: string | null;
  /** DEV only (the layout check, pictures): a map to show instead of the server's, and the yard to pick on it. */
  readonly preview?: { readonly state: WastelandState; readonly pick: string | null };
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

/**
 * What the room opens on, over the own map: an own yard's card to pick, or a friend's called yard's card
 * (`friend`, their userid). Never a friend's map.
 */
export const roomOpening = (entry: RoomEntry | null): { readonly pick: string | null; readonly friend: number | null } =>
  entry && entry.owner !== null ? { pick: null, friend: entry.owner } : { pick: entry?.pick ?? null, friend: null };
