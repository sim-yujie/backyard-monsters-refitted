import { chromium } from "playwright";
const tries = [
  ["sw", {}, []],
  ["NVIDIA", { GALLIUM_DRIVER: "d3d12", MESA_D3D12_DEFAULT_ADAPTER_NAME: "NVIDIA" }],
  ["5070", { GALLIUM_DRIVER: "d3d12", MESA_D3D12_DEFAULT_ADAPTER_NAME: "5070" }],
  ["3070", { GALLIUM_DRIVER: "d3d12", MESA_D3D12_DEFAULT_ADAPTER_NAME: "3070" }],
  ["noname", { GALLIUM_DRIVER: "d3d12" }],
];
for (const [name, env] of tries) {
  const args = name === "sw" ? ["--mute-audio"] : ["--mute-audio", "--use-angle=gl", "--ignore-gpu-blocklist", "--enable-gpu"];
  const b = await chromium.launch({ args, env: { ...process.env, ...env } });
  const p = await b.newPage();
  const r = await p.evaluate(() => {
    const c = document.createElement("canvas"); const gl = c.getContext("webgl2");
    if (!gl) return "no webgl2";
    const e = gl.getExtension("WEBGL_debug_renderer_info");
    return (e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) + " | maxTex " + gl.getParameter(gl.MAX_TEXTURE_SIZE) + " | exts " + gl.getSupportedExtensions().length;
  });
  console.log(name.padEnd(8), r);
  await b.close();
}
