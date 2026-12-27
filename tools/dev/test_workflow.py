from pathlib import Path
import os
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import yaml

import ci_guard as guard
from focused_tests import plan, BOUNDARY, CRYSTALS, RAIDS

ROOT = Path(__file__).resolve().parents[2]


class DispatchTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.common = Path(temp.name)
        self.tip = "a" * 40
        for name in ("lookup", "api", "subprocess.run"):
            mock = patch("ci_guard." + name)
            setattr(self, name.split(".")[-1] + "_mock", mock.start())
            self.addCleanup(mock.stop)
        self.lookup_mock.return_value = ("no-run", None)
        self.api_mock.return_value = {"ref": "refs/heads/fix/a", "object": {"sha": self.tip}}

    def request(self):
        return guard.request_full("owner/repo", self.tip, "fix/a", self.common)

    def test_pending_visibility(self):
        self.assertEqual(self.request()[0], "requested")
        self.assertEqual(self.request()[0], "already-requested")
        self.run_mock.assert_called_once()

    def test_api_error_keeps_claim(self):
        self.run_mock.side_effect = OSError()
        with self.assertRaises(OSError):
            self.request()
        self.assertEqual(self.request()[0], "already-requested")
        self.run_mock.assert_called_once()

    def test_moved_tip(self):
        def query(*args):
            if self.lookup_mock.call_count == 2:
                self.api_mock.return_value["object"]["sha"] = "b" * 40
            return "no-run", None

        self.lookup_mock.side_effect = query
        with self.assertRaises(ValueError):
            self.request()
        self.run_mock.assert_not_called()
        self.assertFalse((self.common / "bymr-ci" / self.tip).exists())

    def test_preflight_failure_releases_unused_claim(self):
        self.lookup_mock.side_effect = [("no-run", None), OSError("timeout")]
        with self.assertRaises(OSError):
            self.request()
        self.run_mock.assert_not_called()
        self.lookup_mock.side_effect = None
        self.assertEqual(self.request(), ("requested", None))
        self.run_mock.assert_called_once()

    def test_run_appears_while_reserving(self):
        self.lookup_mock.side_effect = [("coverage-gap", 1), ("watch", 2)]
        self.assertEqual(self.request(), ("watch", 2))
        self.run_mock.assert_not_called()

    def test_no_automatic_failure_retries(self):
        for outcome in ("inspect", "review-full", "watch"):
            self.lookup_mock.return_value = (outcome, 1)
            self.assertEqual(self.request(), (outcome, 1))
        self.run_mock.assert_not_called()


class WorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.jobs = yaml.safe_load((ROOT/".github/workflows/ci.yml").read_text())["jobs"]

    def test_matrix_matches_guard(self):
        expected = set()
        for job, spec in self.jobs.items():
            if job == "server-from-web":
                continue
            if "strategy" not in spec:
                expected.add(spec.get("name", job))
                continue
            matrix = spec["strategy"]["matrix"]
            for row in matrix.get("include", [{"shard": i} for i in matrix.get("shard", [])]):
                title = spec["name"]
                for k, v in row.items():
                    title = title.replace("${{ matrix." + k + " }}", str(v))
                expected.add(title)
        self.assertEqual(guard.EXPECTED, expected)

    def test_server_summary(self):
        summary = self.jobs["server"]
        self.assertIn("server-from-web", summary["needs"])
        self.assertEqual(self.jobs["server-from-web"]["needs"], "changes")
        script = summary["steps"][-1]["run"]
        for needed, cross, result, shards, ok in [
            ("false", "true", "success", "skipped", True),
            ("false", "true", "skipped", "skipped", False),
            ("false", "true", "failure", "skipped", False),
            ("false", "false", "skipped", "skipped", True),
            ("false", "false", "skipped", "failure", False),
            ("true", "true", "success", "success", False),
            ("true", "false", "success", "success", False),
        ]:
            env = dict(os.environ, CHANGES="success", NEEDED=needed, SHARDS=shards,
                       CROSS_NEEDED=cross, CROSS_RESULT=result)
            run = subprocess.run(["bash", "-eo", "pipefail", "-c", script], env=env, capture_output=True)
            self.assertEqual(run.returncode == 0, ok, (needed, cross, result, shards))

    def test_skipped_extra_job_requires_full_shards(self):
        jobs = [{"name": j, "conclusion": "success"} for j in guard.EXPECTED]
        jobs.append({"name": "server-from-web", "conclusion": "skipped"})
        run = dict(head_sha="tip", head_branch="branch", event="push", id=1, jobs=jobs,
                   status="completed", conclusion="success")
        self.assertEqual(guard.decide([run], "tip", "branch", "candidate")[0], "review-full")
        jobs[0]["conclusion"] = "skipped"
        self.assertEqual(guard.decide([run], "tip", "branch", "candidate")[0], "coverage-gap")

    def test_local_selection(self):
        for file in [BOUNDARY, CRYSTALS, *RAIDS]:
            area, rel = file.split("/", 1)
            self.assertTrue(any(a == area and "./" + rel in cmd for a, cmd in plan([file])))
        self.assertIn(("server", ["bun", "run", "test"]), plan(["unknown"]))
        self.assertEqual(plan(["web/src/game/yard/planner/draft.ts"]),
                         [("web", ["bun", "run", "test", "./src/game/yard/planner/draft.test.ts"])])

    def test_crystal_input_uses_consumer_tests(self):
        commands = dict(plan(["web/src/game/events/crystals.ts"]))
        self.assertIn("./src/ui/events/crystalArt.test.ts", commands["web"])
        self.assertIn("./src/ui/monsters/CrystalAbilities.test.ts", commands["web"])
        self.assertIn("./src/services/events/championCrystals.test.ts", commands["server"])
        self.assertIn("--isolate", commands["server"])
        self.assertIn(("web", ["bun", "run", "test"]), plan(["web/public/unrelated-crystal.png"]))

    def test_change_routing(self):
        script = self.jobs["changes"]["steps"][0]["run"]
        for filename, web, server, cross in [
            ("web/src/ui/dialog.ts", "true", "false", "true"),
            ("server/src/game.ts", "true", "true", "false"),
            (".github/scripts/server-from-web.sh", "true", "true", "false"),
            ("docs/specs/test.md", "false", "false", "false"),
            ("docs/releases/v2.0.0-beta.12.md", "true", "false", "false"),
            ("client/scripts/CREATURELOCKER.as", "true", "true", "false"),
            ("docs/renamed.md", "true", "false", "true"),
            ("web/src/example.ts\n" + ("x" * 250 + "\n") * 290, "true", "false", "true"),
        ]:
            with TemporaryDirectory() as temp:
                output = Path(temp) / "plan"
                env = dict(os.environ, EVENT="pull_request", BASE="abc", HEAD="def",
                           REF="refs/pull/1/merge", GITHUB_REPOSITORY="test/repo",
                           GITHUB_OUTPUT=str(output), GITHUB_STEP_SUMMARY=str(Path(temp)/"summary"),
                           FAKE_FILE=filename)
                subprocess.run(["bash", "-eo", "pipefail", "-c",
                                'gh() { echo "$FAKE_FILE"; '
                                'if [[ "$FAKE_FILE" == docs/renamed.md && "$4" == *previous_filename* ]]; '
                                'then echo web/src/removed.ts; fi; }\n' + script],
                               env=env, check=True, capture_output=True)
                plan_outputs = dict(line.split("=", 1) for line in output.read_text().splitlines())
                self.assertEqual((plan_outputs["web"], plan_outputs["server"],
                                  plan_outputs["server-from-web"]), (web, server, cross))

    def test_full_server_summary(self):
        script = self.jobs["server"]["steps"][-1]["run"]
        for shards, count, expected in [("success", 1, True), ("failure", 1, False),
                                         ("skipped", 1, False), ("success", 0, False)]:
            env = dict(os.environ, CHANGES="success", NEEDED="true", SHARDS=shards,
                       CROSS_NEEDED="false", CROSS_RESULT="skipped", FILES_1="1", FILES_2=str(count))
            result = subprocess.run(["bash", "-eo", "pipefail", "-c",
                                     'git() { echo server/a.test.ts; echo server/b.test.ts; }\n' + script],
                                    env=env, capture_output=True)
            self.assertEqual(result.returncode == 0, expected)

    def test_compatibility_selection(self):
        # Substitute only Bun. Exercise the actual Git selector in a small repository.
        script = ROOT/".github/scripts/server-from-web.sh"
        with TemporaryDirectory() as temp:
            subprocess.run(["git", "init", "-q", temp], check=True)
            server = Path(temp) / "server"
            server.mkdir()
            stub = Path(temp) / "bun"
            stub.write_text('#!/bin/bash\nprintf "%s\\n" "$@"\n')
            stub.chmod(0o700)
            env = dict(os.environ, PATH=temp+":"+os.environ["PATH"])
            for name in ["other.test.ts", "fixture.db.test.ts", "test with space.test.ts"]:
                (server/name).write_text("other" if name.startswith("other") else "../web/source")
            subprocess.run(["git", "add", "other.test.ts", "fixture.db.test.ts"], cwd=server, check=True)
            self.assertNotEqual(subprocess.run(["bash", script], cwd=server, env=env,
                                               capture_output=True).returncode, 0)
            subprocess.run(["git", "add", "test with space.test.ts"], cwd=server, check=True)
            result = subprocess.check_output(["bash", script], cwd=server, env=env, text=True)
            self.assertEqual(result.splitlines()[1:], ["test", "--isolate", "./test with space.test.ts"])
