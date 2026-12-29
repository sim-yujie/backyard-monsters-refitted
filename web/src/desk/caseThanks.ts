import { awardCaseReporters, MAX_SHINY_AWARD, type ChatCaseView } from "../admin/api";
import { AWARD_MAIL, nameOf } from "../admin/cases";
import { h } from "../admin/dom";
import { count, plural } from "../admin/format";
import type { Desk } from "./frame";
import { Ask } from "./more/page";
import { doneBox } from "./parts";

const FAILED = { notReporter: "did not report this", noPlayer: "the account is gone", noMainYard: "has no yard" } as const;

/** Shiny for the players who reported a line that broke the rules. Nobody is given twice for one case. */
export const thanksForm = (desk: Desk, view: ChatCaseView, usual: (reporter: ChatCaseView["reporters"][number]) => number): HTMLElement => {
  const element = h("section", { class: "stack" });
  const draw = (now: ChatCaseView): void => {
    const open = now.reporters.filter((one) => one.award === null);
    const given = now.reporters.filter((one) => one.award !== null);
    const rows = open.map((reporter) => {
      const name = nameOf(reporter.userid, reporter.username);
      const tick = h("input", { attrs: { type: "checkbox" } });
      tick.checked = true;
      const amount = h("input", { attrs: { type: "number", inputmode: "numeric", min: "1", max: String(MAX_SHINY_AWARD), "aria-label": `Shiny for ${name}` } });
      amount.value = String(usual(reporter));
      return { reporter, name, tick, amount };
    });
    const picked = () => rows.filter((row) => row.tick.checked);
    const sum = (): number => picked().reduce((all, row) => all + (Number(row.amount.value) || 0), 0);
    const question = (): ConstructorParameters<typeof Ask>[1] => ({
      label: "Give Shiny",
      question: `Give ${count(sum())} Shiny to ${plural(picked().length, "player")}?`,
      lines: [`They get a mail in the game: "${AWARD_MAIL}"`],
      yes: "Yes, give",
      check: () => (!picked().length ? "Tick at least one player." : picked().some(({ amount }) => !/^\d+$/.test(amount.value) || Number(amount.value) < 1 || Number(amount.value) > MAX_SHINY_AWARD) ? `Give a whole number from 1 to ${count(MAX_SHINY_AWARD)}.` : null),
      run: async () => {
        const answer = await awardCaseReporters(view.id, picked().map((row) => ({ userid: row.reporter.userid, amount: Number(row.amount.value) })));
        const names = new Map(now.reporters.map((one) => [one.userid, nameOf(one.userid, one.username)]));
        desk.say(answer.given.length ? `Gave Shiny to ${plural(answer.given.length, "player")}` : "Nothing was given");
        draw(answer.case);
        for (const one of answer.failed) element.append(h("p", { class: "need" }, `${names.get(one.userid) ?? one.userid} got nothing: ${FAILED[one.reason]}.`));
      },
    });
    const ask = new Ask(`thanks-${view.id}`, question());
    for (const { tick, amount } of rows) for (const input of [tick, amount]) input.addEventListener("input", () => (ask.back(), ask.with(question())));
    element.replaceChildren(
      h("h3", { class: "h3" }, "Thank the players who reported it"),
      ...(given.length ? [doneBox("Given: ", given.map((one) => `${nameOf(one.userid, one.username)} (${count(one.award!.amount)})`).join(", "))] : []),
      ...(rows.length ? [h("ul", { class: "rows" }, ...rows.map(({ reporter, name, tick, amount }) => h("li", {}, h("label", { class: "tick" }, tick, h("span", {}, name, reporter.first ? h("small", {}, "the first") : reporter.late ? h("small", {}, "late") : null)), amount))), ask.element] : []),
    );
  };
  draw(view);
  return element;
};
