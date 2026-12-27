import random
import unittest
from ci_guard import decide, EXPECTED

SHA, BR = "a1b2c3d4" * 5, "main"
ACTIVE = ("queued", "in_progress", "waiting", "requested", "pending")


def jobs(conc="success"):
    return [{"name": n, "conclusion": conc} for n in sorted(EXPECTED)]


def run(id, event="push", status="completed", conclusion="success", sha=SHA, branch=BR, js=None):
    return {"id": id, "head_sha": sha, "head_branch": branch, "event": event, "status": status,
            "conclusion": conclusion if status == "completed" else None,
            "jobs": jobs() if js is None else js}


def shuffled(runs, seed):
    runs = list(runs)
    random.Random(seed).shuffle(runs)
    return runs


class Candidate(unittest.TestCase):
    def d(self, runs):
        return decide(runs, SHA, BR, "candidate")

    def test_no_run(self):
        self.assertEqual(self.d([]), ("no-run", None))

    def test_full_for_each_eligible_event(self):
        for ev in ("push", "schedule", "workflow_dispatch"):
            self.assertEqual(self.d([run(5, ev)]), ("review-full", 5))

    def test_exact_head_and_branch(self):
        runs = [run(1, sha=SHA[:7]), run(2, sha="f" * 40), run(3, branch="refs/heads/main"),
                run(4, branch="main-2"), run(5, branch="dev", status="in_progress")]
        self.assertEqual(self.d(runs), ("no-run", None))
        self.assertEqual(self.d(runs + [run(0)]), ("review-full", 0))

    def test_pull_request_excluded(self):
        prs = [run(9, "pull_request"), run(10, "pull_request", status="in_progress")]
        self.assertEqual(self.d(prs), ("no-run", None))
        self.assertEqual(self.d(prs + [run(2, conclusion="failure")]), ("inspect", 2))

    def test_active_wins_newest_active(self):
        for s in ACTIVE:
            runs = [run(3), run(7, status=s), run(5, "schedule", status="queued"),
                    run(9, conclusion="failure")]
            for seed in range(3):
                with self.subTest(status=s, seed=seed):
                    self.assertEqual(self.d(shuffled(runs, seed)), ("watch", 7))

    def test_newest_only_regardless_of_order(self):
        cases = [([run(1, conclusion="failure"), run(4), run(2, conclusion="cancelled")], ("review-full", 4)),
                 ([run(3), run(10, conclusion="failure"), run(8)], ("inspect", 10)),
                 ([run(3), run(11, js=[])], ("coverage-gap", 11)),
                 ([run(12, js=[]), run(20, conclusion="cancelled")], ("inspect", 20))]
        for runs, want in cases:
            for seed in range(4):
                with self.subTest(want=want, seed=seed):
                    self.assertEqual(self.d(shuffled(runs, seed)), want)

    def test_failed_or_cancelled_inspect(self):
        for c in ("failure", "cancelled"):
            self.assertEqual(self.d([run(6, conclusion=c)]), ("inspect", 6))
        self.assertEqual(self.d([run(6, conclusion="failure", js=jobs("failure"))]), ("inspect", 6))

    def test_malformed_coverage(self):
        base = jobs()
        bad = {"missing": base[1:], "empty": [], "duplicate": base + [dict(base[0])],
               "unexpected": base + [{"name": "zz-not-an-expected-job", "conclusion": "success"}]}
        for c in ("skipped", "failure", "cancelled", "neutral", None):
            bad["job-" + str(c)] = [dict(base[0], conclusion=c)] + base[1:]
        for label, js in bad.items():
            with self.subTest(label):
                self.assertEqual(self.d([run(6, js=js), run(2)]), ("coverage-gap", 6))

    def test_queued_beats_newer_completed_green(self):
        runs = [run(4, status="queued"), run(9), run(2, conclusion="failure")]
        for seed in range(4):
            with self.subTest(seed=seed):
                self.assertEqual(self.d(shuffled(runs, seed)), ("watch", 4))


class PullRequest(unittest.TestCase):
    def d(self, runs):
        return decide(runs, SHA, BR, "pr")

    def test_await_pr(self):
        runs = [run(5), run(6, "schedule", status="queued"), run(7, "pull_request", sha=SHA[:7]),
                run(8, "pull_request", branch="dev"), run(9, "pull_request", sha="f" * 40)]
        self.assertEqual(self.d([]), ("await-pr", None))
        self.assertEqual(self.d(runs), ("await-pr", None))

    def test_inspect_latest_completed_even_failed(self):
        runs = [run(3, "pull_request"), run(8, "pull_request", conclusion="failure"),
                run(5, "pull_request"), run(20), run(21, status="in_progress")]
        for seed in range(4):
            self.assertEqual(self.d(shuffled(runs, seed)), ("inspect", 8))
        self.assertEqual(self.d([run(4, "pull_request", js=[])]), ("inspect", 4))

    def test_watch_latest_active(self):
        for s in ACTIVE:
            runs = [run(4, "pull_request"), run(6, "pull_request", status=s),
                    run(5, "pull_request", status="queued"), run(30)]
            for seed in range(3):
                with self.subTest(status=s, seed=seed):
                    self.assertEqual(self.d(shuffled(runs, seed)), ("watch", 6))


if __name__ == "__main__":
    unittest.main()
