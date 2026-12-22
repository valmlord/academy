"""The smoke check after compose up (ADR-0014 item 4): what a browser on the tailnet gets, through the proxy."""
import http.client
import re
import socket
import ssl
from collections.abc import Callable
from urllib.parse import urlsplit

from academyvps import dbread
from academyvps.config import Config
from academyvps.dbread import RunRead

# (address, port, TLS server name or None for plain http, Host header, path) -> (status, Location header)
Fetch = Callable[[str, int, str | None, str, str], tuple[int, str | None]]
LOOPBACK_PORT_LINE = re.compile(r"[0-9]+/(?:tcp|udp) -> 127\.0\.0\.1:[0-9]+")
TIMEOUT_SECONDS = 15
OK, TEMPORARY_REDIRECT = 200, 307


class SmokeError(Exception):
    pass


class _ServerNameConnection(http.client.HTTPSConnection):
    """Connects to the proxy's loopback address while TLS asks for, and verifies, the public host's certificate."""

    def __init__(self, address: str, port: int, server_name: str) -> None:
        super().__init__(address, port, timeout=TIMEOUT_SECONDS)
        self._server_name = server_name
        self._tls = ssl.create_default_context()

    def connect(self) -> None:
        raw = socket.create_connection((self.host, self.port), self.timeout)
        self.sock = self._tls.wrap_socket(raw, server_hostname=self._server_name)


def fetch(address: str, port: int, server_name: str | None, host: str, path: str) -> tuple[int, str | None]:
    connection: http.client.HTTPConnection = (
        http.client.HTTPConnection(address, port, timeout=TIMEOUT_SECONDS)
        if server_name is None
        else _ServerNameConnection(address, port, server_name)
    )
    try:
        connection.request("GET", path, headers={"Host": host})
        response = connection.getresponse()
        return response.status, response.getheader("Location")
    finally:
        connection.close()


def _expect(got: tuple[int, str | None], status: int, what: str, location: str | None = None) -> None:
    if got[0] != status or (location is not None and not (got[1] or "").startswith(location)):
        raise SmokeError(f"{what} answered {got[0]}, expected {status}" + (f" to {location}" if location else ""))


def check(run: RunRead, get: Fetch, config: Config, tag: str) -> None:
    ids = dbread.docker_read(
        run, "R-project-ids", ["docker", "ps", "-q", "--filter", f"label=com.docker.compose.project={config.project}"],
        dbread.CONTAINER_IDS,
    ).splitlines()
    for container in ids:
        ports = dbread.docker_read(run, "R-ports", ["docker", "port", container], re.compile(r"[^\0]*"))
        if any(LOOPBACK_PORT_LINE.fullmatch(line) is None for line in ports.splitlines()):
            raise SmokeError(f"container {container} publishes a port on an address other than 127.0.0.1")
    _expect(get("127.0.0.1", config.web_port, None, f"127.0.0.1:{config.web_port}", "/sign-in"), OK, "web /sign-in")
    origin = urlsplit(config.public_origin)
    address, _, port = config.proxy_local_address.partition(":")
    # config accepted the origin only with a host name.
    server_name = str(origin.hostname)
    _expect(get(address, int(port), server_name, origin.netloc, "/sign-in"), OK, "the proxy's /sign-in")
    redirect = get(address, int(port), server_name, origin.netloc, "/")
    _expect(redirect, TEMPORARY_REDIRECT, "the proxy's /", f"{config.public_origin}/sign-in")
    image_ids = {
        dbread.docker_read(run, "R-image-id", ["docker", "image", "inspect", "--format", "{{.Id}}", name],
                           re.compile(r"sha256:[0-9a-f]{64}"))
        for name in ("academy-workspace:dev", f"academy-workspace:r-{tag}")
    }
    if len(image_ids) != 1:
        raise SmokeError(f"academy-workspace:dev is not academy-workspace:r-{tag}")
