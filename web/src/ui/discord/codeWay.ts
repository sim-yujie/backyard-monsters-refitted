import type { DiscordCode, DiscordLinkApi } from "@/api/discordLink";
import { DISCORD_URL } from "@/config";
import { worldChat } from "@/game/chat/chatSession";
import { readDiscordLinked } from "@/game/discord/discordLink";
import { el } from "@/ui/dom";
import "./discord.css";

/**
 * Connecting Discord with a code (owner, 1 Jan 2027), for phones that never
 * bring the player back from Discord's own page: the one-use code with what
 * to do with it. "Connect Discord" and the Radio Tower show the same one.
 *
 * It learns that the code was entered without asking on a timer: the chat
 * connection says so, and it asks when the player comes back to the page or
 * presses "I entered the code".
 */

export const CODE_TEXT = {
  button: "Connect with a code",
  or: "Or approve on Discord's page:",
  making: "Getting your code…",
  label: "Your code",
  copy: "Copy",
  copied: "Copied",
  steps: ["Copy the code.", "Open our Discord channel and press “Connect my game”.", "Enter the code. This window then updates by itself."],
  never: "Never share this code.",
  once: "It works once, for 10 minutes.",
  channel: "Open the channel",
  entered: "I entered the code",
  checking: "Checking…",
  notYet: "Not connected yet.",
  notAsked: "Could not check. Try again.",
  ended: "This code is too old.",
  fresh: "Get a new code",
  join: "Not in our server yet?",
  joinLink: "Join first",
} as const;

export interface CodeWayOptions {
  readonly api: Pick<DiscordLinkApi, "code">;
  readonly first: DiscordCode;
  /** Connected: the Shiny now waiting in Goals, 0 for none. */
  readonly linked: (waiting: number) => void;
  /** No new code was given. */
  readonly failed: (error: unknown) => void;
  /** Only to look at (the layout check's previews). */
  readonly still?: boolean;
  /** Shows "Not connected yet." from the start (previews). */
  readonly notYet?: boolean;
}

export interface CodeWay {
  readonly element: HTMLElement;
  stop(): void;
}

const copyText = async (text: string, shown: HTMLElement): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // An old browser, or the page may not: select it, so the player's own Copy takes it.
    const range = document.createRange();
    range.selectNodeContents(shown);
    const chosen = window.getSelection();
    chosen?.removeAllRanges();
    chosen?.addRange(range);
    return document.execCommand?.("copy") === true;
  }
};

export const openCodeWay = ({ api, first, linked, failed, still = false, notYet = false }: CodeWayOptions): CodeWay => {
  let ends: ReturnType<typeof setTimeout> | undefined;
  let asking = false;
  let stopped = false;

  const element = el("div", "code-way");
  const code = el("output", "code-way__code");
  code.setAttribute("aria-label", CODE_TEXT.label);
  const copy = el("button", "btn code-way__copy", CODE_TEXT.copy);
  const plate = el("div", "code-way__plate");
  plate.append(code, copy);
  const steps = el("ol", "code-way__steps");
  steps.append(...CODE_TEXT.steps.map((words) => el("li", "", words)));
  const once = el("p", "discord-link__small code-way__once");
  once.append(el("strong", "", CODE_TEXT.never), ` ${CODE_TEXT.once}`);
  const status = el("p", "code-way__status", notYet ? CODE_TEXT.notYet : "");
  status.setAttribute("role", "status");
  const channel = el("a", "btn code-way__channel", CODE_TEXT.channel);
  channel.target = "_blank";
  channel.rel = "noopener noreferrer";
  const entered = el("button", "discord-link__text code-way__entered", CODE_TEXT.entered);
  const fresh = el("button", "btn btn--primary code-way__fresh", CODE_TEXT.fresh);
  for (const one of [copy, entered, fresh]) one.type = "button";
  const buttons = el("div", "discord-link__buttons");
  buttons.append(fresh, channel);
  const join = el("p", "discord-link__small code-way__join", `${CODE_TEXT.join} `);
  const invite = el("a", "discord-link__text", CODE_TEXT.joinLink);
  invite.href = DISCORD_URL;
  invite.target = "_blank";
  invite.rel = "noopener noreferrer";
  join.append(invite);
  const about = el("div", "code-way__about");
  about.append(plate, once, steps);
  const act = el("div", "code-way__act");
  const asked = el("div", "code-way__asked");
  asked.append(status, entered);
  act.append(buttons, join, asked);
  element.append(about, act);

  /** The orange button is the next step: Copy, then the channel. */
  const lead = (next: HTMLElement): void => {
    for (const one of [copy, channel]) {
      one.classList.toggle("btn--primary", one === next);
      one.classList.toggle("btn--ghost", one !== next);
    }
  };
  const alive = (live: boolean): void => {
    element.classList.toggle("code-way--ended", !live);
    fresh.hidden = live;
    for (const one of [copy, channel, steps, once, join]) one.hidden = !live;
  };
  const show = (next: DiscordCode): void => {
    clearTimeout(ends);
    code.textContent = next.code;
    copy.textContent = CODE_TEXT.copy;
    channel.href = next.channel;
    lead(copy);
    alive(true);
    if (still) return;
    ends = setTimeout(() => {
      status.textContent = CODE_TEXT.ended;
      alive(false);
    }, next.seconds * 1000);
  };

  /** Asks the server whether the code was entered. */
  const check = async (): Promise<void> => {
    if (asking || stopped || still) return;
    asking = true;
    entered.disabled = true;
    status.textContent = CODE_TEXT.checking;
    let words: string = element.classList.contains("code-way--ended") ? CODE_TEXT.ended : CODE_TEXT.notYet;
    try {
      const now = await readDiscordLinked();
      if (stopped) return;
      if (now) {
        stop();
        linked(now.waiting);
        return;
      }
    } catch {
      words = CODE_TEXT.notAsked;
    }
    asking = false;
    entered.disabled = false;
    status.textContent = words;
  };
  const back = (): void => {
    if (document.visibilityState === "visible") void check();
  };
  const renew = async (): Promise<void> => {
    fresh.disabled = true;
    try {
      const next = await api.code();
      if (stopped) return;
      status.textContent = "";
      show(next);
      copy.focus();
    } catch (error) {
      if (stopped) return;
      stop();
      failed(error);
    }
    fresh.disabled = false;
  };

  copy.addEventListener("click", () => {
    void copyText(code.textContent ?? "", code).then((done) => {
      if (done) copy.textContent = CODE_TEXT.copied;
      lead(channel);
    });
  });
  entered.addEventListener("click", () => void check());
  fresh.addEventListener("click", () => void renew());
  document.addEventListener("visibilitychange", back);
  window.addEventListener("pageshow", back);
  // A computer with Discord beside the game: the page was visible all along.
  window.addEventListener("focus", back);
  const stopChat = worldChat.onDiscordLinked(() => void check());

  const stop = (): void => {
    stopped = true;
    clearTimeout(ends);
    document.removeEventListener("visibilitychange", back);
    window.removeEventListener("pageshow", back);
    window.removeEventListener("focus", back);
    stopChat();
  };

  show(first);
  return { element, stop };
};
