import unittest
from unittest.mock import patch

import reuse_ci


class Reuse(unittest.TestCase):
    def setUp(self):
        self.history = ["head prev source", "tree", "tree", "Merge patch/12.4 into main for v2.0.0-beta.12.4"]
        for name in ("git", "lookup", "verify_tip"):
            mock = patch("reuse_ci." + name)
            setattr(self, name, mock.start())
            self.addCleanup(mock.stop)
        self.lookup.return_value = ("review-full", 42)

    def run_check(self, branch=None):
        self.git.side_effect = self.history
        return reuse_ci.reusable("owner/repo", "prev", "head", branch)

    def test_verified_patch(self):
        self.assertEqual(self.run_check(), 42)
        self.lookup.assert_called_once_with("owner/repo", "source", "patch/12.4", "candidate", current_only=True)
        self.verify_tip.assert_called_once_with("owner/repo", "source", "patch/12.4")

    def test_local_merge(self):
        self.assertEqual(self.run_check("ci/changes"), 42)
        self.verify_tip.assert_called_once_with("owner/repo", "source", "ci/changes")

    def test_untrusted(self):
        for index, value in [(0, "head prev"), (0, "head prev source extra"), (0, "head other source"),
                             (2, "different"), (3, "Merge feature into main for v1")]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                before = self.history[index]
                self.history[index] = value
                try:
                    self.run_check()
                finally:
                    self.history[index] = before
        self.lookup.assert_not_called()

    def test_missing_or_moved(self):
        for verdict in ("coverage-gap", "watch", "inspect", "no-run"):
            self.lookup.return_value = verdict, 42
            with self.assertRaises(ValueError):
                self.run_check()
        self.lookup.return_value = "review-full", 42
        self.verify_tip.side_effect = ValueError("tip moved")
        with self.assertRaises(ValueError):
            self.run_check()
