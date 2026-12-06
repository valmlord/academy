"""A git origin for release tests. main: P (no overlay, journal [1000]), X (overlay, [1000]), Y ([1000, 2000]),
Y2 (Y's journal, another images/workspace). Branch evil: one commit on X with the overlay, never on main."""
import json
import os
import subprocess
from dataclasses import dataclass

GIT_ENVIRONMENT = {
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_NOSYSTEM": "1",
    "GIT_AUTHOR_NAME": "fixture",
    "GIT_AUTHOR_EMAIL": "fixture@example.invalid",
    "GIT_COMMITTER_NAME": "fixture",
    "GIT_COMMITTER_EMAIL": "fixture@example.invalid",
}
# Logs its argv under the tool's HOME and exits with the code a test writes there, naming it on stderr. Builtins
# only: the tool's PATH in a test holds the docker shim and nothing else.
BUILD_STUB = """#!/bin/bash
printf '%s\\n' "$*" >> "$HOME/build-workspace-image.log"
code=0
[ -f "$HOME/build-workspace-image.exit" ] && read -r code < "$HOME/build-workspace-image.exit"
[ "$code" = 0 ] || echo "build-workspace-image: stub failed with $code" >&2
exit "$code"
"""


@dataclass(frozen=True)
class Origin:
    path: str
    p: str
    x: str
    y: str
    y2: str
    evil: str


def git(*args: str) -> str:
    environment = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), **GIT_ENVIRONMENT}
    done = subprocess.run(["git", *args], env=environment, capture_output=True, text=True, check=True)
    return done.stdout.strip()


def _commit(repo: str, message: str, files: dict[str, str]) -> str:
    for name, text in files.items():
        path = os.path.join(repo, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as file:
            file.write(text)
    git("-C", repo, "add", "-A")
    git("-C", repo, "commit", "-q", "-m", message)
    return git("-C", repo, "rev-parse", "HEAD")


def _journal(*whens: int) -> dict[str, str]:
    entries = [{"idx": i, "when": when, "tag": f"{i:04}_m"} for i, when in enumerate(whens)]
    return {"packages/db/drizzle/meta/_journal.json": json.dumps({"version": "7", "entries": entries})}


def make_origin(path: str) -> Origin:
    git("init", "-q", "-b", "main", path)
    p = _commit(path, "P", {**_journal(1000), "docker-compose.yml": "services: {}\n"})
    overlay = {"compose.vps.yaml": "services: {}\n", "scripts/build-workspace-image.sh": BUILD_STUB}
    x = _commit(path, "X", {**overlay, "images/workspace/Dockerfile": "FROM x\n"})
    y = _commit(path, "Y", _journal(1000, 2000))
    y2 = _commit(path, "Y2", {"images/workspace/Dockerfile": "FROM y2\n"})
    git("-C", path, "switch", "-q", "-c", "evil", x)
    evil = _commit(path, "evil", {"apps/evil": "evil\n"})
    git("-C", path, "switch", "-q", "main")
    return Origin(path, p, x, y, y2, evil)


def clone(origin: Origin, repo: str) -> None:
    git("clone", "-q", "--no-tags", origin.path, repo)
