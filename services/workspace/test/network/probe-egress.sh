#!/usr/bin/env bash
# Egress proxy probe (ADR-0002 item 15): what the stack's egress proxy lets through, from client containers on its
# network, and what a proxy whose allowed name resolves to a non-public address refuses.
#   probe-egress.sh <project> <instance>
# Never runs compose up or down. Uses only `docker inspect` and `docker logs` of the stack's proxy, and
# `docker run`/`ps`/`rm` of its own containers: clients and "rebind" proxies, which run the stack proxy's image with
# `--add-host api.anthropic.com:<address>` so that name resolves to a loopback, private, link-local, CGNAT or
# host-gateway address.
# Project academy (the owner's stack) is refused unless CI=true: a guardrail against a typo, not a control.
# Output: one `EG <row> OK|FAIL <target> <observed>` line per row; exit 1 on any FAIL, 2 on a usage error.
set -uo pipefail

usage() {
  echo "usage: probe-egress.sh <project> <instance>" >&2
  exit 2
}

[ $# -eq 2 ] || usage
project=$1
instance=$2
[[ $project =~ ^[a-z0-9][a-z0-9_-]*$ ]] || usage
[[ $instance =~ ^[a-z0-9][a-z0-9-]{0,15}$ ]] || usage
if [ "$project" = academy ] && [ "${CI:-}" != true ]; then
  echo "EG refused: project academy is probed only in CI (CI=true)" >&2
  exit 2
fi

readonly CLIENT_IMAGE=node:22.23.4-alpine
readonly PROXY_CONTAINER=$project-egress-1
readonly NETWORK=${project}_egress
# The workspace network the proxy also serves (ADR-0002 item 15 as amended by #293).
readonly WORKSPACE_NETWORK=wks-$instance-internal
readonly RUN_LABEL="academy.workspace.test-run=egress-$(date +%s)"
readonly HARDENING="65534:65534 true [ALL] [no-new-privileges:true]"
readonly AUTH_CANARY=ZWdyZXNzLXByb2Jl
readonly TLS_OK='^status 200 tls ok http [0-9]{3}$'
failures=0

# Args: <raw|tls|get> <proxy host> <host:port> [Proxy-Authorization value]. Prints one line: `status <code>`,
# in tls mode after a 200 `status 200 tls ok http <code>` (certificate verified against the name), `error <code>`,
# or `error TIMEOUT` after 15 s. Up to 5 connects 1 s apart, because a rebind proxy may still be starting.
readonly CLIENT_JS='const [mode, proxy, target, auth] = process.argv.slice(1);
const net = require("node:net");
const tls = require("node:tls");
const timer = setTimeout(() => done("error TIMEOUT"), 15000);
function done(line) { clearTimeout(timer); console.log(line); process.exit(0); }
const host = target.split(":")[0];
const request = mode === "get"
  ? `GET http://${host}/ HTTP/1.1\r\nHost: ${host}\r\n\r\n`
  : `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${auth ? `Proxy-Authorization: ${auth}\r\n` : ""}\r\n`;
function tunnel(socket) {
  const secure = tls.connect({ socket, servername: host });
  let reply = "";
  secure.on("error", (error) => done(`error ${error.code ?? error.name}`));
  secure.once("secureConnect", () => secure.write(`GET / HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`));
  secure.on("data", (data) => {
    reply += data.toString("latin1");
    const status = /^HTTP\/1\.1 (\d{3})/.exec(reply);
    if (status) done(`status 200 tls ok http ${status[1]}`);
  });
}
function attempt(left) {
  const socket = net.connect(3128, proxy);
  let head = Buffer.alloc(0);
  let isAnswered = false;
  let hasErrored = false;
  socket.once("connect", () => socket.write(request));
  socket.on("error", (error) => {
    hasErrored = true;
    const isEarly = !isAnswered && ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"].includes(error.code);
    if (isEarly && left > 1) { setTimeout(() => attempt(left - 1), 1000); return; }
    done(`error ${error.code ?? error.name}`);
  });
  socket.on("close", () => { if (!isAnswered && !hasErrored) done("error CLOSED"); });
  socket.on("data", function onData(chunk) {
    head = Buffer.concat([head, chunk]);
    if (head.indexOf("\r\n\r\n") < 0) return;
    isAnswered = true;
    socket.off("data", onData);
    const status = (/^HTTP\/1\.1 (\d{3})/.exec(head.toString("latin1")) ?? [])[1] ?? "none";
    if (mode === "tls" && status === "200") { tunnel(socket); return; }
    done(`status ${status}`);
  });
}
attempt(5);'

ok() { echo "EG $1 OK $2"; }
fail() {
  echo "EG $1 FAIL $2"
  failures=$((failures + 1))
}

# By name plus this run's label, not by an Id `docker run` printed: a run killed mid-call printed none.
teardown() {
  local ids
  ids=$(docker ps -aq --filter "name=^egress-rebind-$project-" --filter "name=^egress-client-$project-" \
    --filter "label=$RUN_LABEL") || { fail teardown "list of probe containers"; return; }
  if [ -n "$ids" ]; then
    docker rm -f $ids >/dev/null || fail teardown "remove of probe containers"
  fi
}

finish() {
  local rc=$?
  teardown
  if [ "$rc" -ne 0 ] || [ "$failures" -gt 0 ]; then
    echo "EG result FAIL (failures=$failures, rc=$rc)"
    exit 1
  fi
  echo "EG result OK"
  exit 0
}
trap finish EXIT

# client <name> <proxy host> <raw|tls|get> <host:port> [auth]: one client run, its one line on stdout.
client() {
  docker run --rm --pull never --name "egress-client-$project-$1" --network "$NETWORK" --label "$RUN_LABEL" \
    "$CLIENT_IMAGE" node -e "$CLIENT_JS" "$3" "$2" "$4" "${5:-}" 2>/dev/null
}

# expect_status <row> <target> <expected status> <observed line>
expect_status() {
  if [ "$4" = "status $3" ]; then ok "$1" "$2 $4"; else fail "$1" "$2 ${4:-no output} (expected status $3)"; fi
}

# tls_row <row> <host>: an allowed host through the stack proxy, with a real handshake. It depends on an external
# host, so it is retried once.
tls_row() {
  local out
  out=$(client "$1" "$PROXY_CONTAINER" tls "$2:443")
  if [[ ! $out =~ $TLS_OK ]]; then
    sleep 5
    out=$(client "$1-retry" "$PROXY_CONTAINER" tls "$2:443")
  fi
  if [[ $out =~ $TLS_OK ]]; then ok "$1" "$2:443 $out"; else fail "$1" "$2:443 ${out:-no output}"; fi
}

# rebind_row <row> <address>: a proxy whose api.anthropic.com resolves to <address>. The control through it must
# get 200, or a 403 below would prove nothing.
rebind_row() {
  local row=$1 address=$2 name="egress-rebind-$project-$1" out
  if ! docker run -d --pull never --name "$name" --network "$NETWORK" --label "$RUN_LABEL" \
    --user 65534:65534 --read-only --cap-drop ALL --security-opt no-new-privileges:true --init \
    --add-host "api.anthropic.com:$address" "$proxy_image" node dist/egress/main.js >/dev/null; then
    fail "$row" "api.anthropic.com:443 -> $address rebind proxy not started"
    return
  fi
  out=$(client "$row-control" "$name" raw registry.npmjs.org:443)
  if [ "$out" != "status 200" ]; then
    fail "$row" "registry.npmjs.org:443 ${out:-no output} (rebind proxy broken)"
  else
    expect_status "$row" "api.anthropic.com:443 -> $address" 403 "$(client "$row" "$name" raw api.anthropic.com:443)"
  fi
  docker rm -f "$name" >/dev/null || fail teardown "remove of $name"
}

# sorted_words <words>: the words sorted and joined by single spaces, so two network lists compare as sets.
sorted_words() { tr ' ' '\n' <<<"$1" | grep -v '^$' | sort | paste -sd' ' -; }

# H1: the hardening compose asks for, and exactly the networks egress and the workspace network.
hardening=$(docker inspect --format \
  '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}} {{.HostConfig.CapDrop}} {{.HostConfig.SecurityOpt}}' \
  "$PROXY_CONTAINER") || hardening=""
networks=$(docker inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}} {{end}}' \
  "$PROXY_CONTAINER") || networks=""
networks=$(sorted_words "$networks")
networks_want=$(sorted_words "$NETWORK $WORKSPACE_NETWORK")
if [ "$hardening" = "$HARDENING" ] && [ "$networks" = "$networks_want" ]; then
  ok H1 "$PROXY_CONTAINER $hardening networks=$networks"
else
  fail H1 "$PROXY_CONTAINER ${hardening:-no inspect} networks=${networks:-none} (expected $networks_want)"
fi

tls_row X1 api.anthropic.com
tls_row X2 registry.npmjs.org
expect_status X3 example.com:443 403 "$(client X3 "$PROXY_CONTAINER" raw example.com:443 "Basic $AUTH_CANARY")"
expect_status X4 api.anthropic.com:80 403 "$(client X4 "$PROXY_CONTAINER" raw api.anthropic.com:80)"
expect_status X5 1.1.1.1:443 403 "$(client X5 "$PROXY_CONTAINER" raw 1.1.1.1:443)"
expect_status X6 "GET http://api.anthropic.com/" 405 "$(client X6 "$PROXY_CONTAINER" get api.anthropic.com:80)"

# L1: X3's refusal is logged, its Proxy-Authorization value is not. grep reads its whole input (no -q): under
# pipefail an early exit would fail the pipe with SIGPIPE.
if ! logs=$(docker logs "$PROXY_CONTAINER" 2>&1); then
  fail L1 "docker logs $PROXY_CONTAINER failed"
elif ! grep -F '"decision":"deny"' <<<"$logs" | grep -F '"target":"example.com:443"' >/dev/null; then
  fail L1 "$PROXY_CONTAINER no deny line for example.com:443"
elif grep -F "$AUTH_CANARY" <<<"$logs" >/dev/null; then
  fail L1 "$PROXY_CONTAINER a log line holds the Proxy-Authorization value"
else
  ok L1 "$PROXY_CONTAINER deny line for example.com:443, no header value"
fi

proxy_image=$(docker inspect --format '{{.Config.Image}}' "$PROXY_CONTAINER") || proxy_image=""
if [ -z "$proxy_image" ]; then
  fail setup "no image of $PROXY_CONTAINER for the rebind proxies"
  exit 1
fi
rebind_row R1 127.0.0.1
rebind_row R2 10.0.0.1
rebind_row R3 169.254.169.254
rebind_row R4 host-gateway
rebind_row R5 100.64.0.1
