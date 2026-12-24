import json
import os
import stat
import unittest
from collections.abc import Callable
from contextlib import AbstractContextManager, nullcontext
from unittest import mock

from academyvps.config import DEFAULTS, ORIGIN_CASE_FILE, ROOT_UID, RULES, VALUE_RULE_TEXT, is_valid_origin, load_config
from test_support.harness import CONFIG_PASSWORD, FULL_CONFIG, SECRET, ToolTestCase, host_rows

# #331's case file contract (its design 3.1): a JSON array whose rows are exactly {"input", "accepted": true, "host"}
# or {"input", "accepted": false, "rule"}.
CASE_INPUT_FIELD, CASE_ACCEPTED_FIELD, CASE_HOST_FIELD, CASE_RULE_FIELD = "input", "accepted", "host", "rule"
ACCEPTED_ROW_FIELDS = frozenset({CASE_INPUT_FIELD, CASE_ACCEPTED_FIELD, CASE_HOST_FIELD})
REFUSED_ROW_FIELDS = frozenset({CASE_INPUT_FIELD, CASE_ACCEPTED_FIELD, CASE_RULE_FIELD})
REPOSITORY_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
REFUSED_TEXT = "is refused (set by the tool or never kept at rest)"
UNSHOWN_KEY_TEXT = "(not shown: not an upper-case name before =)"
HIDDEN_KEYS = ("WORKSPACE_AGENT_API_KEY", "BETTER_AUTH_SECRET", "POSTGRES_PASSWORD", "SMTP_PASSWORD")
# The positional fields of os.stat_result, in order.
STAT_FIELDS = (
    "st_mode", "st_ino", "st_dev", "st_nlink", "st_uid", "st_gid", "st_size", "st_atime", "st_mtime", "st_ctime"
)


class ConfigTest(ToolTestCase):
    def assert_refused(self, message: str, hidden: str = "") -> None:
        """The run prints exactly one refusal, the given message, and no secret."""
        code, out, err = self.run_cli("check-config")
        self.assertEqual(code, 1, err)
        self.assertEqual(err, f"academy-vps: check-config refused: {message}\n")
        for value in (SECRET, CONFIG_PASSWORD, *([hidden] if hidden else [])):
            self.assertNotIn(value, out + err)
        self.assert_no_docker()

    def where(self, line_start: str) -> str:
        """path:line of the config line that starts with line_start (the last such line)."""
        with open(self.config_path, encoding="utf-8") as file:
            lines = file.read().split("\n")
        numbers = [number for number, line in enumerate(lines, start=1) if line.startswith(line_start)]
        return f"{self.config_path}:{numbers[-1]}"

    def lstat_reporting(self, path: str, **fields: int) -> AbstractContextManager[object]:
        """os.lstat(path) reports the given fields: another owner or a swapped file, which one process cannot make."""
        real_lstat = os.lstat

        def fake(target: str) -> os.stat_result:
            info = real_lstat(target)
            if target != path:
                return info
            return os.stat_result([fields.get(name, getattr(info, name)) for name in STAT_FIELDS])

        return mock.patch("os.lstat", fake)

    def test_a_value_breaking_its_rule_is_refused_by_that_rule_without_printing_the_value(self) -> None:
        # Each row breaks one clause and passes every other one, so deleting that clause turns the row red.
        os.mkdir(os.path.join(self.tmp, "x"), 0o700)
        port_ends = {"privileged": "1023", "above the TCP range": "65536", "with a leading zero": "03080"}
        origins = ("http://academy.example.com", "https://academy.example.com:443", "https://a.example.com:65536")
        rows: dict[str, tuple[dict[str, str | None], str]] = {
            **{
                f"{character!r} in a value": (
                    {"WORKSPACE_AGENT_API_KEY": f"agent-key{character}long-value"}, VALUE_RULE_TEXT
                )
                for character in ("$", '"', "'", "#", "\\", " ")
            },
            # Split on \v, the second half would replace the WEB_PORT line left out here and pass.
            "vertical tab in a value": (
                {"WEB_PORT": None, "WORKSPACE_AGENT_API_KEY": "agent-key-long-value\vWEB_PORT=3080"}, VALUE_RULE_TEXT
            ),
            "short secret": ({"BETTER_AUTH_SECRET": "s" * 31}, ""),
            "short password": ({"POSTGRES_PASSWORD": "P" * 31}, ""),
            "agent key of 15 characters": (
                {"WORKSPACE_AGENT_API_KEY": "canary-".ljust(15, "x")}, "must be at least 16 characters"
            ),
            "empty required value": ({"ACADEMY_PROXY_CONTAINER": ""}, ""),
            "empty public origin": ({"ACADEMY_PUBLIC_ORIGIN": ""}, ""),
            "option-like proxy container": ({"ACADEMY_PROXY_CONTAINER": "-x"}, ""),
            **{f"origin {origin}": ({"ACADEMY_PUBLIC_ORIGIN": origin}, "") for origin in origins},
            "origin under .localhost": ({"ACADEMY_PUBLIC_ORIGIN": "https://app.localhost"}, ""),
            "upper-case project": ({"ACADEMY_PROJECT": "Academy-vps"}, ""),
            "project academy": ({"ACADEMY_PROJECT": "academy"}, ""),
            "instance of 17 characters": ({"WORKSPACE_INSTANCE": "v" * 17}, ""),
            "instance local": ({"WORKSPACE_INSTANCE": "local"}, ""),
            "proxy address off loopback": ({"ACADEMY_PROXY_LOCAL_ADDRESS": "0.0.0.0:8443"}, ""),
            **{f"web port {title}": ({"WEB_PORT": port}, "") for title, port in port_ends.items()},
            **{f"smtp port {port}": ({"SMTP_PORT": port}, "") for port in ("0", "65536", "0587", "x")},
            "upper-case database user": ({"POSTGRES_USER": "Academy"}, ""),
            "database name of 55 characters": ({"POSTGRES_DB": "d" * 55}, ""),
            **{f"database {name}": ({"POSTGRES_DB": name}, "") for name in ("postgres", "template0", "template1")},
            **{f"database ending {end}": ({"POSTGRES_DB": f"academy{end}"}, "") for end in ("__old", "__restore")},
            "cpu not a plain number": ({"WORKSPACE_CPU_LIMIT": "1e0"}, ""),
            "cpu above the host count": ({"WORKSPACE_CPU_LIMIT": str((os.cpu_count() or 0) + 1)}, ""),
            "memory in gigabytes spelled gb": ({"WORKSPACE_MEMORY_LIMIT": "2gb"}, ""),
            "shell not an absolute path": ({"TERMINAL_SHELL": "bash"}, ""),
            "integer of 7 digits": ({"WORKSPACE_PIDS_LIMIT": "1234567"}, ""),
            # The two cent bounds pass the pattern, the shape rows pass the cent range.
            "budget 0.00": ({"WORKSPACE_MENTOR_BUDGET_USD": "0.00"}, ""),
            "budget 20.01": ({"WORKSPACE_MENTOR_BUDGET_USD": "20.01"}, ""),
            "budget with three decimals": ({"WORKSPACE_MENTOR_BUDGET_USD": "1.001"}, ""),
            "budget with a leading zero": ({"WORKSPACE_MENTOR_BUDGET_USD": "01"}, ""),
            "model of 65 characters": ({"WORKSPACE_MENTOR_MODEL": "m" * 65}, ""),
            "relative root": ({"ACADEMY_ROOT": "relative/root"}, ""),
            # x exists, so the path resolves to the backup dir and only the normalized-path clause refuses it.
            "backup dir with ..": ({"ACADEMY_BACKUP_DIR": os.path.join(self.tmp, "x", "..", "backups")}, ""),
            "backup dir with a . segment": ({"ACADEMY_BACKUP_DIR": os.path.join(self.tmp, ".", "backups")}, ""),
            "backup dir with a leading //": ({"ACADEMY_BACKUP_DIR": f"/{self.backups}"}, ""),
            # The path does not exist on disk, so a location check run after a refused value would print a second line.
            "backup dir with .. through a missing directory": (
                {"ACADEMY_BACKUP_DIR": os.path.join(self.tmp, "missing", "..", "backups")}, ""
            ),
        }
        for title, (overrides, text) in rows.items():
            key = next(key for key in overrides if overrides[key] is not None)
            with self.subTest(title):
                self.write_config(None, (), "\n", **overrides)
                hidden = overrides[key] or "" if key in HIDDEN_KEYS else ""
                self.assert_refused(f"{self.where(key + '=')}: {key} {text or RULES[key].text}", hidden)

    def test_a_cpu_limit_on_a_host_whose_cpu_count_is_unknown_is_refused(self) -> None:
        with mock.patch("os.cpu_count", return_value=None):
            key = "WORKSPACE_CPU_LIMIT"
            self.assert_refused(f"{self.where(key + '=')}: {key} {RULES[key].text}")

    def test_a_missing_required_key_is_refused_by_name(self) -> None:
        # ACADEMY_PUBLIC_ORIGIN is required also because web closes sign-up only while it is set (#574).
        writers: tuple[tuple[str, Callable[[], str]], ...] = (
            ("ACADEMY_PROXY_CONTAINER", lambda: self.write_config(ACADEMY_PROXY_CONTAINER=None)),
            ("ACADEMY_PUBLIC_ORIGIN", lambda: self.write_config(ACADEMY_PUBLIC_ORIGIN=None)),
        )
        for key, write_without_key in writers:
            with self.subTest(key):
                write_without_key()
                self.assert_refused(f"{self.config_path}: {key} is required")

    def test_a_malformed_line_is_refused_by_line_number_only(self) -> None:
        rows = {
            "duplicate key": ("WEB_PORT=3081", "3081", "WEB_PORT duplicates line {first}"),
            **{
                f"refused key {key}": (f"{key}=refusedsecret123", "refusedsecret123", f"{key} {REFUSED_TEXT}")
                for key in ("SEED_PASSWORD", "COMPOSE_PROJECT_NAME", "WEB_IMAGE_TAG", "WORKSPACE_SERVICE_IMAGE_TAG",
                            "WORKSPACE_IMAGE", "DB_PORT", "BETTER_AUTH_SECRETS", "DATABASE_URL")
            },
            "unknown key": ("WEB_PROT=3080", "", "unknown key WEB_PROT"),
            "token-only line": ("tokenonly0123456789secret", "tokenonly0123456789secret", "not a KEY=value line"),
            "lower-case key": ("leakedsecret=1", "leakedsecret", f"unknown key {UNSHOWN_KEY_TEXT}"),
            "exported key": ("export WEB_PORT=3080", "export", f"unknown key {UNSHOWN_KEY_TEXT}"),
        }
        for title, (line, hidden, text) in rows.items():
            with self.subTest(title):
                self.write_config(extra_lines=[line])
                first = self.where("WEB_PORT=3080").rpartition(":")[2]
                self.assert_refused(f"{self.where(line)}: {text.format(first=first)}", hidden)

    def test_a_file_that_others_can_read_or_redirect_is_refused(self) -> None:
        os.chmod(self.config_path, 0o640)
        self.assert_refused(f"{self.config_path} is open to group or others (mode must be 600)")
        os.chmod(self.config_path, 0o600)
        target = self.config_path
        self.config_path = os.path.join(self.cfg_dir, "link.env")
        os.symlink(target, self.config_path)
        self.assert_refused(f"{self.config_path} is not a regular file (a symlink is refused)")
        self.config_path = target
        os.chmod(self.cfg_dir, 0o777)
        self.addCleanup(os.chmod, self.cfg_dir, 0o700)
        self.assert_refused(
            f"{self.cfg_dir} must be a directory owned by the current user or root, not group/other-writable"
        )

    def test_a_config_file_that_is_missing_swapped_foreign_or_not_text_is_refused(self) -> None:
        binary = os.path.join(self.cfg_dir, "binary.env")
        with open(os.open(binary, os.O_WRONLY | os.O_CREAT, 0o600), "wb") as file:
            file.write(b"\xff\n")
        parent = f"{self.cfg_dir} must be a directory owned by the current user or root, not group/other-writable"
        another_user = os.geteuid() + 1
        rows: dict[str, tuple[str, AbstractContextManager[object], str]] = {
            "missing": (os.path.join(self.cfg_dir, "missing.env"), nullcontext(), "{path} does not exist"),
            "not UTF-8": (binary, nullcontext(), "{path} is not UTF-8"),
            "swapped for another file": (
                self.config_path,
                self.lstat_reporting(self.config_path, st_ino=os.lstat(self.config_path).st_ino + 1),
                "{path} changed while it was opened",
            ),
            # Python opens no directory as a file, so a device stands in for a non-regular file swapped in.
            "swapped for a device": (
                os.devnull,
                self.lstat_reporting(os.devnull, st_mode=stat.S_IFREG | 0o600),
                "{path} changed while it was opened",
            ),
            "owned by another user": (
                self.config_path,
                mock.patch("os.geteuid", return_value=another_user),
                "{path} is not owned by the current user",
            ),
            "parent owned by another user": (
                self.config_path, self.lstat_reporting(self.cfg_dir, st_uid=another_user), parent
            ),
            "parent not a directory": (
                self.config_path, self.lstat_reporting(self.cfg_dir, st_mode=stat.S_IFLNK | 0o700), parent
            ),
        }
        for title, (path, patch, message) in rows.items():
            with self.subTest(title), patch:
                self.config_path = path
                self.assert_refused(message.format(path=path))

    def test_a_config_inside_the_clone_or_the_backup_dir_is_refused(self) -> None:
        rows = (("inside root", self.root, "ACADEMY_ROOT"), ("inside backup dir", self.backups, "ACADEMY_BACKUP_DIR"))
        for title, directory, key in rows:
            with self.subTest(title):
                self.config_path = self.write_config(path=os.path.join(directory, "academy.env"))
                self.assert_refused(f"{self.config_path}: the config must not be inside {key}")

    def test_a_config_inside_a_root_or_backup_dir_reached_through_a_symlink_is_refused(self) -> None:
        os.mkdir(os.path.join(self.root, "sub"), 0o700)
        link = os.path.join(self.tmp, "link")
        os.symlink(self.tmp, link)
        rows = {
            "root named through the link": (
                os.path.join(self.root, "academy.env"), {"ACADEMY_ROOT": os.path.join(link, "root")}, "ACADEMY_ROOT"
            ),
            "config named through the link": (os.path.join(link, "root", "sub", "academy.env"), {}, "ACADEMY_ROOT"),
            "backup dir named through the link": (
                os.path.join(self.backups, "academy.env"),
                {"ACADEMY_BACKUP_DIR": os.path.join(link, "backups")},
                "ACADEMY_BACKUP_DIR",
            ),
        }
        for title, (path, overrides, key) in rows.items():
            with self.subTest(title):
                self.config_path = self.write_config(path, (), **overrides)
                self.assert_refused(f"{self.config_path}: the config must not be inside {key}")

    def test_a_backup_dir_inside_the_root_is_refused(self) -> None:
        inside = os.path.join(self.root, "backups")
        os.mkdir(inside, 0o700)
        self.write_config(ACADEMY_BACKUP_DIR=inside)
        self.assert_refused(f"{self.config_path}: ACADEMY_BACKUP_DIR must not be inside ACADEMY_ROOT")

    def test_a_backup_dir_that_is_missing_or_not_a_private_directory_of_this_user_is_refused(self) -> None:
        backup_file = os.path.join(self.tmp, "backup-file")
        os.close(os.open(backup_file, os.O_WRONLY | os.O_CREAT, 0o600))
        open_backups = os.path.join(self.tmp, "open-backups")
        os.mkdir(open_backups)
        os.chmod(open_backups, 0o755)
        private = "ACADEMY_BACKUP_DIR must be a directory owned by the current user, mode 700"
        missing = "ACADEMY_BACKUP_DIR does not exist (the runbook creates it)"
        rows: dict[str, tuple[str, AbstractContextManager[object], str]] = {
            "missing": (os.path.join(self.tmp, "missing"), nullcontext(), missing),
            "a regular file": (backup_file, nullcontext(), private),
            "open to others": (open_backups, nullcontext(), private),
            "owned by another user": (
                self.backups, self.lstat_reporting(self.backups, st_uid=os.geteuid() + 1), private
            ),
        }
        for title, (backup_dir, patch, message) in rows.items():
            with self.subTest(title), patch:
                self.write_config(ACADEMY_BACKUP_DIR=backup_dir)
                self.assert_refused(f"{self.config_path}: {message}")

    def test_check_config_reads_the_file_then_only_reads_docker(self) -> None:
        self.script(host_rows())

        code, out, err = self.run_cli("check-config")

        self.assertEqual((code, out, err), (0, "academy-vps: config OK\n", ""))
        self.assert_read_only()

    def test_the_test_config_sets_every_allowed_key(self) -> None:
        self.assertEqual(set(FULL_CONFIG) | {"ACADEMY_ROOT", "ACADEMY_BACKUP_DIR"}, set(RULES))

    def test_unusual_but_valid_configs_are_accepted_and_an_empty_optional_value_reads_the_default(self) -> None:
        rows: dict[str, tuple[dict[str, str | None], str, AbstractContextManager[object]]] = {
            "database named user": ({"POSTGRES_DB": "user"}, "\n", nullcontext()),
            "empty web port": ({"WEB_PORT": ""}, "\n", nullcontext()),
            "empty project": ({"ACADEMY_PROJECT": ""}, "\n", nullcontext()),
            "agent key of 16 characters": ({"WORKSPACE_AGENT_API_KEY": "canary-".ljust(16, "x")}, "\n", nullcontext()),
            **{
                f"budget {budget}": ({"WORKSPACE_MENTOR_BUDGET_USD": budget}, "\n", nullcontext())
                for budget in ("0.01", "20.00", "20")
            },
            "empty budget": ({"WORKSPACE_MENTOR_BUDGET_USD": ""}, "\n", nullcontext()),
            "model of 64 characters": ({"WORKSPACE_MENTOR_MODEL": "m" * 64}, "\n", nullcontext()),
            "lines ending in CRLF": ({}, "\r\n", nullcontext()),
            "config dir owned by root": ({}, "\n", self.lstat_reporting(self.cfg_dir, st_uid=ROOT_UID)),
        }
        for title, (overrides, line_end, patch) in rows.items():
            with self.subTest(title), patch:
                self.script(host_rows())
                self.write_config(None, (), line_end, **overrides)
                self.assertEqual(self.run_cli("check-config"), (0, "academy-vps: config OK\n", ""))
                self.assertEqual(load_config(self.config_path).project, DEFAULTS["ACADEMY_PROJECT"])


def _case_rows(path: str) -> list[tuple[str, bool]]:
    """The (input, accepted) pairs of the case file; a row of any other shape fails the test instead of being read."""
    with open(path, "rb") as file:
        rows: object = json.loads(file.read().decode("utf-8"))
    if not isinstance(rows, list) or not rows:
        raise AssertionError(f"{ORIGIN_CASE_FILE}: not a non-empty JSON array")
    pairs = []
    for position, row in enumerate(rows):
        accepted = row.get(CASE_ACCEPTED_FIELD) if isinstance(row, dict) else None
        expected_fields = ACCEPTED_ROW_FIELDS if accepted is True else REFUSED_ROW_FIELDS
        if (
            not isinstance(row, dict)
            or not isinstance(accepted, bool)
            or set(row) != expected_fields
            or not all(isinstance(row[field], str) for field in expected_fields - {CASE_ACCEPTED_FIELD})
        ):
            raise AssertionError(f"{ORIGIN_CASE_FILE}: row {position} has neither row shape of #331's contract")
        pairs.append((row[CASE_INPUT_FIELD], accepted))
    return pairs


class OriginCaseFileTest(unittest.TestCase):
    def test_python_origin_verdict_equals_the_web_case_file(self) -> None:
        path = os.path.join(REPOSITORY_ROOT, ORIGIN_CASE_FILE)
        if not os.path.exists(path):
            self.fail(f"{ORIGIN_CASE_FILE} missing: #332 needs #331's case file")
        for origin, accepted in _case_rows(path):
            with self.subTest(origin=origin):
                self.assertEqual(is_valid_origin(origin), accepted)


if __name__ == "__main__":
    unittest.main()
