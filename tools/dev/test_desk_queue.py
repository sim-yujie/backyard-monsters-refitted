from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import tempfile
import json
import unittest
from unittest.mock import patch

import desk_queue as q


class QueueTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.desk = Path(temp.name)
        self.data = self.desk / "local-desk/data"
        self.data.mkdir(parents=True)
        self.cards = self.desk / "items-desk9.yaml"
        self.cards.write_text("items: [{id: test}]")
        (self.desk / "items-desk8.yaml").write_text("items: []")
        self.save(1)
        self.save(1, "3d")

    def save(self, seq, source="main", choice="yes"):
        a = {"seq": seq, "savedAt": "2026-12-21T00:00:00Z", "choice": choice, "note": "PRIVATE"}
        (self.data / f"answers-{source}.json").write_text(json.dumps({"answers": {"test": a}}))

    def close(self):
        rev = q.update(self.desk)["main/test"]["revision"]
        q.update(self.desk, ("main/test", rev, "done", "lead", "verified commit"))
        return rev

    def test_new_sequence_reopens_and_rejects_stale_completion(self):
        old = self.close()
        self.save(2)
        with self.assertRaises(ValueError):
            q.update(self.desk, ("main/test", old, "done", "lead", "old"))
        self.assertEqual(q.update(self.desk)["main/test"]["status"], "review")

    def test_counter_reset_with_changed_content(self):
        self.close()
        self.save(1, choice="change")
        self.assertEqual(q.update(self.desk)["main/test"]["status"], "review")

    def test_reasked_and_timezone(self):
        old = self.close()
        self.cards.write_text("items: [{id: test, asked: '2026-12-21T08:01:00+08:00'}]")
        row = q.update(self.desk)["main/test"]
        self.assertTrue(row["check_time"])
        self.assertEqual(row["status"], "review")
        with self.assertRaises(ValueError):
            q.update(self.desk, ("main/test", old, "done", "lead", "stale"))

    def test_desk_mark_does_not_hide_new_answer_or_archive(self):
        self.cards.write_text("items: [{id: test, answer: {tag: done}}]")
        self.assertFalse(q.update(self.desk))
        self.save(2)
        self.assertIn("main/test", q.update(self.desk))
        self.cards.write_text("items: []")
        self.save(2, "3d")
        queue = q.update(self.desk)
        self.assertFalse(queue["main/test"]["active"])
        self.assertIn("3d/test", queue)

    def test_concurrent_notifications_and_privacy(self):
        with ThreadPoolExecutor(4) as pool:
            sends = list(pool.map(lambda _: bool(q.update(self.desk, session="one")), range(4)))
        self.assertEqual(sum(sends), 1)
        self.assertTrue(q.update(self.desk, session="two"))
        self.save(2)
        self.assertTrue(q.update(self.desk, session="one"))
        self.assertNotIn("PRIVATE", (self.data.parent/"state/follow-up.json").read_text())
        self.assertFalse((self.data.parent/"state/watch-main.seq").exists())

    def test_failed_read_preserves_records(self):
        self.close()
        self.cards.write_text("items: [{id: test}, {id: test}]")
        with self.assertRaises(ValueError):
            q.update(self.desk)
        self.cards.write_text("items: [{id: test}]")
        self.assertEqual(q.update(self.desk)["main/test"]["status"], "done")

    def test_hook_is_scoped(self):
        event = dict(session_id="lead", hook_event_name="SessionStart", cwd=str(self.desk))
        self.assertIsNone(q.hook(event))
        with patch.object(q, "update") as update:
            update.return_value = {"main/test": {"status": "review"}}
            event["cwd"] = str(Path.cwd())
            with patch.object(q.subprocess, "run") as run:
                run.return_value.returncode = 0
                run.return_value.stdout = str(Path.home()/"Coding/backyard-monsters-refitted/.git")
                self.assertIsNone(q.hook(dict(event, agent_id="helper")))
                for name in ("SessionStart", "UserPromptSubmit"):
                    result = q.hook(dict(event, hook_event_name=name))
                    self.assertEqual(result["hookSpecificOutput"]["hookEventName"], name)
                    self.assertNotIn("main/test", str(result))
