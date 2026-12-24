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
            if job == "layout-shard":
                rows = [dict(part=part, profiles=pair) for part in matrix["part"] for pair in matrix["profiles"]]
                self.assertEqual(len(matrix["include"]), 1)
                android, = matrix["include"]
                self.assertTrue(android["android"])
                self.assertIn({k: android[k] for k in ("part", "profiles")}, rows)
            else:
                rows = matrix.get("include", [{"shard": i} for i in matrix.get("shard", [])])
            for row in rows:
                title = spec["name"]
                for k, v in row.items():
                    title = title.replace("${{ matrix." + k + " }}", str(v))
                expected.add(title)
        self.assertEqual(guard.EXPECTED, expected)

    def test_layout_coverage(self):
        script = self.jobs["layout"]["steps"][1]["run"]
        subprocess.run(["bash", "-eo", "pipefail", "-c", script], cwd=ROOT, check=True)

    def test_web_summary(self):
        summary = self.jobs["web"]
        self.assertIn("web-shard", summary["needs"])
        script = summary["steps"][-1]["run"]
        for shards, second, ok in [
            ("success", '["src/b.test.ts"]', True),
            ("success", '["src/a.test.ts"]', False),
            ("success", '[]', False),
            ("success", '', False),
            ("failure", '["src/b.test.ts"]', False),
        ]:
            with TemporaryDirectory() as temp:
                git = Path(temp)/"git"
                git.write_text("#!/bin/sh\nprintf 'src/a.test.ts\\0src/b.test.ts\\0src/c.ts\\0'\n")
                git.chmod(0o700)
                env = dict(os.environ, CHANGES="success", SHARDS=shards, PATH=temp+":"+os.environ["PATH"],
                           FILES_1='["src/a.test.ts"]', FILES_2=second)
                result = subprocess.run(["bash", "-eo", "pipefail", "-c", script], env=env, capture_output=True)
                self.assertEqual(result.returncode == 0, ok, result.stderr)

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
        script = self.jobs["changes"]["steps"][-1]["run"]
        for filename, web, server, cross in [
            ("tools/dev/ci_guard.py", "true", "false", "false"),
            ("site/src/index.astro", "false", "false", "false"),
            ("site/src/page.md", "false", "false", "false"),
            ("web/src/ui/dialog.ts\nweb/test/fixtures/old.json", "true", "false", "true"),
            ("web/src/ui/dialog.ts\nweb/src/shared.ts", "true", "false", "true"),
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
                self.assertEqual(plan_outputs["ui-only"] == "true", filename == "web/src/ui/dialog.ts")
                self.assertEqual(plan_outputs["build"] == "true", filename.startswith(("site/", ".github/scripts/")))
                self.assertEqual(plan_outputs["tooling"] == "true",
                                 filename.startswith(("tools/dev/", ".github/scripts/")))
                self.assertEqual((plan_outputs["web"], plan_outputs["server"],
                                  plan_outputs["server-from-web"]), (web, server, cross))

    def test_main_fallback(self):
        script = self.jobs["changes"]["steps"][-1]["run"]
        for stub, expected in [("echo 42", "false"), ("return 1", "true"), ("echo invalid", "true")]:
            with TemporaryDirectory() as temp:
                out = Path(temp)/"plan"
                env = dict(os.environ, EVENT="push", REF="refs/heads/main", BASE="abc", HEAD="xyz",
                           GITHUB_REPOSITORY="a/b", GITHUB_OUTPUT=str(out), GITHUB_STEP_SUMMARY=temp+"/summary")
                subprocess.run(["bash", "-eo", "pipefail", "-c", "python3() { "+stub+"; }\n"+script],
                               env=env, capture_output=True, check=True)
                result = dict(line.split("=") for line in out.read_text().splitlines())
                for name in ("web", "server", "tutorial", "layout", "build", "tooling"):
                    self.assertEqual(result[name], expected)

    def test_full_server_summary(self):
        script = self.jobs["server"]["steps"][-1]["run"]
        for shards, third, expected in [("success", '["c.test.ts"]', True), ("failure", '["c.test.ts"]', False),
                                         ("skipped", "[]", False), ("success", "[]", False),
                                         ("success", '["a.test.ts"]', False), ("success", "", False)]:
            env = dict(os.environ, CHANGES="success", NEEDED="true", SHARDS=shards,
                       CROSS_NEEDED="false", CROSS_RESULT="skipped", FILES_1='["a.test.ts"]',
                       FILES_2='["b.test.ts"]', FILES_3=third)
            with TemporaryDirectory() as temp:
                git = Path(temp)/"git"
                git.write_text("#!/bin/sh\nprintf 'a.test.ts\\0b.test.ts\\0c.test.ts\\0'\n")
                git.chmod(0o700)
                env["PATH"] = temp + ":" + os.environ["PATH"]
                result = subprocess.run(["bash", "-eo", "pipefail", "-c", script], env=env, capture_output=True)
                self.assertEqual(result.returncode == 0, expected, result.stderr)

    def test_bun_output(self):
        script = self.jobs["server-shard"]["steps"][-1]["run"]
        script = script.replace("${{ matrix.shard }}", "3")
        self.assertIn("bun test --isolate --shard=3/3", script)
        with TemporaryDirectory() as temp:
            output = Path(temp)/"out"
            for n in (2, 3):
                log = f"::group::a.test.ts:\n::endgroup::\n::group::b.test.ts:\n::endgroup::\nRan 4 tests across {n} files."
                env = dict(os.environ, RUNNER_TEMP=temp, GITHUB_OUTPUT=str(output), LOG=log)
                result = subprocess.run(["bash", "-eo", "pipefail", "-c", 'bun() { echo "$LOG"; }\n'+script],
                                        env=env, capture_output=True)
                self.assertEqual(result.returncode == 0, n == 2, result.stderr)
            self.assertEqual(output.read_text().strip(), 'files-3=["a.test.ts", "b.test.ts"]')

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
            replay = Path("src/services/base/combat/attackLoot.test.ts")
            (server/replay).parent.mkdir(parents=True)
            (server/replay).write_text("../web/test/fixtures")
            subprocess.run(["git", "add", str(replay)], cwd=server, check=True)
            for flag in ("false", "true", "unknown"):
                env["UI_ONLY"] = flag
                selected = subprocess.check_output(["bash", script], cwd=server, env=env, text=True)
                self.assertEqual("./"+str(replay) in selected.splitlines(), flag != "true")
                self.assertIn("./test with space.test.ts", selected.splitlines())


class ReleaseTests(unittest.TestCase):
    sha = "a" * 40

    def check(self, verdict, sha=None):
        args = ["ci_guard.py", "candidate", "--branch", "patch/1",
                "--require-full", sha or self.sha]
        with patch("sys.argv", args), patch("ci_guard.subprocess.check_output", return_value="owner/repo"), \
                patch("ci_guard.lookup", return_value=(verdict, 22)), patch("builtins.print"), \
                patch("sys.stderr"), patch("ci_guard.verify_tip") as verify:
            guard.main()
            verify.assert_called_once_with("owner/repo", self.sha, "patch/1")

    def test_require_full(self):
        self.check("review-full")
        for verdict in ("no-run", "watch", "coverage-gap", "inspect"):
            with self.assertRaises(SystemExit) as error:
                self.check(verdict)
            self.assertEqual(error.exception.code, 1)
        with self.assertRaises(SystemExit):
            self.check("review-full", self.sha[:8])

    def test_same_run_and_commit(self):
        run = dict(id=22, head_sha=self.sha, head_branch="patch/1", event="push",
                   path=".github/workflows/ci.yml", head_repository={"full_name": "owner/repo"},
                   status="completed", conclusion="success")
        jobs = [dict(head_sha=self.sha, run_id=22, name=n, conclusion="success") for n in guard.EXPECTED]

        def lookup(current_only=False):
            with patch("ci_guard.api", side_effect=[dict(total_count=1, workflow_runs=[run.copy()]),
                                                   dict(total_count=len(jobs), jobs=jobs)]):
                return guard.lookup("owner/repo", self.sha, "patch/1", "candidate", current_only=current_only)

        self.assertEqual(lookup(), ("review-full", 22))
        production = next(j for j in jobs if j["name"] == "production")
        production["steps"] = [dict(name=name, conclusion="success") for name in
                               ("Production game build", "Production website build")]
        self.assertEqual(lookup(True), ("review-full", 22))
        with patch.dict(production["steps"][0], conclusion="skipped"):
            self.assertEqual(lookup(True), ("coverage-gap", 22))
        for key, wrong in (("run_id", 23), ("head_sha", "b" * 40)):
            with patch.dict(jobs[0], {key: wrong}), self.assertRaises(ValueError):
                lookup()

        jobs[:] = [j for j in jobs if j["name"] in guard.SPLIT_EXPECTED]
        with patch("ci_guard.subprocess.check_output", return_value="newer"):
            self.assertEqual(lookup(), ("coverage-gap", 22))
        with patch("ci_guard.subprocess.check_output", return_value=guard.SPLIT_WORKFLOW):
            self.assertEqual(lookup(), ("review-full", 22))

        # Patches based on the live branch can still carry the original matrix.
        jobs[:] = [dict(head_sha=self.sha, run_id=22, name=n, conclusion="success")
                   for n in guard.PREVIOUS_EXPECTED]
        with patch("ci_guard.subprocess.check_output", return_value="newer"):
            self.assertEqual(lookup(), ("coverage-gap", 22))
        for blob in guard.PREVIOUS_WORKFLOWS:
            with patch("ci_guard.subprocess.check_output", return_value=blob):
                self.assertEqual(lookup(), ("review-full", 22))
                with patch.dict(jobs[0], conclusion="skipped"):
                    self.assertEqual(lookup(), ("coverage-gap", 22))
