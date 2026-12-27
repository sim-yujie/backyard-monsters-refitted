"""Triage sanitized bug reports into a local queue for the lead."""

import argparse
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys


PREPARE_BRANCH = "prepare_branch"
RESEARCH = "research"
ELIGIBLE_SEVERITIES = ("critical", "medium")
SEVERITIES = (*ELIGIBLE_SEVERITIES, "low")
ISSUE_KEY = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
REPORT_FIELDS = {"issue_key", "title", "severity", "reproducible", "conflicting_reports", "reproduction"}
REPRODUCTION_FIELDS = {"environment", "steps", "expected", "observed"}
APPLICATION_ID = 0x42595452
BRANCH_HANDOFF = "Prepare an isolated, tested fix branch for human review."


def decide(severity, reproducible, conflicting_reports):
    """Return the prototype's decision for exact severity and Boolean values."""
    if (type(severity) is str and severity in ELIGIBLE_SEVERITIES
            and reproducible is True and conflicting_reports is False):
        return PREPARE_BRANCH
    return RESEARCH


def sanitized_text(value, field, limit, required=False):
    if type(value) is not str or len(value) > limit or (value and not value.isprintable()):
        raise ValueError(f"{field} must be printable text up to {limit} characters")
    value = value.strip()
    if required and not value:
        raise ValueError(f"{field} is required")
    return value


def normalize_report(report):
    if not isinstance(report, dict) or report.keys() - REPORT_FIELDS:
        raise ValueError("expected an object with only supported report fields")
    issue_key = report.get("issue_key")
    if type(issue_key) is not str or len(issue_key) > 80 or not ISSUE_KEY.fullmatch(issue_key):
        raise ValueError("issue_key must be lowercase letters and digits separated by hyphens (up to 80 characters)")

    reproduction = report.get("reproduction", {})
    if not isinstance(reproduction, dict) or reproduction.keys() - REPRODUCTION_FIELDS:
        raise ValueError("reproduction must be an object with only supported evidence fields")
    steps = reproduction.get("steps", [])
    if not isinstance(steps, list) or len(steps) > 30:
        raise ValueError("reproduction.steps must be an array of up to 30 steps")
    severity = report.get("severity")
    return {
        "issue_key": issue_key,
        "title": sanitized_text(report.get("title"), "title", 160, required=True),
        "severity": severity if type(severity) is str and severity in SEVERITIES else "unknown",
        "reproducible": report.get("reproducible") if type(report.get("reproducible")) is bool else None,
        "conflicting_reports": (
            report.get("conflicting_reports") if type(report.get("conflicting_reports")) is bool else None
        ),
        "reproduction": {
            "environment": sanitized_text(reproduction.get("environment", ""), "reproduction.environment", 400),
            "steps": [sanitized_text(step, "reproduction.steps entry", 500, required=True) for step in steps],
            "expected": sanitized_text(reproduction.get("expected", ""), "reproduction.expected", 1000),
            "observed": sanitized_text(reproduction.get("observed", ""), "reproduction.observed", 1000),
        },
    }


def unique_object(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("JSON object has duplicate fields")
    return obj


def invalid_constant(_):
    raise ValueError("JSON must use standard values")


def read_reports(source):
    data = json.load(source, object_pairs_hook=unique_object, parse_constant=invalid_constant)
    reports = data if isinstance(data, list) else [data]
    normalized = []
    for index, report in enumerate(reports, 1):
        try:
            normalized.append(normalize_report(report))
        except ValueError as error:
            raise ValueError(f"report {index}: {error}") from error
    return normalized


def check_database(connection, initialize=False):
    application_id = connection.execute("PRAGMA application_id").fetchone()[0]
    if application_id == APPLICATION_ID:
        return
    if not initialize or application_id or connection.execute("SELECT 1 FROM sqlite_schema LIMIT 1").fetchone():
        raise ValueError("state path must identify a bug triage database")
    connection.execute("CREATE TABLE reports (id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
    connection.execute(f"PRAGMA application_id = {APPLICATION_ID}")


def ingest(path, reports):
    # Give newly created state the same privacy even with a permissive umask.
    try:
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        pass
    else:
        os.close(fd)

    inserted = 0
    with closing(sqlite3.connect(path)) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        check_database(connection, initialize=True)
        for report in reports:
            payload = json.dumps(report, sort_keys=True, separators=(",", ":"))
            report_id = "bug-" + hashlib.sha256(payload.encode("ascii")).hexdigest()
            inserted += connection.execute(
                "INSERT INTO reports VALUES (?, ?) ON CONFLICT(id) DO NOTHING", (report_id, payload)
            ).rowcount
    return inserted


def load_reports(path):
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as connection:
        check_database(connection)
        return [dict(json.loads(payload), report_id=report_id) for report_id, payload in connection.execute(
            "SELECT id, payload FROM reports ORDER BY id"
        )]


def complete_reproduction(report):
    reproduction = report["reproduction"]
    return (all(reproduction.values()) and reproduction["expected"] != reproduction["observed"])


def triage_case(issue_key, reports):
    severities = {report["severity"] for report in reports} - {"unknown"}
    severity = next(iter(severities)) if len(severities) == 1 else "unknown"
    confirmations = {report["reproducible"] for report in reports} - {None}
    reproduced = [r for r in reports if r["reproducible"] is True and complete_reproduction(r)]
    ready_evidence = [r["report_id"] for r in reproduced
                      if r["severity"] == severity and r["conflicting_reports"] is False]

    conflicts = []
    if len(severities) > 1:
        conflicts.append("reports disagree on severity")
    if len(confirmations) > 1:
        conflicts.append("reports disagree on whether the issue reproduces")
    if any(r["conflicting_reports"] is True for r in reports):
        conflicts.append("a submission flags conflicting evidence")

    reasons = conflicts.copy()
    if not severities:
        reasons.append("severity is unknown")
    if severity == "low":
        reasons.append("low severity needs research")
    if not reproduced:
        reasons.append("confirmed reproduction needs an environment, steps, and different expected and observed results")
    elif not ready_evidence and not conflicts and severity in ELIGIBLE_SEVERITIES:
        reasons.append("a confirmed report must state the eligible severity and explicitly clear conflicts")

    decision = decide(severity, bool(ready_evidence), bool(conflicts))
    return {
        "issue_key": issue_key,
        "severity": severity,
        "decision": decision,
        "reasons": reasons,
        "evidence_ids": ready_evidence,
        "reports": reports,
    }


def triage(reports):
    grouped = {}
    for report in reports:
        grouped.setdefault(report["issue_key"], []).append(report)
    cases = [triage_case(key, group) for key, group in grouped.items()]
    priority = {severity: rank for rank, severity in enumerate((*SEVERITIES, "unknown"))}
    return sorted(cases, key=lambda case: (priority[case["severity"]], case["issue_key"]))


def print_report(cases):
    ready = sum(case["decision"] == PREPARE_BRANCH for case in cases)
    print(f"Issues {len(cases)} | Ready for branch preparation {ready} | Research {len(cases) - ready}")
    labels = {True: "yes", False: "no", None: "unknown"}
    for case in cases:
        print(f"\n{case['issue_key']} [{case['severity']}] {case['decision']}")
        if case["decision"] == PREPARE_BRANCH:
            print(f"  {BRANCH_HANDOFF}")
        for reason in case["reasons"]:
            print(f"  - {reason}")
        for report in case["reports"]:
            print(f"  {report['report_id']} {report['title']}")
            print(f"    Severity {report['severity']} | reproduced {labels[report['reproducible']]}"
                  f" | conflicts flagged {labels[report['conflicting_reports']]}")
            evidence = report["reproduction"]
            for name in ("environment", "expected", "observed"):
                if evidence[name]:
                    print(f"    {name.capitalize()}  {evidence[name]}")
            for index, step in enumerate(evidence["steps"], 1):
                print(f"    Step {index}  {step}")


def print_queue(cases, as_json):
    queue = [{"issue_key": case["issue_key"], "severity": case["severity"],
              "decision": case["decision"], "evidence_ids": case["evidence_ids"], "next_step": BRANCH_HANDOFF}
             for case in cases if case["decision"] == PREPARE_BRANCH]
    if as_json:
        print(json.dumps(queue, indent=2))
        return
    print(f"Ready for branch preparation {len(queue)}")
    for entry in queue:
        print(f"{entry['issue_key']} [{entry['severity']}] {entry['next_step']}")
        for report_id in entry["evidence_ids"]:
            print(f"  {report_id}")


def main(argv=None):
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""Ingest one report object or an array of report objects. Use the same issue_key
for reports about the same bug. Submit sanitized, single-line text only.

Example report
  {"issue_key":"yard-zoom-reset","title":"Closing the planner resets zoom",
   "severity":"medium","reproducible":true,"conflicting_reports":false,
   "reproduction":{"environment":"local web preview at commit abc123",
   "steps":["Zoom out in the yard","Open and close the planner"],
   "expected":"Yard keeps its zoom level","observed":"Yard returns to default zoom"}}

Example commands
  python3 tools/dev/bug_triage.py --state /path/to/local/triage.sqlite ingest reports.json
  python3 tools/dev/bug_triage.py --state /path/to/local/triage.sqlite report
  python3 tools/dev/bug_triage.py --state /path/to/local/triage.sqlite queue --json
""",
    )
    parser.add_argument("--state", type=Path, required=True, help="path to the local SQLite queue (parent must exist)")
    commands = parser.add_subparsers(dest="command", required=True)
    intake = commands.add_parser("ingest", help="add sanitized report JSON")
    intake.add_argument("input", help="JSON file or - for standard input")
    commands.add_parser("report", help="show evidence and decisions for all issues")
    queue = commands.add_parser("queue", help="show issues ready for the lead to prepare a branch")
    queue.add_argument("--json", action="store_true", help="emit the ready queue as JSON")
    try:
        args = parser.parse_args(argv)
        if args.command == "ingest":
            if args.input == "-":
                reports = read_reports(sys.stdin)
            else:
                with Path(args.input).open(encoding="utf-8") as source:
                    reports = read_reports(source)
            added = ingest(args.state, reports)
            print(f"Reports added {added} | Duplicates {len(reports) - added}")
        else:
            cases = triage(load_reports(args.state))
            if args.command == "report":
                print_report(cases)
            else:
                print_queue(cases, args.json)
    except (OSError, ValueError, RecursionError, sqlite3.Error) as error:
        parser.exit(2, f"{parser.prog}: {error}\n")


if __name__ == "__main__":
    main()
