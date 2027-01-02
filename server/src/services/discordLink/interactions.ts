import { createPublicKey, verify, type KeyObject } from "node:crypto";

import { CODE_LENGTH, discordLinkSetup } from "../../config/DiscordLinkConfig.js";
import { logger } from "../../utils/logger.js";
import { enterCode, type Entered } from "./code.js";
import { isOurs, readCodePost } from "./codePost.js";
import type { LinkDeps } from "./link.js";
import { LINK_REFUSALS } from "./refusals.js";

/**
 * What Discord sends our server when somebody presses "Connect my game" on
 * the bot's post, and when they send the code typed into its box:
 *
 * https://docs.discord.com/developers/interactions/overview (the signature, PING)
 * https://docs.discord.com/developers/interactions/receiving-and-responding
 * https://docs.discord.com/developers/components/reference (button, label, text input)
 *
 * {@link isFromDiscord} comes before anything in the body is read. The answer
 * is the HTTP answer itself, within Discord's 3 seconds, and only the player
 * sees it. Never log the body: it holds the code and who the player is.
 */

const PING = 1;
const MESSAGE_COMPONENT = 3;
const MODAL_SUBMIT = 5;
const PONG = 1;
const MESSAGE = 4;
const MODAL = 9;
const EPHEMERAL = 1 << 6;

export const BUTTON_ID = "connect-my-game";
const BOX_ID = "connect-my-game-code";
const FIELD_ID = "code";

/** Older or further ahead than this, a signed request is refused: nobody can send one again later. */
const FRESH_SECONDS = 300;
/** After a signature that fits no key here, the stored key is read again at most this often. */
const READ_AGAIN_MS = 1_000;

export type Keys = (again: boolean) => Promise<string | null>;

/** The application's public key, kept in memory: a flood of forged requests asks the database once a second at most. */
export const storedKeys = ({ em, setup = discordLinkSetup }: LinkDeps, nowMs: () => number = Date.now): Keys => {
  let key: string | null = null;
  let readAt = -Infinity;
  /** Two requests at once share one reading: Discord tries an address with a right and a wrong signature together. */
  let reading: Promise<void> | null = null;
  const read = async (): Promise<void> => {
    const post = await readCodePost(em());
    key = isOurs(post, setup().config) ? post.publicKey : null;
  };
  return async (again) => {
    if ((again || key === null) && !reading && nowMs() - readAt >= READ_AGAIN_MS) {
      readAt = nowMs();
      reading = read().finally(() => (reading = null));
    }
    if (again || key === null) await reading;
    return key;
  };
};

const keyObject = (hex: string): KeyObject => createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(hex, "hex").toString("base64url") }, format: "jwk" });

const fits = (hex: string | null, signed: Buffer, signature: Buffer): boolean => {
  if (hex === null) return false;
  try {
    return verify(null, signed, keyObject(hex), signature);
  } catch {
    return false;
  }
};

export interface SignedRequest {
  readonly signature: string;
  readonly timestamp: string;
}

/** Whether the headers can be right at all, before the body is read. */
export const isFresh = ({ signature, timestamp }: SignedRequest, nowMs: number = Date.now()): boolean =>
  /^[0-9a-f]{128}$/i.test(signature) && /^\d{1,12}$/.test(timestamp) && Math.abs(nowMs / 1000 - Number(timestamp)) <= FRESH_SECONDS;

/** Whether Discord signed exactly this body for our application. */
export const isFromDiscord = async (keys: Keys, { signature, timestamp }: SignedRequest, body: string): Promise<boolean> => {
  const signed = Buffer.from(timestamp + body, "utf8");
  const sent = Buffer.from(signature, "hex");
  const key = await keys(false);
  if (fits(key, signed, sent)) return true;
  const newer = await keys(true);
  return newer !== key && fits(newer, signed, sent);
};

/** Only the player sees it, and it can mention nobody. */
const say = (content: string) => ({ type: MESSAGE, data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } } });

const box = () => ({
  type: MODAL,
  data: {
    custom_id: BOX_ID,
    title: "Connect my game",
    components: [
      {
        type: 18,
        label: "Code from the game",
        description: "Only enter a code from your own game, never one somebody sent you.",
        component: { type: 4, custom_id: FIELD_ID, style: 1, min_length: CODE_LENGTH, max_length: 20, required: true, placeholder: "ABCD-2345" },
      },
    ],
  },
});

/** The name as plain text: nothing in it can become a link, a mention or bold. */
const plain = (name: string): string => `\`${name.replace(/[`\r\n]/g, "")}\``;

export const enteredWords = (entered: Entered): string => {
  if (!entered.ok) return LINK_REFUSALS[entered.reason];
  const connected = `Connected to the game account ${plain(entered.player)}.`;
  return entered.waiting > 0
    ? `${connected} Go back to the game and collect your ${entered.waiting} Shiny in Goals.`
    : `${connected} No Shiny this time. This Discord account or your game account already got it.`;
};

/** What was typed, from the label's text input. */
const typedIn = (data: any): unknown => {
  const parts: any[] = Array.isArray(data?.components) ? data.components : [];
  return parts.map((part) => part?.component).find((one) => one?.custom_id === FIELD_ID)?.value;
};

/** The answer to a request {@link isFromDiscord} let through. */
export const answerInteraction = async (deps: LinkDeps, sent: any): Promise<object> => {
  if (sent?.type === PING) return { type: PONG };
  const { config } = (deps.setup ?? discordLinkSetup)();
  if (!config) return say(LINK_REFUSALS.off);
  const user = sent?.member?.user;
  if (sent?.application_id !== config.clientId || sent?.guild_id !== config.guildId || typeof user?.id !== "string" || !/^\d{15,21}$/.test(user.id)) {
    return say("This works only in the Backyard Monsters Revamped server.");
  }
  if (sent.type === MESSAGE_COMPONENT && sent.data?.custom_id === BUTTON_ID) return box();
  if (sent.type !== MODAL_SUBMIT || sent.data?.custom_id !== BOX_ID) return say("This button no longer works.");
  try {
    return say(enteredWords(await enterCode(deps, { id: user.id, name: String(user.username ?? "").slice(0, 64) }, typedIn(sent.data))));
  } catch (error) {
    // Not the error's own words: a database error repeats what was sent, the Discord id too.
    logger.error(`Connect Discord: a code could not be handled (${error instanceof Error ? error.name : "unknown"})`);
    return say("That did not work. Try again in a few minutes.");
  }
};
