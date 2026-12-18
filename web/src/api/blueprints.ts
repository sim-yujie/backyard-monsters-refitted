import { get, postJson, send } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * Shared Yard Planner blueprints (beta 12, owner 18 Dec 2026;
 * `server/src/controllers/yardplanner/blueprintRoutes.ts`).
 *
 *   POST   /api/:apiVersion/bm/yardplanner/blueprints        { name, traps, nodes, baseid? } → { blueprint }
 *   GET    /api/:apiVersion/bm/yardplanner/received?baseid=  → { received }
 *   POST   /api/:apiVersion/bm/yardplanner/received          { code, baseid? } → { received, blueprint }
 *   DELETE /api/:apiVersion/bm/yardplanner/received/:code    → { received }
 *
 * `baseid` is the Inferno yard's, left out on the main yard: a main yard code
 * opens only there and an Inferno code only in the Inferno.
 */

const PATH = "/api/:apiVersion/bm/yardplanner";

/** The server's limits (`services/yardplanner/blueprintRules.ts`). */
export const BLUEPRINT_NAME_MAX = 20;
export const RECEIVED_MAX = 5;

export type BlueprintKind = "main" | "inferno";

/** One building in a blueprint: type and place only, never a level. */
export interface BlueprintNode {
  readonly t: number;
  readonly x: number;
  readonly y: number;
}

export interface Blueprint {
  /** `BP-XXXXX`. */
  readonly code: string;
  readonly name: string;
  /** The sharer's player name. */
  readonly sharer: string;
  readonly kind: BlueprintKind;
  /** The plot size it was made on (expansions bought). */
  readonly expansion: number;
  readonly traps: boolean;
  readonly nodes: readonly BlueprintNode[];
  readonly created: string;
}

const isNode = (raw: unknown): raw is BlueprintNode => {
  if (!raw || typeof raw !== "object") return false;
  const { t, x, y } = raw as Record<string, unknown>;
  return Number.isInteger(t) && Number.isInteger(x) && Number.isInteger(y);
};

/** A blueprint as the server sent it, or null when it is not one. */
export const readBlueprint = (raw: unknown): Blueprint | null => {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  if (typeof b.code !== "string" || typeof b.name !== "string") return null;
  if (b.kind !== "main" && b.kind !== "inferno") return null;
  return {
    code: b.code,
    name: b.name,
    sharer: typeof b.sharer === "string" ? b.sharer : "",
    kind: b.kind,
    expansion: Number.isInteger(b.expansion) ? (b.expansion as number) : 0,
    traps: b.traps === true,
    nodes: Array.isArray(b.nodes) ? b.nodes.filter(isNode).map(({ t, x, y }) => ({ t, x, y })) : [],
    created: typeof b.created === "string" ? b.created : "",
  };
};

const readList = (raw: unknown): Blueprint[] =>
  Array.isArray(raw) ? raw.map(readBlueprint).filter((one): one is Blueprint => one !== null) : [];

type BlueprintAnswer = ApiEnvelope & { blueprint?: unknown };
type ListAnswer = ApiEnvelope & { received?: unknown; blueprint?: unknown };

const withYard = <T extends Record<string, unknown>>(body: T, baseid?: string) =>
  baseid === undefined ? body : { ...body, baseid };

/** Makes a code from a frozen copy of the planner. */
export const shareBlueprint = async (
  share: { readonly name: string; readonly traps: boolean; readonly nodes: readonly BlueprintNode[] },
  baseid?: string,
): Promise<Blueprint> => {
  const answer = await postJson<BlueprintAnswer>(
    `${PATH}/blueprints`,
    withYard({ name: share.name, traps: share.traps, nodes: share.nodes.map(({ t, x, y }) => ({ t, x, y })) }, baseid),
  );
  const blueprint = readBlueprint(answer.blueprint);
  if (!blueprint) throw new Error("The server sent no blueprint.");
  return blueprint;
};

/** The player's pasted blueprints for this yard, newest first. */
export const listReceived = async (baseid?: string): Promise<Blueprint[]> =>
  readList((await get<ListAnswer>(`${PATH}/received`, baseid === undefined ? {} : { baseid })).received);

/** Pastes a code: answers with the list (the new one on top) and the blueprint. */
export const pasteBlueprint = async (
  code: string,
  baseid?: string,
): Promise<{ received: Blueprint[]; blueprint: Blueprint | null }> => {
  const answer = await postJson<ListAnswer>(`${PATH}/received`, withYard({ code }, baseid));
  return { received: readList(answer.received), blueprint: readBlueprint(answer.blueprint) };
};

/** Takes a blueprint off the list. */
export const removeReceived = async (code: string, baseid?: string): Promise<Blueprint[]> =>
  readList(
    (
      await send<ListAnswer>("DELETE", `${PATH}/received/${encodeURIComponent(code)}`, {
        query: baseid === undefined ? {} : { baseid },
      })
    ).received,
  );
