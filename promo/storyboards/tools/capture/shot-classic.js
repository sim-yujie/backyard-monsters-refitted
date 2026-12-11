// d01/d02: the Classic yard, damaged, with the game's own "Call the repairman!" window.
await S.open(1920, 1080, 1);
await S.setLook("classic");
await S.page.clock.install();
await S.page.goto("http://localhost:5371/?quality=high&damageWindow=1");
const p = S.page;
await p.getByRole("textbox", { name: "Email" }).fill("yardtester@test.com");
await p.getByRole("textbox", { name: "Password" }).fill("Dev12345!");
await p.getByRole("button", { name: "Play", exact: true }).click();
await p.getByRole("button", { name: "Map", exact: true }).waitFor({ timeout: 90000 });
await p.addStyleTag({ content: ".hide-ui .overlay, .hide-ui .perf-overlay { display: none !important; } .hide-chat .chat-box { display:none !important; }" });
await sleep(4000);
await S.cam(1725, 860, 1.4);
await sleep(800);
await S.snap("c-window");
return await S.camState();
