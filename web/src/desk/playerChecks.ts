import { ApiError } from "@/api/http";
import { sendBotCheck } from "../admin/api";
import { fetchPlayerReplays, openCheckReplay } from "../admin/checkReplay";
import { h } from "../admin/dom";
import { errorWords } from "../admin/shiny";
import type { Desk } from "./frame";
import { Ask } from "./more/page";
import { loadTries } from "./more/refused";
import { watchPlayer } from "./more/watch";
import { errorBox, link, linkBtn, quiet, Region, when } from "./parts";
import { moreHash } from "./route";

/** Is this player a robot or cheating: what can be looked at, and what can be sent. Each list is read when it is opened. */

const HOW: Readonly<Record<string, string>> = { m: "with a mouse", t: "by touch", p: "with a pen", x: "with mouse and touch" };

const lazy = (title: string, load: (region: Region) => Promise<void>): HTMLElement => {
  const region = new Region(h("div", {}));
  const element = h("details", { attrs: { "data-key": title } }, h("summary", {}, title), region.element);
  let read = false;
  element.addEventListener("toggle", () => {
    if (!element.open || read) return;
    read = true;
    region.show(null, () => [quiet("Reading…")]);
    void load(region);
  });
  return element;
};

const loadReplays = async (userid: number, region: Region): Promise<void> => {
  try {
    const { replays, keepDays, robotLike } = await fetchPlayerReplays(userid);
    region.show(replays, () => [
      replays.length
        ? h(
            "ul",
            { class: "rows" },
            ...replays.map((one) =>
              h(
                "li",
                { class: one.score !== null && one.score >= robotLike ? "is-warn" : "" },
                h("span", {}, h("strong", {}, one.passed ? "Right" : "Wrong"), h("small", {}, [when(one.answeredAt), one.solveMs === null ? null : `${(one.solveMs / 1000).toFixed(1)} seconds`, HOW[one.input]].filter(Boolean).join(", ")), one.score !== null && one.score >= robotLike ? h("small", { class: "need" }, `Moves like a robot${one.reasons ? `: ${one.reasons}` : ""}`) : null),
                one.hasReplay ? linkBtn("Watch it", () => openCheckReplay(one.id), `replay-${one.id}`) : h("small", {}, "Not recorded"),
              ),
            ),
          )
        : quiet(`None answered in the last ${keepDays} days.`),
      replays.length ? quiet(`Kept ${keepDays} days.`) : null,
    ]);
  } catch (err) {
    region.show(errorWords(err), () => [errorBox(`Not read: ${errorWords(err)}`)]);
  }
};

export const checksPart = (desk: Desk, userid: number, name: string): HTMLElement =>
  h(
    "div",
    {},
    h(
      "div",
      { class: "askrow" },
      new Ask("watch", {
        label: "Watch live",
        look: "",
        question: `Watch what ${name} presses?`,
        lines: ["You see each press as it happens.", "They are not told.", "It goes on until you stop it."],
        yes: "Yes, watch",
        run: () => watchPlayer(desk, userid),
      }).element,
      new Ask("check", {
        label: "Send a picture check",
        look: "",
        question: `Send ${name} a picture check?`,
        lines: ["They have to tap the right things in a picture before they can go on playing.", "They are not told why."],
        yes: "Yes, send it",
        run: async () => {
          try {
            await sendBotCheck(userid, "Sent from the player's page");
            desk.say(`A picture check is on its way to ${name}`);
          } catch (err) {
            if (!(err instanceof ApiError && err.status === 409)) throw err;
            desk.say("One is waiting for them already");
          }
        },
      }).element,
    ),
    lazy("Picture checks they answered", (region) => loadReplays(userid, region)),
    lazy("Saves the server refused", (region) => loadTries(userid, region)),
    h("p", { class: "links" }, link(moreHash("lines", "", { player: userid }), "What they said in chat"), link(moreHash("modmail", "", { player: userid }), "Mail from moderators"), link(moreHash("suspicious"), "Suspicious play")),
  );
