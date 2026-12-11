// d03 and later: the same yard, repaired, in Modern, Sunny.
await S.open(1920, 1080, 1);
await S.setLook("modern", "sunny");
await S.login("");
await S.ui("none");
await S.cam(1725, 860, 1.4); await sleep(2500);
await S.snap("m-match");
await S.cam(1725, 820, 1.0); await sleep(1500);
await S.snap("m-wide");
await S.cam(1900, 545, 2.5); await sleep(1500);
await S.snap("m-pen");
return "ok";
