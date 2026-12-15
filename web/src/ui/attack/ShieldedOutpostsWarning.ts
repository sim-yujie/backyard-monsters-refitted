import type { RosterSource } from "@/game/attack/attackTarget";
import { formatSpan } from "@/game/maproom1/mr1Model";
import { outpostName } from "@/game/yard/outpostLabels";
import { gameIcon } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";

/** One shielded outpost as the warning names it. */
export interface ShieldedOutpost {
  readonly baseid: string;
  readonly col: number;
  readonly row: number;
  /** When its shield ends, server seconds; 0 when unknown. */
  readonly ends: number;
}

/** The rows the warning lists before "+N more". */
export const SHIELDED_ROWS = 4;

export const SHIELDED_OUTPOSTS_TEXT = {
  title: "Use shielded outposts?",
  lead: "Flinging from these outposts ends their shield.",
  /** "Outpost 242, 208", or the name the player gave it. */
  name: (outpost: ShieldedOutpost): string => outpostName(outpost.baseid) || `Outpost ${outpost.col}, ${outpost.row}`,
  left: (seconds: number): string => `${formatSpan(seconds)} left`,
  more: (count: number): string => `+${count} more`,
  note: "Your other yards fling first.",
  cancel: "Cancel",
  go: "Use them",
} as const;

/** The warning's outposts from the roster's shielded sources (`shieldedSources`). */
export const shieldedOutpostsOf = (sources: readonly RosterSource[]): ShieldedOutpost[] =>
  sources.flatMap((source) =>
    source.shield ? [{ baseid: source.baseid, col: source.shield.col, row: source.shield.row, ends: source.shield.ends }] : [],
  );

/**
 * The shielded outposts warning (owner, 15 Dec 2026, desk card pvp-war1):
 * shown only when an attack cannot be made without the player's shielded
 * outposts (or the player asks to use them), naming each with its shield
 * left. Resolves true on "Use them", false on Cancel, Escape or the scrim.
 * The same dialog shell as the own-shield warning (`AttackShieldWarning.ts`).
 *
 * @param nowSeconds - The server's clock now, for the shield left.
 */
export const confirmUseShieldedOutposts = (
  container: HTMLElement,
  outposts: readonly ShieldedOutpost[],
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<boolean> =>
  new Promise((resolve) => {
    let answered = false;
    const answer = (value: boolean): void => {
      if (answered) return;
      answered = true;
      resolve(value);
    };
    const popup = new Popup({
      title: SHIELDED_OUTPOSTS_TEXT.title,
      className: "takeover-dialog shielded-outposts-dialog",
      onClose: () => answer(false),
    });

    const lead = document.createElement("p");
    lead.className = "takeover-dialog__lead";
    lead.textContent = SHIELDED_OUTPOSTS_TEXT.lead;

    const list = document.createElement("ul");
    list.className = "shielded-outposts-dialog__list";
    for (const outpost of outposts.slice(0, SHIELDED_ROWS)) {
      const row = document.createElement("li");
      row.className = "shielded-outposts-dialog__row";
      row.dataset["baseid"] = outpost.baseid;
      const name = document.createElement("span");
      name.className = "shielded-outposts-dialog__name";
      name.textContent = SHIELDED_OUTPOSTS_TEXT.name(outpost);
      name.title = name.textContent;
      row.append(gameIcon("shield", { size: 24, decorative: true }), name);
      if (outpost.ends > nowSeconds) {
        const left = document.createElement("span");
        left.className = "shielded-outposts-dialog__left";
        left.textContent = SHIELDED_OUTPOSTS_TEXT.left(outpost.ends - nowSeconds);
        row.append(left);
      }
      list.append(row);
    }
    if (outposts.length > SHIELDED_ROWS) {
      const more = document.createElement("li");
      more.className = "shielded-outposts-dialog__more u-muted";
      more.textContent = SHIELDED_OUTPOSTS_TEXT.more(outposts.length - SHIELDED_ROWS);
      list.append(more);
    }

    const note = document.createElement("p");
    note.className = "u-muted";
    note.textContent = SHIELDED_OUTPOSTS_TEXT.note;

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn--ghost";
    cancel.textContent = SHIELDED_OUTPOSTS_TEXT.cancel;
    cancel.addEventListener("click", () => popup.close());
    const go = document.createElement("button");
    go.type = "button";
    go.className = "btn btn--danger";
    go.dataset["useShielded"] = "";
    go.textContent = SHIELDED_OUTPOSTS_TEXT.go;
    go.addEventListener("click", () => {
      answer(true);
      popup.close();
    });
    const actions = document.createElement("div");
    actions.className = "takeover-dialog__actions";
    actions.append(cancel, go);

    popup.setContent(lead, list, note, actions);
    popup.mount(container);
  });
