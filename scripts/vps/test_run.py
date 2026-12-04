import fcntl
import os
import re
import signal
import tempfile
import unittest
from collections.abc import Callable
from datetime import UTC, datetime
from types import FrameType
from unittest import mock

from academyvps.lock import LockBusyError, LockHeld, StateDirectoryError, acquire_lock
from academyvps.run import Runner
from test_support.harness import ToolTestCase, answer

PACKAGE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "academyvps")
PROCESS_STARTERS = re.compile(
    r"\b(subprocess|multiprocessing|asyncio|pty)\b|\bos\.(system|popen|exec|spawn|posix_spawn|fork)|\bfrom os import\b"
)
# A client-only call: should a broken runner reach the developer's real docker, it talks to no daemon.
CLIENT_ONLY_ARGV = ["docker", "--version"]
NOW = datetime(2026, 12, 4, tzinfo=UTC)
# Long enough for a non-blocking flock on a loaded CI runner, short enough that a blocking one fails fast.
SECOND_ACQUIRE_TIMEOUT_SECONDS = 2


class SecondAcquireBlockedError(Exception):
    pass


def _raise_blocked(signum: int, frame: FrameType | None) -> None:
    raise SecondAcquireBlockedError()


class ProcessTest(ToolTestCase):
    def test_child_processes_get_only_path_and_home(self) -> None:
        operator_shell = {"DOCKER_HOST": "tcp://127.0.0.1:9", "DOCKER_CONTEXT": "x", "BETTER_AUTH_SECRET": "x"}
        docker_config = os.path.join(self.tmp, "dc")
        rows = {
            "plain": ({}, ["HOME", "PATH"]),
            "docker config": ({"DOCKER_CONFIG": docker_config}, ["DOCKER_CONFIG", "HOME", "PATH"]),
        }
        for title, (extra, keys) in rows.items():
            with self.subTest(title):
                self.script({"version": (CLIENT_ONLY_ARGV[1:], [answer("Docker version shim\n")])})
                environ = self.environ(**operator_shell, **extra)

                result = Runner(environ).run(CLIENT_ONLY_ARGV)

                self.assertEqual(result.exit_code, 0, result.stderr)
                self.assert_no_unscripted_call()
                entries = self.log()
                self.assertTrue(entries, "the shim logged no call: a docker other than the shim ran")
                for entry in entries:
                    self.assertEqual(entry.env_keys, keys)
                    self.assertEqual(entry.environment, {key: environ.get(key) for key in entry.environment})

    def test_only_run_py_starts_processes(self) -> None:
        for name in sorted(os.listdir(PACKAGE_DIR)):
            if name.endswith(".py") and name != "run.py":
                with open(os.path.join(PACKAGE_DIR, name), encoding="utf-8") as file:
                    self.assertIsNone(PROCESS_STARTERS.search(file.read()), name)


class LockTest(ToolTestCase):
    def test_a_second_acquire_is_refused_with_the_holder_line(self) -> None:
        held = acquire_lock(self.root, "deploy", NOW)
        self.addCleanup(held.release)

        previous_handler = signal.signal(signal.SIGALRM, _raise_blocked)
        signal.alarm(SECOND_ACQUIRE_TIMEOUT_SECONDS)
        try:
            with self.assertRaises(LockBusyError) as caught:
                acquire_lock(self.root, "backup", datetime(2026, 12, 5, tzinfo=UTC))
        except SecondAcquireBlockedError:
            self.fail("second acquire blocked: LOCK_NB missing")
        finally:
            signal.alarm(0)
            signal.signal(signal.SIGALRM, previous_handler)

        self.assertEqual(caught.exception.holder, f"deploy {os.getpid()} 2026-12-04T00:00:00Z")
        self.assertEqual(str(caught.exception), f"another operation holds the lock ({caught.exception.holder})")

    def test_a_holder_that_wrote_no_line_is_reported_unknown(self) -> None:
        os.mkdir(os.path.join(self.root, "state"), 0o700)
        fd = os.open(os.path.join(self.root, "state", "lock"), os.O_RDWR | os.O_CREAT, 0o600)
        self.addCleanup(os.close, fd)
        fcntl.flock(fd, fcntl.LOCK_EX)

        with self.assertRaises(LockBusyError) as caught:
            acquire_lock(self.root, "backup", NOW)

        self.assertEqual(caught.exception.holder, "holder unknown")

    def test_a_lock_file_that_is_a_symlink_is_not_followed(self) -> None:
        os.mkdir(os.path.join(self.root, "state"), 0o700)
        target = os.path.join(self.backups, "target")
        os.close(os.open(target, os.O_WRONLY | os.O_CREAT, 0o600))
        os.symlink(target, os.path.join(self.root, "state", "lock"))

        with self.assertRaises(OSError):
            acquire_lock(self.root, "deploy", NOW)

        self.assertEqual(os.path.getsize(target), 0)

    def test_only_acquire_lock_creates_a_lock_held_proof(self) -> None:
        with self.assertRaisesRegex(TypeError, "created by acquire_lock"):
            LockHeld(object(), -1)

    def test_a_state_path_that_is_not_a_private_directory_of_this_user_is_refused(self) -> None:
        def open_directory(state: str) -> None:
            os.mkdir(state)
            os.chmod(state, 0o755)

        def regular_file(state: str) -> None:
            os.close(os.open(state, os.O_WRONLY | os.O_CREAT, 0o600))

        def link(state: str) -> None:
            os.symlink(self.backups, state)

        def private_directory(state: str) -> None:
            os.mkdir(state, 0o700)

        euid = os.geteuid()
        rows: dict[str, tuple[Callable[[str], None], int, str]] = {
            "mode 755": (open_directory, euid, "is open to group or others (mode must be 700)"),
            "symlink to a private directory": (link, euid, "is not a directory"),
            "regular file": (regular_file, euid, "is not a directory"),
            "another user's directory": (private_directory, euid + 1, "is not owned by the current user"),
        }
        for title, (prepare, current_user, rule) in rows.items():
            with self.subTest(title):
                # A root per row, so a row that fails leaves nothing behind for the next one.
                root = tempfile.mkdtemp(dir=self.tmp)
                state = os.path.join(root, "state")
                prepare(state)

                with mock.patch("os.geteuid", return_value=current_user):
                    with self.assertRaises(StateDirectoryError) as caught:
                        acquire_lock(root, "deploy", NOW)

                self.assertEqual(str(caught.exception), f"state directory {state} {rule}")
                self.assertFalse(os.path.lexists(os.path.join(os.path.realpath(state), "lock")))


if __name__ == "__main__":
    unittest.main()
