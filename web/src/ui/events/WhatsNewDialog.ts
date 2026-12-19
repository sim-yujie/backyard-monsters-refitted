import { CHANGELOG, type ChangelogCard, type ChangelogRelease } from "@/data/changelog";
import { Popup } from "@/ui/Popup";
import { supportLine } from "@/ui/support/SupportPanel";
import "./whats-new.css";
import { el } from "@/ui/dom";

/**
 * The "What's new" cards: a picture, a title and a line or two per change in
 * the newest release, older releases folded underneath. It pops up once after
 * an update (`game/events/whatsNew.ts` decides) and opens again from the
 * Account menu's "What's new" item. The words and pictures live in
 * `web/src/data/changelog/`, one file per release. A release with a
 * `moreUrl` ends with a "Full details on Patreon" button to its Patreon post
 * (owner 12 Nov). At the foot, above the button, one support line with the
 * Patreon and Ko-fi links (owner 24 Oct).
 */

const card = (item: ChangelogCard): HTMLElement => {
  const box = el("li", "whats-new__card");
  const picture = el("div", "whats-new__picture");
  const image = el("img", "whats-new__image");
  image.src = item.image;
  image.alt = "";
  image.decoding = "async";
  image.loading = "lazy";
  // A missing picture leaves the coloured frame rather than a broken-image icon.
  image.addEventListener("error", () => image.remove(), { once: true });
  picture.append(image);
  box.append(picture, el("h4", "whats-new__title", item.title), el("p", "whats-new__text", item.text));
  return box;
};

/** The popup's class: what {@link isWhatsNewOpen} looks for. */
const POPUP_CLASS = "whats-new-popup";

/**
 * Whether the cards are up. Bob's tips wait while they are
 * (`game/yard/plugins/tips.ts`), so a tip never covers them, which on a
 * phone hid half the cards.
 */
export const isWhatsNewOpen = (): boolean => document.querySelector(`.${POPUP_CLASS}`) !== null;

const cardList = (release: ChangelogRelease): HTMLElement => {
  const list = el("ul", "whats-new__cards");
  list.append(...release.cards.map(card));
  return list;
};

/** The release's "Full details" button, an outside link opened in a new tab; null without one. */
const moreLink = (release: ChangelogRelease): HTMLAnchorElement | null => {
  if (!release.moreUrl) return null;
  const anchor = el("a", "btn btn--outline whats-new__more", release.moreLabel ?? "Full details");
  anchor.href = release.moreUrl;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  return anchor;
};

/** The cards, then the "Full details" button when the release has one (also the Notice Board's big What's new). */
export const releaseBody = (release: ChangelogRelease): HTMLElement[] => {
  const more = moreLink(release);
  return more ? [cardList(release), more] : [cardList(release)];
};

export interface WhatsNewOptions {
  /** Where the popup mounts: the modal layer. */
  readonly container: HTMLElement;
  /** The releases, newest first; the shipped list by default. */
  readonly releases?: readonly ChangelogRelease[];
  readonly onClose?: () => void;
}

/** Opens the cards; returns the popup, or null when there is nothing to show. */
export const openWhatsNew = (options: WhatsNewOptions): Popup | null => {
  const [latest, ...older] = options.releases ?? CHANGELOG;
  if (!latest) return null;
  const popup = new Popup({
    title: "What's new",
    // `kit win-whatsnew`: the junkyard kit (kit.css, kit-popups.css; window roll-out batch 8).
    className: `${POPUP_CLASS} kit win-whatsnew`,
    ...(options.onClose && { onClose: options.onClose }),
  });
  const body = el("div", "whats-new");
  body.append(el("p", "whats-new__release", latest.title), ...releaseBody(latest));
  for (const release of older) {
    const details = el("details", "whats-new__older");
    details.append(el("summary", "whats-new__older-summary", release.title), ...releaseBody(release));
    body.append(details);
  }
  body.append(supportLine());
  const done = el("button", "btn btn--primary whats-new__done", "Let's play!");
  done.type = "button";
  done.addEventListener("click", () => popup.close());
  body.append(done);
  // Focus stays where Popup.mount puts it, on the close button at the top.
  // Never focus "Let's play!" at the foot: Safari (every iPhone and iPad
  // browser, and Mac Safari) ignores `preventScroll` there and opened the
  // cards scrolled to the very bottom (owner, beta 9, 27 Nov 2026).
  popup.setContent(body).mount(options.container);
  return popup;
};

/** The modal layer the dialog mounts in, as Account settings finds it. */
export const modalLayer = (): HTMLElement =>
  document.querySelector<HTMLElement>(".overlay__layer--modal") ?? document.body;
