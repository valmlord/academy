import contextlib
import fcntl
import http.server
import os
import re
import shlex
import socket
import ssl
import threading
import unittest
from datetime import UTC, datetime, timedelta

from academyvps import dbread, deploy, release, smoke, state, status
from academyvps.config import load_config
from academyvps.host import GIB, Statvfs
from academyvps.run import ENTRY_SCRIPT, Result, Runner
from academyvps.smoke import Fetch
from test_release import NOW, ReleaseTestCase
from test_restore import UNKNOWN_PART
from test_support.fixture import git
from test_support.harness import (
    DATABASE,
    DB_ID,
    DOCKER_ROOT,
    PROJECT,
    WEB_ID,
    Answer,
    Rows,
    answer,
    db_rows,
    host_rows,
    psql_read,
    statvfs_with_free,
)

WS_ID = "dddddddddddd"
OTHER_TREE = "0" * 40
COMPOSE_KEYS = ["HOME", "PATH", "WEB_IMAGE_TAG", "WORKSPACE_SERVICE_IMAGE_TAG"]
FORBIDDEN = ("academy_db-data", "academy-web:local", "academy-workspace-service:local", "-p academy ",
             "--project-name academy ")
RESTORED = "academy__restore"


def image_ls(name: str) -> list[str]:
    return ["image", "ls", "-q", "--filter", f"reference={name}"]


def label(name: str) -> list[str]:
    return ["image", "inspect", "--format", '{{index .Config.Labels "academy.image.context"}}', name]


class DeployTestCase(ReleaseTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.tool_dumps: set[str] = set()

    def run_cli(
        self,
        *argv: str,
        stdin: str = "",
        environ: dict[str, str] | None = None,
        statvfs: Statvfs | None = None,
        with_config: bool = True,
    ) -> tuple[int, str, str]:
        # The tool names a pre-deploy or pre-restore dump by the second, so a second deploy of one test in the same
        # second would find the first one's name taken. Dumps the previous run wrote go first; dumps a test made with make_dump stay.
        for name in self.tool_dumps:
            with contextlib.suppress(FileNotFoundError):
                os.remove(os.path.join(self.backups, name))
        before = set(os.listdir(self.backups))
        result = super().run_cli(*argv, stdin=stdin, environ=environ, statvfs=statvfs, with_config=with_config)
        written = set(os.listdir(self.backups)) - before
        self.tool_dumps = {name for name in written if name.startswith(("pre-deploy-", "pre-restore-"))}
        return result

    def release_dir(self, sha: str) -> str:
        return os.path.join(self.root, "releases", sha)

    def tree(self, sha: str) -> str:
        return git("-C", self.repo, "rev-parse", f"{sha}:images/workspace")

    def compose(self, sha: str, *command: str) -> list[str]:
        directory = self.release_dir(sha)
        return [
            "compose", "--project-name", PROJECT, "--project-directory", directory, "--env-file", self.config_path,
            "-f", f"{directory}/docker-compose.yml", "-f", f"{directory}/compose.vps.yaml", *command,
        ]  # fmt: skip

    def rows(self, sha: str, **faults: list[Answer] | None) -> Rows:
        tag = sha[:12]
        rows: Rows = {**host_rows(), **db_rows()}
        rows.update({
            "ws_ids": (
                ["ps", "-q", "--filter", "label=academy.workspace.managed=true",
                 "--filter", "label=academy.workspace.instance=vps"], [answer(WS_ID + "\n")],
            ),
            "web_image": (image_ls(f"academy-web:{tag}"), [answer()]),
            "service_image": (image_ls(f"academy-workspace-service:{tag}"), [answer()]),
            "r_image": (image_ls(f"academy-workspace:r-{tag}"), [answer("eeeeeeeeeeee\n")]),
            "r_label": (label(f"academy-workspace:r-{tag}"), [answer(self.tree(sha) + "\n")]),
            "dev_image": (image_ls("academy-workspace:dev"), [answer("ffffffffffff\n")]),
            "dev_label": (label("academy-workspace:dev"), [answer(OTHER_TREE + "\n")]),
            "compose": (["compose", "--project-name"], [answer()]),
            "tag": (["tag"], [answer()]),
            "project_ids": (
                ["ps", "-q", "--filter", f"label=com.docker.compose.project={PROJECT}"], [answer(f"{DB_ID}\n{WEB_ID}\n")]
            ),
            "port": (["port"], [answer("3000/tcp -> 127.0.0.1:3080\n")]),
            "image_id": (["image", "inspect", "--format", "{{.Id}}"], [answer("sha256:" + "1" * 64 + "\n")]),
            "restored_table": (psql_read(RESTORED, dbread.TABLE_SQL), [answer("t\n")]),
            "restored_applied": (psql_read(RESTORED, dbread.APPLIED_SQL), [answer("1:1000\n")]),
            "tags": (["image", "ls", "--format"], [answer()]),
            "image_rm": (["image", "rm"], [answer()]),
        })  # fmt: skip
        for name, answers in faults.items():
            if answers is None:
                del rows[name]
            else:
                rows[name] = (rows[name][0], answers)
        return rows

    def set_state(self, current: str | None, previous: str | None = None) -> None:
        os.makedirs(os.path.join(self.root, "state"), 0o700, exist_ok=True)
        records = [None if sha is None else state.Record(sha, "2026-12-01T00:00:00Z") for sha in (current, previous)]
        from academyvps.lock import acquire_lock

        held = acquire_lock(self.root, "test", NOW)
        state.write(held, self.root, state.State(*records))
        held.release()

    def argvs(self) -> list[list[str]]:
        return [entry.argv for entry in self.log()]

    def called(self, *prefix: str) -> bool:
        return bool(self.calls(*prefix))

    def build_log(self) -> list[str]:
        path = os.path.join(self.home, "build-workspace-image.log")
        if not os.path.exists(path):
            return []
        with open(path, encoding="utf-8") as file:
            return file.read().splitlines()

    def state_log(self, name: str) -> str:
        path = os.path.join(self.root, "state", name)
        if not os.path.exists(path):
            return ""
        with open(path, encoding="utf-8") as file:
            return file.read()

    def make_dumps(self) -> dict[int, str]:
        return {
            marker: self.make_dump(f"pre-deploy-2026120{day}T000000Z-m{marker}.dump")
            for day, marker in ((1, 1000), (2, 2000))
        }


class DeployTest(DeployTestCase):
    def test_a_deploy_runs_its_steps_in_order_and_records_the_release(self) -> None:
        y = self.origin.y
        self.script(self.rows(y))

        code, out, err = self.run_cli("deploy", y)

        self.assertEqual((code, err), (0, ""), out)
        self.assertTrue(out.endswith(f"academy-vps: deployed {y}\n"))
        self.assertEqual(re.findall(r"^academy-vps: (C[0-9]+ .*)$", out, re.M), [
            "C1 worktree", "C2 stop workspaces", "C3 build web", "C3 build workspace", "C4 stop web",
            "C5 stop workspaces", "C6 start db", "C7 db reads", "C8 schema guard", "C8 pre-deploy dump", "C9 retag :dev",
            "C10 compose up", "C11 smoke", "C12 state",
        ])
        self.assert_order(
            ["ps", "-q", "--filter", "label=academy.workspace.managed=true"],
            self.compose(y, "build", "web"),
            self.compose(y, "build", "workspace"),
            ["stop", WEB_ID],
            self.compose(y, "up", "-d", "--wait", "--wait-timeout", "120", "--no-deps", "db"),
            psql_read("postgres", dbread.sessions_sql(DATABASE)),
            ["exec", DB_ID, "pg_dump"],
            ["tag", f"academy-workspace:r-{y[:12]}", "academy-workspace:dev"],
        )
        argvs = self.argvs()
        up = argvs.index(self.compose(y, "up", "-d", "--wait", "--wait-timeout", "300", "--remove-orphans"))
        self.assertEqual(argvs[up - 1], ["tag", f"academy-workspace:r-{y[:12]}", "academy-workspace:dev"])
        self.assertEqual(len(self.calls("stop", WS_ID)), 2)
        for entry in self.calls("compose", "--project-name"):
            self.assertEqual(entry.env_keys, COMPOSE_KEYS)
        self.assertFalse(any(word in " ".join(argv) for argv in argvs for word in FORBIDDEN))
        loaded = state.load(self.root).current
        self.assertEqual(loaded.sha if loaded else None, y)
        self.assertTrue(os.path.isdir(self.release_dir(y)))

    def test_the_images_are_built_only_when_absent_and_the_workspace_image_by_its_label(self) -> None:
        x, y = self.origin.x, self.origin.y
        r_tag, built = f"academy-workspace:r-{y[:12]}", "academy-workspace:dev"
        tree = self.tree(y)
        rows: dict[str, tuple[dict[str, list[Answer]], bool, bool, list[str]]] = {
            "all present": (
                {"web_image": [answer("1" * 12 + "\n")], "service_image": [answer("2" * 12 + "\n")]}, False, False, []
            ),
            ":dev has the tree": (
                {"r_image": [answer()], "dev_label": [answer(tree + "\n")]}, True, True, []
            ),
            # The same tree as the current release X: only the label can tell that :dev is another image.
            ":dev has another tree": ({"r_image": [answer()]}, True, False, [r_tag]),
            ":r- has another tree": ({"r_label": [answer(OTHER_TREE + "\n"), answer(tree + "\n")]}, True, False, [r_tag]),
            ":dev absent": (
                {"r_image": [answer()], "dev_image": [answer()], "dev_label": [answer(tree + "\n")]}, True, False, [r_tag]
            ),
        }
        for title, (faults, compose_build, retag, script_calls) in rows.items():
            with self.subTest(title):
                self.set_state(x)
                self.script(self.rows(y, **faults))
                if os.path.exists(os.path.join(self.home, "build-workspace-image.log")):
                    os.unlink(os.path.join(self.home, "build-workspace-image.log"))

                code, out, err = self.run_cli("deploy", y)

                self.assertEqual(code, 0, err)
                self.assertEqual(self.called(*self.compose(y, "build")), compose_build)
                self.assertEqual(self.called("tag", built, r_tag), retag)
                self.assertEqual(self.build_log(), script_calls)
                self.assertEqual("\n$ bash " in self.state_log("deploy.log"), bool(script_calls))

    def test_a_failed_workspace_image_build_names_its_cause_and_log_and_reads_no_label(self) -> None:
        y = self.origin.y
        r_tag = f"academy-workspace:r-{y[:12]}"
        self.script(self.rows(y, r_image=[answer()]))
        with open(os.path.join(self.home, "build-workspace-image.exit"), "w", encoding="utf-8") as exit_code:
            exit_code.write("3\n")

        code, out, err = self.run_cli("deploy", y)

        log = os.path.join(self.root, "state", "deploy.log")
        self.assertEqual(code, 1)
        self.assertIn(f"FAILED at C3 workspace image: build-workspace-image.sh exited 3: build-workspace-image: stub"
                      f" failed with 3; full output: {log}\n", err)
        self.assertFalse(self.called(*label(r_tag)) or self.called("stop", WEB_ID))

    def test_a_built_workspace_image_without_the_release_tree_fails_before_web_stops(self) -> None:
        y = self.origin.y
        self.script(self.rows(y, r_image=[answer()], r_label=[answer(OTHER_TREE + "\n")]))

        code, out, err = self.run_cli("deploy", y)

        self.assertEqual(code, 1)
        self.assertIn(f"FAILED at C3 workspace image: academy-workspace:r-{y[:12]} is not labelled", err)
        self.assertFalse(self.called("stop", WEB_ID))

    def test_a_failed_build_or_smoke_records_nothing_and_prints_the_way_back(self) -> None:
        x, y = self.origin.x, self.origin.y
        status = shlex.join(["python3", "-I", ENTRY_SCRIPT, "--config", self.config_path, "status"])
        back = shlex.join(["python3", "-I", ENTRY_SCRIPT, "--config", self.config_path, "deploy", x])
        for title, step in (("build", "C3 build web"), ("smoke", "C11 smoke")):
            with self.subTest(title):
                self.set_state(x)
                cause = f" Image academy-web:{y[:12]} Building\n#9 ERROR: no space\nfailed to solve: no space\n\n"
                faults = {"compose_build": [answer(stderr=cause, exit=1)]} if title == "build" else {}
                rows = self.rows(y)
                if faults:
                    rows["compose_build"] = (self.compose(y, "build", "web"), faults["compose_build"])
                self.script(rows)
                self.fetch = (lambda *args: (502, None)) if title == "smoke" else self.fetch
                with open(os.path.join(self.root, "state", "deploy.log"), "w", encoding="utf-8") as stale:
                    stale.write("stale line of an earlier run\n")

                code, out, err = self.run_cli("deploy", y)

                lines = err.splitlines()
                self.assertEqual(code, 1)
                self.assertTrue(lines[0].startswith(f"academy-vps: deploy {y} FAILED at {step}: "), lines[0])
                self.assertEqual(lines[1], "academy-vps: nothing was undone; the stack is as that step left it and"
                                 f" web may be stopped (see: {status})")
                self.assertIn(f"the current release (main before the first deploy): {back}; if the database", lines[2])
                self.assertNotIn(".dump", lines[2])
                self.assertEqual(state.load(self.root).current.sha, x)  # type: ignore[union-attr]
                if title == "build":
                    self.assertFalse(self.called("stop", WEB_ID) or self.called("tag", f"academy-workspace:r-{y[:12]}"))
                    log = os.path.join(self.root, "state", "deploy.log")
                    self.assertTrue(lines[0].endswith(f": failed to solve: no space; full output: {log}"), lines[0])
                    self.assertIn(f"academy-vps: build and compose output goes to {log}\n", out)
                    self.assertIn(f"academy-vps: {step}\n", out)
                    self.assertIn(f" Image academy-web:{y[:12]} Building", self.state_log("deploy.log"))
                    self.assertNotIn("stale line", self.state_log("deploy.log"))
                    written = self.state_log("deploy.log")
                    self.assertLess(written.index("$ docker compose"), written.index(" Image academy-web"))

    def test_a_logged_step_that_printed_nothing_says_so_and_names_its_log(self) -> None:
        y = self.origin.y
        rows = self.rows(y)
        rows["compose_build"] = (self.compose(y, "build", "web"), [answer(exit=1)])
        self.script(rows)

        code, out, err = self.run_cli("deploy", y)

        log = os.path.join(self.root, "state", "deploy.log")
        self.assertIn(f"compose build web exited 1: the command printed nothing; full output: {log}\n", err)

    def test_a_logged_child_that_printed_nothing_still_names_its_log(self) -> None:
        self.assertEqual(Result(1, "", "\n", "/l").failure_detail(), "the command printed nothing; full output: /l")

    def test_a_daemon_error_in_phase_b_refuses_with_reads_only(self) -> None:
        y = self.origin.y
        self.script(self.rows(y, web_image=[answer(stderr="daemon error\n", exit=1)]))

        code, out, err = self.run_cli("deploy", y)

        self.assertEqual((code, err), (1, "academy-vps: deploy refused: read R-images failed: exit 1: daemon error\n"))
        self.assert_read_only()

    def test_a_proxy_that_is_not_host_networked_refuses_the_deploy_in_phase_b(self) -> None:
        self.script(self.rows(self.origin.y, proxy=[answer("bridge\n")]))

        code, out, err = self.run_cli("deploy", self.origin.y)

        self.assertEqual(code, 1)
        self.assertIn("academy-vps: deploy refused: proxy container ", err)
        self.assertIn(" uses network mode bridge, not host;", err)
        self.assert_read_only()

    def test_a_ref_outside_main_is_refused_before_docker(self) -> None:
        rows = {
            "v1.0": "'v1.0' is neither main nor a full 40-character commit id",
            self.origin.evil: f"{self.origin.evil} is not on refs/remotes/origin/main",
        }
        for ref, reason in rows.items():
            with self.subTest(ref):
                code, out, err = self.run_cli("deploy", ref)

                self.assertEqual((code, err), (1, f"academy-vps: deploy refused: {reason}\n"))
                self.assert_no_docker()

    def test_a_failed_fetch_refuses_the_deploy_before_docker(self) -> None:
        git("-C", self.repo, "remote", "set-url", "origin", os.path.join(self.tmp, "gone"))

        code, out, err = self.run_cli("deploy", "main")

        self.assertEqual(code, 1)
        self.assertTrue(err.startswith("academy-vps: deploy refused: fetch failed: "), err)
        self.assertIn("; rollback works without the network\n", err)
        self.assert_no_docker()

    def test_phase_b_refuses_two_db_containers_and_says_when_db_is_stopped(self) -> None:
        y = self.origin.y
        rows = {
            "two db containers": ({"db_ids": [answer(f"{DB_ID}\n{WS_ID}\n")]}, 1),
            "db stopped": ({"running": [answer("false\n"), answer("true\n")]}, 0),
        }
        for title, (faults, expected) in rows.items():
            with self.subTest(title):
                self.script(self.rows(y, **faults))

                code, out, err = self.run_cli("deploy", y)

                self.assertEqual(code, expected, err)
                if expected:
                    self.assertEqual(err, f"academy-vps: deploy refused: 2 db containers for project {PROJECT}\n")
                else:
                    self.assertIn("academy-vps: db is not running; the schema guard runs after db starts\n", out)

    def test_the_build_floor_applies_only_when_something_is_built(self) -> None:
        y, present = self.origin.y, [answer("cccccccccccc\n")]
        keep = {"web_image": present, "service_image": present}
        rows = {
            "nothing to build": (keep, 0),
            "web": ({"service_image": present}, 1),
            "service": ({"web_image": present}, 1),
            "workspace image": ({**keep, "r_image": [answer()]}, 1),
        }
        low = statvfs_with_free(100 * GIB, {DOCKER_ROOT: 10 * GIB - 1})
        for title, (faults, expected) in rows.items():
            with self.subTest(title):
                self.script(self.rows(y, **faults))

                code, out, err = self.run_cli("deploy", y, statvfs=low)

                self.assertEqual(code, expected, err)
                if expected:
                    self.assertIn(f"deploy refused: free space under {DOCKER_ROOT} is 10239 MiB", err)

    def test_a_release_without_an_images_workspace_tree_is_refused_in_phase_b(self) -> None:
        p = self.origin.p
        directory = self.release_dir(p)
        target = deploy.Deploy("deploy", load_config(self.config_path), release.Release(p, directory, frozenset({1000}), False),
                               state.State(), None, -1, str)
        self.script(self.rows(self.origin.y, db_ids=[answer()]))

        with self.assertRaisesRegex(deploy.DeployRefusedError, f"^{p} has no images/workspace tree$"):
            deploy.phase_b(target, Runner(self.environ()), self.statvfs, lambda line: None)

    def test_a_smoke_check_that_any_answer_fails_fails_the_deploy(self) -> None:
        y = self.origin.y
        origin = "https://academy.example.com"

        def answering(web: int = 200, proxy: int = 200, location: str | None = f"{origin}/sign-in") -> Fetch:
            def fetch(address: str, port: int, server_name: str | None, host: str, path: str) -> tuple[int, str | None]:
                self.assertEqual(server_name, None if port == 3080 else "academy.example.com")
                if server_name is None:
                    return web, None
                return (307, location) if path == "/" else (proxy, None)
            return fetch

        rows = {
            "web": (answering(web=500), {}, "web /sign-in answered 500, expected 200"),
            "proxy": (answering(proxy=502), {}, "the proxy's /sign-in answered 502, expected 200"),
            "redirect": (answering(location="https://elsewhere/"), {},
                         f"the proxy's / answered 307, expected 307 to {origin}/sign-in"),
            "no location": (answering(location=None), {}, f"the proxy's / answered 307, expected 307 to {origin}/sign-in"),
            "port": (answering(), {"port": [answer("3000/tcp -> 0.0.0.0:3080\n")]},
                     f"container {DB_ID} publishes a port on an address other than 127.0.0.1"),
            "dev image": (answering(), {"image_id": [answer("sha256:" + "1" * 64 + "\n"), answer("sha256:" + "2" * 64 + "\n")]},
                          f"academy-workspace:dev is not academy-workspace:r-{y[:12]}"),
        }
        for title, (fetch, faults, reason) in rows.items():
            with self.subTest(title):
                self.script(self.rows(y, **faults))
                self.fetch = fetch

                code, out, err = self.run_cli("deploy", y)

                self.assertIn(f"academy-vps: deploy {y} FAILED at C11 smoke: {reason}\n", err)


class FetchTest(unittest.TestCase):
    """smoke.fetch against a local server: the tests above pass their own Fetch, so only this reaches a socket."""

    def setUp(self) -> None:
        seen: list[tuple[str, str | None]] = []

        class Handler(http.server.BaseHTTPRequestHandler):
            # A client that never finishes its request must not keep shutdown() waiting in tearDown.
            timeout = 5

            def do_GET(self) -> None:
                seen.append((self.path, self.headers.get("Host")))
                self.send_response(smoke.TEMPORARY_REDIRECT)
                self.send_header("Location", "https://example.test/login")
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, format: str, *args: object) -> None:
                pass

        self.seen = seen
        self.server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.port = self.server.server_address[1]

    def test_plain_http_sends_the_host_header_and_returns_status_and_location(self) -> None:
        got = smoke.fetch("127.0.0.1", self.port, None, "example.test", "/dashboard")

        self.assertEqual(got, (307, "https://example.test/login"))
        self.assertEqual(self.seen, [("/dashboard", "example.test")])

    def test_tls_with_a_server_name_refuses_a_peer_that_does_not_speak_tls(self) -> None:
        # A raw peer answers plain text at once: the HTTP server above would wait for a newline the ClientHello
        # may not hold, and the client would then time out instead of failing the handshake.
        listener = socket.create_server(("127.0.0.1", 0))
        self.addCleanup(listener.close)

        def answer_plain_text() -> None:
            peer, _ = listener.accept()
            with peer:
                peer.settimeout(5)
                peer.recv(1)
                peer.sendall(b"HTTP/1.1 400 Bad Request\r\n\r\n")
                peer.shutdown(socket.SHUT_WR)
                # The client drops the connection on the failed handshake with its own bytes still unread here.
                with contextlib.suppress(ConnectionResetError):
                    while peer.recv(4096):
                        pass

        thread = threading.Thread(target=answer_plain_text, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 10)

        with self.assertRaises(ssl.SSLError):
            smoke.fetch("127.0.0.1", listener.getsockname()[1], "example.test", "example.test", "/")


class GuardRowsTest(DeployTestCase):
    def restore_command(self, command: list[str], path: str) -> str:
        return shlex.join(["python3", "-I", ENTRY_SCRIPT, "--config", self.config_path, *command, "--restore-db", path])

    def test_a_database_ahead_of_the_release_is_refused_in_phase_b_with_the_dumps_it_can_run_on(self) -> None:
        x = self.origin.x
        dumps = self.make_dumps()
        self.script(self.rows(x))

        code, out, err = self.run_cli("deploy", x)

        self.assertEqual(err.splitlines(), [
            f"academy-vps: deploy refused: the database holds migrations that {x} does not have (newest missing:"
            " 2000); older code on a newer schema is not supported",
            f"academy-vps: deploy a commit that has them, or restore a dump this commit can run on: {dumps[1000]}",
            f"academy-vps: to restore the newest of them: {self.restore_command(['deploy', x], dumps[1000])}",
        ])
        self.assertEqual(code, 1)
        self.assert_read_only()

    def test_a_database_a_failed_deploy_migrated_refuses_the_current_release(self) -> None:
        y = self.origin.y
        self.set_state(y)
        self.script(self.rows(y, applied=[answer("3:1000,2000,3000\n")]))

        code, out, err = self.run_cli("deploy", y)

        self.assertIn("(newest missing: 3000)", err)
        self.assert_read_only()

    def test_a_missing_database_or_a_failed_read_refuses_in_phase_b(self) -> None:
        y = self.origin.y
        dumps = self.make_dumps()
        rows = {
            "missing": ({"exists": [answer("0\n")]}, f"the database {DATABASE} does not exist in db container {DB_ID}"),
            "read error": ({"applied": [answer(stderr="boom\n", exit=1)]}, "read R-applied failed: exit 1: boom"),
        }
        for title, (faults, reason) in rows.items():
            with self.subTest(title):
                self.script(self.rows(y, **faults))

                code, out, err = self.run_cli("deploy", y)

                lines = err.splitlines()
                self.assertEqual((code, lines[0]), (1, f"academy-vps: deploy refused: {reason}"))
                if title == "missing":
                    self.assertEqual(lines[2], "academy-vps: to restore the newest of them: "
                                     + self.restore_command(["deploy", y], dumps[2000]))
                self.assert_read_only()

    def assert_failed_before_start(self, err: str, sha: str, step: str) -> None:
        self.assertTrue(err.startswith(f"academy-vps: deploy {sha} FAILED at {step}: "), err)
        self.assertFalse(self.called("tag", f"academy-workspace:r-{sha[:12]}", "academy-workspace:dev"))
        self.assertFalse(self.called(*self.compose(sha, "up", "-d", "--wait", "--wait-timeout", "300")))

    def test_the_deciding_guard_reads_after_web_is_stopped(self) -> None:
        y = self.origin.y
        dumps = self.make_dumps()
        ahead = [answer("2:1000,2000\n"), answer("3:1000,2000,3000\n")]
        rows = {
            "a stopped web migrated after phase B": {"applied": ahead},
            "db container gone in phase B, volume ahead": {
                "db_ids": [answer(), answer(DB_ID + "\n")], "applied": [answer("3:1000,2000,3000\n")]
            },
        }
        for title, faults in rows.items():
            with self.subTest(title):
                self.script(self.rows(y, **faults))

                code, out, err = self.run_cli("deploy", y)

                self.assertEqual(code, 1)
                self.assert_failed_before_start(err, y, "C8 schema guard")
                self.assertIn("(newest missing: 3000)", err)
                self.assertIn(
                    "academy-vps: deploy a commit that has them, or restore a dump this commit can run on:"
                    f" {dumps[2000]}, {dumps[1000]}\nacademy-vps: to restore the newest of them:"
                    f" {self.restore_command(['deploy', y], dumps[2000])}\n", err)
                applied = [i for i, argv in enumerate(self.argvs()) if argv == psql_read(DATABASE, dbread.APPLIED_SQL)]
                self.assertGreater(applied[-1], self.argvs().index(["stop", WEB_ID]))
                self.assertFalse(self.called("exec", DB_ID, "pg_dump"))

    def test_a_restore_db_deploy_that_fails_at_or_after_its_swap_prints_the_database_state(self) -> None:
        x, dump = self.origin.x, self.make_dump()
        up = self.compose(x, "up", "-d", "--wait", "--wait-timeout", "300")
        rows = {
            "up fails after the swap": ("up", up, 1, "academy-vps: database academy is the restored one"),
            "swap result unknown": ("swap", ["exec", DB_ID, "psql", "-X", "-q"], 2, f"academy-vps: {UNKNOWN_PART}"),
        }
        for title, (name, argv, exit, state_line) in rows.items():
            with self.subTest(title):
                rows_of_run = self.rows(x, restored_applied=[answer("1:1000\n")])
                rows_of_run[name] = (argv, [answer(stderr="connection lost\n", exit=exit)])
                self.script(rows_of_run)

                code, out, err = self.run_cli("deploy", x, "--restore-db", dump, "--yes")

                self.assertEqual(code, 1)
                self.assertEqual(err.splitlines()[1], state_line, err)

    def test_another_session_on_the_database_fails_before_the_guard_reads(self) -> None:
        y = self.origin.y
        self.script(self.rows(y, quiet=[answer("1\n")]))

        code, out, err = self.run_cli("deploy", y)

        self.assert_failed_before_start(err, y, "C7 db reads")
        self.assertIn("1 other sessions are connected to database academy", err)
        self.assertEqual(len(self.calls(*psql_read("postgres", dbread.sessions_sql(DATABASE)))), 1)
        self.assertEqual(len(self.calls(*psql_read(DATABASE, dbread.APPLIED_SQL))), 1)
        self.assertFalse(self.called("exec", DB_ID, "pg_dump"))

    def test_a_db_that_compose_up_did_not_leave_running_fails_at_the_db_reads_with_its_condition(self) -> None:
        y = self.origin.y
        rows = {
            "no container": ({"db_ids": [answer(), answer()]}, "expected one db container after compose up db, found 0"),
            "stopped": ({"running": [answer("false\n")]}, f"db container {DB_ID} is not running after compose up db"),
        }
        for title, (faults, reason) in rows.items():
            with self.subTest(title):
                self.script(self.rows(y, **faults))

                code, out, err = self.run_cli("deploy", y)

                self.assertIn(f"FAILED at C7 db reads: {reason}\n", err)

    def test_a_first_deploy_starts_db_and_reads_an_empty_database(self) -> None:
        y = self.origin.y
        self.script(self.rows(y, db_ids=[answer(), answer(DB_ID + "\n")], table=[answer("f\n")], tables=[answer("0\n")]))

        code, out, err = self.run_cli("deploy", y)

        self.assertEqual(code, 0, err)
        self.assertIn("academy-vps: db is not running; the schema guard runs after db starts", out)
        self.assertIn("academy-vps: pre-deploy dump skipped: the database has no table", out)

    def test_a_restore_db_deploy_checks_the_restored_database_before_its_swap(self) -> None:
        x = self.origin.x
        dumps = self.make_dumps()
        swap = ["exec", DB_ID, "psql", "-X", "-q"]
        for title, restored in (("runs on it", "1:1000\n"), ("ahead of it", "2:1000,2000\n")):
            with self.subTest(title):
                self.script(self.rows(x, restored_applied=[answer(restored)]))

                code, out, err = self.run_cli("deploy", x, "--restore-db", dumps[1000], stdin="restore\n")

                self.assertIn(f"academy-vps: deploy stops web, replaces database academy with {dumps[1000]}, then starts"
                              " the release; type restore to go on: ", out)
                self.assertEqual(len(self.calls(*psql_read("postgres", dbread.sessions_sql(DATABASE)))), 1)
                self.assert_order(
                    ["stop", WEB_ID], self.compose(x, "up", "-d", "--wait", "--wait-timeout", "120"),
                    psql_read("postgres", dbread.sessions_sql(DATABASE)), ["exec", DB_ID, "pg_dump"],
                    ["exec", "-i", DB_ID, "pg_restore", "-U", "academy", "-d", RESTORED],
                    psql_read(RESTORED, dbread.APPLIED_SQL),
                )
                self.assertFalse(any(argv[0] == "start" for argv in self.argvs()))
                if title == "runs on it":
                    self.assertEqual(code, 0, err)
                    self.assert_order(psql_read(RESTORED, dbread.APPLIED_SQL), swap, ["tag"])
                    self.assertFalse(any("pre-deploy" in " ".join(argv) for argv in self.argvs()))
                else:
                    self.assertEqual(code, 1)
                    self.assertIn("the restored database holds migrations", err)
                    self.assertFalse(self.called(*swap))
                    self.assert_failed_before_start(err, x, "check")


    def test_a_restore_db_deploy_below_the_docker_root_floor_of_restore_never_restores(self) -> None:
        x, present, dump = self.origin.x, [answer("cccccccccccc\n")], self.make_dump()
        floor = f"free space under {DOCKER_ROOT} is 2047 MiB, below the floor of 2048 MiB"
        rows = {
            "db running: refused in phase B": ({}, f"academy-vps: deploy refused: {floor}\n"),
            "fresh host: fails at C8": ({"db_ids": [answer(), answer(DB_ID + "\n")]}, f"FAILED at C8 schema guard: {floor}"),
        }
        for title, (faults, expected) in rows.items():
            with self.subTest(title):
                self.script(self.rows(x, web_image=present, service_image=present, **faults))
                full = statvfs_with_free(100 * GIB, {DOCKER_ROOT: 2 * GIB - 1})

                code, out, err = self.run_cli("deploy", x, "--restore-db", dump, "--yes", statvfs=full)

                self.assertEqual(code, 1)
                self.assertIn(expected, err)
                self.assertFalse(self.called("exec", "-i", DB_ID, "pg_restore", "-U", "academy", "-d"))


class RollbackTest(DeployTestCase):
    def test_a_rollback_without_previous_is_refused_before_docker(self) -> None:
        self.set_state(self.origin.y)

        code, out, err = self.run_cli("rollback")

        printed = shlex.join(["python3", "-I", ENTRY_SCRIPT, "--config", self.config_path, "deploy", "main"])
        self.assertEqual(err, f"academy-vps: rollback refused: no previous release; deploy a commit instead: {printed}\n")
        self.assert_no_docker()

    def test_a_rollback_deploys_previous_without_fetching_and_swaps_the_records(self) -> None:
        x, y = self.origin.x, self.origin.y
        self.set_state(y, x)
        git("-C", self.repo, "remote", "set-url", "origin", os.path.join(self.tmp, "gone"))
        self.script(self.rows(x, applied=[answer("1:1000\n")]))

        code, out, err = self.run_cli("rollback")

        self.assertEqual((code, err), (0, ""))
        self.assertTrue(self.called(*self.compose(x, "up", "-d", "--wait", "--wait-timeout", "300")))
        loaded = state.load(self.root)
        self.assertEqual((loaded.current.sha, loaded.previous.sha), (x, y))  # type: ignore[union-attr]


class PrintedCommandTest(DeployTestCase):
    def test_every_printed_tool_command_passes_phase_a_as_printed(self) -> None:
        x, y = self.origin.x, self.origin.y
        dumps = self.make_dumps()
        self.script(self.rows(x))
        text = self.run_cli("deploy", x)[2]
        self.script(self.rows(y, exists=[answer("0\n")]))
        text += self.run_cli("deploy", y)[2]
        self.set_state(x)
        self.script(self.rows(y))
        self.fetch = lambda *args: (502, None)
        text += self.run_cli("deploy", y)[2]
        self.set_state(y)
        text += self.run_cli("rollback")[2]
        # Guard refusal x2, failure lines 2 and 3, the rollback refusal; no printed path holds ";" or ")".
        printed = [command.strip() for command in re.findall(r"python3 -I [^;)\n]*", text)]
        self.assertEqual(len(printed), 5, printed)
        self.assertIn(dumps[1000], printed[0])
        for command in printed:
            with self.subTest(command):
                words = shlex.split(command)
                self.assertEqual(words[:5], ["python3", "-I", ENTRY_SCRIPT, "--config", self.config_path])
                # status reads every section and refuses nothing, so every Docker read fails for it.
                prefix = [] if words[5] == "status" else ["version"]
                self.script({"version": (prefix, [answer(stderr="refused by the test\n", exit=1)])})

                code, out, err = self.run_cli(*words[3:], stdin="restore\n", with_config=False)

                if words[5] == "status":
                    self.assertEqual(code, 0, err)
                else:
                    self.assertEqual(err, f"academy-vps: {words[5]} refused: read R-version failed: exit 1:"
                                     " refused by the test\n")


class StatusTest(DeployTestCase):
    def test_status_prints_state_and_dumps_when_docker_is_unreachable(self) -> None:
        x, y = self.origin.x, self.origin.y
        self.set_state(y, x)
        dumps = self.make_dumps()
        self.script({"any": ([], [answer(stderr="Cannot connect\n", exit=1)])})

        code, out, err = self.run_cli("status")

        self.assertEqual(code, 0)
        self.assertIn(f"academy-vps: current {y} deployed 2026-12-01T00:00:00Z\n", out)
        self.assertIn(f"academy-vps: previous {x} deployed", out)
        self.assertIn(f"academy-vps: dump pre-deploy {dumps[2000]} (", out)
        self.assertIn("academy-vps: status: containers: docker ps exited 1: Cannot connect", out)
        self.assertIn("academy-vps: status: proxy: cannot inspect proxy container caddy-internal", out)
        self.assertIn("academy-vps: WARNING: no daily dump in the last 26 h", out)
        self.assertIn("academy-vps: lock free", out)

    def dump_hours_old(self, hours: int) -> str:
        stamp = datetime.now(UTC) - timedelta(hours=hours)
        return self.make_dump(f"daily-{stamp:%Y%m%dT%H%M%SZ}-m2000.dump")

    def test_status_prints_every_section_of_a_running_stack_and_who_holds_the_lock(self) -> None:
        x, y, y2 = self.origin.x, self.origin.y, self.origin.y2
        self.set_state(y, x)
        for name in (y2, "scratch"):
            os.makedirs(os.path.join(self.root, "releases", name))
        self.dump_hours_old(1)
        for name in (".daily-x.dump.partial", "notes.partial", ".hidden"):
            open(os.path.join(self.backups, name), "w").close()
        self.script({
            **host_rows(),
            "ps": (["ps", "-a"], [answer("academy-vps-db-1 running (Up 1 hour) 5432/tcp\n")]),
            "tags": (["image", "ls", "--format"], [answer(f"academy-web:{y2[:12]}\n")]),
        })
        expected = [
            "academy-vps: container academy-vps-db-1 running (Up 1 hour) 5432/tcp",
            "academy-vps: proxy container caddy-internal uses network mode host",
            f"academy-vps: leftover partial dump {os.path.join(self.backups, '.daily-x.dump.partial')} (a killed backup;"
            " delete it by hand)",
            f"academy-vps: free under {self.backups}: 100 GiB",
            f"academy-vps: outside current and previous: {self.release_dir(y2)}",
            f"academy-vps: outside current and previous: academy-web:{y2[:12]}",
        ]
        for holder, line in ((None, "lock free"), ("deploy 1 2026-12-04T00:00:00Z", "lock held by deploy 1 2026-12-04T00:00:00Z"),
                             ("", "lock held by holder unknown")):
            with self.subTest(line):
                fd = os.open(os.path.join(self.root, "state", "lock"), os.O_RDWR | os.O_TRUNC)
                try:
                    if holder is not None:
                        os.write(fd, holder.encode())
                        fcntl.flock(fd, fcntl.LOCK_EX)

                    code, out, err = self.run_cli("status")
                finally:
                    os.close(fd)

                lines = out.splitlines()
                self.assertEqual([line for line in lines if not line.startswith(("academy-vps: current",
                                  "academy-vps: previous", "academy-vps: dump", "academy-vps: lock"))], expected)
                self.assertIn(f"academy-vps: {line}", lines)
        with self.subTest("no lock file yet"):
            os.remove(os.path.join(self.root, "state", "lock"))

            code, out, err = self.run_cli("status")

            self.assertIn("academy-vps: lock free", out.splitlines())

    def test_status_warns_of_an_old_daily_dump_an_empty_stack_and_an_unreadable_state_file(self) -> None:
        self.dump_hours_old(30)
        os.makedirs(state.state_path(self.root))
        self.script({**host_rows(), "ps": (["ps", "-a"], [answer()]), "tags": (["image", "ls"], [answer()])})

        code, out, err = self.run_cli("status")

        self.assertIn("academy-vps: container (none)\n", out)
        self.assertIn("academy-vps: WARNING: no daily dump in the last 26 h", out)
        self.assertIn("academy-vps: status: state: ", out)
        self.assertIn("academy-vps: status: leftovers: ", out)
        self.assertIn(f"state file {state.state_path(self.root)} invalid: file: unreadable, so no release is known kept\n",
                      out)


    def test_the_daily_dump_warning_starts_only_past_26_hours(self) -> None:
        now = datetime(2026, 12, 6, 12, 0, 0, tzinfo=UTC)
        config = load_config(self.config_path)
        warning = "academy-vps: WARNING: no daily dump in the last 26 h; check the timer: journalctl -u academy-backup"
        for title, age, warns in (("exactly 26 h", timedelta(hours=26), False),
                                  ("26 h and 1 s", timedelta(hours=26, seconds=1), True)):
            with self.subTest(title):
                for name in os.listdir(self.backups):
                    os.remove(os.path.join(self.backups, name))
                self.make_dump(f"daily-{now - age:%Y%m%dT%H%M%SZ}-m2000.dump")
                said: list[str] = []

                status._dumps(config, said.append, now)

                self.assertEqual(warning in said, warns, said)


if __name__ == "__main__":
    unittest.main()
