import os
import shlex
import unittest

from academyvps import guard, run
from academyvps.config import DEFAULT_CONFIG_PATH
from academyvps.dbread import DatabaseReadError
from academyvps.run import Runner
from test_support.harness import DATABASE, DB_ID, USER, ToolTestCase, answer, db_rows

SHA = "a" * 40
X_JOURNAL = frozenset({1000})


class GuardTest(ToolTestCase):
    def guard(self, journal: frozenset[int] = X_JOURNAL) -> frozenset[int]:
        return guard.guard(Runner(self.environ()).run, DB_ID, USER, DATABASE, journal, SHA)

    def test_applied_migrations_within_the_journal_pass(self) -> None:
        for title, applied, expected in (("empty table", "0:\n", set()), ("same", "1:1000\n", {1000})):
            with self.subTest(title):
                self.script(db_rows(applied=[answer(applied)]))
                self.assertEqual(self.guard(), expected)
        self.script(db_rows(table=[answer("f\n")]))
        self.assertEqual(self.guard(), set())

    def test_a_migration_outside_the_journal_is_refused_naming_the_newest_missing(self) -> None:
        self.script(db_rows(applied=[answer("3:1000,2000,3000\n")]))

        refusal = f"^the database holds migrations that {SHA} does not have \\(newest missing: 3000\\)"
        with self.assertRaisesRegex(guard.SchemaAheadError, refusal):
            self.guard()

    def test_a_missing_database_or_a_failed_read_refuses_and_is_never_an_empty_schema(self) -> None:
        self.script(db_rows(exists=[answer("0\n")]))
        with self.assertRaisesRegex(guard.DatabaseAbsentError, f"the database {DATABASE} does not exist in db"):
            self.guard()
        for title, fault in (("exit 1", answer(stderr="boom\n", exit=1)), ("NULL created_at", answer("3:1000,2000\n"))):
            with self.subTest(title):
                self.script(db_rows(applied=[fault]))
                with self.assertRaisesRegex(DatabaseReadError, "read R-applied failed"):
                    self.guard(frozenset({1000, 2000, 3000}))

    def test_the_restored_database_is_checked_by_its_own_name(self) -> None:
        self.script(db_rows())
        check = guard.restored_check(Runner(self.environ()).run, DB_ID, USER, X_JOURNAL, SHA)

        with self.assertRaisesRegex(guard.SchemaAheadError, "^the restored database holds migrations"):
            check(DATABASE)

    def test_the_advice_lists_only_dumps_the_release_can_run_on_newest_first(self) -> None:
        for name in (
            "pre-deploy-20261201T000000Z-m1000.dump",
            "daily-20261203T000000Z-m2000.dump",
            "daily-20261202T000000Z-m0.dump",
            "pre-restore-20261130T000000Z-m1000.dump",
            "daily-20261129T000000Z-m1000.dump",
            "notes-m1000.dump",
        ):
            self.make_dump(name)

        lines = guard.advice(self.backups, X_JOURNAL, lambda path: f"CMD {path}")

        expected = [os.path.join(self.backups, name) for name in (
            "daily-20261202T000000Z-m0.dump",
            "pre-deploy-20261201T000000Z-m1000.dump",
            "pre-restore-20261130T000000Z-m1000.dump",
        )]
        self.assertEqual(lines, [
            "academy-vps: deploy a commit that has them, or restore a dump this commit can run on: "
            + ", ".join(expected),
            f"academy-vps: to restore the newest of them: CMD {expected[0]}",
        ])
        self.assertEqual(guard.advice(self.root, X_JOURNAL, str), [
            "academy-vps: deploy a commit that has them, or restore a dump this commit can run on:"
            f" (or: none in {self.root})"
        ])

    def test_a_printed_command_is_the_full_invocation_with_a_non_default_config(self) -> None:
        self.assertEqual(
            shlex.split(run.printed_command(DEFAULT_CONFIG_PATH, ["deploy", SHA])),
            ["python3", "-I", run.ENTRY_SCRIPT, "deploy", SHA],
        )
        self.assertTrue(os.path.isfile(run.ENTRY_SCRIPT))
        self.assertIn(
            f"--config {self.config_path} rollback --restore-db",
            run.printed_command(self.config_path, ["rollback", "--restore-db", "/x"]),
        )


if __name__ == "__main__":
    unittest.main()
