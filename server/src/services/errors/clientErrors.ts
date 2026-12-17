import type { EntityManager } from "@mikro-orm/postgresql";

import type { ClientErrorsBody } from "../../schemas/ClientErrorSchemas.js";
import type { ErrorReporter } from "../../utils/errorCapture.js";
import { noteErrors } from "../stats/activity.js";
import { isBrowserNoise } from "./errorNoise.js";
import { errorLevelOf } from "./errorSort.js";
import { cleanMessage, cleanPlace, cleanStack, errorFingerprint } from "./errorText.js";
import { recordErrors, type ErrorEntry } from "./errorStore.js";

/**
 * One batch of browser errors from the web client, cleaned
 * (`errorText.ts`), merged by kind, and stored (`errorStore.ts`) with its
 * sender: account number and name when signed in, and address, all read by
 * the controller from the request itself, never from the body. Returns how
 * many kinds were kept.
 */
export const acceptClientErrors = async (
  em: EntityManager,
  body: ClientErrorsBody,
  sender: Omit<ErrorReporter, "at">,
  now: Date = new Date()
): Promise<number> => {
  const reporter: ErrorReporter = { ...sender, at: now };
  const byKind = new Map<string, ErrorEntry>();
  let occurrences = 0;
  for (const item of body.errors) {
    const message = cleanMessage(item.kind === "rejection" ? `Unhandled rejection: ${item.message}` : item.message);
    const place = cleanPlace(item.place);
    // Browser add-ons and the player's own browser settings, not the game.
    if (isBrowserNoise(message, place, item.stack)) continue;
    const fingerprint = errorFingerprint("browser", message, place);
    // A graphics fallback the game handled is recorded as info, not counted as an error (owner, 17 Dec 2026).
    const level = errorLevelOf(item.kind, message);
    if (level === "error") occurrences += item.count;
    const known = byKind.get(fingerprint);
    byKind.set(
      fingerprint,
      known
        ? { ...known, count: known.count + item.count }
        : {
            source: "browser",
            fingerprint,
            message,
            place,
            stack: cleanStack(item.stack),
            count: item.count,
            at: now,
            gameVersion: body.gameVersion,
            screen: body.screen,
            userid: sender.userid,
            level,
            reporters: [reporter],
          }
    );
  }
  if (byKind.size === 0) return 0;
  if (occurrences > 0) noteErrors("browser", occurrences, now.getTime());
  return recordErrors(em, [...byKind.values()]);
};
