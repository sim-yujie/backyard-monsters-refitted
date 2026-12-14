import { guideApi, type GuideApi } from "@/api/guide";

/** Bob's free retry was just given: the map says "go again", not the first visit's line. */
let retried = false;

/** Notes the retry (the end panel's and home's Try again). */
export const noteRetry = (): void => {
  retried = true;
};

/** Whether the map's camp line is a retry's; cleared when the next attack starts. */
export const retryNoted = (): boolean => retried;

/** The attack has started again. */
export const clearRetry = (): void => {
  retried = false;
};

/**
 * Bob's free retry straight from the practice attack's end panel
 * (tutorial-fix, 14 Dec 2026): a lost practice attack no longer needs Return
 * to map first. The attack's landing has put the guide at `attack-result`
 * (`server/src/services/onboarding/guidedStart.ts`, `planPracticeLanding`), so
 * `guide/army` gives the 15 Pokeys and resets the camp. A landing still on
 * its way leaves the step at `attack`: asking `guide/advance` from there lets
 * the server's copy of the camp decide, and a win found that way goes home.
 *
 * @returns `retry` when the retry was given, `won` when the camp turned out
 *   beaten, `failed` when neither (the screen it leads to re-reads the step).
 */
export const practiceRetry = async (api: GuideApi = guideApi): Promise<"retry" | "won" | "failed"> => {
  try {
    await api.army();
    noteRetry();
    return "retry";
  } catch {
    // Not at `attack-result` yet: let the camp decide below.
  }
  try {
    const answer = await api.advance("attack");
    if (answer.onboarding?.guide.step === "home-goals") return "won";
  } catch {
    // Already past `attack`: the army call below says where.
  }
  try {
    await api.army();
    noteRetry();
    return "retry";
  } catch {
    return "failed";
  }
};
