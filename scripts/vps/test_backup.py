import hashlib
import os
import stat
import tempfile
import unittest
from datetime import UTC, datetime

from academyvps import dbread
from academyvps.backup import Context, DumpExistsError, DumpNameError, Progress, dump, dump_name, rotate, swap_statement
from academyvps.host import StatvfsResult
from academyvps.lock import acquire_lock
from academyvps.run import Runner
from test_support.harness import (
    BLOCKING_CALL_BOUND_SECONDS,
    DATABASE,
    DB_ID,
    DUMP_BYTES,
    USER,
    ToolTestCase,
    answer,
    db_rows,
    ids_read,
    psql_read,
)

LIST_ARGV = ["exec", "-i", DB_ID, "pg_restore", "-U", USER, "--list"]
NOW = datetime(2026, 12, 4, tzinfo=UTC)
KINDS = ("daily", "pre-deploy", "pre-restore")


def _write_file(directory: str, name: str) -> None:
    os.close(os.open(os.path.join(directory, name), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))


def _interrupted(path: str) -> StatvfsResult:
    raise KeyboardInterrupt


class StatementTest(unittest.TestCase):
    def test_every_statement_quotes_the_database_name(self) -> None:
        self.assertEqual(
            swap_statement("user", exists=True),
            'alter database "user" rename to "user__old"; alter database "user__restore" rename to "user"',
        )
        self.assertEqual(swap_statement("user", exists=False), 'alter database "user__restore" rename to "user"')

    def test_a_dump_name_outside_the_pattern_is_refused(self) -> None:
        with self.assertRaises(DumpNameError):
            dump_name("daily", datetime(2026, 12, 4, tzinfo=UTC), 10**15)


class BackupTest(ToolTestCase):
    def dumps(self) -> list[str]:
        return sorted(os.listdir(self.backups))

    def test_a_daily_backup_writes_one_verified_dump(self) -> None:
        self.script(db_rows())

        code, out, err = self.run_cli("backup")

        self.assertEqual(code, 0, err)
        [name] = self.dumps()
        self.assertRegex(name, r"^daily-[0-9]{8}T[0-9]{6}Z-m2000\.dump$")
        path = os.path.join(self.backups, name)
        self.assertEqual(stat.S_IMODE(os.lstat(path).st_mode), 0o600)
        self.assertEqual(out, f"academy-vps: wrote {path}\n")
        self.assert_order(
            ids_read("db"),
            ["inspect"],
            psql_read("postgres", dbread.exists_sql(DATABASE)),
            psql_read(DATABASE, dbread.TABLES_SQL),
            psql_read(DATABASE, dbread.TABLE_SQL),
            psql_read(DATABASE, dbread.APPLIED_SQL),
            ["exec", DB_ID, "pg_dump"],
            LIST_ARGV,
        )
        [listing] = self.calls(*LIST_ARGV)
        self.assertEqual(listing.stdin_sha256, hashlib.sha256(DUMP_BYTES.encode()).hexdigest())

    def test_a_failed_step_leaves_no_dump_and_says_so(self) -> None:
        rows = {
            "pg_dump fails": (db_rows(pg_dump=[answer(stderr="pg_dump: error\n", exit=1)]), "pg_dump"),
            "listing without a table": (db_rows(list=[answer(";\n")]), "pg_restore --list"),
            "applied read fails": (db_rows(applied=[answer(stderr="boom\n", exit=1)]), "R-applied"),
            "database gone before the dump": (db_rows(exists=[answer("1\n"), answer("0\n")]), "R-exists"),
        }
        for title, (table, step) in rows.items():
            with self.subTest(title):
                self.script(table)

                code, out, err = self.run_cli("backup")

                self.assertEqual(code, 1)
                self.assertRegex(err, rf"\Aacademy-vps: backup FAILED at daily dump \({step}\): .*; no file written\n\Z")
                # listdir includes dot files, so this also says no partial is left.
                self.assertEqual(self.dumps(), [])
                if step == "R-applied":
                    self.assertEqual(self.calls("exec", DB_ID, "pg_dump"), [])

    def test_a_database_without_tables_is_skipped(self) -> None:
        self.script(db_rows(tables=[answer("0\n")]))

        result = self.run_cli("backup")

        self.assertEqual(result[:2], (0, "academy-vps: daily dump skipped: the database has no table\n"))
        self.assertEqual(self.dumps(), [])

    def test_a_timer_run_without_a_database_skips(self) -> None:
        rows = {
            "no db container": (db_rows(db_ids=[answer("")]), "no db container for project academy-vps"),
            "no database": (db_rows(exists=[answer("0\n")]), "database academy does not exist"),
        }
        for title, (table, reason) in rows.items():
            with self.subTest(title):
                self.script(table)

                result = self.run_cli("backup", "--timer")

                self.assertEqual(result[:2], (0, f"academy-vps: daily backup skipped: {reason}\n"))

    def test_a_manual_backup_is_refused_before_any_change_with_its_reason(self) -> None:
        boom = [answer(stderr="boom\n", exit=1)]
        rows = {
            "no db container": (db_rows(db_ids=[answer("")]), "no db container for project academy-vps"),
            "two db containers": (
                db_rows(db_ids=[answer(f"{DB_ID}\n{'c' * 12}\n")]), "2 db containers for project academy-vps"
            ),
            "db ids read fails": (db_rows(db_ids=boom), "read R-db-ids failed: exit 1: boom"),
            "no database": (db_rows(exists=[answer("0\n")]), "database academy does not exist"),
            "database read fails": (db_rows(exists=boom), "read R-exists failed: exit 1: boom"),
            "interrupted": ({}, "interrupted"),
            # Last: the open state directory stays for the rest of the test.
            "state directory open": (
                {}, f"state directory {self.root}/state is open to group or others (mode must be 700)"
            ),
        }
        for title, (table, reason) in rows.items():
            with self.subTest(title):
                self.script(table)
                if title == "state directory open":
                    os.makedirs(os.path.join(self.root, "state"), exist_ok=True)
                    os.chmod(os.path.join(self.root, "state"), 0o755)

                try:
                    code, out, err = self.run_cli("backup", statvfs=_interrupted if title == "interrupted" else None)
                except KeyboardInterrupt:
                    self.fail("the interrupt left cli.main")

                self.assertEqual((code, err), (1, f"academy-vps: backup refused: {reason}\n"))
                if table:
                    self.assert_read_only()
                else:
                    self.assert_no_docker()

    def test_a_dump_whose_name_is_taken_is_refused_and_the_file_kept(self) -> None:
        taken = self.make_dump("daily-20261204T000000Z-m2000.dump")
        held = acquire_lock(self.root, "backup", NOW)
        self.addCleanup(held.release)
        ctx = Context(Runner(self.environ()), DB_ID, USER, DATABASE, self.backups, print, lambda: NOW, None)
        self.script(db_rows())

        with self.assertRaises(DumpExistsError):
            dump(held, "daily", ctx, Progress())

        with open(taken, "rb") as file:
            self.assertEqual(file.read(), b"PGDMP first")
        self.assertEqual(self.calls("exec", DB_ID, "pg_dump"), [])

    def test_backup_hands_its_children_the_given_environ_not_the_process_one(self) -> None:
        self.script(db_rows())
        environ = self.environ(DOCKER_HOST="tcp://127.0.0.1:9", DOCKER_CONTEXT="x", BETTER_AUTH_SECRET="x")

        code, out, err = self.run_cli("backup", environ=environ)

        self.assertEqual(code, 0, err)
        entries = self.log()
        self.assertTrue(entries, "the shim logged no call: a docker other than the shim ran")
        for entry in entries:
            self.assertEqual(entry.env_keys, ["HOME", "PATH"])
            self.assertEqual(entry.environment, {"PATH": environ["PATH"], "HOME": environ["HOME"], "DOCKER_CONFIG": None})


class RotationTest(ToolTestCase):
    def test_rotation_keeps_the_newest_per_kind_and_only_dump_names(self) -> None:
        for kind, keep in (("daily", 14), ("pre-deploy", 10), ("pre-restore", 5)):
            with self.subTest(kind):
                directory = tempfile.mkdtemp(dir=self.tmp)
                dumps = [f"{kind}-202612{day:02d}T000000Z-m1.dump" for day in range(1, keep + 3)]
                older_of_other_kinds = [f"{other}-20261101T000000Z-m1.dump" for other in KINDS if other != kind]
                others = [*older_of_other_kinds, "notes.dump", f".{dumps[0]}.partial"]
                for name in dumps + others:
                    _write_file(directory, name)
                # An older dump name of the kind that is not a regular file is never counted or deleted.
                others.append(f"{kind}-20261001T000000Z-m1.dump")
                os.symlink(os.path.join(directory, "notes.dump"), os.path.join(directory, others[-1]))

                rotate(directory, kind)

                self.assertEqual(sorted(os.listdir(directory)), sorted(dumps[2:] + others))

    def test_rotation_never_deletes_the_dump_being_restored(self) -> None:
        dumps = [f"pre-restore-202612{day:02d}T000000Z-m1.dump" for day in range(1, 8)]
        for name in dumps:
            _write_file(self.backups, name)

        rotate(self.backups, "pre-restore", keep=os.path.join(self.backups, dumps[0]))

        self.assertEqual(sorted(os.listdir(self.backups)), [dumps[0], *dumps[2:]])


class HeldLockTest(ToolTestCase):
    def test_a_held_lock_refuses_changes_and_skips_the_timer(self) -> None:
        dump = self.make_dump()
        refused = {"restore": ("restore", dump, "--yes"), "backup": ("backup",)}
        for title, argv in refused.items():
            with self.subTest(title):
                with self.time_bound(BLOCKING_CALL_BOUND_SECONDS, title), self.hold_lock() as holder:
                    code, out, err = self.run_cli(*argv)

                self.assertEqual(code, 1)
                self.assertIn(f"refused: another operation holds the lock ({holder})", err)
                self.assert_no_docker()
        with self.subTest("backup --timer"):
            with self.time_bound(BLOCKING_CALL_BOUND_SECONDS, "backup --timer"), self.hold_lock() as holder:
                result = self.run_cli("backup", "--timer")

            self.assertEqual(
                result[:2], (0, f"academy-vps: daily backup skipped: another operation holds the lock ({holder})\n")
            )
            self.assert_no_docker()


if __name__ == "__main__":
    unittest.main()
