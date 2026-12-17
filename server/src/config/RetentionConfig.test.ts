import { describe, expect, test } from "bun:test";

import { retentionConfig } from "./RetentionConfig.js";

describe("retention limits (RetentionConfig.ts)", () => {
  test("defaults: logs 7 days (warnings 30, errors 90), mail, battle records and chat reports 12 months, bug reports 6, chat log 90 days", () => {
    expect(retentionConfig({})).toEqual({
      logDays: 7,
      warnLogDays: 30,
      errorLogDays: 90,
      mailDays: 365,
      attackLogDays: 365,
      chatReportDays: 365,
      bugReportDays: 180,
      chatLogDays: 90,
    });
  });

  test("each is its own variable", () => {
    expect(
      retentionConfig({
        LOG_RETENTION_DAYS: "14",
        WARN_LOG_RETENTION_DAYS: "20",
        ERROR_LOG_RETENTION_DAYS: "60",
        MAIL_RETENTION_DAYS: "90",
        ATTACK_LOG_RETENTION_DAYS: "180",
        CHAT_REPORT_RETENTION_DAYS: "730",
        BUG_REPORT_RETENTION_DAYS: "90",
        CHAT_LOG_RETENTION_DAYS: "30",
      })
    ).toEqual({ logDays: 14, warnLogDays: 20, errorLogDays: 60, mailDays: 90, attackLogDays: 180, chatReportDays: 730, bugReportDays: 90, chatLogDays: 30 });
  });

  test("a value that is not a positive number keeps the default", () => {
    expect(retentionConfig({ LOG_RETENTION_DAYS: "0", MAIL_RETENTION_DAYS: "soon", ATTACK_LOG_RETENTION_DAYS: "-5" })).toEqual({
      logDays: 7,
      warnLogDays: 30,
      errorLogDays: 90,
      mailDays: 365,
      attackLogDays: 365,
      chatReportDays: 365,
      bugReportDays: 180,
      chatLogDays: 90,
    });
  });
});
