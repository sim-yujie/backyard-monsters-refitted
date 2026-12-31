import { setInfernoNext } from "@/game/inferno/infernoNext";

/*
 * Runs before every vitest file (`vite.config.ts` `test.setupFiles`).
 *
 * The Inferno's next part (beta 12's bigger yard, Brimstone runes, the 1,500
 * Compound, the Cinder Pit and Gobbard) is open for every test, as the server's
 * test preload turns `INFERNO_NEXT` on, so the beta 12 tests keep testing it.
 * The page starts with it closed until a load says otherwise; the switch's own
 * tests close it themselves (`game/inferno/infernoNext.test.ts`).
 */
setInfernoNext(true);
