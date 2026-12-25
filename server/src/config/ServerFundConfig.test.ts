import { describe, expect, test } from "bun:test";

import { PATREON_API, RATES_API, STRIPE_API, serverFundConfig } from "./ServerFundConfig.js";

const PATREON = {
  SERVER_FUND_PATREON_CLIENT_ID: "client",
  SERVER_FUND_PATREON_CLIENT_SECRET: "secret-value",
  SERVER_FUND_PATREON_ACCESS_TOKEN: "access",
  SERVER_FUND_PATREON_REFRESH_TOKEN: "refresh",
};

describe("the server fund's settings", () => {
  test("nothing set: off", () => {
    const config = serverFundConfig({});
    expect(config.patreon.state).toBe("off");
    expect(config.stripe.state).toBe("off");
    expect(config.keepShare).toBe(0.8);
  });

  test("Patreon needs all four: the missing names are said, no value is", () => {
    expect(serverFundConfig(PATREON).patreon.state).toBe("ready");
    const half = serverFundConfig({ ...PATREON, SERVER_FUND_PATREON_REFRESH_TOKEN: " " }).patreon;
    expect(half).toEqual({ state: "wrong", problem: "Not set on the server: SERVER_FUND_PATREON_REFRESH_TOKEN." });
  });

  test("Stripe takes a restricted live key only; a test key only on a local server", () => {
    const stripe = (key: string, ENV = "production") => serverFundConfig({ ENV, SERVER_FUND_STRIPE_KEY: key }).stripe;
    expect(stripe("rk_live_x").state).toBe("ready");
    expect(stripe("rk_test_x").state).toBe("wrong");
    expect(stripe("rk_test_x", "local").state).toBe("ready");
    const full = stripe("sk_live_verysecret");
    expect(full.state).toBe("wrong");
    expect(JSON.stringify(full)).not.toContain("verysecret");
  });

  test("the test address works only on a local server and only on this machine", () => {
    const apis = (ENV: string | undefined, url: string) => {
      const { patreonApi, stripeApi, ratesApi } = serverFundConfig({ ENV, SERVER_FUND_TEST_API_URL: url });
      return [patreonApi, stripeApi, ratesApi];
    };
    const real = [PATREON_API, STRIPE_API, RATES_API];
    expect(apis("local", "http://localhost:3499")).toEqual(["http://localhost:3499/patreon", "http://localhost:3499/stripe", "http://localhost:3499/ecb"]);
    expect(apis("production", "http://localhost:3499")).toEqual(real);
    expect(apis(undefined, "http://localhost:3499")).toEqual(real);
    for (const url of ["http://evil.example", "https://localhost.evil.example", "http://localhost@evil.example", "nonsense"]) {
      expect(apis("local", url)).toEqual(real);
    }
  });

  test("a keep share that is not a share falls back to 0.8", () => {
    const share = (value: string) => serverFundConfig({ SERVER_FUND_PATREON_KEEP_SHARE: value }).keepShare;
    expect(share("0.9")).toBe(0.9);
    for (const bad of ["", "0", "92", "-1", "x"]) expect(share(bad)).toBe(0.8);
  });
});
