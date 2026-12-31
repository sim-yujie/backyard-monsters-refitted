import { takeDiscordReturn } from "@/app/discordReturn";
import { onDiscordGoal } from "@/game/discord/discordLink";
import { takeRadioConnect } from "@/game/radio/radioTower";
import { openRadioWindow } from "@/ui/radio/RadioWindow";
import { openDiscordLink } from "@/ui/discord/DiscordLinkDialog";
import { YARD_PLUGINS, type YardPlugin } from "../yardPlugins";

/**
 * Own-yard plugin for "Connect Discord": a player who just came back from
 * Discord's page (`app/discordReturn.ts`) sees the window with what became of
 * it, at once: they asked for it, and the yard's own pop-ups wait while a
 * window is open. Who set out from the Radio Tower comes back to its window. The Shiny it pays moves the HUD's count.
 */
export const discordLinkPlugin: YardPlugin = (mounts) => {
  const stop = onDiscordGoal(() => void mounts.store.refresh());
  const back = takeDiscordReturn();
  // Without a return the tower's mark stays: the player may still be on their way.
  if (back && takeRadioConnect(back.state)) openRadioWindow({ container: mounts.overlay.modal, back });
  else if (back) openDiscordLink({ container: mounts.overlay.modal, back });
  return stop;
};

YARD_PLUGINS.push(discordLinkPlugin);
