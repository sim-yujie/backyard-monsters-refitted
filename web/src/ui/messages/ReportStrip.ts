import { ApiError } from "@/api/http";
import { modalLayer } from "@/ui/events/WhatsNewDialog";
import { gameIcon } from "@/ui/gameIcon";
import { icon } from "@/ui/icons";
import { openProfile } from "@/ui/profile/ProfileDialog";

/**
 * A private message's strip (owner, beta 13): the world chat's strip for a
 * speaker, with its steps and words, in the place of the typing box. Report,
 * "Report this message from X?", then the thanks. Only the message goes to
 * the moderators, with the few lines around it.
 */

export const REPORT_TEXT = {
  report: "Report",
  cancel: "Cancel",
  ask: (name: string) => `Report this message from ${name}? The moderators see it and the few lines around it.`,
  sending: "Sending…",
  done: "Thanks. The moderators will take a look.",
  failed: "That report could not be sent. Try again in a moment.",
} as const;

export interface ReportStripOptions {
  readonly person: { readonly userid: number; readonly name: string };
  readonly report: () => Promise<void>;
  readonly onClose: () => void;
}

const button = (className: string, text: string, onClick: () => void): HTMLButtonElement => {
  const node = document.createElement("button");
  node.type = "button";
  node.className = className;
  node.textContent = text;
  node.addEventListener("click", onClick);
  return node;
};

export const reportStrip = ({ person, report, onClose }: ReportStripOptions): HTMLElement => {
  const strip = document.createElement("div");
  strip.className = "chat-box__player messages__strip";
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", person.name);

  const name = button("chat-box__player-name", person.name, () => void openProfile({ container: modalLayer(), userid: person.userid }));
  name.setAttribute("aria-label", `${person.name}'s profile`);
  const actions = document.createElement("div");
  actions.className = "chat-box__actions";
  const close = button("chat-box__player-close", "", onClose);
  close.setAttribute("aria-label", "Close");
  close.append(icon("close", 14));

  const say = (text: string, ...buttons: HTMLButtonElement[]): void => {
    const note = document.createElement("span");
    note.className = "chat-box__note";
    note.setAttribute("role", "status");
    note.textContent = text;
    actions.replaceChildren(note, ...buttons);
    buttons.at(-1)?.focus();
  };
  const send = async (): Promise<void> => {
    say(REPORT_TEXT.sending);
    let text: string = REPORT_TEXT.done;
    try {
      await report();
    } catch (error) {
      // The server's own words: too many reports, say.
      text = error instanceof ApiError && typeof error.code === "string" && error.code ? error.code : REPORT_TEXT.failed;
    }
    if (strip.isConnected) say(text, button("btn chat-box__action", "OK", onClose));
  };
  const start = (): void => {
    const ask = button("btn chat-box__action chat-box__action--icon", "", () =>
      say(
        REPORT_TEXT.ask(person.name),
        button("btn btn--danger chat-box__action", REPORT_TEXT.report, () => void send()),
        button("btn chat-box__action", REPORT_TEXT.cancel, start),
      ),
    );
    const label = document.createElement("span");
    label.className = "chat-box__action-label";
    label.textContent = REPORT_TEXT.report;
    ask.append(gameIcon("report", { size: 24, decorative: true }), label);
    actions.replaceChildren(ask);
    if (strip.isConnected) ask.focus();
  };
  start();
  strip.append(name, actions, close);
  return strip;
};
