import type Anthropic from "@anthropic-ai/sdk";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { ZodType } from "zod";

import { logger } from "../../utils/logger.js";
import { reserveCall, settleCall, type UsedUp } from "./budget.js";
import { costOf, readAnswerAs, readFailure, reserveFor, type ClaudeClient } from "./claudeTriage.js";

export type Asked<T> =
  | { readonly kind: "answer"; readonly answer: T }
  /** Asking this again will not help. `refused`: Claude would not take the request as it is (a picture, say). */
  | { readonly kind: "unreadable"; readonly refused: boolean }
  | { readonly kind: "stop"; readonly stop: UsedUp | "setup" | "busy" };

/** One question, asked a second time only when the first answer was malformed. Every try is reserved before and settled after. */
export const askClaude = async <T>(
  em: () => EntityManager,
  claude: ClaudeClient,
  request: Anthropic.MessageCreateParamsNonStreaming,
  schema: ZodType<T>,
  now: () => number,
  /** Which part of the month's money pays for it (`budget.ts`). `reportId`: the report from the game it is about. */
  about: { readonly usedFor: "discord" | "tickets" } | { readonly usedFor: "reports"; readonly reportId: number }
): Promise<Asked<T>> => {
  const reportId = about.usedFor === "reports" ? about.reportId : null;
  for (let attempt = 1; ; attempt++) {
    const usage = await reserveCall(em(), reportId, reserveFor(request), now(), about.usedFor);
    if (typeof usage === "string") return { kind: "stop", stop: usage };
    let message;
    try {
      message = await claude.create(request);
    } catch (error) {
      const failure = readFailure(error);
      await settleCall(em(), usage, failure.why, failure.unbilled ? { micros: 0, input: 0, output: 0 } : null);
      logger.warn(`${reportId === null ? "Discord bot" : `Report ${reportId}`}: Claude call failed (${failure.why})`);
      if (failure.kind === "report") return { kind: "unreadable", refused: true };
      return { kind: "stop", stop: failure.kind === "setup" ? "setup" : "busy" };
    }
    const result = readAnswerAs(message, schema);
    const { usage: tokens } = message;
    await settleCall(em(), usage, result.kind === "answer" ? "answered" : result.why, {
      micros: costOf(tokens),
      input: tokens.input_tokens + (tokens.cache_creation_input_tokens ?? 0) + (tokens.cache_read_input_tokens ?? 0),
      output: tokens.output_tokens,
    });
    if (result.kind === "answer") return result;
    if (!result.again || attempt === 2) return { kind: "unreadable", refused: false };
  }
};
