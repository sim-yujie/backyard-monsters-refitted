import { messagesApi, type AttackRow, type MessagesApi, type Revenge } from "@/api/messages";
import { MapRoomChoice } from "@/game/maproom/mapRoute";
import { sceneForMap } from "@/app/scenes/MapGateScene";
import { attackNoticeRealm, attackNoticeStatsOf } from "@/game/attack/attackNoticeStats";
import { setWatchRun } from "@/game/autoAttack/watchRun";
import { openDefence } from "@/game/defences/openDefence";
import { backToInferno } from "@/game/inferno/tribeReturn";
import { sentText } from "@/game/mail/mailbox";
import { setMapFocus } from "@/game/maproom/mapFocus";
import { setYardFocus } from "@/game/maproom/yardFocus";
import { playerPicture, showPlayerPicture } from "@/game/playerPicture";
import { SceneName } from "@/app/sceneName";
import { attackStatsRow } from "@/ui/attackNotice";
import { el } from "@/ui/dom";
import { modalLayer } from "@/ui/events/WhatsNewDialog";
import { gameIcon } from "@/ui/gameIcon";
import { scrollFade } from "@/ui/scrollFade";
import { Popup } from "@/ui/Popup";
import { openProfile } from "@/ui/profile/ProfileDialog";
import "./attacks.css";

/**
 * "See all attacks" (owner, beta 13): every attack on the player in the last
 * 14 days, out of the messages and onto the Notice Board. Who (their profile
 * a tap away), when, the damage and what was taken; then Replay where the
 * battle can still be played, and Revenge where the map would let the player
 * at them. The server decides both, so there are no dead buttons; Revenge
 * opens the map on that player, whose card has the usual Attack.
 */

export const ATTACKS_TEXT = {
  title: "Attacks on you",
  none: "Nobody attacked you in the last 14 days",
  failed: "Your attacks could not load.",
} as const;

export interface AttacksOptions {
  /** Goes to another scene, the board or map under the window left behind. */
  readonly goTo: (scene: string) => void;
  readonly container?: HTMLElement;
  readonly api?: Pick<MessagesApi, "attacks">;
  readonly watch?: typeof openDefence;
  readonly now?: () => number;
}

/** Opens the right map on the attacker. */
export const goForRevenge = (revenge: Revenge, goTo: (scene: string) => void): void => {
  if (revenge.map === "mr2") {
    setMapFocus({ cell: { col: revenge.cell[0], row: revenge.cell[1] }, open: true });
    goTo(sceneForMap(MapRoomChoice.MAP_ROOM_2));
  } else if (revenge.map === "mr1") {
    setYardFocus(revenge.baseid);
    goTo(SceneName.MAP_ROOM_1);
  } else {
    setYardFocus(revenge.baseid);
    backToInferno(true);
    goTo(SceneName.YARD);
  }
};

export const openAttacks = (options: AttacksOptions): Popup => {
  const popup = new Popup({ title: ATTACKS_TEXT.title, className: "attacks-popup kit win-attacks" });
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));
  const body = el("div", "attacks");
  body.setAttribute("aria-live", "polite");
  const leave = (scene: string): void => {
    popup.close();
    options.goTo(scene);
  };

  const button = (label: string, icon: "swords" | "camera", className: string, run: () => void): HTMLButtonElement => {
    const node = el("button", `btn ${className} attacks__button`);
    node.type = "button";
    node.append(gameIcon(icon, { size: 24, decorative: true }), label);
    node.addEventListener("click", run);
    return node;
  };

  const row = (attack: AttackRow): HTMLElement => {
    const item = el("li", "attacks__row");
    item.dataset["attack"] = attack.id;
    const { attacker, revenge } = attack;
    const face = el(attacker ? "button" : "span", "attacks__face");
    if (attacker && face instanceof HTMLButtonElement) {
      face.type = "button";
      face.setAttribute("aria-label", `${attacker.name}'s profile`);
      const image = el("img", "attacks__pic");
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      face.append(showPlayerPicture(image, playerPicture(attacker.userid, attacker.pic, attacker.photo, "small")));
      face.addEventListener("click", () => void openProfile({ container: modalLayer(), userid: attacker.userid }));
    } else face.append(gameIcon("swords", { size: 32, decorative: true }));

    const words = el("div", "attacks__words");
    const when = [sentText(attack.time, now()), attack.cell ? `Outpost (${attack.cell[0]}, ${attack.cell[1]})` : ""];
    words.append(el("strong", "attacks__what", attack.subject), el("span", "attacks__when", when.filter(Boolean).join(" · ")));
    const stats = attackNoticeStatsOf(attack.stats);
    if (stats) words.append(attackStatsRow(stats, attackNoticeRealm(attack.type)));
    // An older notice has no numbers of its own: its words say them.
    else if (attack.text) words.append(el("p", "attacks__text", attack.text));
    item.append(face, words);

    const actions = el("div", "attacks__actions");
    if (attack.replay !== null) {
      const id = attack.replay;
      const replay = button("Replay", "camera", "attacks__replay", () => {
        replay.disabled = true;
        void (options.watch ?? openDefence)(id).then((opening) => {
          if ("run" in opening) {
            setWatchRun(opening.run);
            leave(SceneName.WATCH);
          } else {
            const note = el("span", "attacks__note", opening.refusal);
            note.setAttribute("role", "status");
            replay.replaceWith(note);
          }
        });
      });
      actions.append(replay);
    }
    if (revenge) actions.append(button("Revenge", "swords", "btn--primary", () => goForRevenge(revenge, leave)));
    if (actions.childElementCount > 0) item.append(actions);
    return item;
  };

  const load = async (): Promise<void> => {
    body.replaceChildren(el("p", "attacks__empty", "Loading…"));
    try {
      const attacks = await (options.api ?? messagesApi).attacks();
      if (attacks.length === 0) {
        const quiet = el("div", "attacks__empty");
        quiet.append(gameIcon("shield", { size: 32, decorative: true }), el("span", "", ATTACKS_TEXT.none));
        body.replaceChildren(quiet);
        return;
      }
      const list = el("ul", "attacks__list");
      list.append(...attacks.map(row));
      body.replaceChildren(list);
      const scroller = body.closest<HTMLElement>(".panel__body");
      if (scroller) scrollFade(scroller, list);
    } catch {
      const failed = el("div", "attacks__empty");
      const again = el("button", "btn btn--primary", "Try again");
      again.type = "button";
      again.addEventListener("click", () => void load());
      failed.append(el("span", "", ATTACKS_TEXT.failed), again);
      body.replaceChildren(failed);
    }
  };

  popup.setContent(body).mount(options.container ?? modalLayer());
  void load();
  return popup;
};
