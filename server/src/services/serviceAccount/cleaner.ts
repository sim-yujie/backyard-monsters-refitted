import { scrubText } from "../errors/errorText.js";

const escapeForPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Takes addresses, codes and these names out of a text. */
export const cleanerFor = (names: readonly (string | null | undefined)[]): ((text: string) => string) => {
  // A one- or two-letter name would blank out ordinary words. Longest first, so no name leaves half of another.
  const known = [...new Set(names.map((name) => name?.trim() ?? "").filter((name) => name.length >= 3))].sort((a, b) => b.length - a.length);
  const named = known.length ? new RegExp(known.map(escapeForPattern).join("|"), "gi") : null;
  return (text) => {
    const scrubbed = scrubText(text);
    return named ? scrubbed.replace(named, "[player]") : scrubbed;
  };
};
