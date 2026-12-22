/** One line a case from measure.mjs's files, side by side: node tools/map-lag/summary.mjs before.json after.json */
import { readFileSync } from "node:fs";
const mid = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const files = process.argv.slice(2).map((file) => JSON.parse(readFileSync(file)).filter((one) => !one.profiled));
const keys = [...new Set(files.flat().map((one) => `${one.quality} ${one.area} ${one.phase}`))];
const COLUMNS = {
  fps: (r) => r.fps,
  median: (r) => r.median,
  p95: (r) => r.p95,
  max: (r) => r.max,
  "busy ms/frame": (r) => r.page.TaskDuration / r.frames,
  "script ms/frame": (r) => r.page.ScriptDuration / r.frames,
  "style ms/frame": (r) => r.page.RecalcStyleDuration / r.frames,
  "draws/frame": (r) => r.gl.draws / r.frames,
  "buffer KB/frame": (r) => r.gl.bufferBytes / r.frames / 1024,
  "ms/chunk build": (r) => (r.calls["chunk build"] ? r.calls["chunk build"].ms / r.calls["chunk build"].n : NaN),
};
console.log(`| case | ${Object.keys(COLUMNS).join(" | ")} |\n|---|${Object.keys(COLUMNS).map(() => "---").join("|")}|`);
for (const key of keys) {
  const cells = Object.values(COLUMNS).map((of) =>
    files
      .map((rows) => {
        const values = rows.filter((one) => `${one.quality} ${one.area} ${one.phase}` === key).map(of).filter(Number.isFinite);
        return values.length ? mid(values).toFixed(1) : "-";
      })
      .join(" → "),
  );
  console.log(`| ${key} | ${cells.join(" | ")} |`);
}
