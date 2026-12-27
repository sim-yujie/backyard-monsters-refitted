if (process.env.DB_NAME !== "vanilla_mr3") throw Error("Trial only");
for (const name of ["lookout", "scout"]) {
  const post = async (path, body, token = "") => {
    const r = await fetch("http://localhost:5303/" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
    });
    const res = await r.json();
    if (!r.ok || res.error)
      throw Error(
        path + " " + r.status + " " + JSON.stringify(res).slice(0, 290),
      );
    return res;
  };
  const { token } = await post("api/v1.9.9-beta/player/getinfo", {
    email: name + "@mr3.invalid",
    password: process.env.TRIAL_PASS,
  });
  const getmap = () => post("api/v1.9.9-beta/bm/getnewmap", {}, token);
  if (!(await getmap()).newmap)
    await post("worldmapv3/setmapversion", { version: "3" }, token);
  const map = await getmap(),
    home = await post("worldmapv3/initworldmap", {}, token);
  console.log(
    name,
    map.newmap,
    map.width,
    map.height,
    JSON.stringify(home).slice(0, 270),
  );
}
