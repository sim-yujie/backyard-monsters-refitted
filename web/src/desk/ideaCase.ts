import type { DiscordBotPanel } from "../admin/discordBot";
import { ANSWER_WORDS, ANSWERS, answerOf, isDiscordAddress, STATUS_WORDS, type IdeaAnswer } from "../admin/discordWords";
import { h, type Child } from "../admin/dom";
import { plural } from "../admin/format";
import { errorWords } from "../admin/shiny";
import type { SuggestionLine, SuggestionPost } from "../admin/suggestions";
import { fetchBot, fetchIdeas, saveIdeaNote, setApart, tagPost } from "./calls";
import { FactList, type Fact } from "./facts";
import { CaseFrame, touches, type Desk, type Screen, type Topics } from "./frame";
import { btn, doneBox, errorBox, linkBtn, quiet, Reader, Region, time, titleOf, when } from "./parts";
import { NoteBox } from "./reportCase";

/** What each tag tells the players, in the owner's words. */
const ANSWER_HINTS: Readonly<Record<IdeaAnswer, string>> = {
  under_review: "You are still thinking about it",
  planned: "You want to build it",
  not_doing: "You will not build it",
  already_exists: "It was in the game before they asked",
  done: "You built it, it is in the game now",
};

/**
 * One idea from #suggestions with every post that asks for it. The bot only
 * suggests an answer; the owner's press puts it as a tag on every post, in
 * place of an earlier one. The note is the owner's own, for later work.
 */
export class IdeaCase implements Screen {
  readonly title = "Suggestion";
  readonly element: HTMLElement;
  private readonly key: string;
  private readonly frame: CaseFrame;
  private line: SuggestionLine | null = null;
  private bot: DiscordBotPanel | null = null;
  private readonly posts = new Region(h("div", {}));
  private readonly facts = new FactList();
  private readonly decide = new Region(h("div", {}));
  private readonly result = h("div", { attrs: { role: "status" } });
  private picked: IdeaAnswer | null = null;
  private readonly note: NoteBox;
  private confirming = false;
  private busy = false;
  private readonly reader = new Reader(() => this.read());

  constructor(
    private readonly desk: Desk,
    private readonly id: string,
  ) {
    this.key = `idea-${id}`;
    this.frame = new CaseFrame(desk, this.key, [
      ["said", "The idea"],
      ["know", "Facts"],
      ["fix", "Your decision"],
    ]);
    this.element = this.frame.element;
    this.note = new NoteBox(desk, this.key, async (note) => {
      await saveIdeaNote(this.id, note);
      this.desk.say("Note saved");
      this.note.take(note);
    });
    void this.reader.ask();
  }

  refresh(topics: Topics): Promise<void> {
    return touches(topics, "suggestions", "tickets") ? this.reader.ask() : Promise.resolve();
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
      const [ideas, { bot }] = await Promise.all([fetchIdeas({ filter: "all", sort: "newest", key: this.id }), fetchBot()]);
      const line = ideas.lines[0] ?? null;
      if (!line) {
        if (!this.line) this.frame.gone("Its posts were deleted on Discord, or they are part of another idea now.");
        return;
      }
      if (!this.line) {
        this.frame.ready();
        this.frame.body("said").replaceChildren(this.posts.element);
        this.frame.body("know").replaceChildren(this.facts.element);
        this.frame.body("fix").replaceChildren(this.result, this.decide.element);
        this.frame.side.replaceChildren(this.note.element, quiet("Players see only the tag you pick here. To write to them, open the post on Discord."));
      }
      this.line = line;
      this.bot = bot;
      this.note.take(line.note);
      this.draw();
    } catch (err) {
      if (!this.line) this.frame.fail(err, () => void this.reader.ask());
    }
  }

  private untagged(): SuggestionPost[] {
    return this.line!.posts.filter((post) => answerOf(post) === null);
  }

  private draw(): void {
    const line = this.line!;
    const untagged = this.untagged();
    const suggested = untagged.find((post) => post.suggested !== null)?.suggested ?? null;
    const answers = [...new Set(line.posts.map(answerOf))].filter((answer) => answer !== null);
    const said = answers.map((answer) => ANSWER_WORDS[answer]).join(", ");
    this.frame.showHead({ critical: null, title: titleOf(line.title, 120), from: `Suggestion from Discord, ${plural(line.posts.length, "post")}, newest ${when(line.posts[0]?.postedAt)}` });
    this.posts.show([line.posts, this.busy], () => [h("ul", { class: "posts" }, ...line.posts.map((post) => this.post(post, line.posts.length > 1)))]);
    const facts: Fact[] = [
      { title: "How many want it", value: `${plural(line.players, "player")} asked${line.reactions ? `, and ${plural(line.reactions, "reaction")}` : ""}`, source: "#suggestions on Discord" },
      ...(line.inGame ? [{ title: "In the game", value: `${line.inGame.asked ? "Built in" : "Since"} beta ${line.inGame.version}`, source: "The record of what was built" }] : []),
      ...(said ? [{ title: "Your answer", value: said, source: "The tag on Discord" }] : []),
    ];
    this.facts.show(facts, false);
    const pick = this.picked ?? suggested?.status ?? answers[0] ?? null;
    const off = this.bot === null || !this.bot.on || this.bot.notSetUp !== null;
    this.decide.show([line.posts.map((post) => [answerOf(post), post.state]), suggested, pick, this.confirming, this.busy, off], () => this.decision(untagged, suggested, pick, off, said));
    this.frame.set(
      new Set(untagged.length ? [] : ["fix"]),
      untagged.length ? { step: "fix", small: "Next step", words: "Answer this idea", go: "Go to your decision" } : { step: null, small: "All done", words: `Marked as “${said}”` },
    );
  }

  private post(post: SuggestionPost, several: boolean): HTMLElement {
    return h(
      "li",
      { attrs: { "data-key": `post-${post.threadId}` } },
      h("strong", {}, post.title),
      h(
        "small",
        {},
        time(post.postedAt),
        post.category ? `, ${post.category}` : null,
        post.reactions ? `, ${plural(post.reactions, "reaction")}` : null,
        answerOf(post) ? `, tagged “${ANSWER_WORDS[answerOf(post)!]}”` : null,
      ),
      h(
        "p",
        { class: "links" },
        isDiscordAddress(post.url) ? h("a", { attrs: { href: post.url, target: "_blank", rel: "noopener noreferrer", "data-key": `open-${post.threadId}` } }, "Read it on Discord") : null,
        several ? linkBtn("Not the same idea", () => void this.apart(post), `apart-${post.threadId}`) : null,
      ),
    );
  }

  private decision(untagged: readonly SuggestionPost[], suggested: SuggestionPost["suggested"], pick: IdeaAnswer | null, off: boolean, said: string): Child[] {
    // One idea, one answer: it goes on every post that does not have it yet.
    const wanting = this.line!.posts.filter((post) => answerOf(post) !== pick);
    const posts = plural(wanting.length, "post");
    return [
      !untagged.length
        ? h("p", {}, "Your answer is ", h("strong", {}, `“${said}”`), ". You can change it here.")
        : suggested
        ? h(
            "div",
            { class: "guess" },
            h("p", { class: "tag" }, "The bot’s suggestion. Nothing has changed yet."),
            h("p", { class: "big" }, suggested.status ? STATUS_WORDS[suggested.status] : "It is not sure"),
            h("p", {}, suggested.reason, suggested.version ? ` (beta ${suggested.version})` : null),
          )
        : quiet(untagged.every((post) => post.state === "failed") ? "The bot could not read this one." : "The bot has not read it yet."),
      h(
        "fieldset",
        { class: "tags", attrs: this.busy ? { disabled: "" } : {} },
        h("legend", {}, "What do you want to tell players?", h("small", {}, "They see your answer as a tag on their Discord post.")),
        ...ANSWERS.map((status) => {
          const radio = h("input", { attrs: { type: "radio", name: "tag", value: status, "data-key": `tag-${status}` } });
          radio.checked = status === pick;
          radio.addEventListener("change", () => {
            this.picked = status;
            this.confirming = false;
            this.draw();
          });
          return h("label", {}, radio, h("span", {}, ANSWER_WORDS[status], h("small", {}, ANSWER_HINTS[status])));
        }),
      ),
      off ? h("p", { class: "care-note" }, "The Discord bot is off or not set up, so it cannot put tags on posts.") : null,
      this.confirming && pick
        ? h(
            "div",
            { class: "confirm", attrs: { role: "group", "aria-label": "Confirm" } },
            h("p", {}, h("strong", {}, `Mark ${posts} as “${ANSWER_WORDS[pick]}”?`), " Players see it on Discord."),
            h(
              "div",
              { class: "row" },
              btn(this.busy ? "Marking…" : `Yes, mark ${wanting.length === 1 ? "it" : "them"}`, () => void this.tag(wanting, pick), { look: "primary", key: "tag-yes", off: this.busy }),
              btn("Go back", () => {
                this.confirming = false;
                this.draw();
              }, { key: "tag-back", off: this.busy }),
            ),
          )
        : h(
            "div",
            { class: "row" },
            btn(!pick ? "Pick an answer first" : wanting.length ? `Mark ${posts} as “${ANSWER_WORDS[pick]}”…` : "Pick another answer to change it", () => {
              this.confirming = true;
              this.draw();
              this.decide.element.querySelector<HTMLElement>('[data-key="tag-yes"]')?.focus();
            }, { look: "primary", key: "tag-ask", off: off || pick === null || !wanting.length }),
          ),
    ];
  }

  /** One post after another, as today's page does it: a refusal stops there and says how far it got. */
  private async tag(posts: readonly SuggestionPost[], status: IdeaAnswer): Promise<void> {
    this.busy = true;
    this.draw();
    let done = 0;
    try {
      for (const post of posts) {
        await tagPost(post.threadId, status, answerOf(post));
        done += 1;
      }
      this.result.replaceChildren(doneBox(h("strong", {}, `Marked as “${ANSWER_WORDS[status]}” on Discord`)));
      this.desk.say(`Marked as “${ANSWER_WORDS[status]}”`);
    } catch (err) {
      this.result.replaceChildren(errorBox(`${done ? `${plural(done, "post")} marked, then it stopped` : "Not marked"}: ${errorWords(err)}`));
    }
    this.busy = false;
    this.confirming = false;
    this.picked = null;
    await this.reader.ask();
    this.draw();
  }

  private async apart(post: SuggestionPost): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.draw();
    try {
      await setApart(post.threadId);
      this.desk.say("It is an idea of its own now");
    } catch (err) {
      this.desk.say(`Not changed: ${errorWords(err)}`);
    }
    this.busy = false;
    await this.reader.ask();
    this.draw();
  }
}
