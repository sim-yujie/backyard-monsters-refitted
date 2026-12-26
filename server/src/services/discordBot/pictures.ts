import { MAX_PICTURE_BYTES } from "../../config/DiscordBotConfig.js";
import { sniffImageType } from "../bugReports/bugReportImage.js";
import type { TriagePicture } from "../serviceAccount/claudeTriage.js";
import type { DiscordAttachment } from "./types.js";

/**
 * Fetches a ticket's picture from Discord's own file servers, for Claude
 * only: it is never stored. Anything that is not a JPEG, PNG or WebP by its
 * first bytes, is too big, or lies anywhere else is left out.
 */

const HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
/** Claude refuses a picture larger than this on a side. */
const MAX_SIDE = 8000;
const TIMEOUT_MS = 20_000;

export type PictureFetch = (url: string, init: { redirect: "error"; signal: AbortSignal }) => Promise<Response>;

/** `anyHost`: only for tests. No key is sent along: the address itself opens the file, for a day. */
export const fetchPicture = async (
  file: DiscordAttachment,
  { fetch: doFetch = fetch as PictureFetch, anyHost = false }: { fetch?: PictureFetch; anyHost?: boolean } = {}
): Promise<TriagePicture | null> => {
  try {
    const url = new URL(file.url);
    if (!anyHost && (url.protocol !== "https:" || !HOSTS.has(url.hostname) || url.port !== "")) return null;
    if ((file.size ?? 0) > MAX_PICTURE_BYTES || (file.width ?? 0) > MAX_SIDE || (file.height ?? 0) > MAX_SIDE) return null;
    const response = await doFetch(url.toString(), { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok || !response.body) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      // Leaving the loop cancels the download.
      if (size > MAX_PICTURE_BYTES) return null;
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    const type = sniffImageType(bytes);
    return type ? { type, bytes } : null;
  } catch {
    return null;
  }
};
