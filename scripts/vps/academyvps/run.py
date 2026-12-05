"""The only module that starts a process (ADR-0014 item 6)."""
import os
import subprocess
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

# No other environment variable of the operator's shell reaches a child: not DOCKER_HOST or DOCKER_CONTEXT,
# which would point the CLI at another daemon, and not a secret exported by hand. The CLI config under HOME or
# DOCKER_CONFIG is the operator's own file and still selects the daemon.
CHILD_ENVIRONMENT_KEYS = ("PATH", "HOME", "DOCKER_CONFIG")


@dataclass(frozen=True)
class Result:
    exit_code: int
    stdout: str
    stderr: str

    def first_stderr_line(self) -> str:
        lines = self.stderr.splitlines()
        return lines[0] if lines else ""


def child_environment(environ: Mapping[str, str]) -> dict[str, str]:
    return {key: environ[key] for key in CHILD_ENVIRONMENT_KEYS if key in environ}


class Runner:
    def __init__(self, environ: Mapping[str, str]) -> None:
        self._environment = child_environment(environ)

    def run(self, argv: Sequence[str], *, stdin_fd: int | None = None, stdout_fd: int | None = None) -> Result:
        """Run argv to its end. stdin_fd is read from offset 0: every file the tool hands a child is read whole."""
        if stdin_fd is not None:
            os.lseek(stdin_fd, 0, os.SEEK_SET)
        process = subprocess.Popen(
            list(argv),
            stdin=subprocess.DEVNULL if stdin_fd is None else stdin_fd,
            stdout=subprocess.PIPE if stdout_fd is None else stdout_fd,
            stderr=subprocess.PIPE,
            env=self._environment,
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
            stderr=stderr.decode("utf-8", errors="replace"),
        )
