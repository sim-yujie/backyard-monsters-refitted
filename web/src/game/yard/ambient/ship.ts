/**
 * # THE SHIP SWITCH for the living yard and Daydream
 *
 * ON since beta 11 (owner, 9 Dec 2026): players get the living yard
 * (weather, ground life, weather sounds), the "Your yard" rows in Settings
 * (Look, Time, Weather, Weather sounds) and Daydream. The default look is
 * Buttercup (take A, `DEFAULT_TAKE_ID` in `takes/index.ts`) and the default
 * weather Auto (`weather.ts`). Normal play is always daytime; day and night
 * happen only inside Daydream (owner, 6 Dec 2026).
 *
 * Setting this back to `false` hides it all again from a production build
 * (no tint, weather, ground pieces or sounds, no Settings rows, no Daydream
 * bubble or idle offer, no ambient art or sound downloaded), as it was while
 * the owner tried the looks (5 to 9 Dec 2026).
 *
 * A development build (`npm run dev`) always has it all on, whatever this
 * says, and so does the layout check's own build (`VITE_LAYOUT_CHECK=1`).
 */
export const LIVING_YARD_SHIPPED = true as boolean;

/**
 * Whether the living yard, its Settings rows and Daydream exist in this
 * build: always in a development build, in production while shipped.
 * Every entry point asks this (`YardScene`, `YardRenderer`, `yardView.ts`,
 * `AccountSettings.ts`).
 */
export const livingYardOn = (
  dev: boolean = import.meta.env.DEV || import.meta.env.VITE_LAYOUT_CHECK === "1",
  shipped: boolean = LIVING_YARD_SHIPPED,
): boolean => dev || shipped;
