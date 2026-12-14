import { describe, expect, test } from "bun:test";

import {
  blockedOf,
  CSP_KINDS_PER_FLUSH,
  CSP_REPORTS_PER_HOUR,
  CspReportBuffer,
  cspMessage,
  pageOf,
  parseCspReports,
} from "./cspReports.js";

/** The game page's safety-rule reports (patch 11.7): parsed, cut to what is kept, grouped and capped. */

const OLD_FORMAT = {
  "csp-report": {
    "document-uri": "https://play.bymrevamped.com/reset-password?token=abc123secret",
    referrer: "",
    "violated-directive": "script-src-elem",
    "effective-directive": "script-src-elem",
    "original-policy": "default-src 'self'; ...",
    disposition: "enforce",
    "blocked-uri": "https://evil.example/steal.js?u=player@mail.com",
    "line-number": 12,
    "column-number": 3,
    "source-file": "https://play.bymrevamped.com/static/index-AAAAAAAA.js?x=1",
    "status-code": 200,
    "script-sample": "",
  },
};

const NEW_FORMAT = [
  {
    type: "csp-violation",
    age: 10,
    url: "https://play.bymrevamped.com/admin",
    user_agent: "Mozilla/5.0",
    body: {
      documentURL: "https://play.bymrevamped.com/admin",
      blockedURL: "inline",
      effectiveDirective: "script-src-elem",
      originalPolicy: "...",
      sourceFile: "https://play.bymrevamped.com/admin",
      sample: "alert(1)",
      disposition: "enforce",
      statusCode: 200,
      lineNumber: 1,
      columnNumber: 1,
    },
  },
  { type: "deprecation", body: { id: "x" } },
];

describe("reading reports (cspReports.ts)", () => {
  test("the report-uri format: host only, page path only, no query, token or email kept", () => {
    const [v] = parseCspReports(OLD_FORMAT);
    expect(v).toEqual({
      directive: "script-src-elem",
      blocked: "evil.example",
      page: "/reset-password",
      detail: "enforce | from play.bymrevamped.com/static/index-AAAAAAAA.js:12:3 | status 200",
    });
    expect(cspMessage(v!)).toBe("CSP: script-src-elem blocked evil.example");
    expect(JSON.stringify(v)).not.toContain("abc123secret");
    expect(JSON.stringify(v)).not.toContain("mail.com");
  });

  test("the Reporting API's list: only csp-violation reports", () => {
    expect(parseCspReports(NEW_FORMAT)).toEqual([
      { directive: "script-src-elem", blocked: "inline", page: "/admin", detail: 'enforce | from play.bymrevamped.com/admin:1:1 | sample "alert(1)" | status 200' },
    ]);
  });

  test("Safari's one report alone, as WebKit sends it to the report-uri", () => {
    // Captured from Playwright's WebKit on 14 Dec 2026 (Content-Type application/csp-report).
    const webkit = {
      type: "csp-violation",
      url: "https://play.bymrevamped.com/",
      body: {
        documentURL: "https://play.bymrevamped.com/",
        disposition: "enforce",
        referrer: "",
        effectiveDirective: "img-src",
        blockedURL: "https://blocked-webkit-body.example:443/x.png",
        originalPolicy: "default-src 'self'",
        statusCode: 200,
      },
    };
    expect(parseCspReports(webkit)).toEqual([
      { directive: "img-src", blocked: "blocked-webkit-body.example", page: "/", detail: "enforce | status 200" },
    ]);
  });

  test("anything else is left out", () => {
    expect(parseCspReports(null)).toEqual([]);
    expect(parseCspReports("x")).toEqual([]);
    expect(parseCspReports({ "csp-report": { "blocked-uri": "https://a.example" } })).toEqual([]);
    expect(parseCspReports([{ type: "csp-violation", body: { effectiveDirective: "<script>" } }])).toEqual([]);
    expect(parseCspReports(Array.from({ length: 100 }, () => NEW_FORMAT[0]))).toHaveLength(20);
  });

  test("what was blocked, short", () => {
    expect(blockedOf("https://cdn.example.com:8443/a/b.png?x")).toBe("cdn.example.com:8443");
    expect(blockedOf("wss://chat.example.com/socket")).toBe("chat.example.com");
    expect(blockedOf("eval")).toBe("eval");
    expect(blockedOf("data:image/png;base64,AAAA")).toBe("data:");
    expect(blockedOf("blob:https://play.bymrevamped.com/1234")).toBe("blob:");
    expect(blockedOf("evil.example")).toBe("evil.example");
    expect(blockedOf("")).toBe("(none)");
    expect(blockedOf(42)).toBe("(none)");
    expect(pageOf("https://play.bymrevamped.com/?a=1#b")).toBe("/");
    expect(pageOf("not a url")).toBe("");
  });
});

describe("the buffer (cspReports.ts)", () => {
  const violation = (blocked: string) => ({ directive: "img-src", blocked, page: "/", detail: "enforce" });

  test("groups reports by kind, one row each with its count", () => {
    const buffer = new CspReportBuffer(() => 1_000);
    expect(buffer.add([violation("a.example"), violation("a.example"), violation("b.example")], "1.2.3.4")).toBe(3);
    expect(buffer.size).toBe(2);
    const waiting = (buffer as unknown as { waiting: Map<string, { message: string; count: number; place: string; reporters: { ip: string }[] }> })
      .waiting;
    const rows = [...waiting.values()].map((e) => [e.message, e.place, e.count, e.reporters[0]!.ip]);
    expect(rows).toEqual([
      ["CSP: img-src blocked a.example", "/", 2, "1.2.3.4"],
      ["CSP: img-src blocked b.example", "/", 1, "1.2.3.4"],
    ]);
  });

  test("caps the kinds waiting and the reports an hour", () => {
    let clock = 0;
    const buffer = new CspReportBuffer(() => clock);
    const many = Array.from({ length: CSP_KINDS_PER_FLUSH + 10 }, (_, i) => violation(`h${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}.example`));
    expect(buffer.add(many, "ip")).toBe(CSP_KINDS_PER_FLUSH);
    expect(buffer.size).toBe(CSP_KINDS_PER_FLUSH);
    // Known kinds keep counting until the hour's cap.
    let kept = 0;
    for (let i = 0; i < CSP_REPORTS_PER_HOUR; i++) kept += buffer.add([violation("haa.example")], "ip");
    expect(kept).toBe(CSP_REPORTS_PER_HOUR - CSP_KINDS_PER_FLUSH);
    // The next hour takes reports again.
    clock += 3_600_000;
    expect(buffer.add([violation("haa.example")], "ip")).toBe(1);
  });
});
