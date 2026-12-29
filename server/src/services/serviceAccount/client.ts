import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

import { call, Wrong, type ClientDeps } from "./clientCall.js";
import { CASES_USAGE, runCases } from "./clientCases.js";
import { DISCORD_USAGE, runDiscord } from "./clientDiscord.js";
import { hashKey } from "./serviceKey.js";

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
${CASES_USAGE}
${DISCORD_USAGE}

Settings (environment):
  SERVICE_ACCOUNT_URL         the game server, e.g. https://api.example.com
  SERVICE_ACCOUNT_KEY_FILE    the file that holds the key (or SERVICE_ACCOUNT_KEY, the key itself)

Exit code: 0 done, 1 refused or failed, 2 wrong command. "discord check" has its own.`;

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
  if (command === "discord") {
    const code = await runDiscord(rest, deps);
    if (code !== null) return code;
  }
  if (command === "cases") {
    const code = await runCases(rest, deps);
    if (code !== null) return code;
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
