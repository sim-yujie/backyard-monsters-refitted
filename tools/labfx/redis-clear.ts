// Deletes this rig's own keys in its own Redis slot (LABFX_REDIS_URL), by listing them; never FLUSHDB.
// bun redis-clear.ts [pattern]   (default: every key in the slot; the slot is this helper's alone)
import { RedisClient } from "bun";

const url = process.env.LABFX_REDIS_URL ?? "redis://localhost:6379/15";
if (/\/0$/.test(url)) throw new Error("refusing to clear slot 0 (the owner's)");
const redis = new RedisClient(url);
const keys = (await redis.send("KEYS", [process.argv[2] ?? "*"])) as string[];
for (const key of keys) await redis.del(key);
console.log("deleted", keys.length, "keys in", url);
redis.close();
