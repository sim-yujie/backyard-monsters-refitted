import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";

import { hashKey, SERVICE_KEY_HEADER } from "./serviceKey.js";

/**
 * The release script's side of the limited key (`scripts/service-account.ts`
 * is the command). The key comes from a file or the environment, never from
 * the command line, where other programs and the shell history would see it.
 */

export const USAGE = `Service account client. Commands:

  new-key <file>              make a key, save it in <file> (only you can read it) and print its SHA-256 for the server
  state                       the switch, this month's spend and maintenance
  maintenance status
  maintenance on [--minutes 1|5|10|15] [--message "..."] [--back-at <time>] [--wait]
                              10 minutes unless told otherwise; --wait returns when players are out
  maintenance off
  fixed <report id> [<report id> ...]
                              set reports to Fixed and tell their players (only after the patch is live)

Settings (environment):
  SERVICE_ACCOUNT_URL         the game server, e.g. https://api.example.com
  SERVICE_ACCOUNT_KEY_FILE    the file that holds the key (or SERVICE_ACCOUNT_KEY, the key itself)

Exit code: 0 done, 1 refused or failed, 2 wrong command.`;

export interface ClientDeps {
  readonly env: Record<string, string | undefined>;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly say: (line: string) => void;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
}

/** A mistake in the command or settings: its words are the whole message. */
class Wrong extends Error {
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

const call = async (deps: ClientDeps, method: "GET" | "POST", path: string, body?: Record<string, unknown>): Promise<Record<string, any>> => {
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

const maintenanceWords = (panel: Record<string, any>): string => {
  if (!panel.on) return "Maintenance is off.";
  const left = Math.ceil(panel.remainingMs / 1000);
  return left > 0 ? `Maintenance is on. Players are signed out in ${left} s.` : "Maintenance is on. Players are signed out.";
};

const parseOn = (args: string[]): { change: Record<string, unknown>; wait: boolean } => {
  const change: Record<string, unknown> = { action: "on", minutes: 10 };
  let wait = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i]!;
    if (flag === "--wait") {
      wait = true;
      continue;
    }
    const name = ({ "--minutes": "minutes", "--message": "message", "--back-at": "backAt" } as Record<string, string>)[flag];
    const value = args[++i];
    if (!name || value === undefined) throw new Wrong(`Unknown or unfinished option ${flag}.`, 2);
    change[name] = name === "minutes" ? Number(value) : value;
  }
  return { change, wait };
};

const newKey = (deps: ClientDeps, file: string | undefined): void => {
  if (!file) throw new Wrong("Say which file to save the key in.", 2);
  const key = randomBytes(32).toString("base64url");
  try {
    // "wx": never write over a key in use.
    writeFileSync(file, `${key}\n`, { mode: 0o600, flag: "wx" });
  } catch {
    throw new Wrong(`Could not write ${file} (it may already exist).`, 1);
  }
  deps.say(`Key saved in ${file}. Put this line in the server's production.env:`);
  deps.say(`SERVICE_ACCOUNT_KEY_SHA256=${hashKey(key).toString("hex")}`);
};

const run = async (args: string[], deps: ClientDeps): Promise<number> => {
  const [command, ...rest] = args;
  if (command === "new-key") {
    newKey(deps, rest[0]);
    return 0;
  }
  if (command === "state") {
    const { state, maintenance } = await call(deps, "GET", "/state");
    deps.say(`Switch: ${state.mode}. Claude this month: $${Number(state.spend.usedUsd).toFixed(2)} of $${state.spend.limitUsd}.`);
    deps.say(maintenanceWords(maintenance));
    return 0;
  }
  if (command === "maintenance" && rest[0] === "status" && rest.length === 1) {
    deps.say(maintenanceWords((await call(deps, "GET", "/state")).maintenance));
    return 0;
  }
  if (command === "maintenance" && rest[0] === "off" && rest.length === 1) {
    deps.say((await call(deps, "POST", "/maintenance", { action: "off" })).summary);
    return 0;
  }
  if (command === "maintenance" && rest[0] === "on") {
    const { change, wait } = parseOn(rest.slice(1));
    const { summary, maintenance } = await call(deps, "POST", "/maintenance", change);
    deps.say(summary);
    if (!wait) return 0;
    // Two seconds more, so the server is past the cut-off when asked.
    const until = deps.now() + Number(maintenance.remainingMs) + 2000;
    for (let left = until - deps.now(); left > 0; left = until - deps.now()) await deps.sleep(Math.min(left, 30_000));
    // The owner may have cancelled during the countdown: only the server knows.
    const after = (await call(deps, "GET", "/state")).maintenance;
    deps.say(maintenanceWords(after));
    if (!after.on || !after.cutOff) throw new Wrong("Maintenance was changed during the countdown. Stop and ask the owner.", 1);
    return 0;
  }
  if (command === "fixed" && rest.length > 0) {
    if (!rest.every((id) => /^[1-9]\d*$/.test(id))) throw new Wrong("Report ids are whole numbers.", 2);
    let failed = 0;
    for (const id of rest) {
      try {
        deps.say(`Report ${id}: ${(await call(deps, "POST", `/bugreports/${id}/fixed`)).summary}`);
      } catch (error) {
        if (!(error instanceof Wrong)) throw error;
        failed++;
        deps.say(`Report ${id}: NOT done. ${error.message}`);
      }
    }
    return failed ? 1 : 0;
  }
  throw new Wrong(USAGE, 2);
};

/** Runs one command; the exit code. */
export const runClient = async (args: string[], deps: ClientDeps): Promise<number> => {
  try {
    return await run(args, deps);
  } catch (error) {
    if (!(error instanceof Wrong)) throw error;
    deps.say(error.message);
    return error.code;
  }
};
