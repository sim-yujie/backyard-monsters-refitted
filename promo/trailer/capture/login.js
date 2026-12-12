const page = S.page;
await page.goto("http://localhost:5491/?quality=high");
await page.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
await page.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
await page.getByRole("button", { name: "Play", exact: true }).click();
await page.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
await sleep(6000);
await page.screenshot({ path: "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/trailer/promo/trailer/raw/look/yard0.jpg", quality: 80, scale: "css" });
return logs.slice(-15);
