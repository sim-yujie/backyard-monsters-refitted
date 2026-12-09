/**
 * The 3D champion sheets' switch. In the Modern look Gorgo, Fomor, Korath,
 * Krallen, Drull and Krampus are drawn from sheets rendered from rigged 3D
 * models (owner, 29 Nov 2026; Krampus all six levels 9 Dec 2026; `gorgo3dTrial.ts`, `fomor3dTrial.ts`, `korath3dTrial.ts`,
 * `krallen3dTrial.ts`, `drull3dTrial.ts`, `krampus3dTrial.ts`). `?champ3d=0`
 * in the address draws the painted Modern sheets instead, for comparing the
 * two. The Classic look draws Flash's sheets either way.
 */
const pageSearch = (): string => (typeof location === "undefined" ? "" : location.search);
let asked: { search: string; on: boolean } = { search: "", on: true };

/** Whether the 3D champion sheets are drawn: always, unless `search` (the page's query string) says `?champ3d=0`. */
export const champ3dOn = (search: string = pageSearch()): boolean => {
  if (search !== asked.search) asked = { search, on: new URLSearchParams(search).get("champ3d") !== "0" };
  return asked.on;
};
