"""The only module that starts a process (ADR-0014 item 6)."""
import dataclasses
import os
import shlex
import subprocess
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from academyvps.config import DEFAULT_CONFIG_PATH

# No other environment variable of the operator's shell reaches a child: not DOCKER_HOST or DOCKER_CONTEXT,
# which would point the CLI at another daemon, and not a secret exported by hand. The CLI config under HOME or
# DOCKER_CONFIG is the operator's own file and still selects the daemon.
CHILD_ENVIRONMENT_KEYS = ("PATH", "HOME", "DOCKER_CONFIG")
# The end of a log run_logged reads back for the failure line; a cause line is far shorter.
LOG_TAIL_BYTES = 64 * 1024
# The entry script beside this package: the one the operator ran, since it puts this package on sys.path.
ENTRY_SCRIPT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "academy_vps.py")


@dataclass(frozen=True)
class Result:
    exit_code: int
    stdout: str
    stderr: str
    log_path: str = ""

    def first_stderr_line(self) -> str:
        lines = self.stderr.splitlines()
        return lines[0] if lines else ""

    def failure_detail(self) -> str:
        """A short command's first stderr line is its error. A logged one (a build, compose up) prints progress
        first and its cause last (measured with Compose 5.6 on a Docker Engine host; Docker Desktop ends a build with
        a "View build details:" line instead), so it gives the last line and the log."""
        if not self.log_path:
            return self.first_stderr_line()
        lines = [line.strip() for line in self.stderr.splitlines() if line.strip()]
        return f"{lines[-1] if lines else 'the command printed nothing'}; full output: {self.log_path}"


def child_environment(environ: Mapping[str, str]) -> dict[str, str]:
    return {key: environ[key] for key in CHILD_ENVIRONMENT_KEYS if key in environ}


class Runner:
    def __init__(self, environ: Mapping[str, str]) -> None:
        self._environment = child_environment(environ)

    def run(
        self,
        argv: Sequence[str],
        *,
        stdin_fd: int | None = None,
        stdout_fd: int | None = None,
        stderr_fd: int | None = None,
        extra_env: Mapping[str, str] | None = None,
        cwd: str | None = None,
    ) -> Result:
        """Run argv to its end. stdin_fd is read from offset 0: every file the tool hands a child is read whole.
        extra_env adds the values one call needs (compose's image tags, the seed's inputs) to that call only."""
        if stdin_fd is not None:
            os.lseek(stdin_fd, 0, os.SEEK_SET)
        process = subprocess.Popen(
            list(argv),
            stdin=subprocess.DEVNULL if stdin_fd is None else stdin_fd,
            stdout=subprocess.PIPE if stdout_fd is None else stdout_fd,
            stderr=subprocess.PIPE if stderr_fd is None else stderr_fd,
            env={**self._environment, **(extra_env or {})},
            cwd=cwd,
        )
        try:
            stdout, stderr = process.communicate()
        except BaseException:
            # The kill stops the child's own writes on this host (a dump it streams to stdout_fd) and closes its end
            # of the fds. Killing a docker exec client does not stop the work it started inside a container.
            process.kill()
            process.wait()
            raise
        return Result(
            exit_code=process.returncode,
            stdout=(stdout or b"").decode("utf-8", errors="replace"),
            stderr=(stderr or b"").decode("utf-8", errors="replace"),
        )

    def run_logged(
        self, argv: Sequence[str], log_path: str, *, extra_env: Mapping[str, str] | None = None, cwd: str | None = None
    ) -> Result:
        """stdout and stderr go into log_path as the child writes them (tail -f follows a build, an interrupt keeps
        what was written); the Result's stderr is the end of this child's part of the log."""
        flags = os.O_WRONLY | os.O_CREAT | os.O_APPEND | os.O_NOFOLLOW | os.O_CLOEXEC
        with os.fdopen(os.open(log_path, flags, 0o600), "a", encoding="utf-8") as log:
            log.write(f"$ {shlex.join(argv)}\n")
            # tell() flushes the text buffer, so the header is in the file before the child's first byte.
            start = log.tell()
            result = self.run(argv, stdout_fd=log.fileno(), stderr_fd=log.fileno(), extra_env=extra_env, cwd=cwd)
        with os.fdopen(os.open(log_path, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC), "rb") as written:
            written.seek(max(start, os.fstat(written.fileno()).st_size - LOG_TAIL_BYTES))
            tail = written.read().decode("utf-8", errors="replace")
        return dataclasses.replace(result, stderr=tail, log_path=log_path)


def new_log(path: str) -> str:
    """Empties the log one command run writes, so it holds that run only."""
    os.close(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600))
    return path


def printed_command(config_path: str, args: Sequence[str]) -> str:
    """A tool command for the operator to type, accepted as printed: the full invocation, the config when it is not
    the default, every part quoted."""
    config = [] if config_path == DEFAULT_CONFIG_PATH else ["--config", os.path.abspath(config_path)]
    return " ".join(shlex.quote(part) for part in ["python3", "-I", ENTRY_SCRIPT, *config, *args])
