// Registers N sandbox accounts on the local copy (3491): node register.mjs N > accounts.json
const N = Number(process.argv[2] ?? 8); const out = [];
for (let i = 0; out.length < N; i++) {
  const username = `zz_gpu${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
  const email = `${username}@gpu-bench.test`;
  const r = await fetch("http://localhost:3491/api/v1.6.1-beta/player/register", { method: "POST", body: new URLSearchParams({ username, email, password: "Gpu-bench-1", termsAccepted: "true", sandboxStart: "true" }) });
  if (r.ok) { out.push({ email, password: "Gpu-bench-1" }); console.error("ok", out.length); continue; }
  const t = await r.text();
  if (r.status === 429) { console.error("429, waiting"); await new Promise((d) => setTimeout(d, 61000)); continue; }
  console.error("fail", r.status, t.slice(0, 200)); if (i > 20) break;
}
console.log(JSON.stringify(out));
