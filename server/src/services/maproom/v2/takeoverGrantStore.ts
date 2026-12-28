import { redis } from "../../../server.js";
import { logger } from "../../../utils/logger.js";
import { TAKEOVER_GRANT_SECONDS, type OfferedPrice, type TakeoverGrant } from "./takeoverGrant.js";

/**
 * Where takeover grants are kept (`takeoverGrant.ts`): Redis, one key per
 * outpost, like the attack sessions (`attackSessionStore.ts`). An outpost has
 * at most one grant, for the attacker who destroyed it, so the key is the
 * outpost and the attacker is in the value; every lookup starts from the
 * outpost. The key outlives the grant by a minute so a request at the last
 * second still reads it; `expiresAt` is what decides.
 */

const KEY_SLACK_SECONDS = 60;

export const takeoverGrantKey = (basesaveid: number) => `takeover-grant:${basesaveid}`;

/**
 * Records a grant.
 *
 * @param {TakeoverGrant} grant - The grant.
 */
export const startTakeoverGrant = async (grant: TakeoverGrant): Promise<void> => {
  await redis.setex(
    takeoverGrantKey(grant.basesaveid),
    TAKEOVER_GRANT_SECONDS + KEY_SLACK_SECONDS,
    JSON.stringify(grant)
  );
};

/**
 * Reads the grant on an outpost, live or just run out.
 *
 * @param {number} basesaveid - The outpost's save row.
 * @returns {Promise<TakeoverGrant | null>} The grant, or null if there is none.
 */
export const readTakeoverGrant = async (basesaveid: number): Promise<TakeoverGrant | null> => {
  const raw = await redis.get(takeoverGrantKey(basesaveid));
  if (!raw) return null;

  try {
    const grant = JSON.parse(raw) as TakeoverGrant;
    return Number.isFinite(grant?.attackerid) && Number.isFinite(grant?.expiresAt) ? grant : null;
  } catch {
    return null;
  }
};

/** Every script below acts on the very grant it was given only: the same outpost, attacker and end. */
const SAME_GRANT = `local raw = redis.call('GET', KEYS[1])
if not raw then return nil end
local ok, grant = pcall(cjson.decode, raw)
if not ok or grant.attackerid ~= tonumber(ARGV[1]) or grant.expiresAt ~= tonumber(ARGV[2]) then return nil end`;

/** Lowers the kept price in one step, so of two offers made at once neither puts a dearer one back. */
const OFFER_SCRIPT = `-- bymr:takeover-offer
${SAME_GRANT}
local kept = grant.offered or {}
local resources = math.min(kept.resources or math.huge, tonumber(ARGV[3]))
local shiny = math.min(kept.shiny or math.huge, tonumber(ARGV[4]))
if kept.resources ~= resources or kept.shiny ~= shiny then
  grant.offered = { resources = resources, shiny = shiny }
  redis.call('SET', KEYS[1], cjson.encode(grant), 'KEEPTTL')
end
return { string.format('%.0f', resources), string.format('%.0f', shiny) }`;

const END_SCRIPT = `-- bymr:takeover-end
${SAME_GRANT}
return redis.call('DEL', KEYS[1])`;

const onGrant = (script: string, grant: TakeoverGrant, ...args: number[]): Promise<unknown> =>
  redis.send("EVAL", [script, "1", takeoverGrantKey(grant.basesaveid), ...[grant.attackerid, grant.expiresAt, ...args].map(String)]);

/**
 * What to show the holder of a grant, kept with it so that the takeover
 * charges no more. A grant that ended meanwhile is not made again.
 *
 * @returns The price, or the lowest one they were shown before.
 */
export const offerTakeoverPrice = async <Price extends OfferedPrice>(grant: TakeoverGrant, price: Price): Promise<Price> => {
  const kept = await onGrant(OFFER_SCRIPT, grant, price.resources, price.shiny);
  if (!Array.isArray(kept)) return price;
  return { ...price, resources: Number(kept[0]), shiny: Number(kept[1]) };
};

/**
 * Ends a grant, taken or declined, and no other made on the outpost since.
 * For after the commit of what used it: a commit that failed must leave the
 * chance. So it never throws; one it could not end runs out by itself, and is
 * no use meanwhile (the outpost is its holder's, or protected again).
 */
export const endTakeoverGrant = async (grant: TakeoverGrant): Promise<void> => {
  try {
    await onGrant(END_SCRIPT, grant);
  } catch (err) {
    logger.warn(`The takeover chance on outpost ${grant.baseid} was used and could not be ended: ${err}`);
  }
};
