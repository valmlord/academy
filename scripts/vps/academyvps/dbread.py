"""Reads of Docker and the database (ADR-0014 item 6): each accepts one exact output, anything else raises."""
import re
from collections.abc import Callable, Sequence

from academyvps.run import Result

RunRead = Callable[[Sequence[str]], Result]

CONTAINER_IDS = re.compile(r"(?:[0-9a-f]{12}(?:\n[0-9a-f]{12})*)?")
APPLIED = re.compile(r"([0-9]{1,6}):((?:[0-9]{1,15})(?:,[0-9]{1,15})*)?")
COUNT = re.compile(r"[0-9]{1,6}")
# A database name is quoted into SQL text, so only names of this alphabet are: the config's POSTGRES_DB rule and
# its __restore and __old names stay inside it.
SQL_NAME_PATTERN = r"[a-z_][a-z0-9_]*"


class DockerReadError(Exception):
    def __init__(self, read: str, reason: str) -> None:
        super().__init__(f"read {read} failed: {reason}")


class DatabaseReadError(Exception):
    def __init__(self, read: str, reason: str) -> None:
        super().__init__(f"read {read} failed: {reason}")


class SqlNameError(ValueError):
    def __init__(self) -> None:
        super().__init__(f"a database name quoted into SQL must match ^{SQL_NAME_PATTERN}$")


def _sql_name(name: str) -> str:
    if re.fullmatch(SQL_NAME_PATTERN, name) is None:
        raise SqlNameError()
    return name


def _read(
    run: RunRead, read: str, argv: Sequence[str], pattern: re.Pattern[str], error: type[DockerReadError | DatabaseReadError]
) -> str:
    result = run(argv)
    if result.exit_code != 0:
        raise error(read, f"exit {result.exit_code}: {result.first_stderr_line()}")
    output = result.stdout.removesuffix("\n")
    if pattern.fullmatch(output) is None:
        # The output is never quoted: a read of the wrong database could print anything.
        raise error(read, f"unexpected output ({len(result.stdout.splitlines())} lines)")
    return output


def _sql(run: RunRead, read: str, db_id: str, user: str, database: str, sql: str, pattern: re.Pattern[str]) -> str:
    argv = ["docker", "exec", db_id, "psql", "-X", "-U", user, "-d", database, "-tAc", sql]
    return _read(run, read, argv, pattern, DatabaseReadError)


def docker_read(run: RunRead, read: str, argv: Sequence[str], pattern: re.Pattern[str]) -> str:
    return _read(run, read, argv, pattern, DockerReadError)


def container_ids(run: RunRead, project: str, service: str) -> list[str]:
    argv = [
        "docker", "ps", "-aq",
        "--filter", f"label=com.docker.compose.project={project}",
        "--filter", f"label=com.docker.compose.service={service}",
    ]  # fmt: skip
    output = _read(run, f"R-{service}-ids", argv, CONTAINER_IDS, DockerReadError)
    return output.splitlines()


def is_running(run: RunRead, container_id: str) -> bool:
    argv = ["docker", "inspect", "-f", "{{.State.Running}}", container_id]
    return _read(run, "R-running", argv, re.compile("true|false"), DockerReadError) == "true"


def docker_root(run: RunRead) -> str:
    argv = ["docker", "info", "--format", "{{.DockerRootDir}}"]
    return _read(run, "R-root", argv, re.compile(r"/[^\n]*"), DockerReadError)


def exists_sql(name: str) -> str:
    return f"select count(*) from pg_database where datname = '{_sql_name(name)}'"


def sessions_sql(database: str) -> str:
    # Only client sessions count: autovacuum and the other background workers are not clients (a rename stops
    # autovacuum on the database itself, read from Postgres' source, not measured).
    return (
        f"select count(*) from pg_stat_activity where datname = '{_sql_name(database)}' and backend_type = 'client backend'"
    )


TABLE_SQL = "select to_regclass('drizzle.__drizzle_migrations') is not null"
APPLIED_SQL = (
    "select count(*) || ':' || coalesce(string_agg(created_at::text, ',' order by created_at), '')"
    " from drizzle.__drizzle_migrations"
)
TABLES_SQL = "select count(*) from pg_tables where schemaname not in ('pg_catalog','information_schema')"


def database_exists(run: RunRead, db_id: str, user: str, name: str) -> bool:
    return _sql(run, "R-exists", db_id, user, "postgres", exists_sql(name), re.compile("0|1")) == "1"


def client_sessions(run: RunRead, db_id: str, user: str, database: str) -> int:
    return int(_sql(run, "R-quiet", db_id, user, "postgres", sessions_sql(database), COUNT))


def table_count(run: RunRead, db_id: str, user: str, database: str) -> int:
    return int(_sql(run, "R-tables", db_id, user, database, TABLES_SQL, COUNT))


def applied_migrations(run: RunRead, db_id: str, user: str, database: str) -> frozenset[int]:
    if _sql(run, "R-table", db_id, user, database, TABLE_SQL, re.compile("t|f")) == "f":
        return frozenset()
    match = APPLIED.fullmatch(_sql(run, "R-applied", db_id, user, database, APPLIED_SQL, APPLIED))
    if match is None:
        raise DatabaseReadError("R-applied", "unexpected output")
    items = match.group(2).split(",") if match.group(2) else []
    # A NULL created_at drops out of string_agg but not out of count(*).
    if len(items) != int(match.group(1)):
        raise DatabaseReadError("R-applied", f"count {match.group(1)} differs from {len(items)} items")
    return frozenset(int(item) for item in items)


def image_present(run: RunRead, name: str) -> bool:
    argv = ["docker", "image", "ls", "-q", "--filter", f"reference={name}"]
    return docker_read(run, "R-images", argv, CONTAINER_IDS) != ""


def label_of(run: RunRead, name: str) -> str:
    """The image's academy.image.context label: the git tree it was built from, empty when it has none."""
    argv = ["docker", "image", "inspect", "--format", '{{index .Config.Labels "academy.image.context"}}', name]
    return docker_read(run, "R-label", argv, re.compile(r"(?:[0-9a-f]{40})?"))
