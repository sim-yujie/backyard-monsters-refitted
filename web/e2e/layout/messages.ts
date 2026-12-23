import type { Page } from "@playwright/test";

/**
 * The chat's Messages tab, its emoji picker and the Notice Board's attack list
 * (beta 13), filled: a fresh account has neither messages nor attacks, so the
 * page's own copy of the answers is written here. Nothing is saved.
 */

const now = (): number => Math.floor(Date.now() / 1000);
const NAMES = ["KorathSlayer", "GooQueen", "MudWump_77", "PuttyPrincess", "Sir_Bramble_the_Third", "BoltFace", "FangTooth", "TwigBaron", "Lady_Pebbles", "OctoOoze"];
const person = (index: number) => ({
  userid: 900_001 + index,
  thread: 0,
  name: NAMES[index],
  pic: null,
  photo: null,
  level: 30 + index,
  deleted: 0,
  mod: 0,
  gm: 0,
  seen: index % 3 === 0 ? "online" : "today",
});
const WORDS = ["Good fight yesterday 😂", "Thanks! I moved my Teslas after your last visit :catsmug:", "We raid Moloch tonight, are you in? Bring everything that flies."];

const message = (index: number) => ({
  id: `m${index}`,
  threadid: 1,
  userid: index % 2 ? 1 : 900_001,
  targetid: index % 2 ? 900_001 : 1,
  messagetype: index === 8 ? "trucerequest" : "message",
  subject: "No subject",
  message: WORDS[index % WORDS.length],
  updatetime: now() - (12 - index) * 600,
  first: index === 0 ? 1 : 0,
  current: index === 8 ? 1 : 0,
  ...(index === 8 && { trucestate: "requested", truceexpire: now() + 6 * 86_400 }),
});

const fill = async (page: Page): Promise<void> => {
  const answer = (body: object) => ({ json: { error: 0, ...body } });
  await page.route(/\/player\/conversations(\?|$)/, (route) =>
    route.fulfill(
      answer({
        conversations: NAMES.map((_, index) => ({
          ...person(index),
          last: WORDS[index % WORDS.length],
          lasttype: index === 1 ? "trucerequest" : "message",
          mine: index % 4 === 3 ? 1 : 0,
          time: now() - index * 40_000,
          unread: index < 2 ? index + 1 : 0,
          waiting: index === 1 ? 1 : 0,
          alliance: null,
        })),
      }),
    ),
  );
  await page.route(/\/player\/conversation(\?|$)/, (route) =>
    route.fulfill(
      answer({
        conversation: {
          with: person(0),
          me: { pic: null, photo: null },
          messages: Array.from({ length: 12 }, (_, index) => message(index)),
          more: 0,
          replythread: 1,
          trucethread: 0,
          blocked: 0,
          answerable: 1,
        },
      }),
    ),
  );
  await page.route(/\/player\/attacks(\?|$)/, (route) =>
    route.fulfill(
      answer({
        attacks: NAMES.map((name, index) => ({
          id: `a${index}`,
          type: "yardattacked",
          time: now() - index * 50_000,
          subject: `${name} attacked your yard`,
          text: "",
          stats: { damage: 12 + index * 8, loot: { r1: 577_728, r2: 50_000, r4: 1_200 } },
          cell: null,
          attacker: { userid: 900_001 + index, name, pic: null, photo: null, level: 30 + index },
          replay: index === 0 ? 1 : null,
          revenge: { map: "mr2", cell: [1, 1] },
        })),
      }),
    ),
  );
};

/** Opens the chat on its Messages tab. */
export const openMessagesList = async (page: Page): Promise<boolean> => {
  await fill(page);
  if ((await page.locator(".chat-box--open").count()) === 0) await page.locator(".chat-box__tab").first().click();
  // An earlier step may have left a conversation open; on a phone on its side it hides the rooms.
  const back = page.locator(".messages__back");
  if (await back.isVisible().catch(() => false)) await back.click();
  const tab = page.locator('.chat-box__room[data-room="messages"]');
  if ((await tab.count()) === 0) return false;
  await tab.click();
  if (await back.isVisible().catch(() => false)) await back.click();
  await page.locator(".messages__item").first().waitFor({ timeout: 10_000 });
  return true;
};

export const openConversation = async (page: Page): Promise<boolean> => {
  if (!(await openMessagesList(page))) return false;
  await page.locator(".messages__item").first().click();
  await page.locator(".messages__line").first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(400);
  return true;
};

export const openEmojiPicker = async (page: Page): Promise<boolean> => {
  if (!(await openConversation(page))) return false;
  await page.locator(".emoji-button:visible").first().click();
  await page.locator(".emoji-picker__emoji").first().waitFor({ timeout: 10_000 });
  return true;
};

/** "See all attacks" on the Notice Board's Alerts poster. */
export const openAttacks = async (page: Page, openBoard: (page: Page) => Promise<boolean>): Promise<boolean> => {
  await fill(page);
  // The step before may have left the chat's sheet open, over a phone's dock.
  const chat = page.locator(".chat-box--open .chat-box__close").first();
  if (await chat.isVisible().catch(() => false)) await chat.click();
  if (!(await openBoard(page))) return false;
  const all = page.getByRole("button", { name: /See all attacks/ }).first();
  await all.waitFor({ state: "attached", timeout: 10_000 });
  const popup = page.locator(".attacks-popup").first();
  await all.click({ timeout: 10_000 });
  // On a phone the first tap on a poster peeking in at the edge only brings it in.
  if (!(await popup.waitFor({ timeout: 2_000 }).then(() => true, () => false))) await all.click({ timeout: 10_000 });
  await popup.waitFor({ timeout: 10_000 });
  return true;
};
