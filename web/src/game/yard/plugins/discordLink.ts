import { takeDiscordReturn } from "@/app/discordReturn";
import { onDiscordPaid } from "@/game/discord/discordLink";
import { openDiscordLink } from "@/ui/discord/DiscordLinkDialog";
import { YARD_PLUGINS, type YardPlugin } from "../yardPlugins";

/**
 * Own-yard plugin for "Connect Discord": a player who just came back from
 * Discord's page (`app/discordReturn.ts`) sees the window with what became of
 * it, at once: they asked for it, and the yard's own pop-ups wait while a
 * window is open. The Shiny it pays moves the HUD's count.
 */
export const discordLinkPlugin: YardPlugin = (mounts) => {
  const stop = onDiscordPaid(() => void mounts.store.refresh());
  const back = takeDiscordReturn();
  if (back) openDiscordLink({ container: mounts.overlay.modal, back });
  return stop;
};

YARD_PLUGINS.push(discordLinkPlugin);
