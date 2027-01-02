/**
 * Spam limits (issue #323), in one place so they are easy to change.
 *
 * Each is per player and counted over a window of `minutes`. They are
 * set well above what a normal player does in an hour, so only a script or a
 * spammer ever meets them.
 */
export interface SpamLimit {
  readonly max: number;
  readonly minutes: number;
}

export const SPAM_LIMITS = {
  /** Private messages sent (`sendmessage`), a truce request apart. 30 until they moved into the chat (owner, beta 13). */
  playerMail: { max: 120, minutes: 60 },
  /** Truces proposed, from a yard (`requesttruce`) or in a thread (`sendmessage` "trucerequest"). */
  truceRequest: { max: 20, minutes: 60 },
  /** Mail threads reported (`reportmessagethread`), which also blocks the player. */
  threadReport: { max: 20, minutes: 60 },
  /** Alliances created and edited, counted together. */
  allianceCreateEdit: { max: 10, minutes: 60 },
  /**
   * Lines said in alliance chat. Each is a database write, unlike global chat,
   * and chat runs faster than mail: this is five a minute held for an hour, on
   * top of the one-line-per-half-second throttle every room already has.
   */
  allianceChat: { max: 300, minutes: 60 },
  /** Pins and unpins at the top of alliance chat, counted together (`chat/chatPins.ts`). */
  alliancePin: { max: 30, minutes: 60 },
  /** Friend requests sent (`bm/friends/request`); the daily cap of 30 applies as well. */
  friendRequest: { max: 30, minutes: 60 },
  /** Friend requests answered or cancelled, friends removed, players blocked or unblocked, counted together. */
  friendAction: { max: 120, minutes: 60 },
  /** Tries at connecting Discord, started and finished counted apart (`controllers/discordLink/routes.ts`). */
  discordLink: { max: 10, minutes: 60 },
  /** Codes made for connecting Discord (`services/discordLink/code.ts`). */
  discordLinkCode: { max: 20, minutes: 60 },
  /**
   * Bug reports sent (`bugreport`, and by IP `bugreport/guest`), counted
   * before the Turnstile check; the daily cap (`config/BugReportConfig.ts`) applies as well.
   */
  bugReport: { max: 10, minutes: 60 },
  /**
   * Batches of browser errors the web client sends on its own (`clienterrors`,
   * and by IP `clienterrors/guest`), at most 10 errors each. The client sends at
   * most one batch a half minute and stops after a few, so a player meets this
   * only when something is badly wrong.
   */
  clientErrors: { max: 20, minutes: 60 },
  /**
   * The game page's safety-rule reports (`/api/csp-report`, patch 11.7), by
   * address. A blocked script on a page sends one each time it is tried, so a
   * page with a stuck add-on can send many; past this they are dropped quietly.
   */
  cspReports: { max: 30, minutes: 10 },
} as const satisfies Record<string, SpamLimit>;

/**
 * Chat socket limits (issue #323). The web client caps a line at 200
 * characters, so its largest message is under 1 KB; its login message is
 * about 100 bytes.
 */
export const CHAT_SOCKET_LIMITS = {
  /** Largest message accepted once logged in; Bun closes the connection above it. */
  maxMessageBytes: 4 * 1024,
  /** Largest message accepted before login; the connection is closed above it. */
  maxUnauthenticatedBytes: 512,
  /** How long a connection may stay open without logging in. */
  authDeadlineMs: 10_000,
} as const;
