import { discordLinkApi, linkRefusal, type DiscordCode, type DiscordLinkApi, type DiscordLinkView } from "@/api/discordLink";
import type { DiscordReturn } from "@/app/discordReturn";
import { DISCORD_URL } from "@/config";
import { discordGoalDone, discordGoalDoor, discordLink, discordShinyWaiting, readDiscordLinked, setDiscordLink } from "@/game/discord/discordLink";
import { isTouchDevice } from "@/game/touchDevice";
import { CODE_TEXT, openCodeWay, type CodeWay } from "@/ui/discord/codeWay";
import { el } from "@/ui/dom";
import { gameIcon } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import { resourceIcon } from "@/ui/resourceIcon";
import "@/ui/support/support.css";
import "./discord.css";

/**
 * "Connect Discord" (owner, 27 Dec 2026): one small window for the offer, the
 * result when the player comes back from Discord, and disconnecting. It opens
 * from the account menu and the "First steps" list, and by itself only on the
 * way back from Discord (`game/yard/plugins/discordLink.ts`).
 *
 * Two ways lead there: Discord's own page, and a code entered in our Discord
 * server (`codeWay.ts`). A phone or tablet, where Discord's page often does
 * not bring the player back, offers the code first.
 *
 * Always optional: closing it does nothing, and "Just open our Discord" is
 * the plain invite.
 */

export const DISCORD_TEXT = {
  title: "Join Our Discord",
  yours: "Your Discord",
  offer: (shiny: number): string => (shiny > 0 ? `Join our server and connect your Discord account. Then collect ${shiny} Shiny in Goals.` : "Join our server and connect your Discord account."),
  once: "Once per player. Your Discord account must be at least 7 days old.",
  paidBefore: "You already got the Shiny for this.",
  sees: "Discord will ask you to approve this. The game sees your Discord name, never your email or messages.",
  seesCode: "You get a code to enter in our Discord server. The game sees your Discord name, never your email or messages.",
  connect: "Join Our Discord",
  justOpen: "Just open our Discord",
  opening: "Opening Discord…",
  connecting: "Connecting…",
  waiting: (shiny: number): string => `Collect your ${shiny} Shiny in Goals.`,
  goals: "Go to Goals",
  connected: "Discord connected",
  notPaid: "No Shiny this time. This Discord account or your game account already got it.",
  as: (name: string): string => `Connected as ${name}`,
  open: "Open our Discord",
  disconnect: "Disconnect",
  sure: "Disconnect Discord?",
  sureWhy: "The game forgets your Discord name. You stay in our Discord server. Connecting again gives no Shiny.",
  keep: "Keep connected",
  cancelled: "You cancelled on Discord. Nothing was connected.",
  failed: "That did not work. Try again.",
  again: "Try again",
  ok: "OK",
} as const;

export const DISCORD_POPUP_CLASS = "discord-popup";

/** Refusals that trying again at once cannot change. */
const FINAL: ReadonlySet<string> = new Set(["off", "tutorial", "tooNew", "linkedElsewhere", "otherLinked", "discordBanned", "tooOften"]);

/** What the window shows. */
export type DiscordStep =
  /** `notYet`: back from Discord's page without being connected. */
  | { readonly kind: "offer"; readonly notYet?: boolean }
  | { readonly kind: "code"; readonly code: DiscordCode; readonly notYet?: boolean }
  | { readonly kind: "busy"; readonly words: string }
  | { readonly kind: "done"; readonly waiting: number }
  | { readonly kind: "refused"; readonly words: string; readonly again: boolean }
  | { readonly kind: "linked" }
  | { readonly kind: "sure" };

export interface DiscordLinkOptions {
  readonly container: HTMLElement;
  /** Coming back from Discord: hand it in and show what became of it. */
  readonly back?: DiscordReturn;
  /** A step to show as it is (the layout check's previews). */
  readonly step?: DiscordStep;
  readonly view?: DiscordLinkView;
  readonly api?: DiscordLinkApi;
  readonly go?: (url: string) => void;
}

const button = (label: string, className: string, press: () => void): HTMLButtonElement => {
  const one = el("button", `btn ${className}`, label);
  one.type = "button";
  one.addEventListener("click", press);
  return one;
};

const invite = (label: string, className: string): HTMLAnchorElement => {
  const link = el("a", `btn ${className}`, label);
  link.href = DISCORD_URL;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
};

let open: Popup | null = null;

/** Opens the window (one at a time). */
export const openDiscordLink = (options: DiscordLinkOptions): Popup => {
  open?.close();
  const api = options.api ?? discordLinkApi;
  const go = options.go ?? ((url: string) => window.location.assign(url));
  const view = (): DiscordLinkView => options.view ?? discordLink() ?? { available: false, linked: false, name: null, shiny: 0 };
  const start = (notYet = false): DiscordStep => (view().linked ? { kind: "linked" } : { kind: "offer", notYet });
  const withCode = (): boolean => Boolean(view().code);
  let codeWay: CodeWay | null = null;
  let step: DiscordStep = options.step ?? start();
  let away = false;
  let closed = false;

  const popup = new Popup({
    title: DISCORD_TEXT.title,
    className: `support-popup ${DISCORD_POPUP_CLASS} kit win-support`,
    onClose: () => {
      closed = true;
      codeWay?.stop();
      window.removeEventListener("pageshow", returned);
      document.removeEventListener("visibilitychange", returned);
      if (open === popup) open = null;
    },
  });
  open = popup;

  const show = (next: DiscordStep): void => {
    if (closed) return;
    step = next;
    draw();
  };
  const fail = (error: unknown, retry = true): void => {
    const reason = linkRefusal(error);
    show({ kind: "refused", words: error instanceof Error ? error.message : DISCORD_TEXT.failed, again: retry && (reason === null || !FINAL.has(reason)) });
  };

  const connect = async (): Promise<void> => {
    if (step.kind === "busy") return;
    show({ kind: "busy", words: DISCORD_TEXT.opening });
    try {
      const url = await api.start();
      if (closed) return;
      away = true;
      go(url);
    } catch (error) {
      fail(error);
    }
  };

  const getCode = async (): Promise<void> => {
    if (step.kind === "busy") return;
    show({ kind: "busy", words: CODE_TEXT.making });
    try {
      show({ kind: "code", code: await api.code() });
    } catch (error) {
      fail(error);
    }
  };

  /**
   * The page is looked at again while it said "Opening Discord…": the player
   * pressed Back, or the Discord app opened over it and another window
   * finished the job. Ask the server which.
   */
  const returned = (): void => {
    if (!away || document.visibilityState !== "visible") return;
    away = false;
    const promised = view().shiny;
    void readDiscordLinked()
      .then((now): DiscordStep => (now && promised > 0 ? { kind: "done", waiting: now.waiting } : start(true)))
      .catch(() => start())
      .then(show);
  };
  window.addEventListener("pageshow", returned);
  document.addEventListener("visibilitychange", returned);

  const finish = async (back: DiscordReturn): Promise<void> => {
    if (back.kind !== "approved") {
      show({ kind: "refused", words: back.kind === "cancelled" ? DISCORD_TEXT.cancelled : DISCORD_TEXT.failed, again: true });
      return;
    }
    show({ kind: "busy", words: DISCORD_TEXT.connecting });
    try {
      const { waiting, discordLink: now } = await api.finish({ code: back.code, state: back.state });
      setDiscordLink(now);
      if (waiting > 0) discordGoalDone();
      show({ kind: "done", waiting });
    } catch (error) {
      fail(error);
    }
  };

  const disconnect = async (): Promise<void> => {
    if (step.kind === "busy") return;
    show({ kind: "busy", words: "…" });
    try {
      const now = await api.disconnect();
      setDiscordLink(now.available ? now : null);
      popup.close();
    } catch (error) {
      // No "Try again" here: that button connects.
      fail(error, false);
    }
  };

  /** Straight to the Shiny: Goals, "Fan-Tastic" on top (owner, 1 Jan 2027: players did not notice it there). Null where the yard has no Goals. */
  const toGoals = (): HTMLButtonElement | null => {
    const door = discordGoalDoor();
    if (!door) return null;
    return button(DISCORD_TEXT.goals, "btn--primary discord-link__goals", () => {
      popup.close();
      door();
    });
  };

  const say = (className: string, words: string): HTMLElement => el("p", className, words);

  const byCode = (look: string): HTMLButtonElement => button(CODE_TEXT.button, `${look} discord-link__code`, () => void getCode());

  const draw = (): void => {
    const now = view();
    codeWay?.stop();
    codeWay = null;
    const body = el("div", "support discord-link");
    body.dataset["step"] = step.kind;
    const words = el("div", "discord-link__words");
    words.setAttribute("role", "status");
    const buttons = el("div", "discord-link__buttons");
    const collect = step.kind === "linked" && discordShinyWaiting() > 0 ? toGoals() : null;
    const shiny = collect !== null || (step.kind === "offer" && now.shiny > 0) || (step.kind === "done" && step.waiting > 0);
    const picture = shiny ? resourceIcon("shiny", { decorative: true }) : gameIcon("friends", { size: 32, decorative: true });
    picture.classList.add("discord-link__picture");

    switch (step.kind) {
      case "offer":
        if (step.notYet) words.append(say("code-way__status", CODE_TEXT.notYet));
        words.append(
          say("support__why", DISCORD_TEXT.offer(now.shiny)),
          say("discord-link__small", now.shiny > 0 ? DISCORD_TEXT.once : DISCORD_TEXT.paidBefore),
          say("discord-link__small", withCode() && isTouchDevice() ? DISCORD_TEXT.seesCode : DISCORD_TEXT.sees),
        );
        if (withCode()) {
          // The third choice is only words to press: the plain invite on a phone, the code on a computer.
          const [page, code, open] = [button(DISCORD_TEXT.connect, "discord-link__connect", () => void connect()), byCode(""), invite(DISCORD_TEXT.justOpen, "discord-link__invite")];
          const order = isTouchDevice() ? [code, page, open] : [page, open, code];
          order.forEach((one, at) => {
            one.classList.toggle("btn", at < 2);
            if (at < 2) one.classList.add(at === 0 ? "btn--primary" : "btn--ghost");
            else one.classList.add("discord-link__text");
          });
          buttons.append(...order);
          if (order[0] === code) page.before(say("discord-link__or", CODE_TEXT.or));
        } else buttons.append(button(DISCORD_TEXT.connect, "btn--primary discord-link__connect", () => void connect()), invite(DISCORD_TEXT.justOpen, "btn--ghost discord-link__invite"));
        break;
      case "code":
        codeWay = openCodeWay({
          api,
          first: step.code,
          linked: (waiting) => show({ kind: "done", waiting }),
          failed: fail,
          still: options.step !== undefined,
          notYet: step.notYet ?? false,
        });
        break;
      case "busy":
        words.append(say("support__why", step.words));
        break;
      case "done":
        words.append(
          say("support__why", DISCORD_TEXT.connected),
          step.waiting > 0 ? say("discord-link__paid", DISCORD_TEXT.waiting(step.waiting)) : say("discord-link__small", DISCORD_TEXT.notPaid),
        );
        buttons.append(
          (step.waiting > 0 ? toGoals() : null) ?? button(DISCORD_TEXT.ok, "btn--primary discord-link__ok", () => popup.close()),
          invite(DISCORD_TEXT.open, "btn--ghost discord-link__invite"),
        );
        break;
      case "refused":
        words.append(say("support__why", step.words));
        // A phone that Discord's page did not bring back tries the code next.
        if (step.again && withCode() && isTouchDevice()) buttons.append(byCode("btn--primary"));
        else if (step.again) buttons.append(button(DISCORD_TEXT.again, "btn--primary discord-link__again", () => void connect()));
        buttons.append(button(DISCORD_TEXT.ok, step.again ? "btn--ghost discord-link__ok" : "btn--primary discord-link__ok", () => popup.close()));
        break;
      case "linked":
        words.append(say("support__why", now.name ? DISCORD_TEXT.as(now.name) : DISCORD_TEXT.connected));
        if (collect) {
          words.append(say("discord-link__paid", DISCORD_TEXT.waiting(discordShinyWaiting())));
          buttons.append(collect);
        } else buttons.append(invite(DISCORD_TEXT.open, "btn--primary discord-link__invite"));
        buttons.append( button(DISCORD_TEXT.disconnect, "btn--ghost discord-link__disconnect", () => show({ kind: "sure" })));
        break;
      case "sure":
        words.append(say("support__why", DISCORD_TEXT.sure), say("discord-link__small", DISCORD_TEXT.sureWhy));
        buttons.append(button(DISCORD_TEXT.keep, "btn--primary discord-link__keep", () => show({ kind: "linked" })), button(DISCORD_TEXT.disconnect, "btn--ghost discord-link__really", () => void disconnect()));
        break;
    }
    if (codeWay) body.append(codeWay.element);
    else body.append(picture, words, buttons);
    const title = popup.backdrop.querySelector(".panel__title");
    if (title) title.textContent = step.kind === "linked" || step.kind === "sure" ? DISCORD_TEXT.yours : DISCORD_TEXT.title;
    // Room for two columns on a phone on its side (discord.css).
    popup.element.classList.toggle("discord-popup--wide", step.kind === "code" || (step.kind === "offer" && withCode()));
    popup.setContent(body);
    // The pressed button is gone: keep the keyboard inside the window.
    if (popup.backdrop.isConnected) popup.focusFirst();
  };

  draw();
  popup.mount(options.container);
  if (options.back) void finish(options.back);
  return popup;
};

/** The modal layer, for the places that open it from outside a scene's own code. */
export const openDiscordLinkHere = (): Popup =>
  openDiscordLink({ container: document.querySelector<HTMLElement>(".overlay__layer--modal") ?? document.body });
