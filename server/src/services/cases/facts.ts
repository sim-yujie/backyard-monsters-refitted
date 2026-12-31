import type { EntityManager } from "@mikro-orm/postgresql";

import type { Save } from "../../database/models/save.model.js";
import { housedCounts } from "../monsters/transferRules.js";
import { errorFingerprint } from "../errors/errorText.js";
import { listRepairs, type RepairRecord } from "../repairs/record.js";
import { giveFacts, lookAtYards, RESOURCES, type YardLook } from "../repairs/yardRepairs.js";
import { cleanerFor } from "../serviceAccount/cleaner.js";
import { highestAcademyLevels, housingCapacityNow, housingExpansionActive, housingUsedBy } from "../yard/housing.js";
import type { CaseSubject } from "./subject.js";
import { compareVersions, fixesLike, LIVE_VERSION, shortVersion } from "./versions.js";

/**
 * The facts of a case (docs/design/new-dashboard.md "Facts"): what the server
 * itself knows, each with where it comes from. Worked out when the case is
 * opened or asked about, with a handful of small indexed reads, and not
 * stored; only a case handed to the lead keeps the facts as they were.
 *
 * `value` is the owner's, whole, one item per line, and can name another player. `plain` is the same
 * without names, addresses or account numbers: the only one that goes to
 * Claude, to the lead's key and into a stored pack.
 */

export interface CaseFact {
  /** Stays the same while the fact is about the same thing, whatever its number on the page. */
  readonly id: string;
  /** "Game version". */
  readonly label: string;
  readonly value: string;
  readonly plain: string;
  /** Where the server read it: "Attack log". */
  readonly source: string;
  /** When it happened; the page shows it in the owner's own time. */
  readonly at: string | null;
  /** An error, or something stuck, full or on an old game version: the page shows these first. Left out when it is nothing of the kind. */
  readonly unusual?: true;
  /** The errors as they were recorded, whole, so the page need not read `value`'s wording. The owner's only. */
  readonly errors?: readonly CaseError[];
}

export interface CaseError {
  readonly message: string;
  readonly place: string;
  readonly screen: string;
  readonly gameVersion: string;
  readonly lastSeen: string | null;
  /** How many other players had it, counted up to a limit. */
  readonly others: number;
}

/** What the case's player holds and could be given, for what repairs apply (`options.ts`). */
export interface Holdings {
  readonly room: { readonly resources: boolean; readonly housing: boolean };
}

export interface CaseFacts {
  readonly facts: readonly CaseFact[];
  readonly yards: readonly YardLook[];
  readonly holdings: Holdings | null;
  /** Done from this very case. */
  readonly repairs: readonly RepairRecord[];
  /** The errors' kinds, for repeats. */
  readonly errorKinds: readonly string[];
}

const DAY_MS = 86_400_000;
const SCREEN_WORDS: Readonly<Record<string, string>> = { boot: "The loading screen", login: "The sign-in page", yard: "The yard", attack: "An attack", raid: "A raid", maproom2: "The map" };
/** Errors this close to the report count. */
const ERRORS_AROUND_MS = DAY_MS;
const ATTACKS_BACK_MS = 3 * DAY_MS;
const GIVEN_BACK_MS = 30 * DAY_MS;
const MOST = { sentErrors: 5, errors: 10, plainErrors: 4, attacks: 4, stuck: 6, given: 4, moderation: 3 } as const;
/** Counting how many players had an error stops here. */
const COUNT_CAP = 200;

const num = (value: number): string => Math.floor(value).toLocaleString("en-US");
const iso = (raw: Date | string): string => new Date(raw).toISOString();
const clip = (text: string, max = 220): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

const YARD_WORDS: Readonly<Record<string, string>> = { main: "main yard", outpost: "outpost", inferno: "Inferno yard" };
const yardWords = (type: string): string => YARD_WORDS[type] ?? "yard";

interface MainRow {
  banned: boolean;
  last_seen_at: Date | string | null;
  save: Save | null;
}

const readMain = async (em: EntityManager, userid: number): Promise<MainRow | null> => {
  const [row] = await em.execute<Record<string, any>[]>(
    `SELECT u.banned, u.last_seen_at, s.basesaveid, s.baseid, s.type, s.savetime, s.buildingdata, s.buildinghealthdata, s.storedata, s.outposts,
            s.resources, s.monsters, s.academy, s.lockerdata, s.credits
       FROM bym."user" u LEFT JOIN bym.save s ON s.basesaveid = u.save_basesaveid WHERE u.userid = ?`,
    [userid]
  );
  if (!row) return null;
  const { banned, last_seen_at, ...save } = row;
  return { banned: banned === true, last_seen_at, save: save.basesaveid === null ? null : (save as unknown as Save) };
};

const errorsAround = (em: EntityManager, userid: number, at: number) =>
  em.execute<{ id: string; fingerprint: string; message: string; place: string; screen: string; last_seen: Date | string; game_version: string; players: string }[]>(
    `SELECT e.id, e.fingerprint, e.message, e.place, e.screen, e.game_version, r.last_seen,
            (SELECT count(DISTINCT o.userid) FROM (SELECT userid FROM bym.app_error_reporter WHERE error_id = e.id AND userid <> 0 LIMIT ${COUNT_CAP}) o) AS players
       FROM (SELECT error_id, max(last_seen) AS last_seen FROM bym.app_error_reporter
              WHERE userid = ? AND userid <> 0 AND last_seen BETWEEN ? AND ? GROUP BY error_id ORDER BY 2 DESC LIMIT ${MOST.errors}) r
       JOIN bym.app_error e ON e.id = r.error_id WHERE e.level = 'error' ORDER BY r.last_seen DESC`,
    [userid, new Date(at - ERRORS_AROUND_MS), new Date(at + ERRORS_AROUND_MS)]
  );

interface ReplayRow {
  id: string;
  attacker_username: string;
  attacked_at: Date | string;
  damage_before: number;
  damage_after: number;
  loot: Record<string, unknown> | string | null;
  housed_lost: number;
  attacker_left: boolean;
}

/** Attacks on them, with how each ended. */
const attacksReceived = (em: EntityManager, userid: number, now: number) =>
  em.execute<ReplayRow[]>(
    `SELECT id, attacker_username, attacked_at, damage_before, damage_after, loot, housed_lost, attacker_left
       FROM bym.defence_replay WHERE defender_userid = ? AND landed_at > ? ORDER BY landed_at DESC LIMIT ${MOST.attacks}`,
    [userid, new Date(now - ATTACKS_BACK_MS)]
  );

/** Attacks by either side as they began. The log does not hold how one ended. */
const attackLog = (em: EntityManager, column: "attacker_userid" | "defender_userid", userid: number, now: number) =>
  em.execute<{ id: string; type: string; attacker_username: string; defender_username: string; attacktime: Date | string }[]>(
    `SELECT id, type, attacker_username, defender_username, attacktime FROM bym.attack_logs
      WHERE ${column} = ? AND attacktime > ? ORDER BY attacktime DESC LIMIT ${MOST.attacks}`,
    [userid, new Date(now - ATTACKS_BACK_MS)]
  );

const lootWords = (raw: ReplayRow["loot"]): string => {
  const loot = (typeof raw === "string" ? (JSON.parse(raw) as Record<string, unknown>) : raw) ?? {};
  const parts = RESOURCES.map(([key, name]) => [name, Number(loot[key]) || 0] as const).filter(([, amount]) => amount > 0);
  return parts.length ? parts.map(([name, amount]) => `${num(amount)} ${name}`).join(", ") : "nothing";
};

const DONE_WORDS: Readonly<Record<string, string>> = { ban: "Banned", unban: "Ban lifted", mute: "Muted in chat", unmute: "Chat mute lifted", warn: "Warned" };

/** Everything the server knows about a case. */
export const gatherFacts = async (em: EntityManager, subject: CaseSubject, now: number): Promise<CaseFacts> => {
  const { player } = subject;
  const facts: CaseFact[] = [];
  const names = [player?.username];
  const add = (id: string, label: string, source: string, value: string, more: { at?: Date | string | null; plain?: string; errors?: readonly CaseError[]; unusual?: boolean } = {}): void => {
    facts.push({ id, label, value, plain: more.plain ?? value, source, at: more.at ? iso(more.at) : null, ...(more.unusual && { unusual: true }), ...(more.errors && { errors: more.errors }) });
  };
  const report = "The report";

  // Two queries at a time would each hold a connection of the pool; a case is opened by one person, so one after the other is quick enough.
  const caseRepairs = await listRepairs(em, subject.ref.kind === "report" ? { reportId: subject.ref.id } : { ticketId: subject.ref.id }, 10);
  const main = player ? await readMain(em, player.userid) : null;

  if (!player) {
    add("player", "Player", subject.ref.kind === "report" ? report : "Discord", subject.ref.kind === "report" ? "Sent without signing in, so the account is not known" : "The account is not known for certain");
  } else {
    const at = main?.last_seen_at ?? null;
    add("seen", "Last in the game", "The account", at ? "Seen" : "Not recorded", { at });
    if (main?.banned) add("banned", "Ban", "The account", "Banned right now", { unusual: true });
  }

  const version = shortVersion(subject.gameVersion);
  if (subject.gameVersion) {
    const behind = version !== "" && compareVersions(version, LIVE_VERSION) < 0;
    add("version", "Game version", report, behind ? `${version}, older than the live ${LIVE_VERSION}` : `${version || subject.gameVersion}, the live one`, { unusual: behind });
  }
  const device = [subject.device, subject.browser, subject.screenSize && `Screen ${subject.screenSize}`].filter(Boolean).join("\n");
  if (device) add("device", "Device", report, device);
  if (subject.screen) add("where", "Open when sent", report, SCREEN_WORDS[subject.screen] ?? subject.screen);
  if (subject.errors.length) {
    // The page gets them all, whole; Claude the last few, kept short.
    add("sent", "Errors just before", report, subject.errors.join("\n"), {
      unusual: true,
      plain: subject.errors.slice(-MOST.sentErrors).map((line) => clip(line)).join("\n"),
      errors: subject.errors.map((line) => ({ message: line, place: "", screen: "", gameVersion: version, lastSeen: null, others: 0 })),
    });
  }

  const errorKinds = subject.errors.map((line) => errorFingerprint("report", line, ""));
  if (player) {
    const errors = await errorsAround(em, player.userid, subject.at);
    const words = (cut: (text: string, most?: number) => string, list: typeof errors): string =>
      list
        .map((error) => {
          const others = Number(error.players) - 1;
          const shared = others > 0 ? `\nAlso seen by ${others >= COUNT_CAP - 1 ? `${COUNT_CAP - 1} or more` : others} other player${others === 1 ? "" : "s"}` : "";
          return `${cut(error.message)}${error.place ? `\nIn ${cut(error.place, 80)}` : ""}${shared}`;
        })
        .join("\n");
    if (errors.length) {
      add("errors", "Errors in their game", "Error log", words((text) => text, errors), {
        unusual: true,
        at: errors[0]!.last_seen,
        plain: words(clip, errors.slice(0, MOST.plainErrors)),
        errors: errors.map((error) => ({
          message: error.message,
          place: error.place,
          screen: error.screen,
          gameVersion: shortVersion(error.game_version) || error.game_version,
          lastSeen: iso(error.last_seen),
          others: Math.max(0, Number(error.players) - 1),
        })),
      });
      errorKinds.push(...errors.map(({ fingerprint }) => fingerprint));
    } else add("errors", "Errors in their game", "Error log", "None recorded in the day before and after");
  }

  let yards: readonly YardLook[] = [];
  let holdings: Holdings | null = null;
  if (player && main?.save) {
    const seconds = Math.floor(now / 1000);
    yards = await lookAtYards(em, player.userid, seconds);
    const stuck = yards.flatMap((yard) => yard.problems.map((problem) => ({ yard, problem })));
    for (const { yard, problem } of stuck.slice(0, MOST.stuck)) {
      const where = yard.baseid === null ? "Main yard" : yard.name;
      // An outpost's place on the map would name its owner.
      const nameless = yard.baseid === null ? "Main yard" : yard.name.replace(/ at .*/, "");
      const what = `${problem.what}${problem.job ? `, ${problem.job.toLowerCase()}` : ""}\n${problem.why}`;
      add(`stuck-${yard.baseid ?? "main"}-${problem.id}`, "Stuck", "The yard now", `${where}, ${what}`, { unusual: true, plain: `${nameless}, ${what}` });
    }
    if (stuck.length > MOST.stuck) add("stuck-more", "Stuck", "The yard now", `${stuck.length - MOST.stuck} more stuck jobs`, { unusual: true });
    if (stuck.length === 0) add("stuck-none", "Stuck", "The yard now", yards.length > 1 ? `Nothing, in all ${yards.length} yards` : "Nothing in the yard");
    const home = yards[0];
    if (home) {
      const { running, waiting, busy } = home.jobs;
      const parts = [`${running} running`, waiting ? `${waiting} waiting for a repair the player has to press` : "", `${busy} of ${home.workers} workers busy`];
      add("jobs", "Building jobs", "The yard now", parts.filter(Boolean).join("\n"), { unusual: waiting > 0 });
    }

    const { save } = main;
    const { resources, shiny } = giveFacts(save);
    const full = RESOURCES.filter(([key]) => resources.held[key]! >= resources.cap);
    add(
      "storage",
      "Storage",
      "The yard now",
      RESOURCES.map(([key, name]) => `${name}: ${num(resources.held[key]!)} of ${num(resources.cap)}${resources.held[key]! >= resources.cap ? ", full" : ""}`).join("\n"),
      { unusual: full.length > 0 }
    );
    const used = housingUsedBy(housedCounts(save.monsters), highestAcademyLevels([save.academy]));
    const space = housingCapacityNow(save as never, housingExpansionActive(save.storedata, seconds), seconds);
    add("housing", "Housing", "The yard now", `${num(used)} of ${num(space)} space used${used > space ? ", more than it holds" : ""}`, { unusual: space > 0 && used >= space });
    add("shiny", "Shiny", "The yard now", `${num(shiny)} held`);
    holdings = { room: { resources: full.length < RESOURCES.length, housing: space > used } };
  } else if (player) add("no-yard", "Yard", "The account", "This account has no yard");

  if (player) {
    const received = await attacksReceived(em, player.userid, now);
    for (const attack of received) {
      const words = [
        `Lost ${lootWords(attack.loot)}`,
        attack.housed_lost ? `${num(attack.housed_lost)} monsters lost in Housing` : "",
        `Damage ${attack.damage_before}% to ${attack.damage_after}%`,
        attack.attacker_left ? "The attacker left before the end" : "",
      ]
        .filter(Boolean)
        .join("\n");
      names.push(attack.attacker_username);
      add(`hit-${attack.id}`, "Attacked", "Defence replays", `By ${attack.attacker_username}\n${words}`, { at: attack.attacked_at, plain: `By another player\n${words}` });
    }
    if (received.length === 0) {
      for (const attack of await attackLog(em, "defender_userid", player.userid, now)) {
        names.push(attack.attacker_username);
        const where = `on their ${yardWords(attack.type)}; how it ended is not kept`;
        add(`hit-log-${attack.id}`, "Attacked", "Attack log", `By ${attack.attacker_username}, ${where}`, { at: attack.attacktime, plain: `By another player, ${where}` });
      }
    }
    for (const attack of await attackLog(em, "attacker_userid", player.userid, now)) {
      names.push(attack.defender_username);
      const where = `${yardWords(attack.type)}; how it ended is not kept`;
      add(`made-${attack.id}`, "Attacked somebody", "Attack log", `${attack.defender_username}'s ${where}`, { at: attack.attacktime, plain: `Another player's ${where}` });
    }

    const since = new Date(now - GIVEN_BACK_MS);
    const repairs = (await listRepairs(em, { userid: player.userid }, MOST.given)).filter((repair) => Date.parse(repair.at) > since.getTime());
    for (const repair of repairs) {
      add(`repair-${repair.id}`, "Repair", "Repairs", `${repair.title}${repair.yard ? `, ${repair.yard}` : ""}`, { at: repair.at, plain: repair.title });
    }
    const awards = await em.execute<{ id: string; amount: number; awarded_at: Date | string }[]>(
      `SELECT id, amount, awarded_at FROM bym.shiny_award WHERE userid = ? AND awarded_at > ? ORDER BY awarded_at DESC LIMIT ${MOST.given}`,
      [player.userid, since]
    );
    for (const award of awards) add(`gift-${award.id}`, "Shiny given", "Shiny gifts", `${num(award.amount)} Shiny from the game team`, { at: award.awarded_at });

    const actions = await em.execute<{ id: string; action: string; until: Date | string | null; created_at: Date | string }[]>(
      `SELECT id, action, until, created_at FROM bym.moderation_action WHERE userid = ? ORDER BY created_at DESC LIMIT ${MOST.moderation}`,
      [player.userid]
    );
    for (const action of actions) {
      const ends = action.until ? `, until ${iso(action.until).slice(0, 16).replace("T", " ")} UTC` : "";
      add(`moderation-${action.id}`, "Moderation", "Moderation log", `${DONE_WORDS[action.action] ?? action.action}${ends}`, { at: action.created_at });
    }
  }

  for (const [index, fix] of fixesLike(`${subject.words} ${subject.screen}`, version).entries()) {
    add(`fix-${fix.version}-${index}`, `Fixed in ${fix.version}`, "Release notes", fix.text);
  }

  // Whatever a fact was made from, no name, address or code of theirs is left in what goes out.
  const clean = cleanerFor(names);
  return {
    facts: facts.map((fact) => ({ ...fact, plain: clean(fact.plain) })),
    yards,
    holdings,
    repairs: caseRepairs,
    errorKinds: [...new Set(errorKinds)],
  };
};
