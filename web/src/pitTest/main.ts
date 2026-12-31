import "@/polyfills";
import "@/ui/styles/tokens.css";
import "@/ui/styles/ui.css";
import "@/ui/styles/attack.css";
import "@/ui/styles/monsters.css";
import "@/ui/styles/skin.css";
import "@/ui/styles/kit.css";
import "@/ui/styles/kit-dialogs.css";
import "@/ui/styles/kit-popups.css";
import "@/ui/styles/kit-modes.css";
import "@/ui/styles/kit-leftovers.css";
import "@/ui/styles/inferno.css";
import "./pit-test.css";

import { applyFontChoice } from "@/ui/fontChoice";
import { applySkin } from "@/ui/skin";
import { installGameUiSounds } from "@/game/sound/sound";
import { startPitTest } from "./PitTestApp";

/**
 * The Pit test page (owner, 30 Dec 2026): fight any floor of the Cinder Pit with
 * a made-up player and army, on the local test game only, at `/pit-test`.
 *
 * A page of its own beside the game (`web/pit-test.html`), not a screen in it:
 * it never signs in, reads no session and starts none of the game's watches
 * (presence, idle, chat), so it changes nothing for whoever is signed in in
 * another tab, and a built game does not hold its code.
 */
if (!import.meta.env.DEV) throw new Error("The Pit test page is for the local test game only.");

applySkin();
applyFontChoice();
installGameUiSounds();

const host = document.querySelector<HTMLElement>("#game-root");
if (!host) throw new Error("Missing #game-root in pit-test.html");

const stop = startPitTest(host);
import.meta.hot?.dispose(() => stop());
