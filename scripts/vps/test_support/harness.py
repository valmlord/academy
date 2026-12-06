"""Test harness of the host tool: a temp dir whose docker is the shim and a cli.main call with the test's own
environ, so no test reads the developer's Docker or changes os.environ."""
import io
import json
import os
import shutil
import signal
import sys
import tempfile
import unittest
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from types import FrameType

from academyvps import cli

SECRET = "0123456789abcdef" * 4
CONFIG_PASSWORD = "A1b2C3d4" * 4
# Every allowed key of the config with a test value; ACADEMY_ROOT and ACADEMY_BACKUP_DIR are per test.
FULL_CONFIG = {
    "BETTER_AUTH_SECRET": SECRET,
    "WORKSPACE_SERVICE_SECRET": SECRET[::-1],
    "POSTGRES_PASSWORD": CONFIG_PASSWORD,
    "ACADEMY_PUBLIC_ORIGIN": "https://academy.example.com",
    "ACADEMY_PROXY_CONTAINER": "caddy-internal",
    "ACADEMY_PROJECT": "academy-vps",
    "WORKSPACE_INSTANCE": "vps",
    "ACADEMY_PROXY_LOCAL_ADDRESS": "127.0.0.1:8443",
    "WEB_PORT": "3080",
    "POSTGRES_USER": "academy",
    "POSTGRES_DB": "academy",
    "WORKSPACE_AGENT_API_KEY": "sk-test-agent-key",
    "WORKSPACE_CPU_LIMIT": "1",
    "WORKSPACE_MEMORY_LIMIT": "2g",
    "WORKSPACE_PIDS_LIMIT": "512",
    "ENVIRONMENT_IDLE_STOP_MINUTES": "30",
    "ENVIRONMENT_IDLE_WARNING_MINUTES": "5",
    "ENVIRONMENT_START_SLOW_SECONDS": "20",
    "TERMINAL_SCROLLBACK_LINES": "1000",
    "TERMINAL_RECONNECT_ATTEMPTS": "5",
    "TERMINAL_RELAY_MAX_SECONDS": "900",
    "TERMINAL_SHELL": "/bin/bash",
}

Answer = dict[str, object]
Rows = dict[str, tuple[list[str], list[Answer]]]


def answer(stdout: str = "", stderr: str = "", exit: int = 0) -> Answer:
    return {"stdout": stdout, "stderr": stderr, "exit": exit}


class TimeBoundExceeded(BaseException):
    """Neither an Exception nor a KeyboardInterrupt, so no handler of the tool for those catches it: a bound that
    fires inside cli.main leaves it instead of becoming a refusal or a failure line."""

    def __init__(self, what: str) -> None:
        super().__init__(f"{what} still blocked when its time bound ran out")


@dataclass(frozen=True)
class LogEntry:
    argv: list[str]
    env_keys: list[str]
    environment: dict[str, str | None]
    unscripted: bool


def _strings(value: object) -> list[str]:
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise AssertionError(f"shim log field is not a list of strings: {value!r}")
    return [str(item) for item in value]


def _entry(raw: object) -> LogEntry:
    if not isinstance(raw, dict):
        raise AssertionError(f"shim log line is not an object: {raw!r}")
    environment = {key: raw.get(key) for key in ("PATH", "HOME", "DOCKER_CONFIG")}
    return LogEntry(
        argv=_strings(raw.get("argv")),
        env_keys=_strings(raw.get("env_keys")),
        environment={key: value if isinstance(value, str) else None for key, value in environment.items()},
        unscripted=raw.get("unscripted") is True,
    )


class ToolTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = os.path.realpath(tempfile.mkdtemp(prefix="academy-vps-test-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.shim_dir, self.bin_dir, self.home = (os.path.join(self.tmp, name) for name in ("shim", "bin", "home"))
        self.cfg_dir, self.root, self.backups = (os.path.join(self.tmp, name) for name in ("cfg", "root", "backups"))
        for directory in (self.shim_dir, self.bin_dir, self.home, self.cfg_dir, self.root, self.backups):
            os.mkdir(directory, 0o700)
        shim_source = os.path.join(os.path.dirname(os.path.abspath(__file__)), "docker_shim.py")
        with open(shim_source, encoding="utf-8") as source:
            shim_text = f"#!{sys.executable} -I\n{source.read()}"
        shim_path = os.path.join(self.shim_dir, "docker")
        with open(shim_path, "w", encoding="utf-8") as shim:
            shim.write(shim_text)
        os.chmod(shim_path, 0o755)
        for program in ("git", "bash"):
            found = shutil.which(program)
            if found is not None:
                os.symlink(found, os.path.join(self.bin_dir, program))
        # Guard 1: every docker the tool can start is the shim.
        self.assertEqual(shutil.which("docker", path=self.environ()["PATH"]), shim_path)
        self.assertFalse(os.path.lexists(os.path.join(self.bin_dir, "docker")))
        self.config_path = self.write_config()
        self.script({})

    def environ(self, **extra: str) -> dict[str, str]:
        return {"PATH": f"{self.shim_dir}:{self.bin_dir}", "HOME": self.home, **extra}

    def write_config(
        self, path: str | None = None, extra_lines: Sequence[str] = (), line_end: str = "\n", **overrides: str | None
    ) -> str:
        values: dict[str, str | None] = {
            **FULL_CONFIG, "ACADEMY_ROOT": self.root, "ACADEMY_BACKUP_DIR": self.backups, **overrides
        }
        lines = ["# test config", *(f"{key}={value}" for key, value in values.items() if value is not None)]
        target = path or os.path.join(self.cfg_dir, "academy.env")
        fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8", newline=line_end) as file:
            file.write("\n".join([*lines, *extra_lines]) + "\n")
        return target

    def script(self, rows: Rows) -> None:
        table = [{"prefix": prefix, "answers": answers} for prefix, answers in rows.values()]
        with open(os.path.join(self.shim_dir, "table.json"), "w", encoding="utf-8") as file:
            json.dump(table, file)
        for name in ("counts.json", "log.jsonl"):
            if os.path.exists(os.path.join(self.shim_dir, name)):
                os.unlink(os.path.join(self.shim_dir, name))

    def run_cli(self, *argv: str, stdin: str = "", environ: dict[str, str] | None = None) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        code = cli.main(
            ["--config", self.config_path, *argv],
            environ if environ is not None else self.environ(),
            io.StringIO(stdin),
            out,
            err,
        )
        self.assert_no_unscripted_call()
        return code, out.getvalue(), err.getvalue()

    def assert_no_unscripted_call(self) -> None:
        # Guard 2: read from the log, since the tool need not print a child's output.
        unscripted = [entry.argv for entry in self.log() if entry.unscripted]
        if unscripted:
            self.fail(f"unscripted docker call: {unscripted[0]}")

    def log(self) -> list[LogEntry]:
        path = os.path.join(self.shim_dir, "log.jsonl")
        if not os.path.exists(path):
            return []
        with open(path, encoding="utf-8") as file:
            return [_entry(json.loads(line)) for line in file if line.strip()]

    def assert_no_docker(self) -> None:
        self.assertEqual(self.log(), [])

    @contextmanager
    def time_bound(self, seconds: int, what: str) -> Iterator[None]:
        """A subTest records a BaseException and goes on to the next subTest, so a bound sits inside the subTest whose
        blocking calls it bounds."""

        def exceeded(signum: int, frame: FrameType | None) -> None:
            raise TimeBoundExceeded(what)

        previous_handler = signal.signal(signal.SIGALRM, exceeded)
        signal.alarm(seconds)
        try:
            yield
        finally:
            signal.alarm(0)
            signal.signal(signal.SIGALRM, previous_handler)
