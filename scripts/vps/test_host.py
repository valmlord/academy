import unittest

from test_support.harness import ToolTestCase, answer, host_rows

PROXY = "caddy-internal"
NOT_HOST = "not host; academy needs a host-networked internal Caddy (ADR-0014 item 1, runbook K6)"


class HostCheckTest(ToolTestCase):
    def test_check_config_refuses_a_docker_runtime_or_proxy_that_breaks_adr_0014(self) -> None:
        rows = {
            "proxy on a bridge": (
                {"proxy": [answer("bridge\n")]}, f"proxy container {PROXY} uses network mode bridge, {NOT_HOST}"
            ),
            "proxy in another container's namespace": (
                {"proxy": [answer("container:abc\n")]},
                f"proxy container {PROXY} uses network mode container:abc, {NOT_HOST}",
            ),
            "proxy missing": (
                {"proxy": [answer(stderr=f"Error: No such container: {PROXY}\n", exit=1)]},
                f"proxy container {PROXY} not found",
            ),
            "proxy not inspectable": (
                {"proxy": [answer(stderr="permission denied\n", exit=1)]},
                f"cannot inspect proxy container {PROXY}: permission denied",
            ),
            "engine 27": ({"version": [answer("27.5.1\n")]}, "Docker server 27.5.1 is older than 28"),
            "daemon unreachable": (
                {"version": [answer(stderr="Cannot connect to the Docker daemon\n", exit=1)]},
                "read R-version failed: exit 1: Cannot connect to the Docker daemon",
            ),
            "compose without --wait": (
                {"up_help": [answer("  -d, --detach\n")]},
                "docker compose up lists no --wait (compose v2 with --wait is required)",
            ),
            "compose up --help failing after its usage": (
                {"up_help": [answer("      --wait\n", stderr="unknown flag\n", exit=1)]},
                "docker compose up lists no --wait (compose v2 with --wait is required)",
            ),
            "no buildx": (
                {"buildx": [answer(stderr="unknown command\n", exit=1)]}, "docker buildx version exited 1: unknown command"
            ),
            "userns-remap": (
                {"security": [answer('["name=seccomp,profile=builtin","name=userns"]\n')]},
                "the Docker daemon runs userns (ADR-0014 item 2 needs it rootful, without userns-remap)",
            ),
            "rootless": (
                {"security": [answer('["name=rootless"]\n')]},
                "the Docker daemon runs rootless (ADR-0014 item 2 needs it rootful, without userns-remap)",
            ),
        }
        for title, (faults, reason) in rows.items():
            with self.subTest(title):
                self.script(host_rows(**faults))

                code, out, err = self.run_cli("check-config")

                self.assertEqual((code, out, err), (1, "", f"academy-vps: check-config refused: {reason}\n"))
                self.assert_read_only()


if __name__ == "__main__":
    unittest.main()
