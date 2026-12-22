import os
import shlex
import shutil
import subprocess
import tempfile
import unittest
from datetime import UTC, datetime

from academyvps import release, state
from academyvps.lock import acquire_lock
from academyvps.release import ReleaseRefusedError
from academyvps.run import Result, Runner
from test_support.fixture import Origin, clone, git, make_origin
from test_support.harness import ToolTestCase

NOW = datetime(2026, 12, 4, 10, 0, 0, tzinfo=UTC)


class ReleaseTestCase(ToolTestCase):
    origin: Origin

    @classmethod
    def setUpClass(cls) -> None:
        directory = tempfile.mkdtemp(prefix="academy-vps-origin-")
        cls.addClassCleanup(shutil.rmtree, directory, True)
        cls.origin = make_origin(os.path.join(directory, "origin"))

    def setUp(self) -> None:
        super().setUp()
        self.repo = os.path.join(self.root, "repo")
        clone(self.origin, self.repo)
        self.git = Runner(self.environ()).run

    def check(self, sha: str) -> release.Release:
        return release.check(self.git, self.repo, self.root, sha)


class RefTest(ReleaseTestCase):
    def test_a_ref_other_than_main_or_a_full_commit_id_is_refused_before_git(self) -> None:
        for ref in ("v1.0", "HEAD~1", "-x", "origin/main", self.origin.y[:12], self.origin.y.upper()):
            with self.subTest(ref), self.assertRaisesRegex(ReleaseRefusedError, "neither main nor a full"):
                release.parse_ref(ref)

    def test_main_resolves_through_the_remote_tracking_ref_and_a_sha_must_name_a_commit(self) -> None:
        self.assertEqual(release.resolve(self.git, self.repo, "main"), self.origin.y2)
        self.assertEqual(release.resolve(self.git, self.repo, self.origin.x), self.origin.x)
        with self.assertRaisesRegex(ReleaseRefusedError, "resolving 0{40} failed"):
            release.resolve(self.git, self.repo, "0" * 40)
        for title, ref, printed in (("abbreviated", self.origin.x[:12], self.origin.x), ("sha-256", "main", "a" * 64)):
            with self.subTest(title), self.assertRaisesRegex(ReleaseRefusedError, f"^{ref} is not a commit of the"):
                release.resolve(lambda argv: Result(0, printed + "\n", ""), self.repo, ref)

    def test_an_ancestry_check_that_fails_otherwise_than_not_an_ancestor_is_refused(self) -> None:
        with self.assertRaisesRegex(ReleaseRefusedError, "^the ancestry check failed: exit 128: fatal: bad object$"):
            release.check(lambda argv: Result(128, "", "fatal: bad object\n"), self.repo, self.root, self.origin.x)

    def test_a_commit_outside_origin_main_is_refused_even_behind_a_local_branch_named_origin_main(self) -> None:
        for title, shadow in (("plain", False), ("branch shadow", True)):
            with self.subTest(title):
                if shadow:
                    git("-C", self.repo, "branch", "origin/main", self.origin.evil)

                refusal = f"^{self.origin.evil} is not on refs/remotes/origin/main$"
                with self.assertRaisesRegex(ReleaseRefusedError, refusal):
                    self.check(self.origin.evil)

    def test_a_commit_before_the_overlay_is_refused(self) -> None:
        with self.assertRaisesRegex(ReleaseRefusedError, f"^{self.origin.p} predates the VPS overlay$"):
            self.check(self.origin.p)

    def test_tags_in_the_clone_are_refused_with_a_command_that_removes_them(self) -> None:
        git("-C", self.repo, "tag", "t1", self.origin.x)
        git("-C", self.repo, "tag", "x/y", self.origin.y)

        with self.assertRaises(ReleaseRefusedError) as caught:
            self.check(self.origin.y)

        message = str(caught.exception)
        prefix = "the tool clone holds tags; remove them with: "
        self.assertEqual(message, f"{prefix}git -C {self.repo} tag -d -- t1 x/y")
        subprocess.run(shlex.split(message.removeprefix(prefix)), check=True, capture_output=True)
        self.assertEqual(self.check(self.origin.y).journal, {1000, 2000})

    def test_the_journal_is_the_set_of_its_integer_when_values(self) -> None:
        self.assertEqual(self.check(self.origin.x).journal, {1000})
        rows = (("no entries", "{}"), ("text when", '{"entries": [{"when": "1"}]}'), ("not json", "x"),
                ("entries not a list", '{"entries": {}}'))
        for title, text in rows:
            with self.subTest(title), self.assertRaisesRegex(ReleaseRefusedError, "has no readable migration journal"):
                release.journal_of(lambda argv: Result(0, text, ""), self.repo, self.origin.x)

    def test_an_existing_worktree_must_be_a_clean_checkout_of_the_release(self) -> None:
        directory = os.path.join(self.root, "releases", self.origin.y)
        git("-C", self.repo, "worktree", "add", "-q", "--detach", directory, self.origin.y)
        self.assertTrue(self.check(self.origin.y).worktree_exists)

        with open(os.path.join(directory, "stray"), "w", encoding="utf-8") as file:
            file.write("x")

        with self.assertRaisesRegex(ReleaseRefusedError, f"is not a clean worktree of {self.origin.y}"):
            self.check(self.origin.y)
        os.unlink(os.path.join(directory, "stray"))
        git("-C", directory, "checkout", "-q", "--detach", self.origin.x)

        with self.assertRaisesRegex(ReleaseRefusedError, f"is not a clean worktree of {self.origin.y}"):
            self.check(self.origin.y)

    def test_a_fetch_that_fails_is_refused_with_the_way_that_works_offline(self) -> None:
        with self.assertRaisesRegex(ReleaseRefusedError, "^fetch failed: fatal: no route; rollback works without"):
            release.fetch(lambda argv: Result(128, "", "fatal: no route\n"), self.repo)


class StateTest(ToolTestCase):
    def write_raw(self, text: str) -> None:
        os.makedirs(os.path.join(self.root, "state"), 0o700, exist_ok=True)
        with open(state.state_path(self.root), "w", encoding="utf-8") as file:
            file.write(text)

    def test_a_missing_file_is_no_release_and_a_write_loads_back(self) -> None:
        self.assertEqual(state.load(self.root), state.State())
        held = acquire_lock(self.root, "deploy", NOW)
        self.addCleanup(held.release)
        first = state.advanced(state.State(), "a" * 40, NOW)
        second = state.advanced(first, "b" * 40, NOW)
        open_before = len(os.listdir("/dev/fd"))

        state.write(held, self.root, second)

        self.assertEqual(len(os.listdir("/dev/fd")), open_before, "a descriptor of the write is still open")
        self.assertEqual(state.load(self.root), second)
        self.assertEqual(second.previous, state.Record("a" * 40, "2026-12-04T10:00:00Z"))
        self.assertEqual(os.stat(state.state_path(self.root)).st_mode & 0o777, 0o600)
        with open(state.state_path(self.root), encoding="utf-8") as written:
            self.assertTrue(written.read().endswith("}\n"))

    def test_a_write_that_cannot_replace_the_file_leaves_no_temporary_file(self) -> None:
        os.makedirs(os.path.join(self.root, "state"), 0o700)
        os.mkdir(state.state_path(self.root))
        held = acquire_lock(self.root, "deploy", NOW)
        self.addCleanup(held.release)

        with self.assertRaises(OSError):
            state.write(held, self.root, state.advanced(state.State(), "a" * 40, NOW))

        self.assertEqual([name for name in os.listdir(os.path.join(self.root, "state")) if name.endswith(".tmp")], [])

    def test_deploying_the_current_release_again_keeps_previous(self) -> None:
        current, previous = state.Record("b" * 40, "2026-12-01T00:00:00Z"), state.Record("a" * 40, "2026-11-30T00:00:00Z")
        start = state.State(current, previous)

        self.assertEqual(state.advanced(start, "b" * 40, NOW).previous, start.previous)

    def test_a_file_of_any_other_shape_is_refused(self) -> None:
        record = '{"sha": "%s", "deployed_at": "2026-12-01T00:00:00Z"}'
        sha_rule = f"must match ^{release.SHA40.pattern}$"
        time_rule = f"must match ^{state.TIME.pattern}$"
        record_rule = "must be null or an object with exactly sha and deployed_at"
        shape_rule = "must be an object with exactly version, current and previous"
        rows = {
            "39-char sha": ('{"version": 1, "current": %s, "previous": null}' % (record % ("a" * 39)), "current.sha",
                            sha_rule),
            "upper-case sha": ('{"version": 1, "current": %s, "previous": null}' % (record % ("A" * 40)), "current.sha",
                               sha_rule),
            "extra key": ('{"version": 1, "current": null, "previous": null, "attempt": null}', "file", shape_rule),
            "version 2": ('{"version": 2, "current": null, "previous": null}', "version", "must be 1"),
            "bad time": ('{"version": 1, "current": null, "previous": {"sha": "%s", "deployed_at": "x"}}' % ("a" * 40),
                         "previous.deployed_at", time_rule),
            "not json": ("{", "file", "must be UTF-8 JSON"),
            "list": ('["version", "current", "previous"]', "file", shape_rule),
            "version true": ('{"version": true, "current": null, "previous": null}', "version", "must be 1"),
            "record a list": ('{"version": 1, "current": ["sha", "deployed_at"], "previous": null}', "current",
                              record_rule),
            "record extra key": ('{"version": 1, "current": {"sha": "%s", "deployed_at": "x", "by": 1}, "previous": null}'
                                 % ("a" * 40), "current", record_rule),
            "sha a number": ('{"version": 1, "current": {"sha": 5, "deployed_at": "x"}, "previous": null}', "current.sha",
                             sha_rule),
            "time a number": ('{"version": 1, "current": {"sha": "%s", "deployed_at": 5}, "previous": null}' % ("a" * 40),
                              "current.deployed_at", time_rule),
        }
        for title, (text, field, rule) in rows.items():
            with self.subTest(title):
                self.write_raw(text)

                with self.assertRaises(state.StateFileError) as refused:
                    state.load(self.root)

                self.assertEqual(str(refused.exception),
                                 f"state file {state.state_path(self.root)} invalid: {field}: {rule}")

    def test_a_state_file_that_is_a_link_or_a_directory_is_refused(self) -> None:
        os.makedirs(os.path.join(self.root, "state"), 0o700)
        path = state.state_path(self.root)
        os.symlink(os.devnull, path)
        with self.assertRaisesRegex(state.StateFileError, "invalid: file: cannot be opened"):
            state.load(self.root)
        os.unlink(path)
        os.mkdir(path)
        open_before = len(os.listdir("/dev/fd"))

        with self.assertRaisesRegex(state.StateFileError, "invalid: file: must be a regular file"):
            state.load(self.root)
        self.assertEqual(len(os.listdir("/dev/fd")), open_before, "the refused file's descriptor is still open")


if __name__ == "__main__":
    unittest.main()
