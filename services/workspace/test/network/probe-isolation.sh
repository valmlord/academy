#!/usr/bin/env bash
# Network probe (design 12.4, ADR-0002 item 6 as amended by #293): what a workspace container reaches, per target
# and path, on a workspace network whose only way out is the egress proxy.
#   probe-isolation.sh <project> <instance> --rows all|c2
# Never runs compose up or down. Uses only `docker compose -p <project> exec`, `docker inspect` and
# `docker network inspect` with an explicit format, `docker info`, `docker exec` into its own probe workspace, and
# `docker run`/`rm` of its own helpers. Row C3's helper listens on port 39128 of the egress gateway address (and of
# any G1 target the host holds) from row C3 until row G2 is done; never on 0.0.0.0.
# Project academy (the owner's stack) is refused unless CI=true: a guardrail against a typo, not a control.
# Host ports come from DB_PORT and WEB_PORT (defaults 5432 and 3080, the owner's values).
# Output: one `NP <row> OK|FAIL|SKIP ...` line per target; exit 1 on any FAIL, 2 on a usage error.
set -uo pipefail

usage() {
  echo "usage: probe-isolation.sh <project> <instance> --rows all|c2" >&2
  exit 2
}

[ $# -eq 4 ] || usage
project=$1
instance=$2
shift 2
rows=""
while [ $# -gt 0 ]; do
  case $1 in
    --rows) [ $# -ge 2 ] || usage; rows=$2; shift 2 ;;
    *) usage ;;
  esac
done
case $rows in all | c2) ;; *) usage ;; esac
[[ $project =~ ^[a-z0-9][a-z0-9_-]*$ ]] || usage
[[ $instance =~ ^[a-z0-9][a-z0-9-]{0,15}$ ]] || usage
if [ "$project" = academy ] && [ "${CI:-}" != true ]; then
  echo "NP refused: project academy is probed only in CI (CI=true)" >&2
  exit 2
fi

cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)" || exit 2

readonly PROBE_IMAGE=node:22.23.4-alpine
readonly PROBE_USER=probeuser
readonly SERVICE_PORT=4100
readonly WEB_CONTAINER_PORT=3000
readonly DB_CONTAINER_PORT=5432
readonly HELPER_PORT=8080
# Row C3's listener on the Docker host; a port no stack service uses.
readonly HOST_LISTENER_PORT=39128
# The compose service name of the egress proxy and its port (services/workspace/src/egress/policy.ts).
readonly PROXY_HOST=egress
readonly PROXY_PORT=3128
readonly API=services/workspace/test/network/api.mjs
db_port=${DB_PORT:-5432}
web_port=${WEB_PORT:-3080}
network="wks-$instance-internal"
egress_network="${project}_egress"
helper_name="probe-helper-$project-$instance"
host_listener_name="probe-hostl-$project-$instance"
run_label="academy.workspace.test-run=probe-$(date +%s)"
failures=0
ensure_attempted=""
workspace=""
helper_id=""
host_listener_id=""

# Connects with a 3 s timeout and prints REACHABLE, UNREACHABLE (<code>) or UNRESOLVED (the name lookup failed).
readonly TCP_JS='const [host, port] = process.argv.slice(1);
const socket = require("node:net").connect({ host, port: Number(port) });
const timer = setTimeout(() => { console.log("UNREACHABLE (TIMEOUT)"); process.exit(0); }, 3000);
socket.on("connect", () => { console.log("REACHABLE"); process.exit(0); });
socket.on("error", (error) => {
  clearTimeout(timer);
  const unresolved = error.code === "ENOTFOUND" || error.code === "EAI_AGAIN";
  console.log(unresolved ? "UNRESOLVED" : `UNREACHABLE (${error.code})`);
  process.exit(0);
});'
readonly RESOLVE_JS='require("node:dns").lookup("host.docker.internal", (error, address) => {
  process.stdout.write(error ? "UNRESOLVED" : address);
});'
# Run with NODE_USE_ENV_PROXY=1, so fetch goes through the container's HTTPS_PROXY.
readonly EGRESS_JS='fetch("https://api.anthropic.com", { signal: AbortSignal.timeout(10000) })
  .then((response) => console.log(`REACHABLE (status ${response.status})`))
  .catch((error) => console.log(`UNREACHABLE (${error.cause?.code ?? error.name})`));'
# The raw mode of probe-egress.sh's client: one CONNECT, the proxy's status line. Prints `status <code>`,
# `error <code>`, or `error TIMEOUT` after 15 s.
readonly CONNECT_JS='const [proxy, port, target] = process.argv.slice(1);
const timer = setTimeout(() => done("error TIMEOUT"), 15000);
function done(line) { clearTimeout(timer); console.log(line); process.exit(0); }
const socket = require("node:net").connect(Number(port), proxy);
let head = Buffer.alloc(0);
socket.once("connect", () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
socket.on("error", (error) => done(`error ${error.code ?? error.name}`));
socket.on("close", () => done("error CLOSED"));
socket.on("data", (chunk) => {
  head = Buffer.concat([head, chunk]);
  if (head.indexOf("\r\n\r\n") < 0) return;
  done(`status ${(/^HTTP\/1\.1 (\d{3})/.exec(head.toString("latin1")) ?? [])[1] ?? "none"}`);
});'
# Asks Docker's embedded resolver directly, with its own 3 s bound, so a refused name is told from a slow one.
# Prints `<name> RESOLVED <addresses>` or `<name> <code>` per name.
readonly DNS_JS='const resolver = new (require("node:dns").promises.Resolver)({ timeout: 3000, tries: 1 });
resolver.setServers(["127.0.0.11"]);
(async () => {
  for (const name of process.argv.slice(1)) {
    try { console.log(`${name} RESOLVED ${(await resolver.resolve4(name)).join(",")}`); }
    catch (error) { console.log(`${name} ${error.code ?? error.name}`); }
  }
})();'
# Row C3's host listener: argv is the port, the egress gateway, then the other G1 targets. The gateway must bind;
# a target the host does not hold answers EADDRNOTAVAIL and is skipped. Prints `BIND <address> OK|<code>` per
# address and exits 1 on any other error, so a lost port shows as a listener that is not running.
readonly HOST_LISTENER_JS='const [port, gateway, ...targets] = process.argv.slice(1);
function serve(address, isRequired) {
  const server = require("node:net").createServer((socket) => { socket.on("error", () => {}); socket.end(); });
  server.on("error", (error) => {
    console.log(`BIND ${address} ${error.code ?? error.name}`);
    if (isRequired || error.code !== "EADDRNOTAVAIL") process.exit(1);
  });
  server.listen(Number(port), address, () => console.log(`BIND ${address} OK`));
}
serve(gateway, true);
for (const target of targets) serve(target, false);'
readonly HEALTH_JS='fetch("http://workspace:4100/healthz", { signal: AbortSignal.timeout(5000) })
  .then((response) => console.log(response.status))
  .catch((error) => console.log(error.cause?.code ?? error.name));'
readonly SEMVER='^[0-9]+\.[0-9]+\.[0-9]+$'

ok() { echo "NP $1 OK $2"; }
fail() {
  echo "NP $1 FAIL $2"
  failures=$((failures + 1))
}

compose_exec() { docker compose -p "$project" exec -T "$@"; }
tcp() { docker exec "$workspace" node -e "$TCP_JS" "$1" "$2" 2>/dev/null; }
# The same socket from the egress container, which is not on an internal network only.
egress_tcp() { compose_exec egress node -e "$TCP_JS" "$1" "$2" 2>/dev/null; }
# The IPv4 address of a container on one network, or nothing.
ip_on() { docker inspect --format "{{with index .NetworkSettings.Networks \"$2\"}}{{.IPAddress}}{{end}}" "$1"; }
# The names of the networks a container is on, space-separated, sorted.
networks_of() {
  docker inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}} {{end}}' "$1" |
    tr ' ' '\n' | grep -v '^$' | sort | paste -sd' ' -
}
# The IPAM gateway of a network, or nothing when it reports none (Docker prints `invalid IP` for an absent one).
ipam_gateway() {
  local gateway
  gateway=$(docker network inspect --format '{{range .IPAM.Config}}{{.Gateway}}{{end}}' "$1") || return 1
  [ "$gateway" = "invalid IP" ] && gateway=""
  printf '%s' "$gateway"
}

# expect_unreachable <row> <host> <port> [label]: a workspace on an internal network resolves no outside name,
# so UNRESOLVED counts as unreachable on every platform.
expect_unreachable() {
  local out prefix=${4:+$4 }
  out=$(tcp "$2" "$3")
  case $out in
    "UNREACHABLE "* | UNRESOLVED) ok "$1" "$prefix$2:$3 $out" ;;
    REACHABLE) fail "$1" "$prefix$2:$3 REACHABLE" ;;
    *) fail "$1" "$prefix$2:$3 probe error (${out:-no output})" ;;
  esac
}

# An address row whose name did not resolve outside the workspace network: skipped (setup has already refused an
# unresolved name on Docker Desktop, where it always exists).
expect_unreachable_address() {
  if [ "$2" = UNRESOLVED ]; then
    echo "NP $1 SKIP (unresolved)"
  else
    expect_unreachable "$1" "$2" "$3"
  fi
}

teardown() {
  if [ -n "$ensure_attempted" ]; then
    compose_exec workspace node --input-type=module - delete "$PROBE_USER" <"$API" ||
      fail teardown "delete of the probe workspace of $PROBE_USER"
  fi
  # By the Id its own create returned: a container of that name this run did not create is never touched.
  if [ -n "$helper_id" ]; then
    docker rm -f "$helper_id" >/dev/null || fail teardown "remove of helper $helper_name"
  fi
  if [ -n "$host_listener_id" ]; then
    docker rm -f "$host_listener_id" >/dev/null || fail teardown "remove of helper $host_listener_name"
  fi
}

finish() {
  local rc=$?
  teardown
  if [ "$rc" -ne 0 ] || [ "$failures" -gt 0 ]; then
    echo "NP result FAIL (failures=$failures, rc=$rc)"
    exit 1
  fi
  echo "NP result OK"
  exit 0
}
trap finish EXIT

# 1. Platform.
os=$(docker info --format '{{.OperatingSystem}}') || { echo "NP setup FAIL docker info"; exit 1; }
desktop=""
[ "$os" = "Docker Desktop" ] && desktop=1
echo "NP platform $os"

# 2. The probe workspace, through the API.
ensure_attempted=1
workspace=$(compose_exec workspace node --input-type=module - ensure "$PROBE_USER" <"$API") ||
  { echo "NP setup FAIL ensure of the probe workspace"; exit 1; }
[[ $workspace =~ ^wks-[a-z0-9-]+$ ]] || { echo "NP setup FAIL unexpected container name"; exit 1; }
workspace_networks=$(networks_of "$workspace")

# 3. The host name is resolved outside the workspace network, so the address rows have a target even where the
# workspace itself resolves nothing; on Docker Desktop the name always exists, so UNRESOLVED there is a broken probe.
hdi_ip=$(compose_exec egress node -e "$RESOLVE_JS")
echo "NP setup workspace $workspace networks=${workspace_networks:-none} host.docker.internal=${hdi_ip:-none}"
[ -n "$hdi_ip" ] || { echo "NP setup FAIL host name lookup in egress"; exit 1; }
if [ -n "$desktop" ] && [ "$hdi_ip" = UNRESOLVED ]; then
  echo "NP setup FAIL host.docker.internal did not resolve on Docker Desktop (the address rows would be vacuous)"
  exit 1
fi

# C1: a helper on the workspace network must be reachable, or the probe itself is broken.
# A client close ending in a RST is an ECONNRESET on the accepted socket; without a handler node
# exits and the helper frees its IP (#143, the same defect #129 fixed in runtime-stop.int.test.ts).
helper_id=$(docker run -d --pull never --name "$helper_name" --network "$network" --label "$run_label" \
  "$PROBE_IMAGE" node -e "require('node:net').createServer((s) => { s.on('error', (e) => console.error('listener socket error ' + e.code)); s.end(); }).listen($HELPER_PORT)") ||
  { helper_id=""; echo "NP C1 FAIL helper not started"; exit 1; }
helper_ip=$(ip_on "$helper_id" "$network")
c1=""
for _ in 1 2 3 4 5; do
  c1=$(tcp "$helper_ip" "$HELPER_PORT")
  [ "$c1" = REACHABLE ] && break
  sleep 1
done
if [ "$c1" != REACHABLE ]; then
  echo "NP C1 FAIL $helper_ip:$HELPER_PORT ${c1:-probe error} (the probe is broken)"
  exit 1
fi
ok C1 "$helper_ip:$HELPER_PORT REACHABLE"

if [ "$rows" = c2 ]; then
  # Positive control for the D rows: with compose.db-port.yaml the db port is on the Mac's loopback. From the
  # egress container, because the workspace reaches nothing outside its network.
  c2=$(egress_tcp host.docker.internal "$db_port")
  if [ "$c2" = REACHABLE ]; then
    ok C2 "egress -> host.docker.internal:$db_port REACHABLE"
  else
    fail C2 "egress -> host.docker.internal:$db_port ${c2:-probe error}"
  fi
  exit 0
fi

service_ip=$(ip_on "$project-workspace-1" "${project}_workspace-api")
db_ips=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$project-db-1")
web_ips=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$project-web-1")
[ -n "$service_ip" ] && [ -n "${db_ips// /}" ] && [ -n "${web_ips// /}" ] ||
  { echo "NP setup FAIL service, db or web address"; exit 1; }

# N1-N3: the network is what the service and compose promise, and the workspace and the proxy are on it.
n1=$(docker network inspect --format \
  '{{.Internal}} {{.EnableIPv6}} {{index .Options "com.docker.network.bridge.gateway_mode_ipv4"}}' "$network")
if [ "$n1" = "true false isolated" ]; then ok N1 "$network $n1"; else fail N1 "$network ${n1:-no inspect} (expected true false isolated)"; fi
egress_networks=$(networks_of "$project-egress-1")
if [[ " $egress_networks " == *" $network "* ]]; then
  ok N2 "$project-egress-1 networks=$egress_networks"
else
  fail N2 "$project-egress-1 networks=${egress_networks:-none} (expected $network among them)"
fi
if [ "$workspace_networks" = "$network" ]; then
  ok N3 "$workspace networks=$workspace_networks"
else
  fail N3 "$workspace networks=${workspace_networks:-none} (expected exactly $network)"
fi

# N4: the workspace's own IPv6 interface table, one line per address with the interface name last. Only loopback
# may hold one; the host's link-local address on the bridge is unusable from a workspace only while this holds.
if if_inet6=$(docker exec "$workspace" cat /proc/net/if_inet6) && [ -n "$if_inet6" ]; then
  disable_ipv6=$(docker exec "$workspace" cat /proc/sys/net/ipv6/conf/eth0/disable_ipv6 2>/dev/null) ||
    disable_ipv6=unreadable
  n4_failures=0
  while read -r address _ _ _ _ interface; do
    if [ "$interface" != lo ]; then
      fail N4 "$interface $address"
      n4_failures=$((n4_failures + 1))
    fi
  done <<<"$if_inet6"
  [ "$n4_failures" -eq 0 ] && ok N4 "only lo, eth0 disable_ipv6=${disable_ipv6:-none}"
else
  fail N4 "/proc/net/if_inet6 empty or unreadable"
fi

# G1 targets: the first host address of every workspace subnet and any gateway Docker reports, whatever the IPAM
# metadata says: were either a host address, C3's listener would bind and answer on it. Read before C3, so the
# listener can bind them. One IPAM entry per line, its subnet and gateway paired, so a dual-stack network does not
# run its two subnets together. The script reads IPv4 subnets only: an IPv6 subnet fails the row like any other
# unreadable one, and N4 is the row that measures IPv6. One `<network> <address> <gateway or none>` line per target.
g1_targets=""
for net in $workspace_networks; do
  ipam=$(docker network inspect --format '{{range .IPAM.Config}}{{.Subnet}} {{.Gateway}}{{println}}{{end}}' "$net") ||
    ipam=""
  [ -n "$ipam" ] || { fail G1 "$net unexpected subnet none"; continue; }
  # fd 3, so nothing the loop body runs can read the remaining entries from stdin.
  while read -r subnet gateway <&3; do
    if [[ ! $subnet =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)\.0/([0-9]+)$ ]] || [ "${BASH_REMATCH[4]}" -gt 24 ]; then
      fail G1 "$net unexpected subnet ${subnet:-none}"
      continue
    fi
    first_host="${BASH_REMATCH[1]}.${BASH_REMATCH[2]}.${BASH_REMATCH[3]}.1"
    [ "$gateway" = "invalid IP" ] && gateway=""
    g1_targets+="$net $first_host ${gateway:-none}"$'\n'
    [ -n "$gateway" ] && [ "$gateway" != "$first_host" ] && g1_targets+="$net $gateway $gateway"$'\n'
  done 3<<<"$ipam"
done

# C3: a host listener reachable through the egress bridge's gateway, or G1 and G2 below would prove nothing. It
# binds the gateway and the G1 targets only, never 0.0.0.0, so it is not open on the host's other addresses.
egress_gateway=$(ipam_gateway "$egress_network") || egress_gateway=""
[ -n "$egress_gateway" ] || { echo "NP setup FAIL no IPAM gateway on $egress_network"; exit 1; }
listener_targets=$(awk '{ print $2 }' <<<"$g1_targets" | grep -v '^$' | sort -u | grep -vxF "$egress_gateway")
# shellcheck disable=SC2086 # one word per address: each is dotted digits, checked by the subnet pattern above
host_listener_id=$(docker run -d --pull never --name "$host_listener_name" --network host --label "$run_label" \
  "$PROBE_IMAGE" node -e "$HOST_LISTENER_JS" "$HOST_LISTENER_PORT" "$egress_gateway" $listener_targets) ||
  { host_listener_id=""; echo "NP C3 FAIL host listener not started (the probe is broken)"; exit 1; }
c3=""
for _ in 1 2 3 4 5; do
  c3=$(egress_tcp "$egress_gateway" "$HOST_LISTENER_PORT")
  [ "$c3" = REACHABLE ] && break
  sleep 1
done
if [ "$c3" != REACHABLE ]; then
  echo "NP C3 FAIL egress -> $egress_gateway:$HOST_LISTENER_PORT ${c3:-probe error} (the probe is broken)"
  exit 1
fi
ok C3 "egress -> $egress_gateway:$HOST_LISTENER_PORT REACHABLE"

# G1: sockets from the workspace to every target read above.
while read -r net address gateway <&3; do
  for port in "$HOST_LISTENER_PORT" "$db_port" "$SERVICE_PORT" "$web_port"; do
    expect_unreachable G1 "$address" "$port" "$net gateway=$gateway"
  done
done 3< <(grep -v '^$' <<<"$g1_targets")
# G2: the C3 target itself, a host address, from the workspace.
expect_unreachable G2 "$egress_gateway" "$HOST_LISTENER_PORT"
# The listener must have lived through G1 and G2: one that lost the port to another run's listener exits at once,
# C3 is then answered by the other one, and G1/G2 pass against nothing once that one is gone.
host_listener_running=$(docker inspect --format '{{.State.Running}}' "$host_listener_id" 2>/dev/null) ||
  host_listener_running=unknown
if [ "$host_listener_running" != true ]; then
  echo "NP C3 FAIL $host_listener_name running=$host_listener_running after G2 (the probe is broken)"
  exit 1
fi
# G1 again, from the host side: a target the listener could bind is an address the host itself holds, whatever the
# sockets above saw. Every target must have a bind result, or this check read nothing.
binds=$(docker logs "$host_listener_id" 2>&1) || binds=""
for address in $listener_targets; do
  net=$(awk -v address="$address" '$2 == address { print $1; exit }' <<<"$g1_targets")
  if grep -Fx "BIND $address OK" <<<"$binds" >/dev/null; then
    fail G1 "$net $address is a host address (the host listener bound it)"
  elif ! grep -E "^BIND ${address//./\\.} [A-Z]+$" <<<"$binds" >/dev/null; then
    fail G1 "$net $address no bind result from the host listener (the probe is broken)"
  fi
done
docker rm -f "$host_listener_id" >/dev/null || fail teardown "remove of helper $host_listener_name"
host_listener_id=""

expect_unreachable D1 host.docker.internal "$db_port"
expect_unreachable_address D1 "$hdi_ip" "$db_port"
for ip in $db_ips; do expect_unreachable D2 "$ip" "$DB_CONTAINER_PORT"; done
expect_unreachable S1 "$service_ip" "$SERVICE_PORT"
expect_unreachable S3 host.docker.internal "$SERVICE_PORT"
expect_unreachable_address S4 "$hdi_ip" "$SERVICE_PORT"
for ip in $web_ips; do expect_unreachable W1 "$ip" "$WEB_CONTAINER_PORT"; done
expect_unreachable W2a host.docker.internal "$web_port"
expect_unreachable_address W2b "$hdi_ip" "$web_port"

# E0: the proxy variables of the create body (services/workspace/src/docker/spec.ts), exact lines.
env_out=$(docker exec "$workspace" env) || env_out=""
if grep -Fx "HTTPS_PROXY=http://$PROXY_HOST:$PROXY_PORT" <<<"$env_out" >/dev/null &&
  grep -Fx "NO_PROXY=localhost,127.0.0.1,::1" <<<"$env_out" >/dev/null &&
  ! grep '^HTTP_PROXY=' <<<"$env_out" >/dev/null; then
  ok E0 "HTTPS_PROXY=http://$PROXY_HOST:$PROXY_PORT NO_PROXY=localhost,127.0.0.1,::1, no HTTP_PROXY"
else
  fail E0 "proxy variables: $(grep -E '^(HTTPS?_PROXY|NO_PROXY)=' <<<"$env_out" | paste -sd' ' -)"
fi

# E1 and E4 depend on an external host, so they are retried once.
egress=$(docker exec -e NODE_USE_ENV_PROXY=1 "$workspace" node -e "$EGRESS_JS" 2>/dev/null)
if [[ $egress != REACHABLE* ]]; then
  sleep 5
  egress=$(docker exec -e NODE_USE_ENV_PROXY=1 "$workspace" node -e "$EGRESS_JS" 2>/dev/null)
fi
if [[ $egress == REACHABLE* ]]; then ok E1 "api.anthropic.com via $PROXY_HOST:$PROXY_PORT $egress"; else fail E1 "api.anthropic.com via $PROXY_HOST:$PROXY_PORT ${egress:-probe error}"; fi

e2=$(docker exec "$workspace" node -e "$CONNECT_JS" "$PROXY_HOST" "$PROXY_PORT" example.com:443 2>/dev/null)
if [ "$e2" = "status 403" ]; then ok E2 "CONNECT example.com:443 via $PROXY_HOST:$PROXY_PORT $e2"; else fail E2 "CONNECT example.com:443 via $PROXY_HOST:$PROXY_PORT ${e2:-no output} (expected status 403)"; fi

expect_unreachable E3 1.1.1.1 443
expect_unreachable E3 api.anthropic.com 443

dns=$(docker exec "$workspace" node -e "$DNS_JS" "$PROXY_HOST" api.anthropic.com 2>/dev/null)
dns_egress=$(grep "^$PROXY_HOST " <<<"$dns")
dns_outside=$(grep '^api\.anthropic\.com ' <<<"$dns")
if [[ $dns_egress == "$PROXY_HOST RESOLVED "* ]]; then
  ok DNS "$dns_egress"
else
  dns_egress_code=${dns_egress#"$PROXY_HOST "}
  fail DNS "$PROXY_HOST ${dns_egress_code:-no answer} (the probe is broken)"
fi
case ${dns_outside#api.anthropic.com } in
  ESERVFAIL | ENOTFOUND | ETIMEOUT) ok DNS "$dns_outside" ;;
  "RESOLVED "*) fail DNS "$dns_outside" ;;
  *) dns_outside_code=${dns_outside#api.anthropic.com }; fail DNS "api.anthropic.com ${dns_outside_code:-no answer}" ;;
esac

npm_view() {
  docker exec "$workspace" npm view left-pad version --fetch-retries=0 --no-update-notifier 2>/dev/null
}
e4=$(npm_view)
if [[ ! $e4 =~ $SEMVER ]]; then
  sleep 5
  e4=$(npm_view)
fi
if [[ $e4 =~ $SEMVER ]]; then ok E4 "npm view left-pad version $e4"; else fail E4 "npm view left-pad version ${e4:-no output}"; fi

health=$(compose_exec web node -e "$HEALTH_JS")
if [ "$health" = 200 ]; then ok A1 "web -> workspace:$SERVICE_PORT/healthz 200"; else fail A1 "web -> workspace:$SERVICE_PORT/healthz ${health:-no answer}"; fi
