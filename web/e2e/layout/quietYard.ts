/**
 * The living yard held still under the check (9 Dec 2026). The check measures
 * windows, not the yard, but its browser draws the yard on the processor (no
 * graphics card) every frame. Once the living yard shipped with Buttercup as
 * the default look (a79c4b395), the yard behind every window was hundreds of
 * swaying painted tufts and flowers with butterflies and birds: on CI each
 * screen took 13-15 minutes instead of 4-6, ordinary clicks timed out waiting
 * for a button to hold still, and the run hit its 40-minute limit. So each
 * page starts with the player's own choices a player can make in Settings:
 * "Reduce effects" on (no ground life or critters, `ambientDetail` "still"),
 * the code-drawn Light look (no painted art to fetch) and Clear weather (no
 * rain or snow, whatever the date). The living yard, its Settings rows and
 * Daydream all stay, so the check still measures them. The keys and values
 * are checked against the game's own in src/game/yard/ambient/layoutCheckQuiet.test.ts.
 */
export const YARD_QUIET: Readonly<Record<string, string>> = {
  // web/src/game/attack/juice.ts REDUCE_EFFECTS_KEY
  "bymr.reduceEffects": "1",
  // web/src/game/yard/ambient/yardChoice.ts LOOK_KEY ("placeholder" is Light)
  "bymr.yardLook": "placeholder",
  // web/src/game/yard/ambient/weather.ts WEATHER_KEY
  "bymr.yardWeather": "clear",
};

/**
 * web/src/game/smooth/smoothMarks.ts SMOOTH_KEY (patch 11.6). The check's yard is drawn on the
 * processor and is slow by nature, so the smoothness guard would lower the look and show its note
 * over the windows being measured. Each page starts as for a player who set both the Weather and
 * the Quality back themselves this week, which the guard leaves alone.
 */
export const SMOOTH_GUARD_KEY = "bymr.smoothGuard";

export const quietYard = (quiet: { readonly keys: Readonly<Record<string, string>>; readonly smoothKey: string }): void => {
  try {
    for (const [key, value] of Object.entries(quiet.keys)) window.localStorage.setItem(key, value);
    const now = Date.now();
    window.localStorage.setItem(quiet.smoothKey, JSON.stringify({ keptWeather: now, keptQuality: now }));
  } catch {
    // No storage: the yard draws as it would for a player.
  }
};
