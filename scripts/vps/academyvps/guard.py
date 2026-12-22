"""The schema guard (ADR-0014 item 5): a release starts only on a database whose applied migrations are all in its
journal. The guard never picks a dump; it lists the ones the release can run on, for the operator to name."""
import os
from collections.abc import Callable, Sequence

from academyvps import dbread
from academyvps.backup import DUMP_PATTERN, CheckRestored
from academyvps.dbread import RunRead

LISTED_DUMPS = 3


class DatabaseAbsentError(Exception):
    def __init__(self, database: str, db_id: str) -> None:
        super().__init__(f"the database {database} does not exist in db container {db_id}")


class SchemaAheadError(Exception):
    def __init__(self, sha: str, newest_missing: int, restored: bool = False) -> None:
        holder = "the restored database holds" if restored else "the database holds"
        super().__init__(
            f"{holder} migrations that {sha} does not have (newest missing: {newest_missing});"
            " older code on a newer schema is not supported"
        )


def _require_within(applied: frozenset[int], journal: frozenset[int], sha: str, restored: bool) -> None:
    missing = applied - journal
    if missing:
        raise SchemaAheadError(sha, max(missing), restored)


def guard(run: RunRead, db_id: str, user: str, database: str, journal: frozenset[int], sha: str) -> frozenset[int]:
    """R-exists, R-table, R-applied. A failed read raises; it is never taken for an empty set of migrations."""
    if not dbread.database_exists(run, db_id, user, database):
        raise DatabaseAbsentError(database, db_id)
    applied = dbread.applied_migrations(run, db_id, user, database)
    _require_within(applied, journal, sha, restored=False)
    return applied


def restored_check(run: RunRead, db_id: str, user: str, journal: frozenset[int], sha: str) -> CheckRestored:
    """The guard on <db>__restore, run by replace_database before its swap: a refused restore leaves <db> as it was."""

    def check(restored_name: str) -> None:
        _require_within(dbread.applied_migrations(run, db_id, user, restored_name), journal, sha, restored=True)

    return check


def runnable_dumps(backup_dir: str, journal: frozenset[int]) -> list[str]:
    """Dumps whose newest migration the release knows (m0: no migration at all), newest first, at most three."""
    found = []
    for name in os.listdir(backup_dir):
        match = DUMP_PATTERN.fullmatch(name)
        # DUMP_PATTERN ends every name it matches with -m<digits>.dump.
        if match is not None and int(name.rpartition("-m")[2].removesuffix(".dump")) in journal | {0}:
            found.append((match.group(2), os.path.join(backup_dir, name)))
    return [path for _, path in sorted(found, reverse=True)[:LISTED_DUMPS]]


def advice(backup_dir: str, journal: frozenset[int], restore_command: Callable[[str], str]) -> list[str]:
    """The lines after a guard refusal; restore_command prints the same command with --restore-db <path>."""
    dumps = runnable_dumps(backup_dir, journal)
    listed = ", ".join(dumps) if dumps else f"(or: none in {backup_dir})"
    lines = [f"academy-vps: deploy a commit that has them, or restore a dump this commit can run on: {listed}"]
    if dumps:
        lines.append(f"academy-vps: to restore the newest of them: {restore_command(dumps[0])}")
    return lines


def same_command(command: str, sha: str) -> Sequence[str]:
    return ["rollback"] if command == "rollback" else ["deploy", sha]
