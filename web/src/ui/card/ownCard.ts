import { modalLayer } from "@/ui/events/WhatsNewDialog";
import { openYourCard, type YourCardWindow } from "./YourCardWindow";

/**
 * The one way the HUD opens the player's own "Your card" (beta 12): today
 * from the Account menu's top row. The owner may want the HUD chip itself to
 * open it (desk cards-chip1); then the chip's click calls this too.
 */
export const openOwnCard = (userid: number): YourCardWindow => openYourCard({ container: modalLayer(), userid });
