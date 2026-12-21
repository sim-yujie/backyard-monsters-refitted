from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import failures
import lease
import readiness
import stage_release


class LocalTools(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def test_leases(self):
        with lease.lease(self.root, "one") as first, lease.lease(self.root, "two") as second:
            for key in first:
                self.assertNotEqual(first[key], second[key])
        self.assertTrue(all(not p.read_text() for p in self.root.iterdir()))

    def test_transfer(self):
        source = self.root / "source"
        old = self.root / "old"
        new = self.root / "new"
        for folder in (source, old):
            folder.mkdir()
            (folder/"same").write_text("same")
            (folder/"changed").write_text(folder.name)
        (old/"removed").write_text("old")
        (old/"production.env").write_text("private")
        (source/"added").write_text("added")
        original = stage_release.manifest(old)
        stage_release.transfer(source, new, old)
        self.assertEqual(stage_release.manifest(new), stage_release.manifest(source))
        self.assertFalse((new/"same").samefile(old/"same"))
        self.assertEqual(stage_release.manifest(old), original)
        with self.assertRaises(FileExistsError):
            stage_release.transfer(source, old)
        with patch("stage_release.subprocess.check_output", return_value=""):
            with self.assertRaises(ValueError):
                stage_release.transfer(source, self.root/"broken")

    def test_failures(self):
        job = dict(name="layout", conclusion="failure", check_run_url="url/3")
        hits = []
        for branch in ("one", "two"):
            hits.extend([dict(head_branch=branch), dict(total_count=1, jobs=[job]),
                         [dict(annotation_level="failure", title="case", path="a.ts",
                               message=f"bad layout\n    at {branch}")]])
        with patch("failures.api", side_effect=hits):
            grouped = failures.groups("a/b", [1, 2])
        self.assertEqual(len(grouped[("a.ts", "case", "bad layout")]), 2)

    def test_sheet(self):
        run = dict(head_sha="sha", head_branch="revamp", event="workflow_dispatch", id=99,
                   path=".github/workflows/win-sheet.yml", head_repository=dict(full_name="a/b"),
                   status="completed", conclusion="success")
        artifact = dict(name="win-sheet", expired=False, size_in_bytes=123)

        def sheet():
            with patch("readiness.api", side_effect=[dict(total_count=1, workflow_runs=[run]),
                                                      dict(total_count=1, artifacts=[artifact])]):
                return readiness.sheet("a/b", "sha", "revamp")

        self.assertEqual(sheet(), 99)
        for changed in (dict(head_sha="wrong"), dict(head_branch="other"), dict(conclusion="failure"),
                        dict(event="pull_request"), dict(head_repository=None)):
            with patch.dict(run, changed):
                self.assertIsNone(sheet())
        with patch.dict(artifact, expired=True):
            self.assertIsNone(sheet())
