/**
 * Which Breath of Fire Korath has in the Modern look (owner, 5 Dec 2026, desk korath-c-players: "Yes, C replaces
 * today's jet in Modern"): Take C, the Inferno Plume, for every player. The Classic look keeps the painted jet.
 *
 * A dev build (the owner's test game) can still pick another with `?breath3d=today|a|b|c|d` ("today" is the
 * painted jet). A production build ALWAYS resolves to `"c"`, and takes A, B and D are reached only behind
 * `import.meta.env.DEV`, so players download none of them.
 */

export type Breath3dTakeId = "a" | "b" | "c" | "d";
export type Breath3dPick = "today" | Breath3dTakeId;

export const BREATH3D_TAKES: readonly Breath3dTakeId[] = ["a", "b", "c", "d"];

/** The players' take, and a dev build's when its address asks for none. */
export const PLAYERS_BREATH3D: Breath3dTakeId = "c";

export function breath3dPickFrom(search: string, isDev: boolean = import.meta.env.DEV): Breath3dPick {
  if (!isDev) return PLAYERS_BREATH3D;
  try {
    const value = new URLSearchParams(search).get("breath3d")?.toLowerCase();
    if (value === "today") return "today";
    if (value && (BREATH3D_TAKES as readonly string[]).includes(value)) {
      return value as Breath3dTakeId;
    }
    return PLAYERS_BREATH3D;
  } catch {
    return PLAYERS_BREATH3D;
  }
}

export function breath3dPick(): Breath3dPick {
  if (!import.meta.env.DEV) return PLAYERS_BREATH3D;
  try {
    return breath3dPickFrom(window.location.search, true);
  } catch {
    return PLAYERS_BREATH3D;
  }
}
