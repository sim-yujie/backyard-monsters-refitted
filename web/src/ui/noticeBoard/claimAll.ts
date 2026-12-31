import type { ClaimFit, EventReward, GrantedReward } from "@/api/events";
import { grantedKrallenText, shortAmount } from "@/game/events/eventsModel";
import { grantedRewards } from "@/game/quests/questsModel";
import type { YardActionResult } from "@/game/yard/YardStore";
import { el } from "@/ui/dom";
import { claimedLine } from "@/ui/events/EventsPanel";
import { Popup } from "@/ui/Popup";
import type { ResourceKey } from "@/ui/resourceIcon";
import type { ClaimAllOffer } from "./contract";
import { posterButton, resourceChip } from "./poster";

/**
 * "Claim All" on the Notice Board (owner, 31 Dec 2026): one button per tab,
 * in the board's strip, shown when two or more of the tab's rewards are
 * ready. One request takes them all (server `services/events/claimAll.ts`,
 * which decides what is ready and what fits). When some would not fit in
 * storage it asks first: claim all, only what fits, or cancel.
 */

/** The button shows from this many rewards ready. */
export const CLAIM_ALL_FROM = 2;

/** The claim being sent, as `ctx.claiming()` and the events view name it. */
export const CLAIM_ALL = "all";

export const CLAIM_ALL_TEXT = {
  button: "Claim All",
  sending: "Claiming\u2026",
  title: "Storage is too full",
  lead: "These will not fit and would be lost:",
  note: "Only what fits: the rest stays here to claim later.",
  nothingFits: "None of these rewards fit right now.",
  all: "Claim all",
  fits: "Only what fits",
  cancel: "Cancel",
} as const;

/**
 * Rewards Claim All leaves to their own button, as the server does: a store
 * item starts its timer at once, and a clear's prize is the player's pick.
 */
export const needsOwnButton = (rewards: readonly EventReward[]): boolean =>
  rewards.some((reward) => reward.kind === "shopItem" || reward.kind === "eventClear");

type PileKey = Exclude<ResourceKey, "shiny">;

/** What the server says would be lost, and how many rewards fit whole. */
export interface WontFit {
  readonly lost: Partial<Record<PileKey, number>>;
  readonly fitting: number;
}

const wontFitOf = (detail: Readonly<Record<string, unknown>>): WontFit => ({
  lost: (detail["lost"] ?? {}) as WontFit["lost"],
  fitting: Number(detail["fitting"]) || 0,
});

const LOST_KEYS: readonly PileKey[] = ["r1", "r2", "r3", "r4"];

/** The question: `all`, `fits`, or null on Cancel, Escape or the scrim. */
export const askWontFit = (container: HTMLElement, { lost, fitting }: WontFit): Promise<"all" | "fits" | null> =>
  new Promise((resolve) => {
    let choice: "all" | "fits" | null = null;
    const popup = new Popup({
      title: CLAIM_ALL_TEXT.title,
      className: "takeover-dialog claim-all-ask kit win-popup",
      onClose: () => resolve(choice),
    });
    const lead = el("p", "takeover-dialog__lead", CLAIM_ALL_TEXT.lead);
    const amounts = el("div", "claim-all-ask__lost");
    amounts.append(
      ...LOST_KEYS.flatMap((key) => {
        const amount = lost[key] ?? 0;
        return amount > 0 ? [resourceChip(key, `\u2212${shortAmount(amount)}`, "lost")] : [];
      }),
    );
    const note = el("p", "u-muted", fitting > 0 ? CLAIM_ALL_TEXT.note : CLAIM_ALL_TEXT.nothingFits);
    const button = (label: string, kind: string, answer: typeof choice): HTMLButtonElement => {
      const one = el("button", `btn btn--${kind}`, label);
      one.type = "button";
      one.addEventListener("click", () => {
        choice = answer;
        popup.close();
      });
      return one;
    };
    const actions = el("div", "takeover-dialog__actions claim-all-ask__actions");
    // The safe answer first and in the main colour: nothing is lost by it.
    if (fitting > 0) actions.append(button(CLAIM_ALL_TEXT.fits, "primary", "fits"));
    actions.append(button(CLAIM_ALL_TEXT.all, "ghost", "all"), button(CLAIM_ALL_TEXT.cancel, "ghost", null));
    popup.setContent(lead, amounts, note, actions);
    popup.mount(container);
  });

/** One press: the request, the question when some would be lost, and the answer. Null when the player cancelled. */
export const sendClaimAll = async <Report>(
  container: HTMLElement,
  send: (fit: ClaimFit) => Promise<YardActionResult<Report>>,
): Promise<YardActionResult<Report> | null> => {
  const first = await send("ask");
  if (first.ok || first.refusal.reason !== "wontFit") return first;
  const choice = await askWontFit(container, wontFitOf(first.refusal.detail));
  return choice === null ? null : send(choice);
};

/** The same kinds added up: one Shiny figure, one pile of each resource. */
export const mergeRewards = (rewards: readonly EventReward[]): EventReward[] => {
  const merged = new Map<string, EventReward>();
  for (const reward of rewards) {
    const key =
      reward.kind === "speedup" || reward.kind === "shopItem"
        ? `${reward.kind}:${reward.item}`
        : reward.kind === "decoration"
          ? `${reward.kind}:${reward.type}`
          : reward.kind;
    const held = merged.get(key);
    if (!held) merged.set(key, reward);
    else if (held.kind === "resources" && reward.kind === "resources") {
      const amounts = { ...held.amounts };
      for (const one of LOST_KEYS) amounts[one] = (amounts[one] ?? 0) + (reward.amounts[one] ?? 0);
      merged.set(key, { kind: "resources", amounts });
    } else if ("amount" in held && "amount" in reward) merged.set(key, { ...held, amount: held.amount + reward.amount });
    else if ("count" in held && "count" in reward) merged.set(key, { ...held, count: held.count + reward.count });
  }
  return [...merged.values()];
};

/** The one notice a press ends in: how many rewards, and everything they paid, added up. */
export const claimedAllLine = (claimed: number, granted: readonly GrantedReward[]): HTMLElement => {
  const line = claimedLine(
    claimed === 1 ? "1 reward claimed" : `${claimed} rewards claimed`,
    // One badge per resource: the amounts differ, and a shared badge would say "1K/4K/2K".
    mergeRewards(grantedRewards(granted)).flatMap((reward): EventReward[] =>
      reward.kind === "resources"
        ? LOST_KEYS.flatMap((key) => {
            const amount = reward.amounts[key] ?? 0;
            return amount > 0 ? [{ kind: "resources", amounts: { [key]: amount } }] : [];
          })
        : [reward],
    ),
    // The rewards are the main yard's, in the Inferno too.
    "surface",
  );
  line.classList.add("claim-all-line");
  const krallen = grantedKrallenText(granted);
  if (krallen !== null) line.append(el("span", "events-claimed__more", krallen));
  return line;
};

/** The board's button for a tab's offer, or null while fewer than two rewards are ready. */
export const claimAllButton = (offer: ClaimAllOffer | null): HTMLButtonElement | null => {
  if (!offer || offer.ready < CLAIM_ALL_FROM) return null;
  const button = posterButton(offer.sending ? CLAIM_ALL_TEXT.sending : CLAIM_ALL_TEXT.button, offer.press);
  button.classList.add("nb-claim-all");
  button.disabled = offer.disabled;
  button.setAttribute("aria-label", `${CLAIM_ALL_TEXT.button}: ${offer.ready} rewards ready`);
  return button;
};
