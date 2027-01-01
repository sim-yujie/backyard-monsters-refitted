import { Status } from "../enums/StatusCodes.js";
import { ClientSafeError } from "../middleware/clientSafeError.js";
import type { EconomyViolation } from "../services/base/economy/auditEconomySave.js";
import type { CombatViolation } from "../game-rules/combat/index.js";
import type { RelocateRefusal } from "../services/maproom/v2/relocateRules.js";
import { movePriceText, type MovePayment, storageBelowText } from "../game-rules/maproom/movePrice.js";
import type { RandomMoveRefusal } from "../services/maproom/v2/randomMoveRules.js";
import type { TakeoverRefusal } from "../services/maproom/v2/takeoverRules.js";

/**
 * Creates a new instance of `ClientSafeError` with the specified properties.
 *
 * @returns A new `ClientSafeError` instance.
 */
export const authFailureErr = () =>
  new ClientSafeError({
    message: "Could not authenticate",
    status: Status.UNAUTHORIZED,
    data: {},
    isClientFriendly: true,
  });

export const tokenAuthFailureErr = () =>
  new ClientSafeError({
    message: "Could not authenticate with user token",
    status: Status.UNAUTHORIZED,
    data: { reason: "signedOut" },
    isClientFriendly: true,
  });

/**
 * A signed-in route asked without a live session: no token, or one a newer
 * sign-in replaced, or a banned player's. `reason: "signedOut"` tells the
 * web client to stop asking and show the sign-in screen once (beta 10,
 * server fix 1), unlike the Discord checks' own 401s.
 */
export const signedOutErr = () =>
  new ClientSafeError({
    message: "Could not authenticate",
    status: Status.UNAUTHORIZED,
    data: { reason: "signedOut" },
    isClientFriendly: true,
  });

export const emailPasswordErr = () =>
  new ClientSafeError({
    message:
      "Your login credentials are incorrect. Please check and try again. If you forgot your password, you can reset it by clicking on forgot password.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

/**
 * The username is taken, compared without case (issue #213). `reason` travels
 * in `data` so the sign-up form can mark the username field.
 */
export const usernameUniqueErr = () =>
  new ClientSafeError({
    message: "An account with this username already exists.",
    status: Status.CONFLICT,
    data: { reason: "usernameTaken" },
    isClientFriendly: true,
  });

export const emailUniqueErr = () =>
  new ClientSafeError({
    message: "An account with this email address already exists.",
    status: Status.CONFLICT,
    data: { reason: "emailTaken" },
    isClientFriendly: true,
  });

/**
 * A sign-up whose fields break the account rules (issue #213): a clean 400
 * naming the first broken rule and its field, where a raw zod error used to
 * answer 500. The message is one of the shared `AccountMessage`s.
 */
export const invalidAccountErr = (message: string, field: string) =>
  new ClientSafeError({
    message,
    status: Status.BAD_REQUEST,
    data: { reason: "invalidAccount", field },
    isClientFriendly: true,
  });

/**
 * The sign-up's Turnstile token was missing, expired, already used or refused
 * by Cloudflare (issue #213). The form fetches a fresh one and the player can
 * try again.
 */
export const botCheckFailedErr = () =>
  new ClientSafeError({
    message: "We couldn't confirm you're a person. Please complete the check and try again.",
    status: Status.BAD_REQUEST,
    data: { reason: "botCheckFailed" },
    isClientFriendly: true,
  });

/**
 * Cloudflare could not be asked about the sign-up's Turnstile token, or the
 * server's secret key is wrong (issue #213). No account is made.
 */
export const botCheckUnavailableErr = () =>
  new ClientSafeError({
    message: "We couldn't run the sign-up check just now. Please try again in a minute.",
    status: Status.SERVICE_UNAVAILABLE,
    data: { reason: "botCheckUnavailable" },
    isClientFriendly: true,
  });

/**
 * A real game action while the in-game picture check waits (owner,
 * 12 Dec 2026, decision 4; `services/user/checkGate.ts`): attacks, building,
 * upgrades, training and collecting pause until it is solved. The web client
 * reads `reason: "checkFirst"`, shows these words and opens the check again.
 * 409, not 401 or 403: the player stays signed in.
 */
export const solveCheckFirstErr = () =>
  new ClientSafeError({
    message: "Solve the picture check first.",
    status: Status.CONFLICT,
    data: { reason: "checkFirst" },
    isClientFriendly: true,
  });

/**
 * A sign-in refused because the browser says a script drives it
 * (`services/user/scriptFlag.ts`, owner 12 Dec 2026, decisions 6 and 7).
 * Deliberately says nothing about why: it reads as any failed load, with no
 * `reason` for a script to look for.
 */
export const genericLoadErr = () =>
  new ClientSafeError({
    message: "Something went wrong loading the game. Please try again later.",
    status: Status.BAD_REQUEST,
    data: {},
    isClientFriendly: true,
  });

/** A bug report field the player can fix (`services/bugReports`): a 400 naming it. */
export const invalidBugReportErr = (message: string, field: string) =>
  new ClientSafeError({
    message,
    status: Status.BAD_REQUEST,
    data: { reason: "invalidBugReport", field },
    isClientFriendly: true,
  });

/**
 * Too many wrong passwords for one email from one address in a row
 * (security audit 2026-10-29, L2). The pause is short and the same whether or
 * not the email has an account (`services/auth/loginBackoff.ts`).
 */
export const loginBackoffErr = (retryAfterSeconds: number) => {
  const minutes = Math.ceil(retryAfterSeconds / 60);
  return new ClientSafeError({
    message: `Too many wrong passwords for this email. Please wait ${minutes} minute${minutes === 1 ? "" : "s"} and try again, or reset your password.`,
    status: Status.TOO_MANY_REQUESTS,
    data: { reason: "loginBackoff", retryAfter: retryAfterSeconds },
    isClientFriendly: true,
  });
};

/** The daily cap on bug reports (`config/BugReportConfig.ts`) is reached. Nothing is saved. */
export const bugReportLimitErr = (perDay: number) =>
  new ClientSafeError({
    message: `Thanks for all your reports! You can send ${perDay} a day, so please try again tomorrow.`,
    status: Status.TOO_MANY_REQUESTS,
    data: { reason: "bugReportLimit" },
    isClientFriendly: true,
  });

/** Cloudflare could not be asked about a signed-out bug report's Turnstile token. Nothing is saved. */
export const bugReportCheckUnavailableErr = () =>
  new ClientSafeError({
    message: "We couldn't run the check that you're a person just now. Please try again in a minute.",
    status: Status.SERVICE_UNAVAILABLE,
    data: { reason: "botCheckUnavailable" },
    isClientFriendly: true,
  });

export const usernameCooldownErr = (nextChangeAt: Date) =>
  new ClientSafeError({
    message: `You can only change your username once every 6 months. You can change it again on ${nextChangeAt.toUTCString()}.`,
    status: Status.CONFLICT,
    data: { nextChangeAt: nextChangeAt.toISOString() },
    isClientFriendly: true,
  });

/**
 * An avatar change naming a picture that is not one of the twelve critters
 * (issue #175, `game-data/avatars.ts`). `reason` travels in `data` for the web
 * client, as the yard routes' refusals do.
 */
export const unknownAvatarErr = () =>
  new ClientSafeError({
    message: "That avatar is not one you can pick.",
    status: Status.BAD_REQUEST,
    data: { reason: "unknownAvatar" },
    isClientFriendly: true,
  });

/**
 * A save for a base whose row is no longer there (`services/base/missingBase.ts`):
 * a camp that regrew, an outpost moved or taken, an owner deleted. Expected,
 * not a server fault, and a retry cannot help: `reason: "baseGone"` says so,
 * and `cause` says which.
 *
 * @param {string} cause - Why the row is missing.
 */
export const baseGoneErr = (cause: string) =>
  new ClientSafeError({
    message: "This yard has changed since the attack began, so the result could not be saved.",
    status: Status.GONE,
    data: { reason: "baseGone", cause },
    isClientFriendly: true,
  });

export const loadFailureErr = () =>
  new ClientSafeError({
    message: "We could not load the requested data",
    status: Status.NOT_FOUND,
    data: {},
    isClientFriendly: true,
  });

/**
 * `/base/load` named a base id that has no save (#191): a clean 404 the client
 * can show, where an unhandled `Error` used to answer 500.
 */
export const baseNotFoundErr = () =>
  new ClientSafeError({
    message: "That yard could not be found.",
    status: Status.NOT_FOUND,
    data: { reason: "baseNotFound" },
    isClientFriendly: true,
  });

export const userPermaBannedErr = () =>
  new ClientSafeError({
    message:
      "Your account has been permanently banned. If you believe this is an error, please contact support.",
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: true
  });

/**
 * A ban set from the dashboard (`services/admin/moderation.ts`): says until
 * when (UTC; the game shows it in the player's own time from `until`) and
 * the owner's reason.
 */
export const userBannedErr = (ban: { until: Date | null; reason: string | null; suspended?: boolean }, text: string) =>
  new ClientSafeError({
    message: text,
    status: Status.FORBIDDEN,
    // A ban wave's suspension (`services/suspicious/banWave.ts`) gives the game no reason, only the words.
    data: ban.suspended
      ? { reason: "banned", suspended: true, until: null, banReason: null }
      : { reason: "banned", until: ban.until?.toISOString() ?? null, banReason: ban.reason },
    isClientFriendly: true,
  });

/**
 * The maintenance switch is on (`services/admin/maintenance.ts`): a sign-in,
 * or past the countdown any request, from anyone but the owner. The game
 * words it in the player's own time from `data` (`web/src/app/maintenance.ts`).
 */
export const maintenanceErr = (notice: { message: string; backAt: string | null }) =>
  new ClientSafeError({
    message: `Maintenance: ${notice.message}${notice.backAt ? ` Back at ${notice.backAt.slice(11, 16)} UTC.` : ""}`,
    status: Status.FORBIDDEN,
    data: { reason: "maintenance", maintenanceMessage: notice.message, backAt: notice.backAt },
    isClientFriendly: true,
  });

export const antiCheatBanErr = () =>
  new ClientSafeError({
    message:
      "Hey bud, it seems you got caught by a very basic anti-cheat, you're not that guy pal, enjoy the ban.",
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: true
  });

export const discordVerifyErr = () =>
  new ClientSafeError({
    message:
      "In order to continue, you must verify your account on our Discord server, in the #claim-account channel.",
    status: Status.UNAUTHORIZED,
    data: {},
    isClientFriendly: true
  });

export const discordAgeErr = () =>
  new ClientSafeError({
    message:
      "Your discord account must be at least 1 week old in order to access this feature.",
    status: Status.UNAUTHORIZED,
    data: {},
    isClientFriendly: true
  });

export const permissionErr = () =>
  new ClientSafeError({
    message: "You do not have permission to complete this operation.",
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: true,
  });

export const mailboxErr = () =>
  new ClientSafeError({
    message: "Mailbox failed with an error.",
    status: Status.NOT_FOUND,
    data: {},
    isClientFriendly: true,
  });

export const baseUnderAttackErr = () =>
  new ClientSafeError({
    message: "This base is currently under attack by another player. Please try again later.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: false,
  });

/**
 * A new attack on a yard whose last attack has not landed yet: the finaliser
 * could not land it just now (its replay worker failed to load or ran past
 * its deadline, `finaliseAttack.ts`, `finaliseRowlessAttack.ts`). Starting
 * one would put the new attack's first checkpoint over the old one and lose
 * it (22 Nov 2026), so the attack waits for that landing. `409`, as
 * `baseUnderAttackErr`.
 */
export const lastAttackLandingErr = () =>
  new ClientSafeError({
    message: "The last attack on this yard is still being worked out. Try again in a minute.",
    status: Status.CONFLICT,
    data: { reason: "lastAttackLanding" },
    isClientFriendly: false,
  });

/**
 * A new attack while the player's own last one, on whatever yard, has not
 * landed yet (owner, 28 Dec 2026): it would count monsters that one has
 * already flung (`services/base/ownAttacks.ts`).
 */
export const ownAttackLandingErr = () =>
  new ClientSafeError({
    message: "Your last attack is still being worked out. Try again in a minute.",
    status: Status.CONFLICT,
    data: { reason: "lastAttackLanding" },
    isClientFriendly: false,
  });

export const baseProtectedErr = () =>
  new ClientSafeError({
    message: "This base is currently under damage protection and cannot be attacked.",
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: false,
  });

export const userOnlineErr = () =>
  new ClientSafeError({
    message: "This player is currently online and cannot be attacked. Please try again later.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: false,
  });

export const mapRoomDisabledErr = () =>
  new ClientSafeError({
    message: "Map Room is not enabled on this server",
    status: Status.NOT_FOUND,
    data: {},
    isClientFriendly: false,
  });

/**
 * Map Room 2's whole-world bulk base feeds (`/worldmapv2/snapshot`) for API
 * consumers, switched off while the fog of war is on (issue #330, owner
 * decision, `docs/design/fog-of-war.md` §5.3): the feed served every base in
 * a world, which the fog's whole point is to stop happening.
 * `/worldmapv2/terrain` carries no base data and is unaffected.
 */
export const bulkFeedDisabledErr = () =>
  new ClientSafeError({
    message: "This feed is switched off while Map Room 2's fog of war is on.",
    status: Status.NOT_FOUND,
    data: {},
    isClientFriendly: false,
  });

export const townHallLevelErr = () =>
  new ClientSafeError({
    message: "Town Hall level 6 required to upgrade Map Room.",
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: true,
  });

export const truceActiveErr = () =>
  new ClientSafeError({
    message: "You have an active truce with this player and cannot attack them.",
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: false,
  });

/** A truce request between two players who already have a request waiting or a truce running (#203). */
export const truceExistsErr = () =>
  new ClientSafeError({
    message: "You already have a truce, or a truce request waiting, with this player.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

/** An answer to a truce request that was already answered, or has lapsed (#203). */
export const truceClosedErr = () =>
  new ClientSafeError({
    message: "This truce request can no longer be answered.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

/** A second invitation to move onto an outpost while one waits (#205; Flash's `mailbox_invitepending`). */
export const inviteExistsErr = () =>
  new ClientSafeError({
    message: "Invitation already pending. An outpost can have one invitation waiting at a time.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

/** An answer to an invitation to move that was answered, withdrawn, has lapsed, or is void (#205). */
export const inviteClosedErr = () =>
  new ClientSafeError({
    message: "This invitation can no longer be answered.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

export const shinyLockedErr = () =>
  new ClientSafeError({
    message: "Shiny is turned off on your account, so it cannot be spent. You can turn it back on from your account page in the launcher.",
    status: Status.FORBIDDEN,
    data: { reason: "shinyLocked" },
    isClientFriendly: true,
  });

export const alreadyInAllianceErr = () =>
  new ClientSafeError({
    message: "You are already a member of an alliance.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

export const allianceNameTakenErr = () =>
  new ClientSafeError({
    message: "The alliance name is already taken.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

export const allianceNameTooShortErr = () =>
  new ClientSafeError({
    message: "The alliance name is too short.",
    status: Status.BAD_REQUEST,
    data: {},
    isClientFriendly: true,
  });

export const allianceNameTooLongErr = () =>
  new ClientSafeError({
    message: "The alliance name is too long.",
    status: Status.BAD_REQUEST,
    data: {},
    isClientFriendly: true,
  });

export const allianceNameBannedErr = () =>
  new ClientSafeError({
    message: "The alliance name is not allowed.",
    status: Status.BAD_REQUEST,
    data: {},
    isClientFriendly: true,
  });

export const allianceDescriptionBannedErr = () =>
  new ClientSafeError({
    message: "The alliance description is not allowed.",
    status: Status.BAD_REQUEST,
    data: {},
    isClientFriendly: true,
  });

export const allianceNoWorldErr = () =>
  new ClientSafeError({
    message: "You must join a world before creating an alliance.",
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: true,
  });

/**
 * The player's world id resolves to no known world - a deleted world, or a cached
 * world list that has gone stale. Distinct from allianceNoWorldErr, which is the
 * ordinary case of a player who has not joined a world at all.
 */
export const unknownWorldErr = () =>
  new ClientSafeError({
    message: "Your world could not be found. Please try again later.",
    status: Status.INTERNAL_SERVER_ERROR,
    data: {},
    isClientFriendly: true,
  });

export const leaderMustTransferErr = (allianceName: string) =>
  new ClientSafeError({
    message: `Since you're the fearless leader of the ${allianceName} Alliance, you need to elect someone to succeed you before you go.  Go to the Members Tab and promote a current member to leader before you depart.`,
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: true,
  });


export const requestPendingErr = () =>
  new ClientSafeError({
    message: "You already asked to join this alliance.",
    status: Status.CONFLICT,
    data: { reason: "requestPending" },
    isClientFriendly: true,
  });

/** Ask to join an alliance that has already invited the player: accept the invite instead. */
export const alreadyInvitedErr = (name: string) =>
  new ClientSafeError({
    message: `${name} already invited you. Accept it under Invites.`,
    status: Status.CONFLICT,
    data: { reason: "invited" },
    isClientFriendly: true,
  });

export const invitePendingErr = () =>
  new ClientSafeError({
    message: "They already have an invite pending.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

export const userAlreadyInAllianceErr = () =>
  new ClientSafeError({
    message: "User is already in an alliance.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

/** An alliance invite to a player who blocked the inviter, or whom the inviter blocked: mail rules. */
export const inviteBlockedErr = (name: string) =>
  new ClientSafeError({
    message: `You cannot invite ${name}.`,
    status: Status.FORBIDDEN,
    data: { reason: "blocked" },
    isClientFriendly: true,
  });

export const inviteLeaderOnlyErr = () =>
  new ClientSafeError({
    message: "Only the leader or an Officer can invite new members. Ask one of them to send the invitation for you.",
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: true,
  });

export const mustLeaveAllianceErr = () =>
  new ClientSafeError({
    message: "You must leave your alliance to join another.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

export const mustLeaveAllianceToChangeWorldErr = () =>
  new ClientSafeError({
    message: "You must leave your alliance before you can change worlds.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

/**
 * A Map Room 2 player asked to go back to Map Room 1 (`setmapversion` with
 * version 0 or 1). The owner's rule (2026-09-30): the move to Map Room 2 is
 * one way. A soft refusal; nothing is written.
 */
export const cannotLeaveMapRoom2Err = () =>
  new ClientSafeError({
    message: "Your yard is on Map Room 2 and cannot go back to Map Room 1.",
    status: Status.CONFLICT,
    data: { reason: "mapRoom2Final" },
    isClientFriendly: true,
  });

/**
 * Map Room 3 is closed (security audit 2026-10-29, C1): no player may join it,
 * and a save already on it may not start an attack, whose cost and result
 * Map Room 3 took from the client.
 */
/**
 * Map Room 1: the target is not on the attacker's neighbour list
 * (`services/maproom/v1/mr1AttackRules.ts`).
 */
export const notMr1NeighbourErr = () =>
  new ClientSafeError({
    message: "Not your neighbour. Map Room 1 attacks only your neighbours.",
    status: Status.FORBIDDEN,
    data: { reason: "notNeighbour" },
    isClientFriendly: true,
  });

/**
 * Map Room 1: the target's yard is more than `gap` levels below the
 * attacker's, and they owe the attacker no vengeance (`mr1AttackRules.ts`).
 */
export const mr1LevelGapErr = (gap: number) =>
  new ClientSafeError({
    message: `Too low: more than ${gap} levels below you.`,
    status: Status.FORBIDDEN,
    data: { reason: "levelGap", gap },
    isClientFriendly: true,
  });

export const mapRoom3ClosedErr = () =>
  new ClientSafeError({
    message: "Map Room 3 is closed.",
    status: Status.CONFLICT,
    data: { reason: "mapRoom3Closed" },
    isClientFriendly: true,
  });

export const mustLeaveAllianceToAcceptErr = () =>
  new ClientSafeError({
    message: "You must leave your current alliance before accepting the invite.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

export const inviteNotPendingErr = () =>
  new ClientSafeError({
    message: "Invite has already been resolved.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

/** Why a type switch was refused (`services/alliance/allianceTypes.ts`), with when a waiting one opens. */
const TYPE_SWITCH_MESSAGES: Record<string, string> = {
  sameType: "Your alliance is already that type.",
  tooManyMembers: "Your alliance has too many members for that type.",
  tooManyOfficers: "Your alliance has too many Officers for that type. Demote some first.",
  waitForDownSwitch: "Your alliance changed type recently. Moving to a smaller type has to wait.",
};

export const allianceTypeSwitchRefusedErr = (reason: string, availableAt: number | null) =>
  new ClientSafeError({
    message: TYPE_SWITCH_MESSAGES[reason] ?? "Your alliance cannot change to that type now.",
    status: Status.CONFLICT,
    data: { reason, available_at: availableAt },
    isClientFriendly: true,
  });

export const allianceFullErr = () =>
  new ClientSafeError({
    message: "The alliance is already full.",
    status: Status.CONFLICT,
    data: {},
    isClientFriendly: true,
  });

export const officerSeatsFullErr = (seats: number) =>
  new ClientSafeError({
    message: `Your alliance already has ${seats} Officers, the most its type allows.`,
    status: Status.CONFLICT,
    data: { reason: "officerSeatsFull", seats },
    isClientFriendly: true,
  });

export const cannotKickErr = () =>
  new ClientSafeError({
    message: "You cannot kick members.",
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: true,
  });

export const cannotChangeRelationshipErr = () =>
  new ClientSafeError({
    message: "You cannot change relationship statuses.",
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: true,
  });

export const cannotPromoteErr = () =>
  new ClientSafeError({
    message: "You cannot promote members.",
    status: Status.FORBIDDEN,
    data: {},
    isClientFriendly: true,
  });

/**
 * A Yard Planner layout the server will not accept: a bad slot, a node it
 * cannot match to a building, a position outside the plot, or two footprints on
 * the same cells. The message is written to be shown to the player as-is, and
 * `data` carries whatever detail the client needs to point at the problem.
 */
export const layoutInvalidErr = (message: string, data: object = {}) =>
  new ClientSafeError({
    message,
    status: Status.BAD_REQUEST,
    data,
    isClientFriendly: true,
  });

/**
 * Apply was blocked because buildings are missing from the layout. Apply stays
 * hard-blocked while any non-decoration building is unplaced, and there is no
 * auto-place (`docs/design/yard-planner-redesign.md` §8, decision Q4), so the
 * ids come back for the client to list.
 */
export const layoutUnplacedErr = (ids: number[]) =>
  new ClientSafeError({
    message: `Every building has to be placed before you can apply this layout. ${ids.length} ${
      ids.length === 1 ? "building is" : "buildings are"
    } still unplaced.`,
    status: Status.CONFLICT,
    data: { unplaced: ids },
    isClientFriendly: true,
  });

/**
 * A Yard Planner batch action the yard's own state will not allow: not enough
 * resources, a prerequisite the yard does not meet, or a trap cap already
 * reached.
 *
 * Separate from {@link layoutInvalidErr} because the request is well formed and
 * nothing about it is the client's fault — the player simply cannot afford or
 * unlock the action yet, which is a `409`, the same reading `layoutUnplacedErr`
 * takes. `data` carries `shortfall`, `townHall`, `requirements` or `capReached`
 * so the panel can say which (`docs/server-api.md`, the Yard Planner table).
 */
export const batchBlockedErr = (message: string, data: object = {}) =>
  new ClientSafeError({
    message,
    status: Status.CONFLICT,
    data,
    isClientFriendly: true,
  });

/**
 * An owner save the economy audit refused in `reject` mode
 * (`docs/design/economy-save-validation.md` §3.5).
 *
 * `isClientFriendly: false` is deliberate, and the one thing about this error
 * that is not obvious. The interceptor answers a non-friendly error with HTTP
 * **200** and `error` set (`middleware/clientSafeError.ts:90-93`), which is the
 * only failure shape the archived Flash client turns into a message the player
 * can read (`handleLoadSuccessful`, `client/scripts/BASE.as:3413-3416`). A real
 * `409` would instead reach its `handleLoadError` path: five silent retries and
 * a generic "BASE.Save HTTP" popup. The intended status still travels in
 * `errorDetails.status`, which is where the web client reads it from
 * (`web/src/api/http.ts:19-22`).
 *
 * `violations` are the *enforced* ones — the rules that actually refused this
 * save. Anything recorded but not enforced (the `r3`/`r4` budgets, fortify, the
 * two derived-field mismatches) stays in the log and the `Report` row, where it
 * belongs, rather than in a message telling the player to reload over something
 * the server did not mind.
 */
export const economySaveRejectedErr = (violations: EconomyViolation[], elapsed: number) =>
  new ClientSafeError({
    message:
      `This save does not add up (${violations.map((violation) => violation.rule).join(", ")}). ` +
      "Reload your yard.",
    status: Status.CONFLICT,
    data: { violations, elapsed },
    isClientFriendly: false,
  });

/**
 * An attack save whose sender is not the player the server recorded as this
 * attack's attacker, or whose attack has run out (issue #25,
 * `services/base/attackSession.ts`).
 *
 * `isClientFriendly: false` for the same reason `economySaveRejectedErr` uses
 * it: the interceptor answers a non-friendly error with HTTP **200** and
 * `error` set (`middleware/clientSafeError.ts:90-93`), the only failure shape
 * the archived Flash client turns into a readable message
 * (`client/scripts/BASE.as:3413-3416`). A real `403` reaches its
 * `handleLoadError` path instead — five silent retries and a generic popup. The
 * intended status travels in `errorDetails.status`, where the web client reads
 * it (`web/src/api/http.ts:19-22`).
 *
 * The `reason` is carried in `data` rather than in the message, because the
 * player who sees the message is usually the honest attacker whose attack timed
 * out, and "who are you" is not a useful thing to tell them.
 *
 * @param {string} reason - Which binding rule refused the save.
 */
export const attackNotBoundErr = (reason: string) =>
  new ClientSafeError({
    message: "This attack is no longer yours to save. Reload your yard.",
    status: Status.FORBIDDEN,
    data: { reason },
    isClientFriendly: false,
  });

/**
 * An attack start from a game page whose battle rules are older than the
 * server's (owner's fix 1, Desk 8, 23 Nov 2026; `services/base/combat/rulesStamp.ts`):
 * its battle would not play the same as the server's replay, so it is refused
 * before anything is spent. A page from before the fix sends no stamp and
 * shows the message after "The attack could not start: "; a newer page knows
 * the reason and shows its "New version" card with a Reload button.
 */
export const newVersionErr = () =>
  new ClientSafeError({
    message: "New version — reload the page.",
    status: Status.CONFLICT,
    data: { reason: "newVersion" },
    isClientFriendly: true,
  });

/**
 * An attack save whose battle replay did not finish in time (issue #23, C5,
 * `services/base/combat/replayRunner.ts`). Nothing of the save was written:
 * the attack is left to the server's finaliser, which lands it from its last
 * checkpoint on the attacker's next load, or once the attack's window closes
 * (`finaliseAttack.ts`). `503` in `errorDetails.status`, where the web client
 * reads it; `isClientFriendly: false` as `attackNotBoundErr` explains.
 */
export const attackResultPendingErr = () =>
  new ClientSafeError({
    message: "The attack's result is still being worked out. It will be in your yard shortly.",
    status: Status.SERVICE_UNAVAILABLE,
    data: { reason: "replayTimeout" },
    isClientFriendly: false,
  });

/**
 * An attack checkpoint the server will not keep (issue #138,
 * `services/base/attackCheckpoint.ts`): one that does not parse, or one that
 * would take something back out of the record already held — a shorter log, a
 * changed event, another seed or an earlier tick. `isClientFriendly: false`
 * for the reason `attackNotBoundErr` gives; the web client does not show it.
 *
 * @param {string} reason - Why the checkpoint was refused.
 */
export const attackCheckpointRefusedErr = (reason: string) =>
  new ClientSafeError({
    message: "This attack checkpoint was not accepted.",
    status: Status.CONFLICT,
    data: { reason },
    isClientFriendly: false,
  });

/**
 * An attack save whose battle the server's replay does not bear out — its
 * damage, health, destroyed flag, fired traps, loot or the attacker's own
 * champion health differ from the replay's — refused in
 * `COMBAT_SAVE_VALIDATION=reject` mode (issue #23, C7,
 * `services/base/combat/saveBattle.ts`). Nothing was written, and on Map Room
 * 2 the attack's checkpoint lets the finaliser land the server's result.
 *
 * `reason` is `replayMismatch` so the web client can tell a retry will not
 * help; `fields` says which figures differed. A siege-only difference is
 * logged, never refused (`LOG_ONLY_FIELDS` in `saveBattle.ts`).
 *
 * @param fields The fields that differed.
 */
export const attackReplayRejectedErr = (fields: readonly string[]) =>
  new ClientSafeError({
    message: "The server replayed this battle and got a different result, so it did not take this save.",
    status: Status.CONFLICT,
    data: { reason: "replayMismatch", fields: [...fields] },
    isClientFriendly: false,
  });

/**
 * An attack save whose fling log fired a resource bomb Flash would not have
 * let go — one the attacker could not afford, a second of one resource, a tier
 * above their catapult, or an id the bomb table does not know — refused in
 * `COMBAT_SAVE_VALIDATION=reject` mode (issue #90,
 * `services/base/combat/bombSpend.ts`).
 *
 * `isClientFriendly: false` for the same reason `attackNotBoundErr` uses it.
 * `reason` is `bombSpend` so the web client can tell a retry will not help;
 * the violations say which bomb and why.
 *
 * @param violations The enforced violations that refused the save.
 */
export const attackBombRefusedErr = (violations: CombatViolation[]) =>
  new ClientSafeError({
    message: "This attack's bombs do not add up. Reload your yard.",
    status: Status.CONFLICT,
    data: { reason: "bombSpend", violations },
    isClientFriendly: false,
  });

/**
 * An attack whose fling log has a fling fuller than the Flinger holds
 * (`services/base/combat/flingRoom.ts`; owner, 12 Nov 2026: "ensure edited
 * game isnt allowed"), refused in `COMBAT_SAVE_VALIDATION=reject` mode. The
 * game never sends one, so it is an edited game: the save, or the checkpoint,
 * is not taken, and nothing of the over-full fling ever lands. `flings` names
 * each over-full fling: which one, the room it took and the Flinger's.
 */
export const attackFlingOverRoomErr = (
  flings: readonly { fling: number; t: number; used: number; room: number }[]
) =>
  new ClientSafeError({
    message: "A fling held more monsters than the Flinger can carry, so the server did not take this attack.",
    status: Status.CONFLICT,
    data: { reason: "flingOverRoom", flings: [...flings] },
    isClientFriendly: false,
  });

/**
 * A monster transfer the rules in `services/monsters/transferRules.ts` refused
 * (issue #27, `docs/specs/monsters-and-hatchery.md` §9).
 *
 * `isClientFriendly: false` for the same reason `economySaveRejectedErr` and
 * `attackNotBoundErr` use it, and here the archived Flash client makes the
 * choice unusually plain. `transferSuccessful` is the only handler that shows
 * the player anything the server said: it branches on `param1.error == 0` and
 * otherwise prints `msg_err_transfer` — "There was a problem with the transfer:"
 * — with `param1.error` appended (`MapRoom.as:735-792`). A non-friendly error is
 * the one shape that fills that slot, because the interceptor answers it with
 * HTTP **200** and `error` set to the message
 * (`middleware/clientSafeError.ts:90-93`). A friendly error would leave `error`
 * undefined and the player would read "There was a problem with the transfer:
 * undefined".
 *
 * The message is therefore written as a sentence fragment that continues that
 * prefix, and carries no ids or numbers. Which rule refused, and the figures
 * behind it, travel in `data` for the web client and the logs. The intended
 * status still travels in `errorDetails.status`, where the web client reads it
 * (`web/src/api/http.ts:19-22`).
 *
 * @param {string} rule - Which transfer rule refused the request.
 * @param {string} message - The fragment shown to the player after the prefix.
 * @param {object} detail - The figures behind the refusal.
 */
export const monsterTransferRejectedErr = (
  rule: string,
  message: string,
  detail: object = {}
) =>
  new ClientSafeError({
    message,
    status: Status.CONFLICT,
    data: { rule, ...detail },
    isClientFriendly: false,
  });

/**
 * What is left of the Flash Inferno on the shared routes, refused for good
 * (`services/inferno/infernoGate.ts`). The web client never calls one.
 */
export const infernoClosedErr = () =>
  new ClientSafeError({
    message: "The old Inferno is closed.",
    status: Status.FORBIDDEN,
    data: { reason: "infernoClosed" },
    isClientFriendly: true,
  });

/**
 * A new Inferno route (`/bm/inferno/*`) while the new Inferno is switched off
 * (`infernoConfig.enabled`, `INFERNO_ENABLED`). The client shows no cave then.
 */
export const infernoOffErr = () =>
  new ClientSafeError({
    message: "The Inferno is not open yet.",
    status: Status.FORBIDDEN,
    data: { reason: "infernoOff" },
    isClientFriendly: true,
  });

/**
 * A route of the Inferno's next part (the Cinder Pit, beta 12) while the
 * server's `INFERNO_NEXT` switch is off (`infernoConfig.next`). The client
 * shows no pit then, so only a hand-made request meets it.
 */
export const infernoNextOffErr = () =>
  new ClientSafeError({
    message: "The Cinder Pit is not open yet.",
    status: Status.FORBIDDEN,
    data: { reason: "infernoNextOff" },
    isClientFriendly: true,
  });

/**
 * `POST /bm/inferno/load` from a player with no Inferno yard: the server makes
 * it when the 13th Descent yard falls (`services/inferno/infernoYard.ts`).
 */
export const noInfernoYardErr = () =>
  new ClientSafeError({
    message: "You have no Inferno yard yet. Beat all 13 yards of Moloch's Descent to win one.",
    status: Status.CONFLICT,
    data: { reason: "noInfernoYard" },
    isClientFriendly: true,
  });

/**
 * An owner `/base/save` of a main yard, refused because owner saves are retired
 * (issue #101, `docs/design/yard-buildings.md` T1, `OWNER_SAVE_MODE=refuse`).
 *
 * A real `409`: there is no Flash client left to need the HTTP 200 rewrite the
 * older save refusals use (D1), and the web client never sends this save. The
 * `reason` says a retry will not help.
 */
export const ownerSaveRetiredErr = () =>
  new ClientSafeError({
    message: "Your yard is saved by the server now; this save was not applied. Reload your yard.",
    status: Status.CONFLICT,
    data: { reason: "ownerSaveRetired" },
    isClientFriendly: true,
  });

/** Why a Map Room 1 tribe cannot be attacked or read (issue #161, #132). */
export type MR1TribeRefusal = "notMapRoom1" | "notYourTribe" | "tribeDestroyed";

const MR1_TRIBE_REFUSAL_MESSAGES: Record<MR1TribeRefusal, string> = {
  notMapRoom1: "Your yard has moved on to Map Room 2; Map Room 1 is closed to you.",
  notYourTribe: "That tribe is not on your map. Reopen the map to see your tribes.",
  tribeDestroyed: "That tribe has been wrecked and has not come back yet.",
};

/**
 * A Map Room 1 tribe attack (or the Map Room 1 read) refused before anything
 * is written: the player is not on Map Room 1, the tribe base is not one of
 * the four they face now, or it is wrecked and has not respawned.
 *
 * @param {MR1TribeRefusal} reason - Which rule refused it.
 * @param {object} detail - Figures for the client, e.g. `respawnAt`.
 */
export const mr1TribeRefusedErr = (reason: MR1TribeRefusal, detail: object = {}) =>
  new ClientSafeError({
    message: MR1_TRIBE_REFUSAL_MESSAGES[reason],
    status: Status.CONFLICT,
    data: { reason, ...detail },
    isClientFriendly: true,
  });

/** Why an Inferno attack cannot start (`POST /bm/inferno/attack/start`, `docs/design/inferno.md` §3.2). */
export type InfernoAttackRefusal =
  | "caveClosed"
  | "descentPassed"
  | "notDescentBase"
  | "notNextBase"
  | "notInfernoTribe"
  | "notYourTribe"
  | "tribeDestroyed"
  | "noMonsters"
  | "notInfernoPlayer"
  | "protected"
  | "targetUnderAttack"
  | "outOfRange"
  | "ownerOnline"
  | "kindNotReady"
  | "pitSealed"
  | "notPitFloor"
  | "floorClosed"
  | "pitDone"
  | "notNextFloor";

const INFERNO_ATTACK_REFUSAL_MESSAGES: Record<InfernoAttackRefusal, string> = {
  caveClosed: "Moloch's cave has not opened all the way yet.",
  descentPassed: "You have already fought your way down the Descent.",
  notDescentBase: "That is not a Descent yard.",
  notNextBase: "Only the next yard down the Descent can be attacked.",
  notInfernoTribe: "That is not a Moloch tribe.",
  notYourTribe: "That tribe is not on your Inferno map.",
  tribeDestroyed: "That tribe is still in ruins.",
  // Flash's `infmap_msg_nomonsters` (`maproom_inferno/PlayerHandler.as:308`); its text is not in our `english.json`.
  noMonsters: "You need monsters in your Housing Bunkers to attack.",
  notInfernoPlayer: "That is not another player's Inferno yard.",
  // Flash's words (`map_msg_dp`, `map_msg_inprogress`, `map_msg_leveltoolow`,
  // `map_msg_ownerinyard`), with "this player" for the name.
  protected: "This player was recently DESTROYED and is under protection for a few hours to give them a chance to rebuild.",
  targetUnderAttack: "This player is under attack! Please wait a few minutes then try again",
  outOfRange:
    "You can't attack this person because their level is too low compared to yours. You will receive better loot for attacking someone closer to your level.",
  ownerOnline: "This player is currently in their yard. Try attacking later when the coast is clear.",
  kindNotReady: "That kind of Inferno attack is not open yet.",
  // The Cinder Pit (beta 12, `services/inferno/pit.ts`).
  pitSealed: "The Cinder Pit is still sealed. Hold off the pit raid to open it.",
  notPitFloor: "That is not a floor of the Cinder Pit.",
  floorClosed: "That floor of the Cinder Pit is not open yet.",
  pitDone: "You have cleared every open floor of the Cinder Pit. More floors are coming.",
  notNextFloor: "Only the next floor of the Cinder Pit can be attacked.",
};

/**
 * An Inferno attack refused before anything is written (WP 1.11): the cave
 * has not come up all five levels, the Descent is passed, the base is not a
 * Descent yard or not the next one; the base is not a Moloch tribe, not one
 * of the player's seven, or still wrecked, or the Inferno yard houses no
 * monsters (WP 2.8); the base is not another player's live Inferno yard, or
 * that player is protected, being attacked, out of range or playing (WP
 * 3.2); or the kind of attack is not built yet.
 *
 * @param reason - Which rule refused it.
 * @param detail - Figures for the client, e.g. `next`, the base id that can be attacked.
 */
export const infernoAttackRefusedErr = (reason: InfernoAttackRefusal, detail: object = {}) =>
  new ClientSafeError({
    message: INFERNO_ATTACK_REFUSAL_MESSAGES[reason],
    status: Status.CONFLICT,
    data: { reason, ...detail },
    isClientFriendly: true,
  });

const RELOCATE_REFUSAL_MESSAGES: Record<RelocateRefusal, string> = {
  notMapRoom2: "you can only move to a new world from Map Room 2.",
  inAlliance: "you cannot move to a new world while you are in an alliance.",
  hasOutposts: "you cannot move to a new world while you own outposts.",
  yardStanding: "you can only move to a new world once your main yard has been destroyed.",
  noHomeCell: "your main yard is not on this map.",
  notFound: "that outpost could not be found.",
  wrongWorld: "that outpost is not in your world.",
  notAnOutpost: "you can only move your main yard onto one of your outposts.",
  notYours: "that outpost is not yours.",
  underAttack: "that yard is under attack. Try again when the attack is over.",
  takeoverOpen: "the player who destroyed that outpost can still take it over. Try again in a few minutes.",
  shinyLocked: "your Shiny is locked, so it cannot be spent. Nothing was charged.",
  notEnoughShiny: "you do not have enough Shiny. Nothing was charged.",
  notEnoughResources: "you do not have enough resources. Nothing was charged.",
};

/**
 * A Map Room 2 main-yard relocation refused (issue #181,
 * `services/maproom/v2/relocateRules.ts`).
 *
 * `isClientFriendly: false` for the reason `monsterTransferRejectedErr` gives:
 * Flash's `RelocateSuccess` prints `msg_err_relocate` — "There was a problem
 * relocating your yard: " — with `error` appended (`PopupRelocateMe.as:168-170`),
 * so the message is a fragment that continues that prefix. `reason` travels in
 * `data` for the web client and the logs.
 *
 * @param {RelocateRefusal} reason - Which rule refused it.
 */
export const relocateRefusedErr = (reason: RelocateRefusal) =>
  new ClientSafeError({
    message: RELOCATE_REFUSAL_MESSAGES[reason],
    status: Status.CONFLICT,
    data: { reason },
    isClientFriendly: false,
  });

/**
 * A move that costs more now than the player was shown: nothing is charged,
 * and `data.price` is the new price, in the way they chose to pay.
 */
export const movePriceChangedErr = (price: number, payment: MovePayment) =>
  new ClientSafeError({
    message: `the price is now ${movePriceText(price, payment)}. Nothing was charged.`,
    status: Status.CONFLICT,
    data: { reason: "priceChanged", price },
    isClientFriendly: false,
  });

/** The mover is short of a resource their storage could never hold enough of. */
export const moveStorageErr = (price: number, storage: number) =>
  new ClientSafeError({
    message: `${storageBelowText("the move", price, storage)} Nothing was charged.`,
    status: Status.CONFLICT,
    data: { reason: "notEnoughResources", price },
    isClientFriendly: false,
  });

const RANDOM_MOVE_REFUSAL_MESSAGES: Record<RandomMoveRefusal, string> = {
  notMapRoom2: "You can only move to a random spot on Map Room 2.",
  noHomeCell: "Your main yard is not on the map.",
  coolingDown: "You have already moved this week. Try again when the week is up.",
  underAttack: "Your main yard is under attack. Try again when the attack is over.",
  outpostUnderAttack: "One of your outposts is under attack. Try again when the attack is over.",
  attacking: "You are in the middle of an attack. Finish it first.",
  noFreeCell: "No free spot could be found right now. Please try again.",
};

/**
 * "Move to a random spot" refused before anything moved (issue #366,
 * `services/maproom/v2/randomMoveRules.ts`). Whole sentences the client shows
 * as they are.
 *
 * @param {RandomMoveRefusal} reason - Which rule refused it.
 * @param {object} detail - Figures for the client, e.g. `availableAt`.
 */
export const randomMoveRefusedErr = (reason: RandomMoveRefusal, detail: object = {}) =>
  new ClientSafeError({
    message: RANDOM_MOVE_REFUSAL_MESSAGES[reason],
    status: Status.CONFLICT,
    data: { reason, ...detail },
    isClientFriendly: true,
  });

const TAKEOVER_REFUSAL_MESSAGES: Record<TakeoverRefusal, string> = {
  notFound: "that yard could not be found.",
  mainYard: "a main yard cannot be taken over.",
  ownYard: "that yard is already yours.",
  noTakeoverChance: "only the player who destroyed an outpost may take it over, and only just after the attack.",
  notDestroyed: "that yard has not been destroyed.",
  regenerated: "the wild monsters have rebuilt that yard.",
  protected: "that yard is under damage protection.",
  locked: "that yard is being worked on by its owner or is under attack by another player.",
  underAttack: "that yard is under attack by another player.",
  maxOutposts: "you have too many outposts.",
  notEnoughShiny: "you do not have enough Shiny.",
  notEnoughResources: "you do not have enough resources.",
};

/**
 * A Map Room 2 takeover refused (issue #182,
 * `services/maproom/v2/takeoverRules.ts`).
 *
 * `isClientFriendly: false` for the same reason as `relocateRefusedErr`: Flash
 * prints `err_takeoverproblem` — "There was a problem taking over this yard: "
 * — with `error` appended (`PopupTakeover.as:160-162`).
 *
 * @param {TakeoverRefusal} reason - Which rule refused it.
 */
export const takeoverRefusedErr = (reason: TakeoverRefusal) =>
  new ClientSafeError({
    message: TAKEOVER_REFUSAL_MESSAGES[reason],
    status: Status.CONFLICT,
    data: { reason },
    isClientFriendly: false,
  });

/** Why an auto-attack was refused (issue #221, `services/base/autoAttack/autoAttack.ts`). */
export type AutoAttackRefusal =
  | "notMapRoom2"
  | "notACamp"
  | "noPlan"
  | "missing"
  | "outOfRange"
  | "inFlight"
  | "busy"
  | "failed"
  | "noRoom"
  | "movesChanged"
  | "planChanged"
  | "planOnBuilding"
  | "smartMoveOff"
  | "flingRoom"
  | "shielded"
  | "capReached";

const AUTO_ATTACK_REFUSAL_MESSAGES: Record<AutoAttackRefusal, string> = {
  notMapRoom2: "Auto-attack is for Map Room 2 only.",
  notACamp: "Only a wild monster camp on Map Room 2 can be auto-attacked.",
  noPlan: "Attack a camp of this tribe and level by hand first, then repeat that attack.",
  missing: "You do not have everything that attack used.",
  outOfRange: "This camp is out of your Flingers' range.",
  inFlight: "Your last auto-attack is still being worked out.",
  busy: "The server is busy working out other attacks. Try again in a moment.",
  failed: "The auto-attack could not be worked out. Nothing was spent.",
  noRoom: "Not enough Monster Housing in range.",
  movesChanged: "Your yards changed since you looked. Check the moves again.",
  planChanged: "Your plan changed — check it again.",
  planOnBuilding: "Attack once by hand on a fresh camp to record a new plan.",
  smartMoveOff: "Smart moving is off in Settings.",
  flingRoom: "This plan flings more than your Flinger holds. Attack a fresh camp once by hand to record a new plan.",
  shielded: "Only your shielded outposts could fling this army, and Repeat never ends their shield. Attack by hand to use them.",
  capReached: "You have used all your Repeat attacks for the last 23 hours. Attack by hand, or wait for the next one to come back.",
};

/**
 * An auto-attack refused (issue #221). `missing` carries what the attack the
 * player would repeat used and they lack now (`PlanShortfall`), so the client
 * can list it. Smart Repeat attack (16 Nov 2026) adds `noRoom` (the monsters
 * could be gathered but the yards in range cannot house them; carries
 * `noRoom` and `yards`) and `movesChanged` (the moves needed are not the ones
 * the player agreed to; the client asks for the plan again). `planChanged`
 * (patch 10.1): the plan or the fee is not the one the window showed (the
 * run sends both back); nothing is spent and the web shows the new plan. `busy` is a 503: the server's replay workers are full.
 * `planOnBuilding` (beta 9): a fling of the saved plan would land on a building
 * of the camp's fresh layout (`autoAttack/planCheck.ts`); nothing is spent.
 * `smartMoveOff` (smart moving, beta 9): a hand attack asked for moves while
 * the account's "Smart moving" setting is off (`autoAttack/smartMove.ts`).
 * `shielded` (desk card pvp-war1, 15 Dec 2026): the army needs the player's
 * shielded outposts in reach (carries `shielded`, each `{ baseid, x, y,
 * ends }`); Repeat attack never ends a shield, so it refuses with nothing spent.
 * `flingRoom` (patch 10.1): the plan's biggest fling is more than the
 * Flinger in range holds now (`autoAttack/planFlingRoom.ts`; carries
 * `biggest` and `room`); refused before the fee, never trimmed.
 * `capReached` (beta 12, `autoAttack/repeatCap.ts`): 100 Repeat attacks
 * started in the last 23 hours; carries `repeats` (`left`, `cap`,
 * `nextBackAt`) so the window can say when the next one comes back.
 *
 * @param {AutoAttackRefusal} reason - Which rule refused it.
 * @param {object} [details] - Anything the refusal carries, such as `missing`.
 */
export const autoAttackRefusedErr = (reason: AutoAttackRefusal, details: object = {}) =>
  new ClientSafeError({
    message: AUTO_ATTACK_REFUSAL_MESSAGES[reason],
    status: reason === "busy" ? Status.SERVICE_UNAVAILABLE : Status.CONFLICT,
    data: { reason, ...details },
    isClientFriendly: false,
  });

/**
 * Why a wild monster raid route said no (#226 WP3, `controllers/raid/raid.ts`),
 * with the Trojan Horse's springing added (`docs/design/trojan-horse.md` §7,
 * issue #326): `raidOpen` (a raid, or another spring, is already open or
 * fighting) and `noHorse` (no horse to spring: never placed, already sprung,
 * or not in `buildingdata`) and `offline` (the raid presence check).
 */
export type RaidRefusal =
  | "badRequest"
  | "notMainYard"
  | "noRaid"
  | "notWarning"
  | "notYet"
  | "notFighting"
  | "tooEarly"
  | "cancelled"
  | "underAttack"
  | "raidOpen"
  | "raidOpenInferno"
  | "noHorse"
  | "noGift"
  | "offline"
  | "busy";

const RAID_REFUSAL_MESSAGES: Record<RaidRefusal, string> = {
  badRequest: "That raid request was not understood.",
  notMainYard: "Wild monsters only raid your main yard.",
  noRaid: "That raid is over or was called off.",
  notWarning: "That raid has already started.",
  notYet: "The wild monsters have not arrived yet.",
  notFighting: "That raid has not started yet.",
  tooEarly: "The raid is still going on.",
  cancelled: "The raid was called off because the game was closed during it.",
  underAttack: "Your yard is under attack right now. The wild monsters will wait.",
  raidOpen: "A raid is already happening on your yard.",
  raidOpenInferno: "Moloch is raiding your Inferno yard. Finish that raid first.",
  noHorse: "There is no Trojan Horse waiting to be sprung.",
  noGift: "The Christmas present is gone.",
  offline: "You need to be at your yard for this.",
  busy: "The server is busy. Try again in a moment.",
};

/**
 * A wild monster raid route refused (`409`, or `503 busy` when the fight could
 * not be run in time); `data.reason` says why. `tooEarly` carries `readyAt`,
 * `notYet` `attackAt`.
 */
export const raidRefusedErr = (reason: RaidRefusal, details: object = {}) =>
  new ClientSafeError({
    message: RAID_REFUSAL_MESSAGES[reason],
    status:
      reason === "busy"
        ? Status.SERVICE_UNAVAILABLE
        : reason === "badRequest"
          ? Status.BAD_REQUEST
          : Status.CONFLICT,
    data: { reason, ...details },
    isClientFriendly: true,
  });

/**
 * Why a friends route refused (`docs/design/friends.md` §6.2): the stable
 * `reason` the client turns into words. Every one is a `409`.
 */
export type FriendRefusal =
  | "friendLimit"
  | "theirFriendLimit"
  | "requestLimit"
  | "alreadyFriends"
  | "alreadyRequested"
  | "requestsOff"
  | "declinedRecently"
  | "cannotSend"
  | "tooNew"
  | "dailyCap"
  | "giftSentToday"
  | "collectLimit"
  | "notFriends"
  | "helpersFull"
  | "alreadyHelped"
  | "nothingToHelp"
  | "repairedToday"
  | "underAttack"
  | "noSuchPlayer"
  | "noSuchRequest"
  | "noSuchGift"
  | "pinLimit"
  | "self";

const FRIEND_REFUSAL_MESSAGES: Record<FriendRefusal, string> = {
  friendLimit: "You already have the most friends you can have.",
  theirFriendLimit: "This player already has the most friends they can have.",
  requestLimit: "You have a lot of friend requests waiting for an answer. Wait for some to be answered first.",
  alreadyFriends: "You are already friends.",
  alreadyRequested: "You have already asked this player.",
  requestsOff: "This player isn't taking friend requests.",
  declinedRecently: "You can't ask this player again yet.",
  cannotSend: "You can't send that to this player.",
  tooNew: "That isn't possible yet.",
  dailyCap: "You have done that as many times as you can today.",
  giftSentToday: "You have already sent this friend a gift today.",
  collectLimit: "You have collected as many gifts as you can today.",
  notFriends: "You are not friends with this player.",
  helpersFull: "Enough friends have already helped with this.",
  alreadyHelped: "You have already helped with this.",
  nothingToHelp: "There is nothing to help with here.",
  repairedToday: "You already repaired a building in this yard today.",
  underAttack: "They are under attack right now.",
  noSuchPlayer: "There is no player with that name.",
  noSuchRequest: "That request is no longer waiting for an answer.",
  noSuchGift: "That gift is no longer waiting.",
  pinLimit: "You can pin up to 10 friends. Unpin one first.",
  self: "That's you!",
};

/**
 * A friends route refused (`409`); `data.reason` says why, with any details
 * beside it (`from`: unix seconds when it becomes possible, when known).
 */
export const friendRefusedErr = (reason: FriendRefusal, details: object = {}) =>
  new ClientSafeError({
    message: FRIEND_REFUSAL_MESSAGES[reason],
    status: Status.CONFLICT,
    data: { reason, ...details },
    isClientFriendly: true,
  });

/** Why an attack on a Brukkarg event yard is refused (beta 10, `services/events/yards/yardEventGate.ts`). */
export type EventYardRefusal =
  | "noEvent"
  | "notThisEvent"
  | "townHall"
  | "tutorial"
  | "notNext"
  | "destroyed"
  | "waves"
  | "noCopy";

const EVENT_YARD_REFUSAL_MESSAGES: Record<EventYardRefusal, string> = {
  noEvent: "This event is over.",
  notThisEvent: "That yard is not part of the event on now.",
  townHall: "This event is for Town Hall 2 to 4.",
  tutorial: "Finish the guided start to take part.",
  notNext: "Beat the yards in order.",
  destroyed: "You already wrecked that yard.",
  waves: "Hold off more Brukkarg waves first.",
  noCopy: "Your yard has not been copied yet. Try again.",
};

/**
 * An attack on a Brukkarg event yard refused before anything is written:
 * no event on, a yard of another event, the player outside the event's Town
 * Hall range, a yard out of order or wrecked already, or (Brukkarg War) not
 * enough waves beaten yet.
 *
 * @param detail - Figures for the client, e.g. `next` (the yard to attack) or `waves` (needed).
 */
export const eventYardRefusedErr = (reason: EventYardRefusal, detail: object = {}) =>
  new ClientSafeError({
    message: EVENT_YARD_REFUSAL_MESSAGES[reason],
    status: Status.CONFLICT,
    data: { reason, ...detail },
    isClientFriendly: true,
  });
