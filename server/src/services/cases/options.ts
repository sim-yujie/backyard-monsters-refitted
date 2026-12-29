import type { EntityManager } from "@mikro-orm/postgresql";

import { previewAccount } from "../repairs/accountHelp.js";
import type { RepairKind, RepairRecord } from "../repairs/record.js";
import type { StuckFix } from "../repairs/stuck.js";
import type { CaseFacts } from "./facts.js";
import type { CaseSubject } from "./subject.js";

/**
 * The repairs that apply to a case right now, worked out by the server. Claude
 * can only point at one of them by its number; it never fills one in. An
 * amount to give back is always the owner's: nothing records what was lost.
 */

export interface SuggestedRepair {
  readonly kind: RepairKind;
  readonly baseid?: string;
  readonly problem?: string;
  readonly fix?: StuckFix;
}

export interface RepairOption {
  /** "R1"; only for one question. */
  readonly id: string;
  readonly repair: SuggestedRepair;
  /** For the owner. */
  readonly words: string;
  /** The same without anything that names the player. */
  readonly plain: string;
}

const FIX_WORDS: Readonly<Record<StuckFix, string>> = { restart: "Set the stuck job going again", free: "Remove the stuck job", finish: "Finish the stuck job now" };
const MOST_STUCK = 6;

export const repairOptions = async (em: EntityManager, subject: CaseSubject, { yards, holdings }: CaseFacts, isGameTeam: (userid: number) => boolean): Promise<RepairOption[]> => {
  const { player } = subject;
  if (!player || player.bot) return [];
  const found: Omit<RepairOption, "id">[] = [];
  for (const yard of yards) {
    for (const problem of yard.problems.slice(0, MOST_STUCK)) {
      for (const fix of problem.fixes) {
        const words = (name: string): string => `${FIX_WORDS[fix]}: ${problem.what}, ${name}`;
        found.push({
          repair: { kind: "stuck", ...(yard.baseid !== null && { baseid: yard.baseid }), problem: problem.id, fix },
          words: words(yard.name),
          plain: words(yard.name.replace(/ at .*/, "")),
        });
      }
    }
  }
  const plainly = (kind: RepairKind, words: string): number => found.push({ repair: { kind }, words, plain: words });
  if (holdings) {
    if (holdings.room.resources) plainly("resources", "Give back resources (you fill in how much)");
    if (holdings.room.housing) plainly("monsters", "Give back monsters (you fill in which and how many)");
    plainly("shiny", "Give Shiny (you fill in how much)");
  }
  if (!isGameTeam(player.userid)) {
    for (const [kind, words] of [
      ["resetEmail", "Send the email to choose a new password"],
      ["signOut", "Sign the player out on every device"],
    ] as const) {
      // The repair's own check: an account it cannot be done for is not offered.
      const applies = await previewAccount(em, player.userid, { kind }).then(
        () => true,
        () => false
      );
      if (applies) plainly(kind, words);
    }
  }
  return found.map((option, index) => ({ id: `R${index + 1}`, ...option }));
};

const same = (a: SuggestedRepair, b: SuggestedRepair): boolean => a.kind === b.kind && a.baseid === b.baseid && a.problem === b.problem && a.fix === b.fix;

/** The option a stored suggestion still stands for, or null when it does not apply any more. */
export const optionFor = (repair: SuggestedRepair, options: readonly RepairOption[]): RepairOption | null => options.find((option) => same(option.repair, repair)) ?? null;

/** Whether the owner did it (or its kind) from this case since it was suggested. */
export const doneSince = (repair: SuggestedRepair, repairs: readonly RepairRecord[], since: string): boolean =>
  repairs.some((done) => done.kind === repair.kind && Date.parse(done.at) >= Date.parse(since) - 1000);
