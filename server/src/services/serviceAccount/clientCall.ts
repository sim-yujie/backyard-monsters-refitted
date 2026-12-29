import { existsSync, readFileSync, statSync } from "node:fs";

import { SERVICE_KEY_HEADER } from "./serviceKey.js";

/** One call to the game server with the limited key, for the commands in `client.ts` and `clientDiscord.ts`. */

export interface ClientDeps {
  readonly env: Record<string, string | undefined>;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly say: (line: string) => void;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
}

/** A mistake in the command or settings: its words are the whole message. */
export class Wrong extends Error {
  constructor(
    message: string,
    readonly code: 1 | 2
  ) {
    super(message);
  }
}

const readKey = (env: ClientDeps["env"]): string => {
  const file = env.SERVICE_ACCOUNT_KEY_FILE?.trim();
  if (file) {
    if (!existsSync(file)) throw new Wrong(`No key file at ${file}.`, 1);
    if (statSync(file).mode & 0o077) throw new Wrong(`Others on this computer can read ${file}. Run: chmod 600 ${file}`, 1);
    const key = readFileSync(file, "utf8").trim();
    if (key) return key;
    throw new Wrong(`The key file ${file} is empty.`, 1);
  }
  const key = env.SERVICE_ACCOUNT_KEY?.trim();
  if (key) return key;
  throw new Wrong("Set SERVICE_ACCOUNT_KEY_FILE to the file that holds the key.", 1);
};

/** The server's address: https, or this computer. */
const readBase = (env: ClientDeps["env"]): string => {
  const raw = env.SERVICE_ACCOUNT_URL?.trim();
  if (!raw || !URL.canParse(raw)) throw new Wrong("Set SERVICE_ACCOUNT_URL to the game server's address.", 1);
  const url = new URL(raw);
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
    throw new Wrong("SERVICE_ACCOUNT_URL must start with https://, or the key could be read on the way.", 1);
  }
  return url.origin;
};

export const call = async (deps: ClientDeps, method: "GET" | "POST", path: string, body?: Record<string, unknown>): Promise<Record<string, any>> => {
  const base = readBase(deps.env);
  const key = readKey(deps.env);
  let response: Response;
  try {
    response = await deps.fetch(`${base}/api/v1/service${path}`, {
      method,
      // A redirect would carry the key to another address.
      redirect: "error",
      headers: { [SERVICE_KEY_HEADER]: key, ...(body && { "Content-Type": "application/json" }) },
      signal: AbortSignal.timeout(30_000),
      ...(body && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new Wrong(`Could not reach ${base}.`, 1);
  }
  const answer = (await response.json().catch(() => null)) as Record<string, any> | null;
  if (response.ok && answer) return answer;
  if (answer && typeof answer.error === "string") throw new Wrong(answer.error, 1);
  if (response.status === 404) {
    throw new Wrong("The server does not accept the key (404): it is wrong, not set up on the server, or tried too often in a minute.", 1);
  }
  throw new Wrong(`The server answered ${response.status}.`, 1);
};
