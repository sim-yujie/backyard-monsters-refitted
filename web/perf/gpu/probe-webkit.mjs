import { webkit } from "playwright";
import { execSync } from "node:child_process";
for (const [name, extra] of [["plain", {}], ["d3d12-3070", { GALLIUM_DRIVER: "d3d12", MESA_D3D12_DEFAULT_ADAPTER_NAME: "3070" }]]) {
  const b = await webkit.launch({ env: { ...process.env, PULSE_SERVER: "unix:/nonexistent/no-sound", ...extra } });
  const p = await b.newPage();
  await p.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 512; document.body.append(c); const gl = c.getContext("webgl2"); gl.clearColor(1, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); window.__gl = gl; });
  await p.waitForTimeout(1500);
  const out = execSync(`for p in $(pgrep -f 'WebKit|pw_run|MiniBrowser'); do if grep -q -E 'libd3d12|d3d12_dri|dri_gbm|libgallium|swrast|llvmpipe' /proc/$p/maps 2>/dev/null; then echo "$p $(tr '\\0' ' ' </proc/$p/cmdline | cut -c1-60) :: $(grep -o -E '[^/]*(d3d12|gallium|swrast|libLLVM)[^ ]*' /proc/$p/maps | sort -u | tr '\\n' ' ')"; fi; done`).toString();
  console.log("==", name, "\n" + out);
  await b.close();
}
