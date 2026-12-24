import type { TipKind } from "@/game/loginPrompt/loginTips";
import { postJson } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * The login tip's server side (beta 13, server `services/loginTip/loginTip.ts`).
 * The yard's load says which kinds may show (`logintip`); these go out
 * only when one is about to.
 */

const PATH = "/api/:apiVersion/bm/login-tip";

/** This page's own name, so a second device logging in at once is told no. */
const PAGE = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export interface LoginTipApi {
  /** About to open one: the kinds that may show now, none when another device has it or had it. */
  claim(): Promise<readonly TipKind[]>;
  /** A tip of `kind` has been drawn on the screen: the server remembers it. */
  shown(kind: TipKind): Promise<unknown>;
  /** "Don't remind me again today" was ticked: no tip for 24 hours. */
  quiet(): Promise<unknown>;
}

export const loginTipApi: LoginTipApi = {
  claim: async () => (await postJson<ApiEnvelope & { readonly kinds: readonly TipKind[] }>(`${PATH}/claim`, { page: PAGE })).kinds,
  shown: (kind) => postJson<ApiEnvelope>(`${PATH}/shown`, { kind }, { keepalive: true }),
  quiet: () => postJson<ApiEnvelope>(`${PATH}/quiet`, {}, { keepalive: true }),
};
