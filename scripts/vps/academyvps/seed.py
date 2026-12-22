"""seed (ADR-0014 item 7): creates or repairs the one user, with the build stage of the current release's web image
on the stack's network. The inputs are asked before the lock, so a prompt never holds it, and reach the container
only through the docker client's environment, never its argv."""
import os
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import TextIO

from academyvps.backup import require_success
from academyvps.config import Config
from academyvps.run import Runner, new_log

EMAIL = re.compile(r"[^@\s]+@[^@\s]+")
SEED_COMMAND = ("pnpm", "--filter", "@academy/web", "exec", "tsx", "scripts/seed.ts")


class SeedInputError(Exception):
    pass


@dataclass(frozen=True)
class SeedInput:
    email: str
    name: str
    password: str = field(repr=False)


def ask(stdin: TextIO, stdout: TextIO, read_secret: Callable[[str], str]) -> SeedInput:
    def line(prompt: str) -> str:
        print(prompt, end="", file=stdout, flush=True)
        return stdin.readline().strip()

    email = line("academy-vps: email of the user: ")
    if EMAIL.fullmatch(email) is None:
        raise SeedInputError("the email must look like name@host")
    name = line("academy-vps: display name (empty for the default): ")
    password = read_secret("academy-vps: password: ")
    if not password or password != read_secret("academy-vps: password again: "):
        raise SeedInputError("the two passwords are empty or differ")
    return SeedInput(email, name, password)


def run_seed(runner: Runner, config: Config, sha: str, given: SeedInput, say: Callable[[str], None]) -> None:
    release = os.path.join(config.root, "releases", sha)
    image = f"academy-web-seed:{sha[:12]}"
    log = new_log(os.path.join(config.root, "state", "seed.log"))
    built = runner.run_logged(["docker", "build", "--target", "build", "-t", image,
                               "-f", os.path.join(release, "apps", "web", "Dockerfile"), release], log)  # fmt: skip
    require_success(built, "docker build")
    database_url = (
        f"postgres://{config.postgres_user}:{config.postgres_password}@db:5432/{config.postgres_db}"
    )
    values = {
        "DATABASE_URL": database_url,
        "BETTER_AUTH_SECRET": config.better_auth_secret,
        "SEED_EMAIL": given.email,
        "SEED_PASSWORD": given.password,
        "SEED_NAME": given.name,
    }
    argv = ["docker", "run", "--rm", "--network", f"{config.project}_default"]
    for key in values:
        argv += ["-e", key]
    argv += ["-e", "ACADEMY_SKIP_ROOT_ENV=1", "--workdir", "/repo", image, *SEED_COMMAND]
    try:
        seeded = runner.run(argv, extra_env=values)
        for out in seeded.stdout.splitlines():
            say(out)
        require_success(seeded, "the seed")
    finally:
        removed = runner.run(["docker", "image", "rm", image])
        if removed.exit_code != 0:
            say(f"academy-vps: kept {image} ({removed.first_stderr_line()})")
