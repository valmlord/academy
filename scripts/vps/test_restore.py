import hashlib
import os
import re
import shlex
import unittest
from collections.abc import Mapping, Sequence
from contextlib import AbstractContextManager, nullcontext
from datetime import UTC, datetime
from unittest import mock

from academyvps import dbread
from academyvps.backup import Context, Progress, replace_database, restore_into
from academyvps.host import GIB
from academyvps.lock import acquire_lock
from academyvps.run import ENTRY_SCRIPT, Result, Runner
from test_support.harness import (
    DATABASE,
    DB_ID,
    DOCKER_ROOT,
    USER,
    WEB_ID,
    Answer,
    ToolTestCase,
    answer,
    db_rows,
    ids_read,
    psql_read,
    statvfs_with_free,
)

OTHER_WEB_ID = "cccccccccccc"
NOW = datetime(2026, 12, 4, tzinfo=UTC)
LIST_ARGV = ["exec", "-i", DB_ID, "pg_restore", "-U", USER, "--list"]
RESTORE_ARGV = ["exec", "-i", DB_ID, "pg_restore", "-U", USER, "-d", "academy__restore"]
SWAP_ARGV = ["exec", DB_ID, "psql", "-X", "-q"]
SWAP_OVER_EXISTING = 'alter database "academy" rename to "academy__old"; alter database "academy__restore" rename to "academy"'
SWAP_OVER_MISSING = 'alter database "academy__restore" rename to "academy"'
UNKNOWN_PART = (
    "database academy is unknown; wait 10 s, then run: docker exec aaaaaaaaaaaa psql -X -U academy -d postgres -tA"
    " -c \"select count(*) from pg_stat_activity where query like 'alter database%'\""
    " -c \"select datname from pg_database where datname like 'academy%'\"; first line 0 and academy__restore listed:"
    " unchanged; first line 0 and not listed: the restored one; first line above 0: wait and run it again; if the"
    " check fails, start db with docker start aaaaaaaaaaaa and run it again"
)
# Stands for the pre-restore dump's path in an expected line; the time in its name is the real clock's.
PRE_RESTORE = "<pre-restore>"


class RefusedRestoreError(Exception):
    pass


class DropOfTheOldDatabaseCannotStart(Runner):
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
        if argv[-1] == "academy__old" and "--if-exists" not in argv:
            raise OSError("docker: cannot start")
        return super().run(
            argv, stdin_fd=stdin_fd, stdout_fd=stdout_fd, stderr_fd=stderr_fd, extra_env=extra_env, cwd=cwd
        )


class RestoreTest(ToolTestCase):
    def pre_restore_pattern(self) -> str:
        return re.escape(self.backups + os.sep) + r"pre-restore-[0-9]{8}T[0-9]{6}Z-m2000\.dump"

    def next_deploy(self) -> str:
        """The line after every restore result: no deploy recorded yet, so main."""
        command = shlex.join(["python3", "-I", ENTRY_SCRIPT, "--config", self.config_path, "deploy", "main"])
        return re.escape(f"academy-vps: web starts with the next deploy: {command}\n")

    def expected_line(self, line: str) -> str:
        return self.pre_restore_pattern().join(re.escape(part) for part in line.split(PRE_RESTORE))

    def test_a_dump_outside_the_backup_dir_misnamed_linked_or_unconfirmed_is_refused_before_any_docker_call(
        self,
    ) -> None:
        elsewhere = os.path.join(self.tmp, "elsewhere")
        os.mkdir(elsewhere, 0o700)
        outside = os.path.join(elsewhere, "daily-20261201T000000Z-m2000.dump")
        with open(outside, "wb") as file:
            file.write(b"PGDMP first")
        misnamed = self.make_dump("notes.dump")
        target = self.make_dump("daily-20261202T000000Z-m2000.dump")
        linked = os.path.join(self.backups, "daily-20261203T000000Z-m2000.dump")
        os.symlink(target, linked)
        dump = self.make_dump()
        missing = os.path.join(self.backups, "daily-20261204T000000Z-m2000.dump")
        real_fstat = os.fstat

        def fstat_of_another_file(fd: int) -> os.stat_result:
            result = real_fstat(fd)
            if result.st_ino != os.lstat(dump).st_ino:
                return result
            return os.stat_result((result.st_mode, result.st_ino + 1, *result[2:10]))

        swapped = mock.patch("os.fstat", side_effect=fstat_of_another_file)
        rows: dict[str, tuple[list[str], str, str, AbstractContextManager[object]]] = {
            "other directory": (
                [outside, "--yes"], "", f"{outside} is not in the backup directory {self.backups}", nullcontext()
            ),
            "bad name": ([misnamed, "--yes"], "", f"{misnamed} is not named like a dump of this tool", nullcontext()),
            "symlink": ([linked, "--yes"], "", f"{linked} is a symlink or not a regular file", nullcontext()),
            "missing": (
                [missing, "--yes"], "", f"[Errno 2] No such file or directory: '{missing}'", nullcontext()
            ),
            "swapped while opened": ([dump, "--yes"], "", f"{dump} changed while it was opened", swapped),
            "not confirmed": ([dump], "no\n", "not confirmed (type restore, or pass --yes)", nullcontext()),
        }
        for title, (argv, stdin, reason, patch) in rows.items():
            with self.subTest(title), patch:
                self.script({})

                code, out, err = self.run_cli("restore", *argv, stdin=stdin)

                self.assertEqual((code, err), (1, f"academy-vps: restore refused: {reason}\n"))
                self.assert_no_docker()

    def test_a_stopped_db_container_is_refused_with_its_start_command(self) -> None:
        dump = self.make_dump()
        self.script(db_rows(running=[answer("false\n")]))

        code, out, err = self.run_cli("restore", dump, "--yes")

        self.assertEqual(
            (code, err),
            (
                1,
                "academy-vps: restore refused: db container aaaaaaaaaaaa is not running; start it with:"
                " docker start aaaaaaaaaaaa\n",
            ),
        )
        self.assert_read_only()

    def test_a_dump_that_pg_restore_cannot_list_is_refused_before_any_change(self) -> None:
        dump = self.make_dump()
        rows = {
            "list fails": ([answer(stderr="boom\n", exit=1)], "pg_restore --list exited 1: boom"),
            "no table listed": ([answer(";\n")], f"pg_restore --list of {dump} lists no table"),
        }
        for title, (listing, reason) in rows.items():
            with self.subTest(title):
                self.script(db_rows(list=listing))

                code, out, err = self.run_cli("restore", dump, "--yes")

                self.assertEqual((code, err), (1, f"academy-vps: restore refused: {reason}\n"))
                self.assert_read_only()

    def test_every_read_of_the_dump_uses_the_file_opened_first(self) -> None:
        dump = self.make_dump(content=b"PGDMP first")
        other = self.make_dump("other", content=b"PGDMP second")
        self.script(db_rows(db_ids=[answer(DB_ID + "\n", replace=[other, dump])]))

        code, out, err = self.run_cli("restore", dump, "--yes")

        self.assertEqual(code, 0, err)
        with open(dump, "rb") as file:
            self.assertEqual(file.read(), b"PGDMP second")
        first = hashlib.sha256(b"PGDMP first").hexdigest()
        self.assertEqual(self.calls(*LIST_ARGV)[0].stdin_sha256, first)
        [restored] = self.calls(*RESTORE_ARGV)
        self.assertEqual(restored.stdin_sha256, first)

    def test_a_restore_stops_web_dumps_the_live_database_and_swaps_the_restored_one_in(self) -> None:
        dump = self.make_dump()
        self.script(db_rows())

        code, out, err = self.run_cli("restore", dump, stdin="restore\n")

        self.assertEqual(code, 0, err)
        # The prompt ends without a newline (the operator's terminal echoes the typed one), so it opens the line.
        prompt = f"academy-vps: restore replaces database academy with {dump} and stops web; type restore to go on: "
        restored = f"academy-vps: restored {dump}; web is stopped (restore never starts it); pre-restore dump: "
        self.assertRegex(out, rf"\A{re.escape(prompt + restored)}{self.pre_restore_pattern()}\n{self.next_deploy()}\Z")
        self.assertTrue(os.path.isfile(out.splitlines()[0].rsplit(" ", 1)[1]))
        self.assert_order(
            ids_read("db"),
            ["inspect"],
            LIST_ARGV,
            ["info", "--format"],
            ids_read("web"),
            ["stop", WEB_ID],
            psql_read("postgres", dbread.sessions_sql(DATABASE)),
            psql_read("postgres", dbread.exists_sql(DATABASE)),
            psql_read(DATABASE, dbread.TABLES_SQL),
            ["exec", DB_ID, "pg_dump"],
            ["exec", DB_ID, "dropdb", "-U", USER, "--if-exists", "--force", "academy__restore"],
            ["exec", DB_ID, "dropdb", "-U", USER, "--if-exists", "--force", "academy__old"],
            ["exec", DB_ID, "createdb", "-U", USER, "-O", USER, "academy__restore"],
            RESTORE_ARGV,
            SWAP_ARGV,
            ["exec", DB_ID, "dropdb", "-U", USER, "--force", "academy__old"],
        )
        [swap] = self.calls(*SWAP_ARGV)
        self.assertEqual(swap.argv[-1], SWAP_OVER_EXISTING)
        self.assertIn(["-d", "postgres"], [swap.argv[i : i + 2] for i in range(len(swap.argv))])
        for entry in self.log():
            self.assertNotEqual(entry.argv[0], "start", entry.argv)
            self.assertNotIn("compose", entry.argv)
            if entry.argv[2:3] in (["dropdb"], ["createdb"]):
                self.assertNotEqual(entry.argv[-1], DATABASE, entry.argv)

    def test_a_failed_restore_step_reports_only_what_it_reached(self) -> None:
        stopped_two: dict[str, list[Answer] | None] = {
            "web_ids": [answer(f"{WEB_ID}\n{OTHER_WEB_ID}\n")],
            "stop": [answer(), answer(stderr="boom\n", exit=1)],
        }
        not_running = "Error response from daemon: container aaaaaaaaaaaa is not running"
        rows: dict[str, tuple[dict[str, list[Answer] | None], str, list[Sequence[str]]]] = {
            "web ids": (
                {"web_ids": [answer(stderr="boom\n", exit=1)]},
                "R-web-ids: read R-web-ids failed: exit 1: boom; no web container was stopped;"
                " database academy is unchanged; pre-restore dump: none",
                [["stop"]],
            ),
            "docker stop": (
                stopped_two,
                f"docker stop {OTHER_WEB_ID}: docker stop {OTHER_WEB_ID} exited 1: boom; web state unknown (stop of"
                f" {OTHER_WEB_ID} has not exited 0; stopped before it: {WEB_ID}); database academy is unchanged;"
                " pre-restore dump: none",
                [psql_read("postgres", dbread.sessions_sql(DATABASE))],
            ),
            "other sessions": (
                {"quiet": [answer("1\n")]},
                "R-quiet: 1 other sessions are connected to database academy; rerun in a minute; web is stopped;"
                " database academy is unchanged; pre-restore dump: none",
                [["exec", DB_ID, "pg_dump"], ["exec", DB_ID, "dropdb"]],
            ),
            "pre-restore dump": (
                {"pg_dump": [answer(stderr="boom\n", exit=1)]},
                "pre-restore dump (pg_dump): pg_dump exited 1: boom; web is stopped; database academy is unchanged;"
                " pre-restore dump: none",
                [["exec", DB_ID, "dropdb"]],
            ),
            "pg_restore": (
                {"pg_restore": [answer(stderr="boom\n", exit=1)]},
                f"pg_restore: pg_restore exited 1: boom; web is stopped; database academy is unchanged;"
                f" pre-restore dump: {PRE_RESTORE}",
                [SWAP_ARGV],
            ),
            "pg_restore onto a missing database": (
                {"exists": [answer("0\n")], "pg_restore": [answer(stderr="boom\n", exit=1)]},
                "pg_restore: pg_restore exited 1: boom; web is stopped; database academy still does not exist;"
                " pre-restore dump: none (skipped)",
                [SWAP_ARGV],
            ),
            "swap rejected by the server": (
                {"swap": [answer(stderr='ERROR:  database "academy__restore" is being accessed by other users\n', exit=1)]},
                'swap: swap exited 1: ERROR:  database "academy__restore" is being accessed by other users; web is'
                f" stopped; database academy is unchanged; pre-restore dump: {PRE_RESTORE}",
                [],
            ),
            "swap refused by the daemon": (
                {"swap": [answer(stderr=f"{not_running}\n", exit=1)]},
                f"swap: swap exited 1: {not_running}; web is stopped; {UNKNOWN_PART}; pre-restore dump: {PRE_RESTORE}",
                [],
            ),
            "swap killed": (
                {"swap": [answer(exit=137)]},
                f"swap: swap exited 137; web is stopped; {UNKNOWN_PART}; pre-restore dump: {PRE_RESTORE}",
                [],
            ),
        }
        dump = self.make_dump()
        for title, (faults, line, absent) in rows.items():
            with self.subTest(title):
                # Each row writes its own pre-restore dump; one left by the row before could share its second.
                for name in os.listdir(self.backups):
                    if name != os.path.basename(dump):
                        os.unlink(os.path.join(self.backups, name))
                self.script(db_rows(**faults))

                code, out, err = self.run_cli("restore", dump, "--yes")

                self.assertEqual(code, 1)
                expected = rf"\Aacademy-vps: restore FAILED at {self.expected_line(line)}\n{self.next_deploy()}\Z"
                self.assertRegex(err, expected)
                for prefix in absent:
                    self.assertEqual(self.calls(*prefix), [], prefix)
                if title == "pre-restore dump":
                    self.assertEqual(os.listdir(self.backups), [os.path.basename(dump)])
                if title.startswith("swap"):
                    self.assertEqual(self.log()[-1].argv[: len(SWAP_ARGV)], SWAP_ARGV)

    def test_a_restore_onto_a_missing_database_skips_the_pre_restore_dump_and_renames_once(self) -> None:
        dump = self.make_dump()
        self.script(db_rows(exists=[answer("0\n")]))

        code, out, err = self.run_cli("restore", dump, "--yes")

        self.assertEqual(code, 0, err)
        self.assertIn("academy-vps: pre-restore dump skipped: database academy does not exist\n", out)
        self.assertTrue(
            out.endswith(
                f"academy-vps: restored {dump}; web is stopped (restore never starts it); pre-restore dump: none"
                " (skipped)\nacademy-vps: web starts with the next deploy: "
                + shlex.join(["python3", "-I", ENTRY_SCRIPT, "--config", self.config_path, "deploy", "main"]) + "\n"
            ),
            out,
        )
        self.assertEqual(self.calls("exec", DB_ID, "pg_dump"), [])
        last = self.log()[-1]
        self.assertEqual(last.argv[: len(SWAP_ARGV)], SWAP_ARGV)
        self.assertEqual(last.argv[-1], SWAP_OVER_MISSING)

    def test_a_restore_of_the_oldest_kept_pre_restore_dump_keeps_that_file(self) -> None:
        names = [f"pre-restore-2026110{day}T000000Z-m2000.dump" for day in range(1, 7)]
        paths = [self.make_dump(name) for name in names]
        self.script(db_rows())

        code, out, err = self.run_cli("restore", paths[0], "--yes")

        self.assertEqual(code, 0, err)
        self.assertTrue(os.path.exists(paths[0]))
        self.assertFalse(os.path.exists(paths[1]))
        for path in paths[2:]:
            self.assertTrue(os.path.exists(path), path)

    def test_a_refused_restored_database_never_replaces_the_live_one(self) -> None:
        held = acquire_lock(self.root, "restore", NOW)
        self.addCleanup(held.release)
        fd = os.open(self.make_dump(), os.O_RDONLY)
        self.addCleanup(os.close, fd)
        said: list[str] = []
        ctx = Context(
            Runner(self.environ()), DB_ID, USER, DATABASE, self.backups, say=said.append, now=lambda: NOW, restoring=None
        )
        progress = Progress()
        self.script(db_rows())
        sentinel = RefusedRestoreError("refused by the caller's check")
        checked: list[str] = []

        def check_restored(database: str) -> None:
            checked.append(database)
            raise sentinel

        with self.assertRaises(RefusedRestoreError) as caught:
            restore_into(held, fd, ctx, progress, check_restored)

        self.assertIs(caught.exception, sentinel)
        self.assertEqual(checked, ["academy__restore"])
        self.assertTrue(self.calls(*RESTORE_ARGV))
        self.assertEqual(self.calls(*SWAP_ARGV), [])
        self.assertEqual(progress.database, "unchanged")
        assert progress.dump_path is not None
        self.assertTrue(os.path.exists(progress.dump_path))
        self.assert_no_unscripted_call()

    def test_a_replaced_database_that_cannot_be_dropped_is_kept_and_the_restore_succeeds(self) -> None:
        held = acquire_lock(self.root, "restore", NOW)
        self.addCleanup(held.release)
        fd = os.open(self.make_dump(), os.O_RDONLY)
        self.addCleanup(os.close, fd)
        table = db_rows()
        drop_old = ["exec", DB_ID, "dropdb", "-U", USER, "--force", "academy__old"]
        table["drop_old"] = (drop_old, [answer(stderr="boom\n", exit=1)])
        rows = {
            "dropdb exits 1": (Runner, "dropdb exited 1: boom"),
            "dropdb cannot start": (DropOfTheOldDatabaseCannotStart, "docker: cannot start"),
        }
        for title, (runner, reason) in rows.items():
            with self.subTest(title):
                said: list[str] = []
                ctx = Context(
                    runner(self.environ()), DB_ID, USER, DATABASE, self.backups, said.append, lambda: NOW, None
                )
                progress = Progress()
                self.script(table)

                replace_database(held, fd, ctx, True, progress)

                kept = f"academy-vps: kept database academy__old ({reason}); the next restore drops it"
                self.assertEqual(said, [kept])
                self.assertEqual(progress.database, "the restored one")


class FreeSpaceTest(ToolTestCase):
    def test_a_host_below_a_free_space_floor_is_refused_before_any_change(self) -> None:
        dump = self.make_dump()
        backup_dir_full = statvfs_with_free(GIB - 1)
        docker_root_full = statvfs_with_free(100 * GIB, {DOCKER_ROOT: 2 * GIB - 1})
        rows = {
            "backup dir": (
                ["backup"],
                backup_dir_full,
                f"academy-vps: backup refused: free space under {self.backups} is 1023 MiB, below the floor of 1024 MiB",
            ),
            "docker root": (
                ["restore", dump, "--yes"],
                docker_root_full,
                f"academy-vps: restore refused: free space under {DOCKER_ROOT} is 2047 MiB, below the floor of 2048 MiB",
            ),
        }
        for title, (argv, statvfs, line) in rows.items():
            with self.subTest(title):
                self.script(db_rows())

                code, out, err = self.run_cli(*argv, statvfs=statvfs)

                self.assertEqual((code, err), (1, line + "\n"))
                if title == "backup dir":
                    self.assert_no_docker()
                else:
                    self.assert_read_only()

    def test_a_docker_root_this_host_cannot_see_is_reported_not_measured(self) -> None:
        dump = self.make_dump()
        self.script(db_rows())

        code, out, err = self.run_cli(
            "restore", dump, "--yes", statvfs=statvfs_with_free(100 * GIB, {DOCKER_ROOT: None})
        )

        self.assertEqual(code, 0, err)
        self.assertIn(f"academy-vps: free space under {DOCKER_ROOT} not measured (not on this filesystem)\n", out)
        self.assertTrue(self.calls(*SWAP_ARGV))


if __name__ == "__main__":
    unittest.main()
