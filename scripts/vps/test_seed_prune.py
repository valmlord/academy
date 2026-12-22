import os
import re
import shlex
import unittest

from test_deploy import DeployTestCase
from test_support.fixture import git
from test_support.harness import BLOCKING_CALL_BOUND_SECONDS, Answer, answer, db_rows, host_rows

PASSWORD = "correct horse battery staple"
SEED_STDIN = f"learner@example.com\nLearner\n{PASSWORD}\n{PASSWORD}\n"


class PruneTest(DeployTestCase):
    def test_a_deploy_prunes_what_is_outside_current_and_previous_and_keeps_what_it_cannot_remove(self) -> None:
        x, y, y2 = self.origin.x, self.origin.y, self.origin.y2
        self.set_state(x)
        git("-C", self.repo, "worktree", "add", "-q", "--detach", self.release_dir(y2), y2)
        os.makedirs(os.path.join(self.root, "releases", "scratch"))
        old = [f"academy-workspace:r-{y2[:12]}", f"academy-web:{y2[:12]}", f"academy-web:{'e' * 12}"]
        listing = f"academy-web:{y2[:12]}\nacademy-web:{x[:12]}\nacademy-web:local\nacademy-web:{'e' * 12}\n"
        rows = self.rows(y)
        rows["web_tags"] = (["image", "ls", "--format", "{{.Repository}}:{{.Tag}}", "academy-web"], [answer(listing)])
        rows["ws_tags"] = (
            ["image", "ls", "--format", "{{.Repository}}:{{.Tag}}", "academy-workspace"],
            [answer(f"academy-workspace:dev\n{old[0]}\n")],
        )
        rows["conflict"] = (["image", "rm", old[1]], [answer(stderr="conflict: image is being used\n", exit=1)])
        rows["silent"] = (["image", "rm", old[2]], [answer(exit=1)])
        self.script(rows)

        code, out, err = self.run_cli("deploy", y)

        self.assertEqual((code, err), (0, ""))
        self.assertIn(f"academy-vps: kept {old[1]} (conflict: image is being used)\nacademy-vps: kept {old[2]} (exit 1)\n", out)
        removed = [entry.argv for entry in self.calls("image", "rm")]
        self.assertEqual(removed, [["image", "rm", tag] for tag in (old[1], old[2], old[0])])
        self.assertTrue(os.path.isdir(os.path.join(self.root, "releases", "scratch")))
        self.assertFalse(os.path.exists(self.release_dir(y2)))
        self.assertTrue(os.path.isdir(self.release_dir(y)))
        self.assertFalse(any("builder" in entry.argv for entry in self.log()))
        self.assertTrue(out.endswith(f"academy-vps: deployed {y}\n"))


    def test_a_failed_listing_keeps_the_rest_and_the_deploy_still_succeeds(self) -> None:
        y = self.origin.y
        rows = self.rows(y)
        rows["tags"] = (["image", "ls", "--format"], [answer(stderr="boom\n", exit=1)])
        self.script(rows)

        code, out, err = self.run_cli("deploy", y)

        self.assertEqual((code, err), (0, ""))
        self.assertIn("academy-vps: kept the rest of the old releases (read R-tags failed: exit 1: boom)\n", out)


class SeedTest(DeployTestCase):
    def seed_rows(self, **faults: list[Answer]) -> None:
        rows = {**host_rows(), **db_rows()}
        rows["build"] = (["build", "--target", "build"], [answer()])
        rows["run"] = (["run", "--rm"], [answer("seed: created learner@example.com\n")])
        rows["image_rm"] = (["image", "rm"], [answer()])
        for name, answers in faults.items():
            rows[name] = (rows[name][0], answers)
        self.script(rows)

    def test_the_seed_runs_the_build_stage_with_its_inputs_in_the_environment_only(self) -> None:
        y = self.origin.y
        self.set_state(y)
        self.seed_rows()

        code, out, err = self.run_cli("seed", stdin=SEED_STDIN)

        self.assertEqual((code, err), (0, ""), out)
        self.assertIn("seed: created learner@example.com", out)
        [run] = self.calls("run", "--rm")
        self.assertEqual(run.argv[3], "academy-vps_default")
        self.assertIn(f"academy-web-seed:{y[:12]}", run.argv)
        self.assertTrue({"SEED_PASSWORD", "SEED_EMAIL", "DATABASE_URL", "BETTER_AUTH_SECRET"} <= set(run.env_keys))
        self.assertNotIn("ACADEMY_PUBLIC_ORIGIN", run.env_keys + run.argv)
        self.assertFalse(any(PASSWORD in " ".join(entry.argv) for entry in self.log()))
        self.assert_order(["build", "--target", "build"], ["run", "--rm"], ["image", "rm", f"academy-web-seed:{y[:12]}"])
        self.assertIn("$ docker build --target build", self.state_log("seed.log"))

    def test_bad_input_an_old_engine_or_a_kept_image_are_reported(self) -> None:
        y = self.origin.y
        self.set_state(y)
        rows = {
            "email": ("learner\n", "seed refused: the email must look like name@host"),
            "passwords differ": ("learner@example.com\nL\nfirst\nsecond\n", "seed refused: the two passwords are"),
            "empty password": ("learner@example.com\nL\n\n\n", "seed refused: the two passwords are empty or differ"),
            "engine 27": (SEED_STDIN, "seed refused: Docker server 27.5.1 is older than 28"),
        }
        for title, (stdin, reason) in rows.items():
            with self.subTest(title):
                self.seed_rows(version=[answer("27.5.1\n")])

                code, out, err = self.run_cli("seed", stdin=stdin)

                self.assertEqual(code, 1)
                self.assertTrue(err.startswith(f"academy-vps: {reason}"), err)
                self.assertFalse(self.called("build"))
        self.seed_rows(image_rm=[answer(stderr="conflict\n", exit=1)])

        code, out, err = self.run_cli("seed", stdin=SEED_STDIN)

        self.assertEqual((code, err), (0, ""))
        self.assertIn(f"academy-vps: kept academy-web-seed:{y[:12]} (conflict)\n", out)

    def test_a_failed_build_or_seed_exits_1_with_its_step_and_removes_the_image(self) -> None:
        y = self.origin.y
        log = os.path.join(self.root, "state", "seed.log")
        rows = {
            "build": (f"docker build exited 1: failed to solve: boom; full output: {log}"),
            "run": ("the seed exited 1: Error: the user exists"),
        }
        for row, reason in rows.items():
            with self.subTest(row):
                self.set_state(y)
                stderr = "failed to solve: boom\n" if row == "build" else "Error: the user exists\n"
                self.seed_rows(**{row: [answer(stderr=stderr, exit=1)]})

                code, out, err = self.run_cli("seed", stdin=SEED_STDIN)

                self.assertEqual((code, err), (1, f"academy-vps: seed FAILED: {reason}\n"))
                self.assertEqual(self.called("image", "rm", f"academy-web-seed:{y[:12]}"), row == "run")

    def test_the_seed_asks_before_it_takes_the_lock_and_needs_a_current_release(self) -> None:
        self.set_state(self.origin.y)
        with self.time_bound(BLOCKING_CALL_BOUND_SECONDS, "seed with a held lock"), self.hold_lock() as holder:
            code, out, err = self.run_cli("seed", stdin=SEED_STDIN)

        self.assertIn("academy-vps: email of the user: ", out)
        self.assertEqual((code, err), (1, f"academy-vps: seed refused: another operation holds the lock ({holder})\n"))
        self.assert_no_docker()
        self.set_state(None)

        code, out, err = self.run_cli("seed", stdin=SEED_STDIN)

        self.assertIn("seed refused: no current release; deploy first: ", err)
        self.assert_no_docker()


class RestoreThroughDeployTest(DeployTestCase):
    def test_a_restore_without_db_prints_a_deploy_that_restores_and_is_accepted_as_printed(self) -> None:
        dump = self.make_dump()
        self.script(db_rows(db_ids=[answer()]))

        code, out, err = self.run_cli("restore", dump, "--yes")

        match = re.fullmatch(r"academy-vps: restore refused: no db container for project academy-vps; restore through a"
                             r" deploy instead: (python3 -I .*)\n", err)
        self.assertIsNotNone(match, err)
        assert match is not None
        words = shlex.split(match.group(1))
        self.assertEqual(words[5:], ["deploy", "main", "--restore-db", dump])
        self.script({"version": (["version"], [answer(stderr="refused by the test\n", exit=1)])})

        code, out, err = self.run_cli(*words[3:], stdin="restore\n", with_config=False)

        self.assertEqual(err, "academy-vps: deploy refused: read R-version failed: exit 1: refused by the test\n")


if __name__ == "__main__":
    unittest.main()
