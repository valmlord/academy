import unittest
from collections.abc import Callable, Sequence

from academyvps import dbread
from academyvps.run import Result

DB_ID, USER, DATABASE = "aaaaaaaaaaaa", "academy", "academy"


def answering(stdout: str, exit_code: int = 0, stderr: str = "") -> Callable[[Sequence[str]], Result]:
    return lambda argv: Result(exit_code=exit_code, stdout=stdout, stderr=stderr)


class DatabaseReadTest(unittest.TestCase):
    def test_a_failed_read_names_the_read_and_the_exit(self) -> None:
        for exit_code in (1, 2):
            with self.subTest(exit=exit_code):
                with self.assertRaisesRegex(dbread.DatabaseReadError, f"R-exists failed: exit {exit_code}: boom"):
                    dbread.database_exists(answering("", exit_code, "boom\nmore"), DB_ID, USER, DATABASE)

    def test_a_read_accepts_only_its_exact_output(self) -> None:
        def applied(run: Callable[[Sequence[str]], Result]) -> object:
            return dbread.applied_migrations(run, DB_ID, USER, DATABASE)

        rows: dict[str, tuple[str, str, Callable[[Callable[[Sequence[str]], Result]], object]]] = {
            "table T": ("T\n", "R-table", applied),
            "table empty": ("\n", "R-table", applied),
            "table two lines": ("t\nf\n", "R-table", applied),
            "exists 2": ("2\n", "R-exists", lambda run: dbread.database_exists(run, DB_ID, USER, DATABASE)),
            "sessions x": ("x\n", "R-quiet", lambda run: dbread.client_sessions(run, DB_ID, USER, DATABASE)),
            "tables x": ("x\n", "R-tables", lambda run: dbread.table_count(run, DB_ID, USER, DATABASE)),
            "running yes": ("yes\n", "R-running", lambda run: dbread.is_running(run, DB_ID)),
            "docker root relative": ("var/lib/docker\n", "R-root", dbread.docker_root),
            "ids not hex": ("zzzzzzzzzzzz\n", "R-db-ids", lambda run: dbread.container_ids(run, "academy-vps", "db")),
        }
        for title, (stdout, name, read) in rows.items():
            with self.subTest(title):
                with self.assertRaises((dbread.DatabaseReadError, dbread.DockerReadError)) as caught:
                    read(answering(stdout))
                self.assertRegex(str(caught.exception), rf"^read {name} failed: unexpected output \([0-9]+ lines\)$")

    def test_a_read_keeps_a_blank_line_after_its_output(self) -> None:
        with self.assertRaises(dbread.DatabaseReadError) as caught:
            dbread.database_exists(answering("1\n\n"), DB_ID, USER, DATABASE)

        self.assertEqual(str(caught.exception), "read R-exists failed: unexpected output (2 lines)")

    def test_applied_migrations_are_parsed_only_when_the_count_matches(self) -> None:
        def applied(output: str) -> frozenset[int]:
            answers = iter(["t\n", output])
            return dbread.applied_migrations(lambda argv: Result(0, next(answers), ""), DB_ID, USER, DATABASE)

        self.assertEqual(dbread.applied_migrations(answering("f\n"), DB_ID, USER, DATABASE), frozenset())
        self.assertEqual(applied("0:\n"), frozenset())
        self.assertEqual(applied("2:1000,2000\n"), frozenset({1000, 2000}))
        malformed = ("1:1e3\n", "1:-1\n", "1:1234567890123456\n", "1:1000\nextra\n")
        refused = {
            "3:1000,2000\n": "count 3 differs from 2 items",
            **{output: r"unexpected output \([0-9]+ lines\)" for output in malformed},
        }
        for output, reason in refused.items():
            with self.subTest(output=output):
                with self.assertRaisesRegex(dbread.DatabaseReadError, f"^read R-applied failed: {reason}$"):
                    applied(output)

    def test_the_session_read_counts_client_backends_only(self) -> None:
        self.assertIn("and backend_type = 'client backend'", dbread.sessions_sql(DATABASE))

    def test_a_name_outside_the_sql_name_alphabet_is_refused_before_it_reaches_sql(self) -> None:
        for build in (dbread.exists_sql, dbread.sessions_sql):
            with self.subTest(build.__name__):
                self.assertIn("'academy__restore'", build("academy__restore"))
                for name in ("x' or '1'='1", "Academy", "1academy", ""):
                    with self.assertRaisesRegex(dbread.SqlNameError, r"must match \^\[a-z_\]\[a-z0-9_\]\*\$$"):
                        build(name)


if __name__ == "__main__":
    unittest.main()
