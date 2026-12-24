import { createHash, timingSafeEqual } from "node:crypto";
import type { Context, Next } from "koa";

import { serviceKeyHash } from "../../config/ServiceAccountConfig.js";
import { notFound } from "../admin/adminGuard.js";

/**
 * The check in front of the limited key's own addresses
 * (`controllers/service/routes.ts`), the only place the key is looked at. It
 * is not a sign-in: the dashboard and the game never read this header, so
 * the key opens nothing else.
 *
 * Wrong, missing or not set up on the server all answer the same plain 404
 * as an unknown address. The key is compared by its SHA-256 in constant time
 * and never logged.
 */

export const SERVICE_KEY_HEADER = "x-service-key";

export const hashKey = (key: string): Buffer => createHash("sha256").update(key).digest();

export const isServiceKey = (sent: unknown, expected: Buffer | null): boolean =>
  typeof sent === "string" && sent !== "" && expected !== null && timingSafeEqual(hashKey(sent), expected);

export const serviceKeyOnly = async (ctx: Context, next: Next): Promise<void> => {
  if (!isServiceKey(ctx.headers[SERVICE_KEY_HEADER], serviceKeyHash())) {
    notFound(ctx);
    return;
  }
  await next();
};
