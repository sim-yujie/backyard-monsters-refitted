/**
 * Writes `src/services/discordBot/gameNotes.generated.ts` from the release
 * notes in docs/releases (`bun run gen:game-notes`). Run it when a release's
 * notes are done, so the Discord bot knows what the game has and since when.
 * A release's time is its git tag's; one that has no tag yet gets the time now,
 * and its real one the next time this runs.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { notesOfRelease } from "../src/services/discordBot/gameNotes.js";

const releases = join(import.meta.dir, "../../docs/releases");
const target = join(import.meta.dir, "../src/services/discordBot/gameNotes.generated.ts");

const tagged = new Map(
  execFileSync("git", ["for-each-ref", "refs/tags/v2.0.0-beta.*", "--format=%(refname:strip=2) %(creatordate:unix)"], { cwd: releases, encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.split(" ") as [string, string])
);
const releasedAt = (version: string): string => {
  const seconds = tagged.get(`v2.0.0-beta.${version}`);
  return new Date(seconds ? Number(seconds) * 1000 : Date.now()).toISOString().replace(/\.\d+Z$/, "Z");
};

const files = readdirSync(releases)
  .map((file) => ({ file, version: /^v2\.0\.0-beta\.([\d.]+)\.md$/.exec(file)?.[1] }))
  .filter((entry): entry is { file: string; version: string } => entry.version !== undefined)
  .sort((a, b) => a.version.localeCompare(b.version, "en", { numeric: true }));
const linesOf = (fixes: boolean) => files.flatMap(({ file, version }) => notesOfRelease(version, readFileSync(join(releases, file), "utf8"), fixes));
const rows = linesOf(false);
const fixes = linesOf(true);

writeFileSync(
  target,
  `/** Written by \`bun run gen:game-notes\` from docs/releases. Do not edit by hand. */
export const GAME_NOTES: readonly (readonly [version: string, section: string, text: string])[] = [
${rows.map((row) => `  ${JSON.stringify([row.version, row.section, row.text])},`).join("\n")}
];

/** What each release put right, for the dashboard's cases (services/cases). */
export const GAME_FIXES: readonly (readonly [version: string, section: string, text: string])[] = [
${fixes.map((row) => `  ${JSON.stringify([row.version, row.section, row.text])},`).join("\n")}
];

/** Every release and when it was tagged (UTC). */
export const RELEASES: readonly (readonly [version: string, at: string])[] = [
${files.map(({ version }) => `  ${JSON.stringify([version, releasedAt(version)])},`).join("\n")}
];
`
);
console.log(`${rows.length} lines and ${fixes.length} fixes from ${new Set(rows.map((row) => row.version)).size} releases`);
