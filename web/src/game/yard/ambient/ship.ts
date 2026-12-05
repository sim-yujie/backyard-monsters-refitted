/**
 * # THE SHIP SWITCH for the living yard and Yard view (owner, 5 Dec 2026)
 *
 * The owner first tries the looks (Plain, A, B, D), times and weathers in
 * their own dev game (Settings or the dev-only chip, `ui/YardLookPicker.ts`).
 * Until they pick a default, players see NOTHING of it: a production build
 * has no living yard (no tint, weather, ground pieces or sounds), no "Your
 * yard" rows in Settings (Look, Time, Weather, Weather sounds), no Yard view
 * in the menu or on the idle warning, and downloads no ambient art or sound.
 *
 * To ship, once the owner has picked:
 * 1. set `DEFAULT_TAKE_ID` in `takes/index.ts` to the default take's id, and
 * 2. set {@link LIVING_YARD_SHIPPED} below to `true`.
 *
 * A development build (`npm run dev`) always has it all on, whatever this
 * says, and so does the layout check's own build (`VITE_LAYOUT_CHECK=1`, so
 * the check measures the Settings rows); a release build never sets that.
 */
export const LIVING_YARD_SHIPPED = false as boolean;

/**
 * Whether the living yard, its Settings rows and Yard view exist in this
 * build: always in a development build, in production only once shipped.
 * Every entry point asks this (`YardScene`, `YardRenderer`, `yardView.ts`,
 * `AccountSettings.ts`).
 */
export const livingYardOn = (
  dev: boolean = import.meta.env.DEV || import.meta.env.VITE_LAYOUT_CHECK === "1",
  shipped: boolean = LIVING_YARD_SHIPPED,
): boolean => dev || shipped;
