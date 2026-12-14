import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";
import { cleanMessage, cleanPlace, cleanStack, errorFingerprint } from "./errorText.js";
import { recordErrors, type ErrorEntry } from "./errorStore.js";

/**
 * The game page's safety rules' reports (patch 11.7, security audit box 10;
 * `web/vercel.json`). The page's Content-Security-Policy names this server's
 * `/api/csp-report` as its report address: the browser posts there each time
 * the rules block something (a script, a picture, a connection, a frame).
 *
 * Reports are kept like the game's own browser errors, in `bym.app_error`,
 * so they show on the dashboard's Errors tab and in the post-release error
 * check, one row per kind: `CSP: <directive> blocked <host>` on the page's
 * path (`/`, `/admin`). The address blocked is cut to its host, the page to
 * its path: no query string (a reset-password link carries a token) and no
 * full address is kept. The rest (the script's file and line, the browser's
 * sample of the blocked code, enforced or report-only) goes in the row's
 * detail (its stack field).
 *
 * Anyone can post here, so it is capped three ways: per address
 * (`cspReportLimiter`), {@link CSP_REPORTS_PER_HOUR} reports a server-wide
 * hour, and at most {@link CSP_KINDS_PER_FLUSH} kinds waiting at once; the
 * rest is dropped. Reports wait in memory and are saved together every
 * {@link CSP_FLUSH_MS}, so a burst is one write per kind.
 */

/** The report address's path (`server.ts` mounts it before the body parser). */
export const CSP_REPORT_PATH = "/api/csp-report";
/** The largest report body read; a real one is under 2 KB. */
export const CSP_BODY_MAX = 16 * 1024;
/** Reports kept a server-wide hour; the rest of the hour's are dropped. */
export const CSP_REPORTS_PER_HOUR = 1000;
/** Kinds that may wait for one flush; a new kind past this is dropped. */
export const CSP_KINDS_PER_FLUSH = 50;
/** How often waiting reports are saved. */
export const CSP_FLUSH_MS = 60_000;
/** Reports one request may carry (the Reporting API sends a list). */
const REPORTS_PER_BODY = 20;
const SAMPLE_MAX = 60;

/** One violation, from either report format, with only the parts kept. */
export interface CspViolation {
  /** The directive that blocked it (`script-src-elem`, `connect-src`, ...). */
  readonly directive: string;
  /** What was blocked: a host (`evil.example`), or `inline`, `eval`, `data:`, `blob:`, ... */
  readonly blocked: string;
  /** The page's path (`/`, `/admin`). */
  readonly page: string;
  /** The rest, for the row's detail. */
  readonly detail: string;
}

const text = (value: unknown, max = 300): string => (typeof value === "string" ? value.slice(0, max).trim() : "");
const num = (value: unknown): string => (typeof value === "number" && Number.isFinite(value) ? String(value) : "");

/** A directive's name, or "" if it does not look like one. */
const directiveOf = (value: unknown): string => {
  const first = text(value, 80).split(/\s+/)[0]?.toLowerCase() ?? "";
  return /^[a-z-]{3,40}$/.test(first) ? first : "";
};

/**
 * What was blocked, short: the host of an address (`https://evil.example/x.js?y` is `evil.example`),
 * a scheme alone (`data:`, `blob:`), or the browser's own word (`inline`, `eval`, `wasm-eval`,
 * `trusted-types-sink`). Never a path or query.
 */
export const blockedOf = (value: unknown): string => {
  const raw = text(value, 2000);
  if (!raw) return "(none)";
  if (/^[a-z-]{2,30}$/i.test(raw)) return raw.toLowerCase();
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "ws:" || url.protocol === "wss:") {
      return url.host.toLowerCase().slice(0, 100) || "(none)";
    }
    return url.protocol.toLowerCase().slice(0, 30);
  } catch {
    // Firefox sends a bare scheme or host for some.
    const host = /^[a-z][a-z0-9+.-]*:\/\/([^/?#\s]+)/i.exec(raw)?.[1] ?? /^([a-z0-9.-]+\.[a-z]{2,})(?::\d+)?$/i.exec(raw)?.[1];
    if (host) return host.toLowerCase().slice(0, 100);
    const scheme = /^([a-z][a-z0-9+.-]{1,20}):/i.exec(raw)?.[1];
    return scheme ? `${scheme.toLowerCase()}:` : "(other)";
  }
};

/** A page address cut to its path, at most 60 characters (no host, query or fragment). */
export const pageOf = (value: unknown): string => {
  const raw = text(value, 2000);
  if (!raw) return "";
  try {
    return new URL(raw).pathname.slice(0, 60);
  } catch {
    return "";
  }
};

/** A script's address cut to host and path (no query or fragment). */
const fileOf = (value: unknown): string => {
  const raw = text(value, 2000);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return `${url.host}${url.pathname}`.slice(0, 160);
  } catch {
    return /^[a-z-]{2,30}$/i.test(raw) ? raw : "";
  }
};

const detailOf = (parts: {
  disposition: unknown;
  file: unknown;
  line: unknown;
  column: unknown;
  sample: unknown;
  status: unknown;
}): string => {
  const file = fileOf(parts.file);
  const where = file ? [file, num(parts.line), num(parts.column)].filter(Boolean).join(":") : "";
  return [
    text(parts.disposition, 20) || "enforce",
    where ? `from ${where}` : "",
    text(parts.sample, SAMPLE_MAX) ? `sample "${text(parts.sample, SAMPLE_MAX)}"` : "",
    num(parts.status) ? `status ${num(parts.status)}` : "",
  ]
    .filter(Boolean)
    .join(" | ");
};

/**
 * The violations in a report body: the older `report-uri` format
 * (`{"csp-report": {...}}`, Firefox), the Reporting API's list
 * (`[{"type": "csp-violation", "body": {...}}]`, Chrome), or one such report
 * alone (`{"type": "csp-violation", "body": {...}}`, Safari, sent to the
 * `report-uri`). Anything else, or a part without a directive, is left out.
 */
export const parseCspReports = (body: unknown): CspViolation[] => {
  const out: CspViolation[] = [];
  const add = (violation: CspViolation | null) => {
    if (violation && out.length < REPORTS_PER_BODY) out.push(violation);
  };
  const single = !!body && typeof body === "object" && !Array.isArray(body) && (body as Record<string, unknown>).type === "csp-violation";
  const list: unknown = single ? [body] : body;
  if (Array.isArray(list)) {
    for (const item of list.slice(0, REPORTS_PER_BODY)) {
      if (!item || typeof item !== "object") continue;
      const report = item as Record<string, unknown>;
      if (report.type !== "csp-violation" || !report.body || typeof report.body !== "object") continue;
      const b = report.body as Record<string, unknown>;
      const directive = directiveOf(b.effectiveDirective) || directiveOf(b.violatedDirective);
      if (!directive) continue;
      add({
        directive,
        blocked: blockedOf(b.blockedURL ?? b.blockedURI),
        page: pageOf(b.documentURL ?? report.url),
        detail: detailOf({ disposition: b.disposition, file: b.sourceFile, line: b.lineNumber, column: b.columnNumber, sample: b.sample, status: b.statusCode }),
      });
    }
  } else if (body && typeof body === "object") {
    const r = (body as Record<string, unknown>)["csp-report"];
    if (r && typeof r === "object") {
      const b = r as Record<string, unknown>;
      const directive = directiveOf(b["effective-directive"]) || directiveOf(b["violated-directive"]);
      if (directive) {
        add({
          directive,
          blocked: blockedOf(b["blocked-uri"]),
          page: pageOf(b["document-uri"]),
          detail: detailOf({
            disposition: b.disposition,
            file: b["source-file"],
            line: b["line-number"],
            column: b["column-number"],
            sample: b["script-sample"],
            status: b["status-code"],
          }),
        });
      }
    }
  }
  return out;
};

/** The row's message for a violation: `CSP: script-src-elem blocked evil.example`. */
export const cspMessage = (violation: CspViolation): string => `CSP: ${violation.directive} blocked ${violation.blocked}`;

/**
 * Reports waiting to be saved, grouped by kind, with the server-wide caps.
 * One per server (`cspReportBuffer`); tests make their own.
 */
export class CspReportBuffer {
  private readonly waiting = new Map<string, ErrorEntry>();
  private hourStart = 0;
  private hourCount = 0;
  /** Reports dropped since the last flush, for one log line. */
  private dropped = 0;

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** Adds a request's violations; returns how many were kept. */
  add(violations: readonly CspViolation[], ip: string): number {
    const at = this.now();
    if (at - this.hourStart >= 3_600_000) {
      this.hourStart = at;
      this.hourCount = 0;
    }
    let kept = 0;
    for (const violation of violations) {
      if (this.hourCount >= CSP_REPORTS_PER_HOUR) {
        this.dropped += 1;
        continue;
      }
      const message = cleanMessage(cspMessage(violation));
      const place = cleanPlace(violation.page);
      const fingerprint = errorFingerprint("browser", message, place);
      const known = this.waiting.get(fingerprint);
      if (!known && this.waiting.size >= CSP_KINDS_PER_FLUSH) {
        this.dropped += 1;
        continue;
      }
      this.hourCount += 1;
      kept += 1;
      this.waiting.set(
        fingerprint,
        known
          ? { ...known, count: known.count + 1, at: new Date(at) }
          : {
              source: "browser",
              fingerprint,
              message,
              place,
              stack: cleanStack(violation.detail),
              count: 1,
              at: new Date(at),
              userid: null,
              reporters: [{ userid: null, username: "", ip, at: new Date(at) }],
            },
      );
    }
    return kept;
  }

  /** How many kinds wait. */
  get size(): number {
    return this.waiting.size;
  }

  /** Saves what waits (one write per kind) and empties the buffer. Returns the kinds kept. */
  async flush(em: EntityManager): Promise<number> {
    const entries = [...this.waiting.values()];
    const dropped = this.dropped;
    this.waiting.clear();
    this.dropped = 0;
    if (dropped > 0) logger.warn(`CSP reports: ${dropped} dropped over the caps since the last save`);
    if (entries.length === 0) return 0;
    try {
      return await recordErrors(em, entries);
    } catch (err) {
      logger.warn(`CSP reports: ${entries.length} kind(s) could not be saved: ${err}`);
      return 0;
    }
  }
}

/** The server's buffer. */
export const cspReportBuffer = new CspReportBuffer();

/** Starts the minute flush (`server.ts`). Returns the stop function. */
export const startCspReportFlush = (em: EntityManager, buffer: CspReportBuffer = cspReportBuffer): (() => void) => {
  let running = false;
  const timer = setInterval(async () => {
    if (running || buffer.size === 0) return;
    running = true;
    try {
      await buffer.flush(em.fork());
    } finally {
      running = false;
    }
  }, CSP_FLUSH_MS);
  return () => clearInterval(timer);
};
