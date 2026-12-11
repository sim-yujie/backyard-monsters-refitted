// One champion's take: fresh Baiter test with S.champName (L6, all 3 crystal unlocks, Offensive), then fling the
// champion with a small escort next to the walled cannon pen and follow it tight. S.take, S.secs, S.fpsF, S.escort.
S.champSetup = async (p) => {
  await p.locator(".baiter__champions select").first().selectOption({ label: S.champName }); await sleep(300);
  await p.locator(".baiter-champion__level").first().selectOption("6");
  await p.locator(".baiter-champion__power").first().selectOption("3");
  const mode = p.locator(".baiter-champion__mode").first();
  if (await mode.isVisible().catch(() => false)) await mode.selectOption("offensive");
  await sleep(200);
};
S.noStart = false;
return "ok";
