/**
 * One request to Patreon, Stripe or the rates' bank for the server fund. Whatever goes wrong
 * becomes a {@link FundReadError} whose words are our own: an answer can hold
 * a donor's name and a request holds a key, so neither is ever quoted.
 */

/** How long one answer may take, body included. */
export const FUND_TIMEOUT_MS = 15_000;

/** A failed read. The message is safe to log and to show on the dashboard. */
export class FundReadError extends Error {
  constructor(
    message: string,
    /** The HTTP status, when there was an answer. */
    readonly status: number | null = null
  ) {
    super(message);
    this.name = "FundReadError";
  }
}

export interface FundRequest {
  readonly method?: "GET" | "POST";
  readonly headers: Record<string, string>;
  readonly body?: string;
}

/** Sends a request and gives back the answer's text. `who` names the site in a problem's words. */
export type FundFetchText = (who: string, url: string, request: FundRequest) => Promise<string>;

/** The same, for an answer in JSON. */
export type FundFetch = (who: string, url: string, request: FundRequest) => Promise<unknown>;

export const fundFetchText: FundFetchText = async (who, url, request) => {
  let response: Response;
  let text: string;
  try {
    // A redirect is refused, so the key only ever goes to the address we chose.
    response = await fetch(url, { ...request, redirect: "error", signal: AbortSignal.timeout(FUND_TIMEOUT_MS) });
    text = await response.text();
  } catch (error) {
    const late = error instanceof Error && error.name === "TimeoutError";
    throw new FundReadError(late ? `${who} did not answer in time.` : `${who} could not be reached.`);
  }
  if (!response.ok) throw new FundReadError(`${who} answered with an error (${response.status}).`, response.status);
  return text;
};

export const fundFetch: FundFetch = async (who, url, request) => {
  const text = await fundFetchText(who, url, request);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new FundReadError(`${who} sent an answer that could not be read.`);
  }
};

/** An object's fields, or none when it is not an object. */
export const fieldsOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** A list, or a failed read: an answer of another shape must not count as "no donations". */
export const listOf = (who: string, value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new FundReadError(`${who} sent an answer of an unexpected shape.`);
  return value;
};
