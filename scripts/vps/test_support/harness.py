"""Test harness of the host tool: a temp dir whose docker is the shim, a scripted healthy db, and a cli.main call
with the test's own environ, so no test reads the developer's Docker or changes os.environ."""
import io
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import unittest
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from types import FrameType
from typing import NamedTuple

from academyvps import cli, dbread
from academyvps.host import GIB, Statvfs, StatvfsResult
from academyvps.smoke import Fetch

DB_ID = "aaaaaaaaaaaa"
WEB_ID = "bbbbbbbbbbbb"
PROJECT = "academy-vps"
USER = "academy"
DATABASE = "academy"
DOCKER_ROOT = "/var/lib/docker"
DUMP_BYTES = "PGDMP scripted dump\n"
LISTING = ";\n; Archive created by the shim\n215; 1259 16385 TABLE public users academy\n"

SECRET = "0123456789abcdef" * 4
CONFIG_PASSWORD = "A1b2C3d4" * 4
# Every allowed key of the config with a test value; ACADEMY_ROOT and ACADEMY_BACKUP_DIR are per test.
FULL_CONFIG = {
    "BETTER_AUTH_SECRET": SECRET,
    "WORKSPACE_SERVICE_SECRET": SECRET[::-1],
    "POSTGRES_PASSWORD": CONFIG_PASSWORD,
    "ACADEMY_PUBLIC_ORIGIN": "https://academy.example.com",
    "ACADEMY_PROXY_CONTAINER": "caddy-internal",
    "ACADEMY_PROJECT": PROJECT,
    "WORKSPACE_INSTANCE": "vps",
    "ACADEMY_PROXY_LOCAL_ADDRESS": "127.0.0.1:8443",
    "WEB_PORT": "3080",
    "POSTGRES_USER": USER,
    "POSTGRES_DB": DATABASE,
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
    "SMTP_HOST": "smtp.example.com",
    "SMTP_PORT": "587",
    "SMTP_USER": "academy",
    "SMTP_PASSWORD": "smtp-test-password",
    "SMTP_FROM": "academy@example.com",
    "WORKSPACE_MENTOR_MODEL": "claude-sonnet-5-5",
    "WORKSPACE_MENTOR_BUDGET_USD": "1.00",
}
# Every argv a phase-B row may log; the shim logs argv without the leading "docker".
READ_ONLY_PREFIXES = (
    ["version", "--format"],
    ["compose", "up", "--help"],
    ["buildx", "version"],
    ["image", "ls"],
    ["image", "inspect"],
    ["info", "--format"],
    ["inspect"],
    ["ps"],
    ["exec", DB_ID, "psql", "-X", "-U", USER, "-d"],
    ["exec", "-i", DB_ID, "pg_restore", "-U", USER, "--list"],
)
# A non-blocking path ends in well under a second even on a loaded CI runner; a blocking one fails the row here
# instead of at the job's 5 minutes.
BLOCKING_CALL_BOUND_SECONDS = 10

Answer = dict[str, object]
Rows = dict[str, tuple[list[str], list[Answer]]]


def answer(stdout: str = "", stderr: str = "", exit: int = 0, replace: Sequence[str] | None = None) -> Answer:
    result: Answer = {"stdout": stdout, "stderr": stderr, "exit": exit}
    if replace is not None:
        result["replace"] = list(replace)
    return result


def psql_read(database: str, sql: str) -> list[str]:
    return ["exec", DB_ID, "psql", "-X", "-U", USER, "-d", database, "-tAc", sql]


def ids_read(service: str) -> list[str]:
    return [
        "ps", "-aq",
        "--filter", f"label=com.docker.compose.project={PROJECT}",
        "--filter", f"label=com.docker.compose.service={service}",
    ]  # fmt: skip


def host_rows(**faults: list[Answer]) -> Rows:
    """A host that passes B1 and B2; a fault replaces a row's answers."""
    rows: Rows = {
        "version": (["version", "--format", "{{.Server.Version}}"], [answer("28.5.1\n")]),
        "up_help": (["compose", "up", "--help"], [answer("  -d, --detach\n      --wait   Wait for services\n")]),
        "buildx": (["buildx", "version"], [answer("github.com/docker/buildx v0.29.1\n")]),
        "security": (["info", "--format", "{{json .SecurityOptions}}"], [answer('["name=seccomp,profile=builtin"]\n')]),
        "proxy": (
            ["inspect", "--type", "container", "-f", "{{.HostConfig.NetworkMode}}", FULL_CONFIG["ACADEMY_PROXY_CONTAINER"]],
            [answer("host\n")],
        ),
    }
    for name, answers in faults.items():
        rows[name] = (rows[name][0], answers)
    return rows


def db_rows(**faults: list[Answer] | None) -> Rows:
    """A healthy db with one web container; a fault replaces a row's answers, None removes the row."""
    rows: Rows = {
        "db_ids": (ids_read("db"), [answer(DB_ID + "\n")]),
        "web_ids": (ids_read("web"), [answer(WEB_ID + "\n")]),
        "running": (["inspect", "-f", "{{.State.Running}}", DB_ID], [answer("true\n")]),
        "root": (["info", "--format", "{{.DockerRootDir}}"], [answer(DOCKER_ROOT + "\n")]),
        "exists": (psql_read("postgres", dbread.exists_sql(DATABASE)), [answer("1\n")]),
        "quiet": (psql_read("postgres", dbread.sessions_sql(DATABASE)), [answer("0\n")]),
        "tables": (psql_read(DATABASE, dbread.TABLES_SQL), [answer("3\n")]),
        "table": (psql_read(DATABASE, dbread.TABLE_SQL), [answer("t\n")]),
        "applied": (psql_read(DATABASE, dbread.APPLIED_SQL), [answer("2:1000,2000\n")]),
        "pg_dump": (["exec", DB_ID, "pg_dump"], [answer(DUMP_BYTES)]),
        "list": (["exec", "-i", DB_ID, "pg_restore", "-U", USER, "--list"], [answer(LISTING)]),
        "stop": (["stop"], [answer(WEB_ID + "\n")]),
        "dropdb": (["exec", DB_ID, "dropdb"], [answer()]),
        "createdb": (["exec", DB_ID, "createdb"], [answer()]),
        "pg_restore": (["exec", "-i", DB_ID, "pg_restore", "-U", USER, "-d"], [answer()]),
        "swap": (["exec", DB_ID, "psql", "-X", "-q"], [answer()]),
    }
    for name, answers in faults.items():
        if answers is None:
            del rows[name]
        else:
            rows[name] = (rows[name][0], answers)
    return rows


def healthy_fetch(address: str, port: int, server_name: str | None, host: str, path: str) -> tuple[int, str | None]:
    """A web and a proxy that pass the smoke check: the proxy redirects / to the public sign-in page."""
    if server_name is not None and path == "/":
        return 307, f"https://{host}/sign-in?callbackURL=%2F"
    return 200, None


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
    stdin_sha256: str | None
    unscripted: bool


def _strings(value: object) -> list[str]:
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise AssertionError(f"shim log field is not a list of strings: {value!r}")
    return [str(item) for item in value]


def _entry(raw: object) -> LogEntry:
    if not isinstance(raw, dict):
        raise AssertionError(f"shim log line is not an object: {raw!r}")
    environment = {key: raw.get(key) for key in ("PATH", "HOME", "DOCKER_CONFIG")}
    sha = raw.get("stdin_sha256")
    return LogEntry(
        argv=_strings(raw.get("argv")),
        env_keys=_strings(raw.get("env_keys")),
        environment={key: value if isinstance(value, str) else None for key, value in environment.items()},
        stdin_sha256=sha if isinstance(sha, str) else None,
        unscripted=raw.get("unscripted") is True,
    )


class FakeStatvfs(NamedTuple):
    f_bavail: int
    f_frsize: int


def statvfs_with_free(default_free: int, by_path: Mapping[str, int | None] | None = None) -> Statvfs:
    """A path in by_path gets its own free bytes; None there is a path this host does not have."""
    free_by_path = dict(by_path or {})

    def statvfs(path: str) -> StatvfsResult:
        free = free_by_path.get(path, default_free)
        if free is None:
            raise FileNotFoundError(path)
        return FakeStatvfs(f_bavail=free, f_frsize=1)

    return statvfs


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
        self.statvfs = statvfs_with_free(100 * GIB)
        self.script({})
        self.fetch: Fetch = healthy_fetch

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

    def run_cli(
        self,
        *argv: str,
        stdin: str = "",
        environ: dict[str, str] | None = None,
        statvfs: Statvfs | None = None,
        with_config: bool = True,
    ) -> tuple[int, str, str]:
        """with_config=False runs argv exactly as given, as a command the tool printed."""
        out, err, stream = io.StringIO(), io.StringIO(), io.StringIO(stdin)
        code = cli.main(
            ["--config", self.config_path, *argv] if with_config else list(argv),
            environ if environ is not None else self.environ(),
            stream,
            out,
            err,
            statvfs=statvfs or self.statvfs,
            fetch=self.fetch,
            # The secret prompts read the same stdin, one line each, in the order the tool asks.
            read_secret=lambda prompt: stream.readline().removesuffix("\n"),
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

    def calls(self, *prefix: str) -> list[LogEntry]:
        return [entry for entry in self.log() if entry.argv[: len(prefix)] == list(prefix)]

    def assert_no_docker(self) -> None:
        self.assertEqual(self.log(), [])

    def assert_read_only(self) -> None:
        entries = self.log()
        self.assertTrue(entries, "a read-only row must log at least one docker call")
        for entry in entries:
            self.assertTrue(
                any(entry.argv[: len(prefix)] == prefix for prefix in READ_ONLY_PREFIXES), f"not a read: {entry.argv}"
            )
            if entry.argv[:2] == ["exec", DB_ID]:
                self.assertIn("-tAc", entry.argv)

    def assert_order(self, *prefixes: Sequence[str]) -> None:
        argvs = [entry.argv for entry in self.log()]
        positions = []
        for prefix in prefixes:
            found = [i for i, argv in enumerate(argvs) if argv[: len(prefix)] == list(prefix)]
            self.assertTrue(found, f"no call starts with {list(prefix)}")
            positions.append(found[0])
        self.assertEqual(positions, sorted(positions), f"calls out of order: {argvs}")

    def make_dump(self, name: str = "daily-20261201T000000Z-m2000.dump", content: bytes = b"PGDMP first") -> str:
        path = os.path.join(self.backups, name)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as file:
            file.write(content)
        return path

    @contextmanager
    def hold_lock(self) -> Iterator[str]:
        """Another process holds the tool's lock; yields its holder line. Its readline and wait block, so it runs
        inside the caller's time_bound."""
        state = os.path.join(self.root, "state")
        os.makedirs(state, 0o700, exist_ok=True)
        holder = "deploy 4242 2026-12-04T00:00:00Z"
        code = (
            "import fcntl, os, sys\n"
            "fd = os.open(sys.argv[1], os.O_RDWR | os.O_CREAT, 0o600)\n"
            "fcntl.flock(fd, fcntl.LOCK_EX)\n"
            "os.ftruncate(fd, 0)\n"
            "os.write(fd, sys.argv[2].encode())\n"
            "print('held', flush=True)\n"
            "sys.stdin.read()\n"
        )
        helper = subprocess.Popen(
            [sys.executable, "-I", "-c", code, os.path.join(state, "lock"), holder + "\n"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
        )
        try:
            assert helper.stdout is not None
            self.assertEqual(helper.stdout.readline().strip(), "held")
            yield holder
        finally:
            assert helper.stdin is not None
            helper.stdin.close()
            helper.wait()
            if helper.stdout is not None:
                helper.stdout.close()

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
