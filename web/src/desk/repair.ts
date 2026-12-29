import { MAX_REPLY } from "../admin/api";
import { h, type Child } from "../admin/dom";
import { count, plural } from "../admin/format";
import { errorWords, newRequestId } from "../admin/shiny";
import { ApiError } from "@/api/http";
import {
  confirmRepair,
  fetchRepairs,
  previewRepair,
  setCritical,
  type PlayerPageView,
  type Repair,
  type RepairPreview,
  type RepairRecord,
  type RepairsView,
  type ResourceKey,
  type StuckFix,
  type StuckProblem,
  type YardLook,
} from "./calls";
import { draftField, touches, type Desk, type Topics } from "./frame";
import { btn, doneBox, errorBox, ic, quiet, Reader, reasonOf, Region, skeleton, time, when } from "./parts";

/**
 * The owner's repairs for one player (docs/design/new-dashboard.md "Repairs"):
 * something stuck, giving back, and account help. Each one first asks the
 * server what it would change, shows that, and asks once more. The server
 * works it out again on the press and refuses when something is different.
 */

export type Group = "stuck" | "give" | "account";

/** Where the repair was started, which its record keeps. */
export interface CaseLink {
  readonly reportId?: number;
  readonly ticketId?: string;
}

const REASON_MAX = 200;
const NOTE_MAX = 300;
let forms = 0;

const FIX_WORDS: Readonly<Record<StuckFix, string>> = { restart: "Set it going", free: "Remove the job", finish: "Finish it now" };
const YES_WORDS: Readonly<Record<Repair["kind"], string>> = {
  stuck: "Yes, repair it",
  resources: "Yes, give it back",
  monsters: "Yes, give them back",
  shiny: "Yes, give it back",
  resetEmail: "Yes, send the email",
  changeEmail: "Yes, change the email",
  signOut: "Yes, sign them out",
};
const RESOURCES: readonly (readonly [ResourceKey, string])[] = [
  ["r1", "Twigs"],
  ["r2", "Pebbles"],
  ["r3", "Putty"],
  ["r4", "Goo"],
];

/** One repair in the list of what was done. */
export const repairWords = (repair: RepairRecord): string =>
  [
    `${repair.title}${repair.yard && repair.yard !== "Main yard" ? ` (${repair.yard})` : ""}: ${repair.changes.filter((change) => change.before !== change.after).map((change) => `${change.label}, ${change.before} → ${change.after}`).join("; ")}.`,
    `Why: ${repair.reason}`,
    repair.delivery === "failed" ? "The email could not be sent." : null,
  ]
    .filter(Boolean)
    .join(" ");

export const repairList = (repairs: readonly RepairRecord[]): Child =>
  repairs.length
    ? h("ul", { class: "log" }, ...repairs.map((repair) => h("li", {}, h("small", {}, time(repair.at)), h("span", {}, repairWords(repair)))))
    : quiet("Nothing was repaired yet.");

const kindWords = (one: { name: string; housed: number }): string => `${one.name} (has ${count(one.housed)})`;

const whole = (raw: string): number | null => {
  const text = raw.replace(/[\s,]/g, "");
  return text === "" ? 0 : /^\d{1,9}$/.test(text) ? Number(text) : null;
};

/** "What will change", a reason, the player's message, and the last press. */
class Confirm {
  readonly element = h("div", {});
  private readonly result = h("div", { attrs: { role: "status" } });
  private readonly foot = new Region(h("div", {}));
  private readonly what = new Region(h("div", { attrs: { "aria-live": "polite" } }));
  private busy = false;
  private problem: string | null = null;
  private preview: RepairPreview | null = null;
  private repair: Repair | null = null;
  /** Kept over a retry, so one press does its work once. */
  private requestId = "";
  private reason!: HTMLInputElement;
  private message: HTMLTextAreaElement | null = null;
  private send: HTMLInputElement | null = null;
  private check: HTMLInputElement | null = null;

  constructor(
    private readonly player: { readonly userid: number; readonly username: string },
    private readonly from: CaseLink,
    /** What the owner fills in, hidden while they are asked to confirm. */
    private readonly edit: HTMLElement,
    private readonly facts: () => PlayerPageView | null,
    private readonly done: () => void,
    /** Empties what the owner filled in, so the same thing is not given again by accident. */
    private readonly cleared: () => void = () => undefined,
  ) {}

  get open(): boolean {
    return this.preview !== null;
  }

  /** Asks the server what `repair` would change and shows it. */
  async look(repair: Repair, button: HTMLButtonElement): Promise<string | null> {
    button.disabled = true;
    this.result.replaceChildren();
    this.element.replaceChildren(this.result);
    try {
      const { preview } = await previewRepair(this.player.userid, repair);
      this.repair = repair;
      this.preview = preview;
      this.requestId = newRequestId();
      this.problem = null;
      this.build(preview);
      return null;
    } catch (err) {
      return errorWords(err);
    } finally {
      button.disabled = false;
    }
  }

  private build(preview: RepairPreview): void {
    const n = ++forms;
    const changed = (): void => {
      this.problem = null;
      this.draw();
    };
    this.reason = h("input", { attrs: { id: `repair-why-${n}`, type: "text", maxlength: String(REASON_MAX), autocomplete: "off", placeholder: "For example: lost in the update of 28 Dec" } });
    this.reason.addEventListener("input", changed);
    this.message = null;
    this.send = null;
    let messageBox: HTMLElement | null = null;
    if (preview.message !== null) {
      this.message = h("textarea", { attrs: { id: `repair-tell-${n}`, rows: "3", maxlength: String(MAX_REPLY) } });
      this.message.value = preview.message;
      // The words the server suggests follow the amounts; words the owner changed are left alone.
      this.message.addEventListener("input", changed);
      this.send = h("input", { attrs: { type: "checkbox", id: `repair-send-${n}` } });
      this.send.checked = preview.kind !== "stuck";
      const field = h("label", { class: "field", attrs: { for: this.message.id } }, h("span", {}, "The message, ", h("small", {}, "from The game team")), this.message);
      field.hidden = !this.send.checked;
      this.send.addEventListener("change", () => {
        field.hidden = !this.send!.checked;
        changed();
      });
      messageBox = h("div", { class: "form" }, h("label", { class: "tick" }, this.send, h("span", {}, `Tell ${this.player.username} in the game's mail`)), field);
    }
    this.check = null;
    let checkBox: HTMLElement | null = null;
    if (preview.kind === "changeEmail") {
      this.check = h("input", { attrs: { type: "checkbox", id: `repair-check-${n}` } });
      this.check.addEventListener("change", changed);
      checkBox = h(
        "div",
        { class: "form" },
        h("h3", { class: "h3" }, "Compare with what they told you"),
        factsToCompare(this.facts()),
        h("label", { class: "tick" }, this.check, h("span", {}, "I checked that this is really the player")),
      );
    }
    const form = h(
      "form",
      { class: "confirm repair", attrs: { novalidate: "", "aria-label": preview.title } },
      this.what.element,
      checkBox,
      h("label", { class: "field", attrs: { for: this.reason.id } }, h("span", {}, "Why, ", h("small", {}, "only you see this")), this.reason),
      messageBox,
      this.foot.element,
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.press();
    });
    this.edit.hidden = true;
    this.element.replaceChildren(this.result, form);
    this.draw();
    const head = form.querySelector<HTMLElement>("h3");
    head?.focus({ preventScroll: true });
    form.scrollIntoView({ block: "nearest" });
  }

  private close(): void {
    this.preview = null;
    this.edit.hidden = false;
    this.element.replaceChildren(this.result);
  }

  private async press(): Promise<void> {
    if (this.busy) return;
    const { preview, repair } = this;
    if (!preview || !repair) return;
    const [reason, message] = [this.reason.value.trim(), this.send?.checked ? this.message!.value.trim() : null];
    this.problem = this.check && !this.check.checked ? "Tick that you checked this is really the player." : !reason ? "Say why, in a few words. It is kept with the repair." : message === "" ? "Write the message, or take the tick away." : null;
    if (this.problem) {
      this.draw();
      (this.check && !this.check.checked ? this.check : !reason ? this.reason : this.message)?.focus();
      return;
    }
    this.busy = true;
    this.draw();
    try {
      const { repair: record } = await confirmRepair(this.player.userid, { repair, seen: preview.seen, requestId: this.requestId, reason, message, ...this.from, ...(this.check ? { checked: true } : {}) });
      this.close();
      this.result.replaceChildren(
        record.delivery === "failed"
          ? errorBox(repair.kind === "resetEmail" ? "The email could not be sent. Try again in a few minutes." : "The email is changed, but the old address could not be told.")
          : doneBox(h("strong", {}, `Done for ${this.player.username}: ${record.title}. `), afterWords(repair, message !== null)),
      );
      this.result.scrollIntoView({ block: "nearest" });
      this.cleared();
      this.done();
    } catch (err) {
      const body = err instanceof ApiError ? (err.body as { preview?: RepairPreview } | null | undefined) : null;
      if (reasonOf(err) === "changed" && body?.preview) {
        // Nothing was done. The owner looks at it as it is now and presses again.
        const same = this.message?.value === preview.message;
        this.preview = body.preview;
        if (same && this.message && body.preview.message) this.message.value = body.preview.message;
        this.requestId = newRequestId();
        this.problem = "Something changed since you looked, and nothing was done. This is how it is now.";
      } else if (reasonOf(err) === null) this.problem = `It is not certain that this was done: ${errorWords(err)} Press again: it is never done twice.`;
      else this.problem = `Nothing was done. ${errorWords(err)}`;
    }
    this.busy = false;
    this.draw();
  }

  private draw(): void {
    const { preview, busy } = this;
    if (!preview) return;
    for (const field of [this.reason, this.message]) if (field) field.readOnly = busy;
    for (const tick of [this.send, this.check]) if (tick) tick.disabled = busy;
    const typed = this.repair?.kind === "changeEmail" ? this.repair.email : null;
    this.what.show([preview], () => [
      h("h3", { class: "h3", attrs: { tabindex: "-1" } }, `${preview.title}${preview.yard ? `, ${preview.yard.toLowerCase()}` : ""}`),
      typed ? h("p", {}, "New email: ", h("strong", {}, typed)) : null,
      h(
        "ul",
        { class: "ba" },
        ...preview.changes.map((change) =>
          change.before === change.after
            ? h("li", { class: "one" }, h("span", { class: "n" }, change.label), h("span", {}, change.after))
            : h(
                "li",
                {},
                h("span", { class: "n" }, change.label),
                h("span", { class: "b" }, h("small", {}, "Now"), change.before),
                h("span", { attrs: { "aria-hidden": "true" } }, "→"),
                h("span", { class: "a" }, h("small", {}, "After"), change.after),
              ),
        ),
      ),
      ...preview.warnings.map((warning) => h("p", { class: "care-note" }, warning)),
      h("p", { class: "stay" }, preview.same),
    ]);
    this.foot.show([busy, this.problem, preview.kind], () => [
      this.problem ? h("p", { class: "need", attrs: { role: "alert" } }, this.problem) : null,
      h(
        "div",
        { class: "row" },
        btn(busy ? "Working…" : YES_WORDS[preview.kind], null, { submit: true, look: "primary", key: "repair-yes", off: busy }),
        btn("Go back", () => this.close(), { key: "repair-back", off: busy }),
      ),
    ]);
  }
}

const afterWords = (repair: Repair, told: boolean): string => {
  if (repair.kind === "resetEmail") return "The link works for 20 minutes.";
  if (repair.kind === "changeEmail") return "The old address was told. Next, send a password reset email if they cannot sign in.";
  if (repair.kind === "signOut") return "They have to sign in again.";
  return `If their game is open, it shows within a minute.${told ? " They got your message." : ""}`;
};

const factsToCompare = (player: PlayerPageView | null): HTMLElement =>
  player
    ? h(
        "ul",
        { class: "log" },
        ...(
          [
            ["Joined", when(player.joinedAt)],
            ["Last here", when(player.lastSeenAt)],
            ["Email now", player.emailMasked],
            ["Discord", player.discordTag ?? "Not linked"],
            ["Device of their last report", player.device ? `${player.device.device}, ${player.device.browser}` : "Not known"],
            ["Alliance", player.alliance ?? "None"],
            ["Yard", player.yard ? `Level ${player.yard.level}, Town Hall ${player.yard.townHall}` : "None"],
          ] as const
        ).map(([label, value]) => h("li", {}, h("small", {}, label), h("span", {}, value))),
      )
    : quiet("The facts about this player could not be read. Do not go on without them.");

/** One fold of the panel: what the owner fills in, and the confirm. */
interface Part {
  readonly fold: HTMLDetailsElement;
  readonly confirm: Confirm;
  draw(view: RepairsView): void;
}

const fold = (group: Group, title: string, ...body: Child[]): HTMLDetailsElement => h("details", { class: "do fix", attrs: { "data-fix": group } }, h("summary", {}, title), ...body);

export class RepairPanel {
  readonly element = h("div", { class: "repairs" }, skeleton());
  private readonly parts: Record<Group, Part>;
  private view: RepairsView | null = null;
  private built = false;
  private readonly reader = new Reader(() => this.read());

  constructor(
    private readonly desk: Desk,
    private readonly player: { readonly userid: number; readonly username: string },
    private readonly options: {
      readonly key: string;
      readonly from?: CaseLink;
      /** The kinds this case is about: they come first and are open. */
      readonly fits?: readonly Group[];
      readonly facts: () => PlayerPageView | null;
      /** After every reading and every repair. */
      readonly changed: (view: RepairsView) => void;
    },
  ) {
    this.parts = { stuck: this.stuckPart(), give: this.givePart(), account: this.accountPart() };
    void this.reader.ask();
  }

  async refresh(topics: Topics): Promise<void> {
    if (touches(topics, "repairs", "shiny", "player")) await this.reader.ask();
  }

  /** One suggested repair is on the page: the list of stuck things folds away once, so there is one thing to press. */
  private folded = false;
  foldFor(suggested: boolean): void {
    if (!suggested || this.folded || !this.built) return;
    this.folded = true;
    if (!Object.values(this.parts).some(({ confirm }) => confirm.open)) for (const { fold: part } of Object.values(this.parts)) part.open = false;
  }

  /**
   * "See what will change" of a suggested repair: the very press the owner
   * would make here. False when this panel does not offer it (any more).
   */
  start(repair: { readonly kind: Repair["kind"]; readonly baseid: string | null; readonly problem: string | null; readonly fix: StuckFix | null }): boolean {
    if (!this.built) return false;
    const { kind } = repair;
    const { fold: part, confirm } = this.parts[kind === "stuck" ? "stuck" : kind === "resources" || kind === "monsters" || kind === "shiny" ? "give" : "account"];
    part.open = true;
    part.scrollIntoView({ block: "start" });
    // Another one is being confirmed there: that one first.
    if (confirm.open) return true;
    if (kind === "stuck") {
      const button = part.querySelector<HTMLElement>(`[data-key="${CSS.escape(`${repair.baseid ?? "main"}:${repair.problem}:${repair.fix}`)}"]`);
      button?.click();
      return button !== null;
    }
    const pick = part.querySelector<HTMLElement>(`input[type="radio"][value="${kind}"]`);
    pick?.click();
    if (this.parts.account.fold === part) part.querySelector<HTMLElement>('[data-key="account-look"]')?.click();
    else [...part.querySelectorAll<HTMLElement>('input[type="text"]')].find((field) => !field.closest("[hidden]"))?.focus({ preventScroll: true });
    return pick !== null;
  }

  private async read(): Promise<void> {
    try {
      this.view = await fetchRepairs(this.player.userid);
    } catch (err) {
      if (this.built) return;
      const reason = reasonOf(err);
      this.element.replaceChildren(reason === "bot" || reason === "noPlayer" ? quiet(errorWords(err)) : errorBox(`The repairs could not be read: ${errorWords(err)}`, () => void this.reader.ask()));
      return;
    }
    if (!this.built) this.build(this.view);
    for (const part of Object.values(this.parts)) part.draw(this.view);
    this.options.changed(this.view);
  }

  private build(view: RepairsView): void {
    this.built = true;
    const found = view.yards.some((yard) => yard.problems.length > 0);
    const fits = new Set<Group>([...(found ? (["stuck"] as const) : []), ...(this.options.fits ?? [])]);
    const order = [...(["stuck", "give", "account"] as const)].sort((a, b) => Number(fits.has(b)) - Number(fits.has(a)));
    for (const group of fits) this.parts[group].fold.open = true;
    this.element.replaceChildren(...order.map((group) => this.parts[group].fold));
  }

  private confirmFor(edit: HTMLElement, cleared?: () => void): Confirm {
    return new Confirm(this.player, this.options.from ?? {}, edit, this.options.facts, () => void this.reader.ask(), cleared);
  }

  /* ── Something is stuck ───────────────────────────────────────────── */

  private stuckPart(): Part {
    const list = new Region(h("div", {}));
    const problem = h("div", {});
    const edit = h("div", { class: "form" }, list.element, problem);
    const confirm = this.confirmFor(edit);
    const press = (yard: YardLook, one: StuckProblem, fix: StuckFix, button: HTMLButtonElement): void => {
      problem.replaceChildren();
      void confirm.look({ kind: "stuck", ...(yard.baseid ? { baseid: yard.baseid } : {}), problem: one.id, fix }, button).then((words) => {
        if (words === null) return;
        problem.replaceChildren(h("p", { class: "need", attrs: { role: "alert" } }, words));
        void this.reader.ask();
      });
    };
    return {
      fold: fold("stuck", "Something is stuck", confirm.element, edit),
      confirm,
      draw: (view) =>
        void list.show(view.yards, () => {
          const [main] = view.yards;
          if (!main) return [quiet("This player has no yard.")];
          const found = view.yards.flatMap((yard) => yard.problems.map((one) => ({ yard, one })));
          const { running, waiting, busy } = main.jobs;
          return [
            found.length
              ? h(
                  "ul",
                  { class: "stuck" },
                  ...found.map(({ yard, one }) =>
                    h(
                      "li",
                      {},
                      h("p", {}, ic("warn", 16), h("strong", {}, one.what), h("small", {}, ` ${yard.name}`)),
                      h("p", {}, one.job ? `${one.job}. ` : "", one.why),
                      h(
                        "div",
                        { class: "row" },
                        ...one.fixes.map((fix) => {
                          const button: HTMLButtonElement = btn(one.job === null ? "Clear the mark" : FIX_WORDS[fix], () => press(yard, one, fix, button), { key: `${yard.baseid ?? "main"}:${one.id}:${fix}` });
                          return button;
                        }),
                      ),
                    ),
                  ),
                )
              : h("p", {}, h("strong", {}, "Nothing is stuck. "), view.yards.length > 1 ? `All ${count(view.yards.length)} yards were checked.` : "The yard was checked."),
            quiet(
              `Main yard: ${plural(running, "job")} running normally${waiting ? `, ${count(waiting)} waiting until the player repairs the building` : ""}, ${count(busy)} of ${plural(main.workers, "worker")} busy. A job that is only still running cannot be finished from here.`,
            ),
            quiet("Not checked: hatcheries, champions, siege weapons and mushrooms. For those, hand the case to Claude."),
          ];
        }),
    };
  }

  /* ── Give back ────────────────────────────────────────────────────── */

  private givePart(): Part {
    const n = ++forms;
    const { key } = this.options;
    const problem = h("p", { class: "need", attrs: { role: "alert", hidden: "" } });
    const say = (words: string | null): void => {
      problem.textContent = words ?? "";
      problem.hidden = words === null;
    };
    const field = (name: string, label: Child, hint: Region): HTMLInputElement => {
      const input = draftField(this.desk, `${key}:give-${name}`, h("input", { attrs: { id: `give-${name}-${n}`, type: "text", inputmode: "numeric", autocomplete: "off" } }), "", () => say(null));
      boxes.set(name, h("label", { class: "field", attrs: { for: input.id } }, label, input, hint.element));
      return input;
    };
    const boxes = new Map<string, HTMLElement>();
    const hint = (): Region => new Region(h("small", {}));

    const shinyHint = hint();
    const shiny = field("shiny", "How much Shiny", shinyHint);
    const hints = new Map(RESOURCES.map(([id]) => [id, hint()]));
    const amounts = new Map(RESOURCES.map(([id, label]) => [id, field(id, label, hints.get(id)!)]));

    // The kinds come from the server once; the rows the owner makes from them are never drawn again.
    let kinds: NonNullable<RepairsView["holds"]>["monsters"] = [];
    const rows = h("div", { class: "form" });
    const monsterHint = new Region(h("div", {}));
    const addRow = (): void => {
      const pick = h("select", { attrs: { "aria-label": "Monster" } }, ...kinds.map((one) => h("option", { attrs: { value: one.id } }, kindWords(one))));
      const many = h("input", { attrs: { type: "text", inputmode: "numeric", autocomplete: "off", "aria-label": "How many" } });
      many.addEventListener("input", () => say(null));
      rows.append(h("div", { class: "two" }, h("label", { class: "field" }, "Monster", pick), h("label", { class: "field" }, "How many", many)));
    };
    const more = btn("Add another kind", addRow, { look: "small" });

    const sections = {
      shiny: h("div", { class: "form" }, boxes.get("shiny")!),
      resources: h("div", { class: "form" }, h("div", { class: "amounts" }, ...RESOURCES.map(([id]) => boxes.get(id)!))),
      monsters: h("div", { class: "form" }, rows, h("div", { class: "row" }, more), monsterHint.element),
    };
    type What = keyof typeof sections;
    let what: What = "shiny";
    const show = (next: What): void => {
      what = next;
      say(null);
      for (const [name, section] of Object.entries(sections)) section.hidden = name !== next;
    };
    const go: HTMLButtonElement = btn("See what will change", null, { submit: true, look: "primary", key: "give-look" });
    const edit = h(
      "form",
      { class: "form", attrs: { novalidate: "" } },
      segment(`give-${n}`, "What was lost", [["shiny", "Shiny"], ["resources", "Resources"], ["monsters", "Monsters"]] as const, what, show),
      ...Object.values(sections),
      problem,
      h("div", { class: "row" }, go, h("small", {}, "Nothing happens until you confirm.")),
    );
    show(what);
    const confirm = this.confirmFor(edit, () => {
      for (const input of edit.querySelectorAll<HTMLInputElement>("input[type=text]")) {
        input.value = "";
        input.dispatchEvent(new Event("input"));
      }
    });
    const repairOf = (): Repair | string => {
      if (what === "shiny") {
        const amount = whole(shiny.value);
        return amount ? { kind: "shiny", amount } : "Type how much Shiny, as a whole number.";
      }
      if (what === "resources") {
        const typed = RESOURCES.map(([id]) => [id, whole(amounts.get(id)!.value)] as const);
        if (typed.some(([, amount]) => amount === null)) return "Type whole numbers only.";
        return typed.some(([, amount]) => amount) ? { kind: "resources", ...Object.fromEntries(typed.filter(([, amount]) => amount)) } : "Type how much of at least one resource.";
      }
      const monsters: Record<string, number> = {};
      for (const row of rows.children) {
        const many = whole(row.querySelector("input")!.value);
        if (many === null) return "Type whole numbers only.";
        const id = row.querySelector("select")!.value;
        if (many) monsters[id] = (monsters[id] ?? 0) + many;
      }
      return Object.keys(monsters).length ? { kind: "monsters", monsters } : "Type how many of at least one monster.";
    };
    edit.addEventListener("submit", (event) => {
      event.preventDefault();
      const repair = repairOf();
      if (typeof repair === "string") return say(repair);
      say(null);
      void confirm.look(repair, go).then(say);
    });
    return {
      fold: fold("give", "Give back what was lost", confirm.element, edit),
      confirm,
      draw: ({ holds }) => {
        if (!holds) return edit.replaceChildren(quiet("This player has no yard."));
        shinyHint.show([holds.shiny], () => [`Has ${count(holds.shiny)} now`]);
        for (const [id] of RESOURCES) hints.get(id)!.show([holds.resources], () => {
            const held = holds.resources.held[id];
            const room = holds.resources.cap - held;
            return [`Has ${count(held)}. ${room > 0 ? `Room for ${count(room)} more` : "The storage is full"}`];
          });
        monsterHint.show([], () => [quiet("Only what fits in the Housing, and only monsters the player has unlocked.")]);
        kinds = holds.monsters;
        const names = new Map(kinds.map((one) => [one.id, kindWords(one)]));
        for (const option of rows.querySelectorAll("option")) option.textContent = names.get(option.value) ?? option.textContent;
        if (rows.childElementCount) return;
        addRow();
      },
    };
  }

  /* ── Account help ─────────────────────────────────────────────────── */

  private accountPart(): Part {
    const n = ++forms;
    const problem = h("p", { class: "need", attrs: { role: "alert", hidden: "" } });
    const say = (words: string | null): void => {
      problem.textContent = words ?? "";
      problem.hidden = words === null;
    };
    const email = h("input", { attrs: { id: `email-${n}`, type: "email", autocomplete: "off", maxlength: "254" } });
    email.addEventListener("input", () => say(null));
    const emailBox = h("label", { class: "field", attrs: { for: email.id } }, "The new email", email);
    type Kind = "resetEmail" | "changeEmail" | "signOut";
    let kind: Kind = "resetEmail";
    const show = (next: Kind): void => {
      kind = next;
      say(null);
      emailBox.hidden = next !== "changeEmail";
    };
    const go: HTMLButtonElement = btn("See what will change", null, { submit: true, look: "primary", key: "account-look" });
    const edit = h(
      "form",
      { class: "form", attrs: { novalidate: "" } },
      segment(`account-${n}`, "What they need", [["resetEmail", "Password reset email"], ["changeEmail", "Another email"], ["signOut", "Sign out everywhere"]] as const, kind, show),
      emailBox,
      problem,
      h("div", { class: "row" }, go, h("small", {}, "Nothing happens until you confirm.")),
    );
    show(kind);
    const confirm = this.confirmFor(edit, () => (email.value = ""));
    edit.addEventListener("submit", (event) => {
      event.preventDefault();
      if (kind === "changeEmail" && !email.value.trim()) return say("Type the new email.");
      say(null);
      void confirm.look(kind === "changeEmail" ? { kind, email: email.value.trim() } : { kind }, go).then(say);
    });
    return {
      fold: fold("account", "Account help", confirm.element, edit),
      confirm,
      draw: ({ account }) => {
        if (!account) edit.replaceChildren(quiet("This is a game team account. Its sign-in is not changed from here."));
      },
    };
  }
}

const segment = <T extends string>(name: string, legend: string, choices: readonly (readonly [T, string])[], start: T, pick: (value: T) => void): HTMLElement =>
  h(
    "fieldset",
    {},
    h("legend", {}, legend),
    h(
      "div",
      { class: "seg" },
      ...choices.map(([value, words]) => {
        const radio = h("input", { attrs: { type: "radio", name, value } });
        radio.checked = value === start;
        radio.addEventListener("change", () => pick(value));
        return h("label", {}, radio, h("span", {}, words));
      }),
    ),
  );

/** Sets a critical ticket to solved or not critical, which lifts its release block. Always with a note. */
export class CriticalForm {
  readonly element: HTMLElement;
  private readonly note: HTMLTextAreaElement;
  private readonly head = new Region(h("div", {}));
  private readonly foot = new Region(h("div", {}));
  private problem: string | null = null;
  private busy: "solved" | "not_critical" | null = null;

  constructor(
    private readonly desk: Desk,
    private readonly key: string,
    private readonly done: () => void,
  ) {
    const n = ++forms;
    this.note = draftField(desk, `${key}:critical`, h("textarea", { attrs: { id: `critical-${n}`, rows: "2", maxlength: String(NOTE_MAX) } }), "", () => {
      this.problem = null;
      this.draw();
    });
    this.element = h(
      "section",
      { class: "critical form", attrs: { "aria-label": "Critical case" } },
      this.head.element,
      h("label", { class: "field", attrs: { for: this.note.id } }, h("span", {}, "What solved it, or why it is not critical, ", h("small", {}, "only you see this")), this.note),
      this.foot.element,
    );
    this.draw();
  }

  /** `fixed`: the owner just set the report to Fixed, so this is the question left. */
  show(open: boolean, fixed: boolean): void {
    this.element.hidden = !open;
    this.head.show([fixed], () => [
      h("p", {}, h("strong", {}, fixed ? "It is fixed, but it still blocks the next release." : "Critical: it blocks the next release."), fixed ? " Is the problem solved for good? Then say so here." : " Only you lift that, here."),
    ]);
  }

  focus(): void {
    this.element.scrollIntoView({ block: "center" });
    this.note.focus({ preventScroll: true });
  }

  private async set(state: "solved" | "not_critical"): Promise<void> {
    const note = this.note.value.trim();
    if (this.busy) return;
    this.problem = !note ? "Write a short note first." : null;
    if (this.problem) {
      this.draw();
      return this.note.focus();
    }
    this.busy = state;
    this.draw();
    try {
      await setCritical(this.key, state, note);
      this.note.value = "";
      this.desk.drafts.delete(`${this.key}:critical`);
      this.desk.say(state === "solved" ? "Set to solved. It no longer blocks a release" : "Set to not critical. It no longer blocks a release");
      this.done();
    } catch (err) {
      this.problem = `Not changed: ${errorWords(err)}`;
    }
    this.busy = null;
    this.draw();
  }

  private draw(): void {
    this.note.readOnly = this.busy !== null;
    this.foot.show([this.problem, this.busy], () => [
      this.problem ? h("p", { class: "need", attrs: { role: "alert" } }, this.problem) : null,
      h(
        "div",
        { class: "row" },
        btn(this.busy === "solved" ? "Saving…" : "It is solved", () => void this.set("solved"), { look: "primary", key: "critical-solved", off: this.busy !== null }),
        btn(this.busy === "not_critical" ? "Saving…" : "Not critical", () => void this.set("not_critical"), { key: "critical-not", off: this.busy !== null }),
      ),
    ]);
  }
}
