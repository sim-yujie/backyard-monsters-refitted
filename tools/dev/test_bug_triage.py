from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import io
import json
from pathlib import Path
import sqlite3
import stat
import subprocess
import sys
import tempfile
import unittest

import bug_triage as triage


def submission(**overrides):
    return dict({
        "issue_key": "yard-zoom-reset",
        "title": "Closing the planner resets zoom",
        "severity": "medium",
        "reproducible": True,
        "conflicting_reports": False,
        "reproduction": {
            "environment": "local web preview at commit abc123",
            "steps": ["Zoom out in the yard", "Open and close the planner"],
            "expected": "Yard keeps its zoom level",
            "observed": "Yard returns to default zoom",
        },
    }, **overrides)


class PolicyTests(unittest.TestCase):
    def test_only_exact_eligible_inputs_prepare_a_branch(self):
        for severity in ("critical", "medium"):
            self.assertEqual(triage.decide(severity, True, False), triage.PREPARE_BRANCH)
        for severity, reproducible, conflicting in (
            ("low", True, False), ("high", True, False), ("Critical", True, False),
            (" medium ", True, False), ([], True, False), (None, True, False),
            ("critical", 1, False), ("critical", False, False), ("critical", {}, False),
            ("medium", True, 0), ("medium", True, True), ("medium", True, None), ([], [], {}),
            (type("Severity", (str,), {})("medium"), True, False),
        ):
            with self.subTest(severity=severity, reproducible=reproducible, conflicting=conflicting):
                self.assertEqual(triage.decide(severity, reproducible, conflicting), triage.RESEARCH)


class PipelineTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.state = self.root / "triage #1.sqlite"

    def run_cli(self, *args, data=None):
        return subprocess.run(
            [sys.executable, str(Path(triage.__file__).resolve()), "--state", str(self.state), *args],
            input=data, text=True, capture_output=True,
        )

    def ingest_from_stdin(self, data):
        result = self.run_cli("ingest", "-", data=json.dumps(data))
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout

    def ready(self):
        result = self.run_cli("queue", "--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_file_ingestion_and_retries_keep_stable_ids(self):
        first = submission()
        reports_file = self.root / "reports.json"
        reports_file.write_text(json.dumps([first, first]), encoding="utf-8")
        result = self.run_cli("ingest", str(reports_file))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "Reports added 1 | Duplicates 1")
        self.assertEqual(stat.S_IMODE(self.state.stat().st_mode), 0o600)

        baseline = self.ready()
        self.assertEqual(baseline[0]["issue_key"], "yard-zoom-reset")
        self.assertEqual(baseline[0]["decision"], triage.PREPARE_BRANCH)
        self.assertIn("human review", baseline[0]["next_step"])
        [report_id] = baseline[0]["evidence_ids"]
        self.assertRegex(report_id, r"^bug-[0-9a-f]{64}$")

        reversed_fields = dict(reversed(list(first.items())))
        reversed_fields["title"] = f" {first['title']} "
        self.assertEqual(self.ingest_from_stdin(reversed_fields).strip(), "Reports added 0 | Duplicates 1")
        self.assertEqual(self.ready(), baseline)
        report = self.run_cli("report")
        self.assertEqual(report.returncode, 0, report.stderr)
        self.assertIn(report_id, report.stdout)
        self.assertIn("Step 2  Open and close the planner", report.stdout)
        self.assertIn("Issues 1 | Ready for branch preparation 1 | Research 0", report.stdout)

    def test_queue_prioritizes_critical_and_tracks_later_conflict(self):
        self.ingest_from_stdin([submission(), submission(issue_key="resource-loss", severity="critical")])
        before = self.ready()
        self.assertEqual([entry["issue_key"] for entry in before], ["resource-loss", "yard-zoom-reset"])

        self.ingest_from_stdin(submission(reproducible=False, title="Planner zoom stayed at its prior level"))
        self.assertEqual(self.ready(), before[:1])
        output = self.run_cli("report").stdout
        self.assertIn("yard-zoom-reset [medium] research", output)
        self.assertIn("reports disagree on whether the issue reproduces", output)

    def test_conflicts_and_incomplete_claims_remain_in_research(self):
        complete = submission()["reproduction"]
        self.ingest_from_stdin([
            submission(issue_key="low", severity="low"),
            submission(issue_key="unknown", severity={}),
            submission(issue_key="unverified", reproducible=1),
            submission(issue_key="unchecked", conflicting_reports=0),
            submission(issue_key="insufficient", reproduction={}),
            submission(issue_key="same-result", reproduction=dict(complete, observed=complete["expected"])),
            submission(issue_key="flagged", conflicting_reports=True),
            submission(issue_key="disputed"),
            submission(issue_key="disputed", severity="low"),
            submission(issue_key="combined", severity="critical", reproduction={}),
            submission(issue_key="combined", severity="unknown"),
        ])
        self.assertEqual(self.ready(), [])
        output = self.run_cli("report").stdout
        for phrase in ("low severity", "severity is unknown", "confirmed reproduction needs",
                       "explicitly clear conflicts", "submission flags conflicting evidence",
                       "reports disagree on severity", "Issues 9 | Ready for branch preparation 0 | Research 9"):
            self.assertIn(phrase, output)

    def test_later_complete_evidence_can_confirm_an_inconclusive_case(self):
        self.ingest_from_stdin(submission(severity="unknown", reproducible=None,
                                          conflicting_reports=None, reproduction={}))
        self.assertEqual(self.ready(), [])
        self.ingest_from_stdin(submission())
        self.assertEqual([entry["issue_key"] for entry in self.ready()], ["yard-zoom-reset"])

    def test_malformed_batch_does_not_write_and_report_does_not_initialize_state(self):
        result = self.run_cli("report")
        self.assertEqual(result.returncode, 2)
        self.assertFalse(self.state.exists())

        invalid = submission(title="hidden\x1b[2J")
        result = self.run_cli("ingest", "-", data=json.dumps([submission(), invalid]))
        self.assertEqual(result.returncode, 2)
        self.assertIn("report 2", result.stderr)
        self.assertNotIn("hidden", result.stderr)
        self.assertFalse(self.state.exists())

        self.ingest_from_stdin(submission())
        baseline = self.ready()
        for broken in ('{"issue_key":"a","issue_key":"b"}', '{"severity":NaN}',
                       json.dumps(submission(other="private metadata")),
                       json.dumps(submission(issue_key="../outside"))):
            with self.subTest(broken=broken):
                result = self.run_cli("ingest", "-", data=broken)
                self.assertEqual(result.returncode, 2)
                self.assertNotIn("private metadata", result.stderr)
        self.assertEqual(self.ready(), baseline)

    def test_other_database_is_preserved(self):
        with closing(sqlite3.connect(self.state)) as conn:
            conn.execute("CREATE TABLE unrelated (value TEXT)")
        baseline = self.state.read_bytes()
        result = self.run_cli("ingest", "-", data=json.dumps(submission()))
        self.assertEqual(result.returncode, 2)
        self.assertIn("bug triage database", result.stderr)
        self.assertEqual(self.state.read_bytes(), baseline)

    def test_concurrent_ingestion_inserts_shared_report_once(self):
        reports = triage.read_reports(io.StringIO(json.dumps(submission())))
        with ThreadPoolExecutor(4) as pool:
            additions = list(pool.map(lambda _: triage.ingest(self.state, reports), range(8)))
        self.assertEqual(sum(additions), 1)
        self.assertEqual(len(self.ready()), 1)

    def test_report_text_is_inert(self):
        sentinel = self.root / "executed"
        phrase = f"$(touch {sentinel})"
        self.ingest_from_stdin(submission(title=phrase))
        result = self.run_cli("report")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(phrase, result.stdout)
        self.assertFalse(sentinel.exists())


if __name__ == "__main__":
    unittest.main()
