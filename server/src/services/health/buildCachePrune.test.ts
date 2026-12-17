import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * deploy/prune-build-cache.sh (owner, 17 Dec 2026, desk card server-tidy1):
 * after a release it clears Docker's build cache down to a reserve, but only
 * once every running container is healthy. Runs the real script in a fake
 * server folder with a fake `docker` on PATH that answers from a state file
 * and records what it was asked to do.
 */

const SCRIPT = fileURLToPath(new URL("../../../deploy/prune-build-cache.sh", import.meta.url));

const FAKE_DOCKER = `#!/usr/bin/env bash
state="$FAKE_STATE"
case "$1" in
  compose) cut -d' ' -f1 "$state" ;;
  inspect) grep "^$4 " "$state" | cut -d' ' -f2- ;;
  system) echo "Images 4GB"; echo "Build Cache 42GB" ;;
  builder) echo "$*" >> "$FAKE_PRUNED"; echo "Total: 37GB" ;;
esac
`;

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A fake server folder whose running containers are `containers` ("service health" each). */
const setup = (containers: string[]) => {
  const root = mkdtempSync(join(tmpdir(), "bymr-prune-"));
  roots.push(root);
  mkdirSync(join(root, "server", "deploy"), { recursive: true });
  mkdirSync(join(root, "bin"));
  const script = join(root, "server", "deploy", "prune-build-cache.sh");
  copyFileSync(SCRIPT, script);
  // The real prod.sh needs production.env and runs `docker compose`; the fake docker answers that.
  writeFileSync(join(root, "server", "deploy", "prod.sh"), '#!/usr/bin/env bash\nexec docker compose "$@"\n');
  chmodSync(join(root, "server", "deploy", "prod.sh"), 0o755);
  writeFileSync(join(root, "bin", "docker"), FAKE_DOCKER);
  chmodSync(join(root, "bin", "docker"), 0o755);
  const state = join(root, "state");
  writeFileSync(state, containers.map((line, i) => `id${i} ${line}\n`).join(""));
  const pruned = join(root, "pruned");

  const run = (args: string[] = [], env: Record<string, string> = {}) => {
    const result = Bun.spawnSync(["bash", script, ...args], {
      env: {
        ...process.env,
        PATH: `${join(root, "bin")}:${process.env.PATH}`,
        FAKE_STATE: state,
        FAKE_PRUNED: pruned,
        HEALTH_WAIT_SECONDS: "0",
        ...env,
      },
    });
    return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString() };
  };
  const prunedWith = () => (existsSync(pruned) ? readFileSync(pruned, "utf8").trim() : null);
  return { run, prunedWith };
};

const HEALTHY = ["backup none", "caddy none", "db healthy", "redis healthy", "web healthy"];

describe("build cache clean-up after a release (deploy/prune-build-cache.sh)", () => {
  test("prunes down to a 5 GB reserve once every container is healthy", () => {
    const { run, prunedWith } = setup(HEALTHY);
    const result = run();
    expect(result.code).toBe(0);
    expect(prunedWith()).toBe("builder prune --all --force --reserved-space 5GB");
    expect(result.out).toContain("build cache before: 42GB");
  });

  test("the reserve can be changed", () => {
    const { run, prunedWith } = setup(HEALTHY);
    expect(run([], { BUILD_CACHE_RESERVE: "2GB" }).code).toBe(0);
    expect(prunedWith()).toBe("builder prune --all --force --reserved-space 2GB");
  });

  test("leaves the cache alone while the game server is not healthy", () => {
    const { run, prunedWith } = setup(["db healthy", "redis healthy", "web starting"]);
    const result = run();
    expect(result.code).toBe(1);
    expect(result.err).toContain("web is starting");
    expect(prunedWith()).toBeNull();
  });

  test("leaves the cache alone when the game server is not running at all", () => {
    const { run, prunedWith } = setup(["db healthy", "redis healthy"]);
    const result = run();
    expect(result.code).toBe(1);
    expect(result.err).toContain("web is not running");
    expect(prunedWith()).toBeNull();
  });

  test("leaves the cache alone when any other container is unhealthy", () => {
    const { run, prunedWith } = setup(["db unhealthy", "web healthy"]);
    expect(run().code).toBe(1);
    expect(prunedWith()).toBeNull();
  });

  test("--dry-run only prints the command", () => {
    const { run, prunedWith } = setup(HEALTHY);
    const result = run(["--dry-run"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("would run: docker builder prune --all --force --reserved-space 5GB");
    expect(prunedWith()).toBeNull();
  });
});
