import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { PatreonKeys } from "../../config/ServerFundConfig.js";

/**
 * Where Patreon's renewed keys are kept. A Patreon access token runs out, and
 * renewing it gives a NEW access and refresh token: the old pair is spent, so
 * the environment's pair only starts things off and the new one must outlive a
 * restart.
 *
 * It is one row of `bym.game_setting`, because the database is the one store
 * every server process shares that is also backed up (Redis may drop keys, and
 * a file inside the container goes with the next release). The row is locked
 * (AES-256-GCM) with a key made from SERVER_FUND_PATREON_CLIENT_SECRET, which
 * is only in the environment: a database copy or backup alone gives nobody
 * the tokens.
 */

export const TOKENS_KEY = "server_fund_patreon_tokens";

export interface TokenPair {
  readonly access: string;
  readonly refresh: string;
}

interface Sealed extends TokenPair {
  /** Which environment pair this one grew from: new tokens put in the environment win over it. */
  readonly seed: string;
}

const seedOf = (keys: PatreonKeys): string =>
  createHash("sha256").update(`${keys.clientId}\n${keys.accessToken}\n${keys.refreshToken}`).digest("hex");

const lockKey = (keys: PatreonKeys): Buffer =>
  Buffer.from(hkdfSync("sha256", keys.clientSecret, keys.clientId, "server-fund-patreon-tokens", 32));

export const seal = (pair: TokenPair, keys: PatreonKeys): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", lockKey(keys), iv);
  const body: Sealed = { access: pair.access, refresh: pair.refresh, seed: seedOf(keys) };
  const text = Buffer.concat([cipher.update(JSON.stringify(body), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), text]).toString("base64");
};

/** The stored pair, or null when it is not ours to use: another secret, other environment tokens, a broken row. */
export const unseal = (sealed: unknown, keys: PatreonKeys): TokenPair | null => {
  if (typeof sealed !== "string") return null;
  try {
    const raw = Buffer.from(sealed, "base64");
    const decipher = createDecipheriv("aes-256-gcm", lockKey(keys), raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    const body = JSON.parse(text) as Sealed;
    return body.seed === seedOf(keys) ? { access: body.access, refresh: body.refresh } : null;
  } catch {
    return null;
  }
};

export interface TokenStore {
  load(): Promise<TokenPair>;
  save(pair: TokenPair): Promise<void>;
}

/** A renewed pair the database would not take, kept by this process until it does (the old pair no longer works). */
let unsaved: { pair: TokenPair; seed: string } | null = null;

export const databaseTokenStore = (em: EntityManager, keys: PatreonKeys): TokenStore => {
  const save = async (pair: TokenPair): Promise<void> => {
    unsaved = { pair, seed: seedOf(keys) };
    await em.execute(
      `INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), NULL)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = NULL`,
      [TOKENS_KEY, JSON.stringify({ sealed: seal(pair, keys) })]
    );
    unsaved = null;
  };
  return {
    save,
    load: async () => {
      if (unsaved?.seed === seedOf(keys)) {
        const { pair } = unsaved;
        await save(pair);
        return pair;
      }
      const [row] = await em.execute<{ value: { sealed?: unknown } | null }[]>(
        `SELECT value FROM bym.game_setting WHERE key = ?`,
        [TOKENS_KEY]
      );
      return unseal(row?.value?.sealed, keys) ?? { access: keys.accessToken, refresh: keys.refreshToken };
    },
  };
};
