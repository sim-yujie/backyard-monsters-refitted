import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from server_timings import sample


class Timings(unittest.TestCase):
    def parse(self, groups):
        with TemporaryDirectory() as temp:
            path = Path(temp) / "ci.log"
            path.write_text("unrelated\n" + "".join(
                f"server shard {i}\tTests (shard {i} of 3)\t2026-12-21T06:04:23.{stamp:03d}0000Z ##[{event}]\n"
                if event == "endgroup" else
                f"server shard {i}\tTests (shard {i} of 3)\t2026-12-21T06:04:23.{stamp:03d}0000Z ##[group]{event}:\n"
                for i, stamp, event in groups))
            return sample(path, {"a.test.ts", "b.test.ts"})

    def test_interleaved(self):
        self.assertEqual(self.parse([(1, 0, "a.test.ts"), (3, 5, "b.test.ts"),
                                     (3, 5, "endgroup"), (1, 123, "endgroup")]),
                         {"a.test.ts": 123, "b.test.ts": 1})

    def test_bad_log(self):
        for rows in ([], [(1, 1, "a.test.ts"), (1, 2, "b.test.ts")],
                     [(1, 1, "a.test.ts"), (1, 2, "endgroup"), (2, 3, "a.test.ts")],
                     [(1, 1, "a.test.ts"), (2, 2, "a.test.ts"), (1, 3, "endgroup"),
                      (2, 4, "endgroup"), (3, 5, "b.test.ts"), (3, 6, "endgroup")]):
            with self.assertRaises(ValueError):
                self.parse(rows)
