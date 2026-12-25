/** Pans the yard's left edge to the middle, sends the whole army in one drop beside it. Same clicks for both looks. */
const DROP = { x: Number(process.env.DROP_X ?? 420), y: Number(process.env.DROP_Y ?? 470) };
export default async (page, shot) => {
  if (process.env.PHONE) {
    // Pan in short drags left of the army list, fill, then tap the open ground.
    await page.getByRole("button", { name: "Dismiss" }).click();
    for (let n = 0; n < Number(process.env.PANS ?? 2); n++) {
      await page.mouse.move(80, 300);
      await page.mouse.down();
      for (let i = 1; i <= 20; i++) await page.mouse.move(80 + i * 18, 300, { steps: 2 });
      await page.waitForTimeout(300);
      await page.mouse.up();
      await page.waitForTimeout(600);
    }
    await page.getByRole("button", { name: "Fill all" }).click();
    await page.waitForTimeout(400);
    await page.touchscreen.tap(Number(process.env.DROP_X ?? 215), Number(process.env.DROP_Y ?? 285));
    return;
  }
  await page.mouse.move(560, 800);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(560 + i * 22, 800, { steps: 2 });
  await page.waitForTimeout(400);
  await page.mouse.up();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Fill all" }).click();
  await page.waitForTimeout(400);
  await page.mouse.move(DROP.x, DROP.y);
  await page.waitForTimeout(500);
  await shot("aim");
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(8, 780);
};
