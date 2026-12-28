import type { EntityManager as CoreEntityManager } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";

import { discordLinkSetup } from "../../config/DiscordLinkConfig.js";
import type { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { DISCORD_GOAL } from "../../game-data/goals.js";
import { linkView } from "../discordLink/link.js";
import { eventPlayerOf } from "../events/eventPlayer.js";
import { readOnboarding } from "../onboarding/state.js";

/**
 * Whether Goals offers "Fan-Tastic: Connect your Discord": Connect Discord is
 * switched on, the tutorial is over (Flash waited for it too, `QUESTS.as:1630`),
 * and connecting would earn this player the Shiny. A player whose Discord
 * account earned it for another game account is not offered it.
 */
export const discordGoalOffered = async (em: CoreEntityManager, user: User, save: Save): Promise<boolean> => {
  if (save.type !== BaseType.MAIN || discordLinkSetup().config === null) return false;
  if (readOnboarding(save).goals[DISCORD_GOAL]?.done !== undefined || !eventPlayerOf(save).tutorialDone) return false;
  const view = await linkView(em as EntityManager, user);
  return view !== null && view.available && !view.linked && view.shiny > 0;
};
