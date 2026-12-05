/**
 * Dev-only picker for Korath's 3D Breath of Fire takes (`?breath3d=today|a|b|c|d`).
 *
 * Production builds ALWAYS resolve to `"today"`, and every reference to the 3D takes and
 * their atlases is guarded behind `import.meta.env.DEV` so players download nothing extra
 * until the owner picks a take.
 */

export type Breath3dTakeId = "a" | "b" | "c" | "d";
export type Breath3dPick = "today" | Breath3dTakeId;

export const BREATH3D_TAKES: readonly Breath3dTakeId[] = ["a", "b", "c", "d"];

export function breath3dPickFrom(search: string, isDev: boolean = import.meta.env.DEV): Breath3dPick {
  if (!isDev) return "today";
  try {
    const value = new URLSearchParams(search).get("breath3d")?.toLowerCase();
    if (value && (BREATH3D_TAKES as readonly string[]).includes(value)) {
      return value as Breath3dTakeId;
    }
    return "today";
  } catch {
    return "today";
  }
}

export function breath3dPick(): Breath3dPick {
  if (!import.meta.env.DEV) return "today";
  try {
    return breath3dPickFrom(window.location.search, true);
  } catch {
    return "today";
  }
}
