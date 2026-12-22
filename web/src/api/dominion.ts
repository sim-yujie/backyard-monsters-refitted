import { postJson, type RequestOptions } from "./http";
import type { PracticeAction, PracticeView } from "./dominionTypes";

const PRACTICE_PATH = "/api/:apiVersion/bm/events/dominion/practice";
const PLAY_PATH = "/api/:apiVersion/bm/events/dominion/play";

export async function dominionPractice(action: PracticeAction, revision: number, options?: RequestOptions): Promise<PracticeView> {
  const response = await postJson<{ error: 0; practice: PracticeView }>(PRACTICE_PATH, { action, revision }, options);
  return response.practice;
}

export async function dominionPlay(
  startsAt: number, action: PracticeAction, revision: number, options?: RequestOptions,
): Promise<PracticeView> {
  const response = await postJson<{ error: 0; practice: PracticeView }>(PLAY_PATH, { startsAt, action, revision }, options);
  return response.practice;
}

export async function dominionPrepare(startsAt: number, action: PracticeAction, revision: number): Promise<PracticeView> {
  if (!["open", "move", "layout", "champion"].includes(action.kind)) throw new Error("Unavailable before Day 1.");
  const order = action.kind === "layout" ? { kind: action.kind, positions: action.positions } :
    action.kind === "move" ? { kind: action.kind, id: action.id, x: action.x, y: action.y } : action;
  const response = await postJson<{ error: 0; plan: PracticeView }>("/api/:apiVersion/bm/events/dominion/prepare", {
    startsAt, revision, action: order,
  });
  return response.plan;
}
