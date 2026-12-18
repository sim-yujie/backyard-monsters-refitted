// Titles round 2: every look, one account, one size.
// node shoot.mjs <yardtester|agenttester> <w> <h> [looks=today,a,b,c]
// yardtester: own profile window + title picker. agenttester: the chat strip
// with yardtester picked, then yardtester's profile opened from it.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/titles-r2/web/package.json");
const { chromium } = require("playwright");
const { launchOnGpu } = await import("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/titles-r2/web/e2e/support/gpuLaunch.ts");

const [user, w, h, lookArg] = process.argv.slice(2);
const looks = (lookArg ?? "today,a,b,c").split(",");
const W = Number(w), H = Number(h);
const size = (W < 900 ? "phone" : "pc") + (process.env.SUFFIX ?? "");
const dir = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/titles-r2/titles-r2-shots/raw";
mkdirSync(dir, { recursive: true });
const { browser, card } = await launchOnGpu(chromium, { args: ["--mute-audio"] });
console.log("gpu", card);
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, hasTouch: W < 900, isMobile: W < 900 });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.error("pageerror", String(e).slice(0, 200)));

const shot = async (name, locator) => {
  const file = `${dir}/${size}-${name}`;
  await page.screenshot({ path: `${file}-full.png` });
  if (locator) await locator.screenshot({ path: `${file}-crop.png` }).catch((e) => console.error("crop", name, String(e).slice(0, 120)));
  console.log("shot", file);
};

const login = async (look) => {
  await page.goto(`http://localhost:5421/?titlelook=${look}`);
  const email = page.getByRole("textbox", { name: "Email" });
  const signIn = await Promise.race([
    email.waitFor({ timeout: 60000 }).then(() => true),
    page.getByRole("button", { name: "Settings" }).first().waitFor({ timeout: 60000 }).then(() => false),
  ]).catch(() => false);
  if (signIn) {
    await email.fill(`${user}@test.com`);
    await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
    await page.getByRole("button", { name: "Play", exact: true }).click();
  }
  await page.getByRole("button", { name: "Settings" }).first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(5000);
  // Close anything that opened by itself (What's new, a notice).
  for (let i = 0; i < 4; i++) {
    const close = page.locator(".modal-layer .panel__close, [aria-label^='Close']").filter({ visible: true }).first();
    if (!(await close.isVisible().catch(() => false))) break;
    await close.click().catch(() => {});
    await page.waitForTimeout(500);
  }
};

const closeAll = async () => {
  for (let i = 0; i < 4; i++) {
    const close = page.locator(".panel [aria-label^='Close']").filter({ visible: true }).last();
    if (!(await close.isVisible().catch(() => false))) break;
    await close.click().catch(() => {});
    await page.waitForTimeout(400);
  }
};

for (const look of looks) {
  try {
    await login(look);
    if (user === "yardtester") {
      await page.evaluate(async () => {
        const m = await import("/src/ui/profile/ProfileDialog.ts");
        const layer = await import("/src/ui/events/WhatsNewDialog.ts");
        m.openProfile({ container: layer.modalLayer(), userid: 2503 });
      });
      const popup = page.locator(".profile-popup").last();
      await popup.locator(".profile__name").waitFor({ timeout: 20000 });
      await page.waitForTimeout(1500);
      await shot(`${look}-own`, popup);
      // Open the picker from the title (or Change).
      const change = popup.locator(".title-row__change, .title-own__button").first();
      await change.click();
      const picker = page.locator(".title-picker-popup").last();
      await picker.locator(".title-picker__pick").first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(1200);
      await shot(`${look}-picker`, picker);
      await closeAll();
      // Settings > Account: the Title row there.
      await page.locator('.hud-new__column .yard-dock__button[data-dock="settings"], button[aria-label="Settings"]').filter({ visible: true }).first().click();
      await page.locator("#account-settings-tab-account").click();
      const row = page.locator(".own-profile__title");
      await row.waitFor({ state: "visible", timeout: 20000 });
      await row.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1000);
      const rb = await row.boundingBox();
      await page.screenshot({ path: `${dir}/${size}-${look}-settings-full.png` });
      await page.screenshot({ path: `${dir}/${size}-${look}-settings-crop.png`, clip: { x: rb.x - 12, y: rb.y - 12, width: rb.width + 24, height: rb.height + 24 } });
      await closeAll();
    } else {
      await page.getByRole("button", { name: "Open world chat" }).first().click();
      await page.waitForTimeout(1500);
      const name = page.locator(".chat-line:not(.chat-line--own) button.chat-line__name", { hasText: "yardtester" }).last();
      await name.click();
      const strip = page.locator(".chat-box__player").filter({ visible: true }).first();
      await strip.waitFor({ timeout: 10000 });
      await page.waitForTimeout(2000);
      // The strip and the two lines above it.
      const box = await strip.boundingBox();
      const chat = await page.locator("section.chat-box").first().boundingBox();
      const top = Math.max(chat.y, box.y - 90);
      await page.screenshot({ path: `${dir}/${size}-${look}-chat-full.png` });
      await page.screenshot({ path: `${dir}/${size}-${look}-chat-crop.png`, clip: { x: chat.x, y: top, width: chat.width, height: box.y + box.height + 8 - top } });
      console.log("shot chat", look);
      await strip.locator(".chat-box__player-name").click();
      const popup = page.locator(".profile-popup").last();
      await popup.locator(".profile__name").waitFor({ timeout: 20000 });
      await page.waitForTimeout(1500);
      await shot(`${look}-other`, popup);
      await closeAll();
    }
  } catch (e) {
    console.error("FAILED", look, String(e).slice(0, 400));
    await page.screenshot({ path: `${dir}/${size}-${user}-${look}-error.png` }).catch(() => {});
  }
}
await page.goto("about:blank");
await browser.close();
