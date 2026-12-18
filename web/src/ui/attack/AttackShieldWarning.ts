import { formatSpan } from "@/game/maproom1/mr1Model";
import { ownShieldLeft } from "@/game/attack/ownShield";
import { gameIcon } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";

export const ATTACK_SHIELD_TEXT = {
  title: "End your shield?",
  lead: "Attacking will end your shield. Attack anyway?",
  left: (seconds: number): string => `${formatSpan(seconds)} of shield left`,
  note: "Without it, other players can attack your yard.",
  cancel: "Cancel",
  go: "Attack",
} as const;

/**
 * The shield warning (owner, 14 Dec 2026): Flash's rule stays (attacking a
 * player ends your shield), but the game asks first. Shown before an attack
 * on another player's yard while the player's own shield runs, whoever they
 * are. Resolves true on Attack, false on Cancel, Escape or the scrim. The
 * same dialog shell as the friend and alliance mate warnings.
 *
 * @param secondsLeft - The shield left now (`ownShield.ts`).
 */
export const confirmAttackEndsShield = (container: HTMLElement, secondsLeft: number): Promise<boolean> =>
  new Promise((resolve) => {
    let answered = false;
    const answer = (value: boolean): void => {
      if (answered) return;
      answered = true;
      resolve(value);
    };
    const popup = new Popup({
      title: ATTACK_SHIELD_TEXT.title,
      className: "takeover-dialog attack-shield-dialog kit win-popup",
      onClose: () => answer(false),
    });

    const lead = document.createElement("p");
    lead.className = "takeover-dialog__lead";
    lead.textContent = ATTACK_SHIELD_TEXT.lead;

    const left = document.createElement("p");
    left.className = "attack-shield-dialog__left";
    const leftText = document.createElement("span");
    leftText.textContent = ATTACK_SHIELD_TEXT.left(secondsLeft);
    left.append(gameIcon("shield", { size: 24, decorative: true }), leftText);

    const note = document.createElement("p");
    note.className = "u-muted";
    note.textContent = ATTACK_SHIELD_TEXT.note;

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn--ghost";
    cancel.textContent = ATTACK_SHIELD_TEXT.cancel;
    cancel.addEventListener("click", () => popup.close());
    const go = document.createElement("button");
    go.type = "button";
    go.className = "btn btn--danger";
    go.textContent = ATTACK_SHIELD_TEXT.go;
    go.addEventListener("click", () => {
      answer(true);
      popup.close();
    });
    const actions = document.createElement("div");
    actions.className = "takeover-dialog__actions";
    actions.append(cancel, go);

    popup.setContent(lead, left, note, actions);
    popup.mount(container);
  });

/** How {@link askBeforeShieldEnds} reads the shield and asks; the real ones by default. */
export interface ShieldAsk {
  /** Seconds of the player's own shield left (`ownShield.ts`); 0 for none. */
  readonly left: () => number;
  readonly confirm: (container: HTMLElement, secondsLeft: number) => Promise<boolean>;
}

export const SHIELD_ASK: ShieldAsk = { left: () => ownShieldLeft(), confirm: confirmAttackEndsShield };

/**
 * The shield warning for a start that ends the shield outside
 * `attackWithFriendWarning`: smart moving's "Move & attack" and Repeat attack
 * on a Map Room 2 camp (owner, 15 Dec 2026). Plain `true` without a shield
 * (the start goes on in the same tick, as before), else the player's answer.
 */
export const askBeforeShieldEnds = (container: HTMLElement, ask: ShieldAsk = SHIELD_ASK): true | Promise<boolean> => {
  const left = ask.left();
  return left <= 0 ? true : ask.confirm(container, left);
};
