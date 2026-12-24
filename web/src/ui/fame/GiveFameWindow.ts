import { giveFame, refusedGive, type FameGive, type FameGiven, type FameReason, type FameTo } from "@/api/fame";
import { FAME_REASONS, GIVE_FAME, whyNoFame, type FameReasonEntry } from "@/game/fame/fameText";
import { el } from "@/ui/dom";
import { gameIcon } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import { btn, messageOf } from "@/ui/profile/OwnProfileControls";
import { whyWrap } from "@/ui/yard/whyBubble";
import { fameStar } from "./fameStar";

/**
 * Giving fame (beta 13, owner 22 Dec 2026): a small window over the profile
 * or the Wasteland's "Friends helped" note. First one of the four fixed
 * reasons, then "are you sure", because it cannot be taken back. The rules
 * are the server's (`services/fame/fame.ts`): a refusal there closes the
 * window's question and the button behind says why.
 */

export const FAME_TEXT = {
  week: "1 a week",
  sure: "This can't be taken back.",
  back: "Back",
  failed: "Could not give fame. Try again.",
} as const;

export interface GiveFameOptions {
  /** The modal layer. */
  readonly container: HTMLElement;
  readonly to: FameTo;
  /** The server's call by default; a test's or preview's own. */
  readonly send?: (userid: number, reason: FameReason) => Promise<FameGiven>;
  readonly onGiven: (done: FameGiven) => void;
  /** The server says it cannot be given now (given on another device, say). */
  readonly onRefused?: (give: FameGive) => void;
}

/** Longer than this, a name is set smaller, to stay whole on one line. */
const LONG_NAME = 15;

const nameOf = (to: FameTo, className = ""): HTMLElement => {
  const long = to.username.length > LONG_NAME ? "fame-give__name--long" : "";
  return el("strong", `fame-give__name ${className} ${long}`.trim().replace(/ +/g, " "), to.username);
};

/** Opens the window on its reasons. */
export const openGiveFame = (options: GiveFameOptions): Popup => {
  const { to } = options;
  const popup = new Popup({ title: GIVE_FAME, className: "fame-popup kit win-profile" });
  let busy = false;

  const pick = (focus?: FameReason): void => {
    const body = el("div", "fame-give");
    const head = el("p", "fame-give__to");
    head.append(nameOf(to), el("span", "fame-give__week", FAME_TEXT.week));
    const list = el("div", "fame-give__reasons");
    for (const reason of FAME_REASONS) {
      const button = btn("btn--outline fame-give__reason", "", () => sure(reason));
      button.dataset["reason"] = reason.id;
      button.append(gameIcon(reason.icon, { size: 24, decorative: true }), el("span", "", reason.label));
      list.append(button);
    }
    body.append(head, list);
    popup.setContent(body);
    popup.element.classList.remove("fame-popup--sure");
    if (focus) list.querySelector<HTMLButtonElement>(`[data-reason="${focus}"]`)?.focus();
  };

  const sure = (reason: FameReasonEntry): void => {
    const body = el("div", "fame-give");
    const plate = el("div", "fame-give__plate kit-plate");
    const why = el("p", "fame-give__why");
    why.append(gameIcon(reason.icon, { size: 24, decorative: true }), el("span", "", reason.label));
    plate.append(nameOf(to, "fame-give__name--big"), why);
    const note = el("p", "fame-give__note", FAME_TEXT.sure);
    note.setAttribute("role", "status");
    const back = btn("btn--outline fame-give__back", FAME_TEXT.back, () => pick(reason.id));
    const yes = btn("btn--primary fame-button fame-give__yes", "", () => {
      if (busy) return;
      busy = true;
      back.disabled = yes.disabled = true;
      (options.send ?? giveFame)(to.userid, reason.id)
        .then((done) => {
          popup.close();
          options.onGiven(done);
        })
        .catch((caught: unknown) => {
          const give = refusedGive(caught);
          if (give) options.onRefused?.(give);
          note.textContent = messageOf(caught, FAME_TEXT.failed);
          note.classList.add("fame-give__note--error");
          back.disabled = false;
          // A refusal stays refused; anything else (no connection) can be tried again.
          yes.disabled = give !== null;
        })
        .finally(() => {
          busy = false;
        });
    });
    yes.append(fameStar(), el("span", "", GIVE_FAME));
    const actions = el("div", "fame-give__actions");
    actions.append(back, yes);
    body.append(plate, note, actions);
    popup.setContent(body);
    popup.element.classList.add("fame-popup--sure");
    yes.focus();
  };

  pick();
  return popup.mount(options.container);
};

/** The "Give fame" button, or the same button greyed with why it cannot be given now. */
export const giveFameButton = (options: GiveFameOptions & { readonly give: FameGive; readonly quiet?: boolean }): HTMLElement => {
  const { give } = options;
  const button = btn(`${options.quiet ? "btn--outline" : "btn--primary"} fame-button`, "", () => void openGiveFame(options));
  if (give.can) {
    button.append(fameStar(), el("span", "", GIVE_FAME));
    button.setAttribute("aria-label", `${GIVE_FAME} to ${options.to.username}`);
    return button;
  }
  button.disabled = true;
  button.textContent = whyNoFame(give);
  button.title = WHY[give.reason] ?? button.textContent;
  return whyWrap(button, "fame-button__why");
};

/** The rule behind a greyed button, in a bubble on a tap. */
const WHY: Partial<Record<Extract<FameGive, { can: false }>["reason"], string>> = {
  usedThisWeek: "One fame a week",
  recently: "The same player again after 4 weeks",
  lowLevel: "Anyone can get fame. To give it, reach level 20",
  samePlace: "You play from the same place as this player",
};
