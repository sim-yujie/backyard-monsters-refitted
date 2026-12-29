import type { HandedCase } from "../cases/hand.js";
import { call, Wrong, type ClientDeps } from "./clientCall.js";
import { findingOf, options, WARNING, when } from "./clientOptions.js";

/** The lead's commands for cases the owner handed over (`controllers/service/cases.ts`). */

export const CASES_USAGE = `
  cases                       the cases the owner handed to you, longest waiting first
  cases show <case>           one of them: the owner's note, the numbered facts, the likely cause
                              (a case is report-12 or ticket-1234567890)
  cases finding <case> --file <file> | --text "..." | --clear
                              what you found, for the owner on the dashboard (plain text, 1500 characters);
                              on any report or ticket, also one that was not handed over
  cases back <case> --result fix-ready|not-a-fault|need-info|other --note "..."
                              gives it back to the owner`;

const RESULTS: Readonly<Record<string, string>> = { "fix-ready": "fix_ready", "not-a-fault": "not_a_fault", "need-info": "need_info", other: "other" };

const caseKey = (raw: string | undefined): string => {
  if (!raw || !/^(?:report-[1-9]\d*|ticket-\d+)$/.test(raw)) throw new Wrong("Name the case as report-12 or ticket-1234567890.", 2);
  return raw;
};

const firstLine = (text: string): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 100 ? `${line.slice(0, 99)}…` : line;
};

const show = ({ key, handedAt, note, pack, finding, status }: HandedCase): string[] => [
  `${key}  (${status}), handed over ${when(handedAt)}`,
  note ? `The owner says: ${note}` : "The owner left no note.",
  "",
  "What the player wrote:",
  ...(pack.words || "(nothing kept)").split("\n").map((line) => `  ${line}`),
  "",
  "Facts at the time:",
  ...pack.facts.map((fact, index) => `  ${String(index + 1).padStart(2)}. ${fact.label}: ${fact.value.split("\n").join("\n        ")}${fact.at ? `, ${when(fact.at)}` : ""}  [${fact.source}]`),
  "",
  pack.cause ? `Claude's guess (${pack.cause.sure}): ${pack.cause.text} Based on fact ${pack.cause.facts.join(", ") || "(gone since)"}.` : "Claude's guess: none, the facts carry no cause.",
  ...(pack.check ? [`To make sure: ${pack.check}`] : []),
  ...pack.repairs,
  ...(pack.alike.length ? [`Same fault, ${pack.players} players: ${pack.alike.join(", ")}`] : []),
  ...(finding ? ["", "Your finding so far:", ...finding.split("\n").map((line) => `  ${line}`)] : []),
];

/** Runs `cases ...`; null when there is no such command. */
export const runCases = async (args: readonly string[], deps: ClientDeps): Promise<number | null> => {
  const [command, ...rest] = args;
  if (command === undefined || (command === "list" && rest.length === 0)) {
    const cases = (await call(deps, "GET", "/cases")).cases as HandedCase[];
    deps.say(cases.length ? WARNING : "The owner has handed nothing over.");
    for (const one of cases) {
      deps.say(`${one.key}  since ${when(one.handedAt)}${one.pack.alike.length ? `, ${one.pack.players} players` : ""}${one.finding ? ", has your finding" : ""}`);
      deps.say(`  ${firstLine(one.pack.words) || "(no words kept)"}`);
      if (one.note) deps.say(`  the owner says: ${firstLine(one.note)}`);
    }
    return 0;
  }
  if (command === "show" && rest.length === 1) {
    const one = (await call(deps, "GET", `/cases/${caseKey(rest[0])}`)).case as HandedCase;
    deps.say(WARNING);
    for (const line of show(one)) deps.say(line);
    return 0;
  }
  if (command === "finding") {
    const key = caseKey(rest[0]);
    deps.say((await call(deps, "POST", `/cases/${key}/finding`, { finding: findingOf(rest.slice(1)) })).summary);
    return 0;
  }
  if (command === "back") {
    const key = caseKey(rest[0]);
    const given = options(rest.slice(1), ["--result", "--note"]);
    const result = RESULTS[given["--result"] ?? ""];
    if (!result) throw new Wrong(`--result wants one of ${Object.keys(RESULTS).join(", ")}.`, 2);
    if (!given["--note"]?.trim()) throw new Wrong('Say what you found: --note "...".', 2);
    deps.say((await call(deps, "POST", `/cases/${key}/back`, { result, note: given["--note"] })).summary);
    return 0;
  }
  return null;
};
