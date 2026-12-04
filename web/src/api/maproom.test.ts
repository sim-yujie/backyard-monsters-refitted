import { afterEach, expect, it, vi } from "vitest";
import { getAreas } from "./maproom";

afterEach(() => vi.unstubAllGlobals());
it("posts up to ten aligned zone origins and the requested resource sync to getareas", async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ error: 0, areas: [] })));
  vi.stubGlobal("fetch", fetch);
  await getAreas([{ x: 100, y: 120 }, { x: 110, y: 120 }], { sendResources: true });
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toMatch(/\/worldmapv2\/getareas$/);
  expect(init.method).toBe("POST");
  expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({ zones: "100,120;110,120", sendresources: "1" });
  await getAreas([{ x: 100, y: 120 }]);
  const [, live] = fetch.mock.calls[1] as unknown as [string, RequestInit];
  expect(new URLSearchParams(String(live.body)).get("sendresources")).toBe("0");
});
