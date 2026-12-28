/**
 * Writes `src/services/discordBot/gameNotes.generated.ts` from the release
 * notes in docs/releases (`bun run gen:game-notes`). Run it when a release's
 * notes are done, so the Discord bot knows what the game has.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { notesOfRelease } from "../src/services/discordBot/gameNotes.js";

const releases = join(import.meta.dir, "../../docs/releases");
const target = join(import.meta.dir, "../src/services/discordBot/gameNotes.generated.ts");

const rows = readdirSync(releases)
  .map((file) => ({ file, version: /^v2\.0\.0-beta\.([\d.]+)\.md$/.exec(file)?.[1] }))
  .filter((entry): entry is { file: string; version: string } => entry.version !== undefined)
  .sort((a, b) => a.version.localeCompare(b.version, "en", { numeric: true }))
  .flatMap(({ file, version }) => notesOfRelease(version, readFileSync(join(releases, file), "utf8")));

writeFileSync(
  target,
  `/** Written by \`bun run gen:game-notes\` from docs/releases. Do not edit by hand. */
export const GAME_NOTES: readonly (readonly [version: string, section: string, text: string])[] = [
${rows.map((row) => `  ${JSON.stringify([row.version, row.section, row.text])},`).join("\n")}
];
`
);
console.log(`${rows.length} lines from ${new Set(rows.map((row) => row.version)).size} releases`);
