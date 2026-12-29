import { h } from "../admin/dom";
import { plural } from "../admin/format";
import { errorWords } from "../admin/shiny";
import { actOnAlliance, fetchAllianceLog, fetchAllianceReports, type AllianceReport, type AllianceStep } from "./calls";
import { DecisionForm, type Choice, type Decision } from "./forms";
import { CaseFrame, touches, type Desk, type Screen, type Topics } from "./frame";
import { doneBox, quiet, Reader, Region, when } from "./parts";

/** An alliance players reported for its name, its advert or its shield. */

type Step = Parameters<typeof actOnAlliance>[1];
const DONE: Readonly<Record<Step, string>> = { rename: "The alliance has a new name", clearad: "The advert is empty now", disband: "The alliance is gone", dismiss: "The reports are closed" };
const LOG_WORDS: Readonly<Record<AllianceStep["action"], string>> = { rename: "Renamed", clear_ad: "Advert emptied", disband: "Disbanded" };

export const allianceChoices = (report: Pick<AllianceReport, "alliance_id" | "name" | "member_count">): Choice[] => {
  const name = `“${report.name ?? ""}”`;
  const dismiss: Choice = { id: "dismiss", label: "Nothing is wrong", means: "Closes the reports. The alliance stays as it is.", reason: null, question: () => "Close these reports and change nothing?", yes: "Yes, close them" };
  if (report.name === null) return [dismiss];
  return [
    dismiss,
    { id: "rename", label: "Take the name away", means: `It becomes “#Alliance ${report.alliance_id}”. Its leader is asked to pick another name.`, reason: null, question: () => `Take the name ${name} away?`, yes: "Yes, take it away" },
    { id: "clearad", label: "Empty the advert", means: "The words under the name go. The leader can write new ones.", reason: null, question: () => `Empty the advert of ${name}?`, yes: "Yes, empty it" },
    { id: "disband", label: "Disband the alliance", means: `${report.member_count === 1 ? "Its 1 member loses" : `All ${report.member_count} members lose`} it and its bonuses at once. They can join another without waiting. It cannot be brought back.`, danger: true, reason: null, question: () => `Disband ${name} for good? ${plural(report.member_count, "member")} will be without an alliance.`, yes: "Yes, disband it" },
  ];
};

interface Reading {
  readonly report: AllianceReport | null;
  readonly log: readonly AllianceStep[];
}

export class AllianceCase implements Screen {
  readonly title = "Alliance report";
  readonly element: HTMLElement;
  private readonly key: string;
  private readonly frame: CaseFrame;
  private value: Reading | null = null;
  private readonly said = new Region(h("div", {}));
  private readonly know = new Region(h("div", {}));
  private readonly result = h("div", { attrs: { role: "status" } });
  private readonly formBox = new Region(h("div", {}));
  private readonly reader = new Reader(() => this.read());

  constructor(
    private readonly desk: Desk,
    private readonly id: number,
  ) {
    this.key = `alliance-${id}`;
    this.frame = new CaseFrame(desk, this.key, [
      ["said", "The report"],
      ["know", "Alliance"],
      ["fix", "Your decision"],
    ]);
    this.element = this.frame.element;
    void this.reader.ask();
  }

  refresh(topics: Topics): Promise<void> {
    return touches(topics, "alliances") ? this.reader.ask() : Promise.resolve();
  }

  casesChanged(): void {
    this.frame.draw();
  }

  step(by: number): void {
    this.frame.step(by);
  }

  leave(): void {
    this.frame.leave();
  }

  private async read(): Promise<void> {
    try {
      const [{ reports }, { log }] = await Promise.all([fetchAllianceReports({ alliance: this.id }), fetchAllianceLog(this.id)]);
      const report = reports[0] ?? null;
      if (!report && !log.length && !this.value) return this.frame.gone("Nobody reports this alliance now.");
      if (!this.value) {
        this.frame.ready();
        this.frame.body("said").replaceChildren(this.said.element);
        this.frame.body("know").replaceChildren(this.know.element);
        this.frame.body("fix").replaceChildren(this.result, this.formBox.element);
      }
      this.value = { report, log };
      this.draw(this.value);
    } catch (err) {
      if (!this.value) this.frame.fail(err, () => void this.reader.ask());
      else this.desk.say(`Not up to date: ${errorWords(err)}`);
    }
  }

  private draw({ report, log }: Reading): void {
    const name = report?.name ?? report?.reported_name ?? log[0]?.alliance_name ?? `#${this.id}`;
    this.frame.showHead({ critical: null, title: `Alliance “${name}”`, from: report ? `Reported by ${plural(report.reports, "player")}, last ${when(report.last_at)}` : "No open report" });
    this.said.show(report, () => [
      report?.reasons.length ? h("ul", { class: "log" }, ...report.reasons.map((reason) => h("li", {}, h("p", { class: "pre" }, reason)))) : quiet(report ? "They gave no reason." : "The reports are closed."),
    ]);
    this.know.show([report, log], () => [
      report
        ? h(
            "dl",
            { class: "pairs" },
            ...(
              [
                ["Name now", report.name ?? "It is gone"],
                report.name !== report.reported_name ? ["Name when reported", report.reported_name] : null,
                ["Advert now", report.description || "Empty"],
                report.reported_desc !== (report.description ?? "") ? ["Advert when reported", report.reported_desc || "Empty"] : null,
                ["Members", String(report.member_count)],
              ] as const
            ).flatMap((row) => (row ? [h("div", {}, h("dt", {}, row[0]), h("dd", { class: "pre" }, row[1]))] : [])),
          )
        : null,
      log.length ? h("h3", {}, "Done before") : quiet("Nothing was ever done about this alliance."),
      log.length ? h("ul", { class: "log" }, ...log.map((step) => h("li", {}, h("strong", {}, LOG_WORDS[step.action]), h("small", {}, when(step.created_at)), step.detail ? h("p", { class: "pre" }, step.action === "clear_ad" ? `It said: ${step.detail}` : step.detail.replace(" -> ", " became ")) : null))) : null,
    ]);
    // Another name or advert than the one looked at: decide again.
    this.formBox.show(report && [report.name, report.description, report.member_count], () => (report ? [new DecisionForm(this.desk, this.key, "What should happen?", allianceChoices(report), (decision) => this.act(decision)).element] : []));
    this.frame.set(new Set(report ? [] : ["fix"]), report ? { step: "fix", small: "Next step", words: "Your decision", go: "Go to your decision" } : { step: null, small: "All done", words: "No open report" });
  }

  private async act({ choice }: Decision): Promise<void> {
    await actOnAlliance(this.id, choice as Step);
    this.result.replaceChildren(doneBox(h("strong", {}, DONE[choice as Step])));
    this.desk.say(`${DONE[choice as Step]}.`);
    await this.reader.ask();
  }
}
