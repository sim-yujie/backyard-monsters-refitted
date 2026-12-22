import { runClient } from "../services/serviceAccount/client.js";

/** The release script's command for maintenance and "fixed" replies (docs/design/service-account.md). Run without arguments for help. */
process.exitCode = await runClient(process.argv.slice(2), {
  env: process.env,
  fetch: (url, init) => fetch(url, init),
  say: (line) => console.log(line),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: Date.now,
});
