/**
 * # THE SHIP SWITCH for the living yard and Yard view (owner, 5 Dec 2026)
 *
 * The owner first picks one of the painted looks (A-D) in their own dev game
 * (the dev-only picker, `devPicker.ts`). Until then players see NOTHING of
 * it: a production build has no living yard (no tint, lights, weather, ground
 * pieces or sounds), no Weather / Weather sounds rows in Settings, no Yard
 * view in the menu or on the idle warning, and downloads no ambient art or
 * sound.
 *
 * To ship, once the owner has picked:
 * 1. set `DEFAULT_TAKE_ID` in `takes/index.ts` to the picked take's id, and
 * 2. set {@link LIVING_YARD_SHIPPED} below to `true`.
 *
 * A development build (`npm run dev`) always has it all on, whatever this says.
 */
export const LIVING_YARD_SHIPPED = false as boolean;

/**
 * Whether the living yard, its Settings rows and Yard view exist in this
 * build: always in a development build, in production only once shipped.
 * Every entry point asks this (`YardScene`, `YardRenderer`, `yardView.ts`,
 * `AccountSettings.ts`).
 */
export const livingYardOn = (dev: boolean = import.meta.env.DEV, shipped: boolean = LIVING_YARD_SHIPPED): boolean =>
  dev || shipped;
