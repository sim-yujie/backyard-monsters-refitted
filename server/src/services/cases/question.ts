import type { EntityManager } from "@mikro-orm/postgresql";

import { isAdminUser } from "../../config/AdminConfig.js";
import { cleaner } from "../discordBot/words.js";
import type { CaseQuestion } from "./answer.js";
import type { CaseRef } from "./caseKey.js";
import { gatherFacts } from "./facts.js";
import { repairOptions } from "./options.js";
import { alikeTo, joinCases, readPool, signsOfSubject } from "./repeats.js";
import { readSubject, type CaseSubject } from "./subject.js";

export interface PreparedQuestion {
  readonly subject: CaseSubject;
  readonly question: CaseQuestion;
  /** Names to take out of the answer. */
  readonly names: readonly string[];
}

/**
 * Everything the server adds to a question about a case; on the way it puts
 * the case with others that are the same by the server's own signs. Null when
 * the case is gone. `words`: the player's own words when more than is kept.
 */
export const prepareQuestion = async (em: EntityManager, ref: CaseRef, now: number, words?: string, named: readonly string[] = []): Promise<PreparedQuestion | null> => {
  const kept = await readSubject(em, ref);
  if (!kept) return null;
  const subject = words === undefined ? kept : { ...kept, words };
  const found = await gatherFacts(em, subject, now);
  const options = await repairOptions(em, subject, found, isAdminUser);
  const alike = alikeTo(signsOfSubject(subject), await readPool(em, subject.key, now));
  // With every one of them: which of several was asked about first must not decide the groups.
  for (const { signs, same } of alike) if (same) await joinCases(em, subject.key, signs.key, "server");
  const names = [...named, ...(subject.player ? [subject.player.username] : [])];
  const others = alike.flatMap(({ signs }) => (signs.username ? [signs.username] : []));
  const clean = cleaner([...names, ...others]);
  return {
    subject,
    question: { facts: found.facts, options, similar: alike.map(({ signs }) => ({ key: signs.key, line: clean(signs.line) })) },
    names: [...names, ...others],
  };
};
