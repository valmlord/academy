#!/usr/bin/env bash
# Isolated compose stack for #31/#32 (#31 design 12.6, #32 design section 9): the only way an agent runs docker
# compose on a machine that also runs the owner's stack (project academy). Everything here is derived from the run
# name: project academy-<run>, image tag <run>, workspace instance <run>, host ports per run (t31: 55432/53080,
# t32: 55433/53081), and every compose call gets an explicit environment through `env -i`, so neither the root .env
# nor the caller's shell can change the project, a tag or a port.
#   bash services/workspace/test/manual/isolated-stack.sh [t31|t32] [--e2e [--handover] [--design-shots=<absolute dir>]]
# A preflight stops the run before anything starts when objects of the run's project, instance or images are left
# over, or when a Docker listing fails. Before the preflight the run claims its slot with the link
# /tmp/academy-isolated-stack-<uid>-<run>.lock (stack-claim.sh). A second run of the slot, of this version or later,
# stops with `<PREFIX> STOP <run> is claimed by <record>`. A claim whose process is gone is taken over, except when a
# run that was taking it over was itself killed: then the STOP message names the claim and the reclaim token to
# remove. Checks: web answers, the service reaches Docker (P7), I1-I4 of
# check-image-migrations.sh, the egress proxy probe (EG), with --e2e the seed, the e2e suite, the volume-recreated spec after the e2e suite, the
# course-unreadable, course-states and frame-states specs
# between a record of the course root and its restore, then the lesson_progress and attempts restore (progress-restore),
# the service-down spec and the several-course spec on a web
# recreated over the fixture root (#241; with --design-shots
# also the design-shots spec, writing into that directory), then the fixture-check spec with the workspace service
# started on the raw fixture tree (#407, line fixture-checks), the network probe with and without compose.db-port.yaml
# (NP), and the red runs, each between `<PREFIX> RED <name> BEGIN` and `<PREFIX> RED <name> END`: s-row and d-row
# (the probe workspace joins the service's or db's network), direct-egress and direct-dns (it joins the proxy's
# network, which has a way out), gateway-path (it joins an internal network without gateway mode isolated),
# listener-taken (another run's listener holds the C3 port), ipv6-on (it joins an isolated network with IPv6) and
# no-socket (the service without the Docker socket). Teardown and a
# final check always run once the preflight passed.
# With --e2e the stack's web, the fixture-root web included, also gets compose.e2e-hold.yaml (the e2e read hold of
# ADR-0008 item 9 as amended by #359); check-image-migrations.sh's one-off web containers keep the db-port file set.
# --handover also runs the AC68 handover spec (#334) right after the e2e suite, with E2E_HANDOVER_REPETITIONS passed
# through from the caller when set (10 otherwise).
# Exit 0 only when every check passed, every red run failed as expected and the teardown left nothing behind.
set -euo pipefail

# Arguments first: no docker call and no file before the run is known.
run=""
with_e2e=""
with_handover=""
design_shots=""
for arg in "$@"; do
  case $arg in
    t31 | t32) run=$arg ;;
    --e2e) with_e2e=1 ;;
    --handover) with_handover=1 ;;
    --design-shots=*)
      design_shots=${arg#--design-shots=}
      if [[ $design_shots != /* ]] || [ ! -d "$design_shots" ]; then
        echo "--design-shots needs the absolute path of an existing directory: $arg"
        exit 1
      fi
      ;;
    *)
      if [[ $arg =~ ^t[0-9]+$ ]]; then echo "unknown run $arg"; else echo "unknown argument $arg"; fi
      exit 1
      ;;
  esac
done
run=${run:-t31}
# The shots are taken inside the e2e stages; without them the argument would do nothing.
if [ -n "$design_shots" ] && [ -z "$with_e2e" ]; then
  echo "--design-shots needs --e2e"
  exit 1
fi
if [ -n "$with_handover" ] && [ -z "$with_e2e" ]; then
  echo "--handover needs --e2e"
  exit 1
fi
# Not the owner's 5432/3080, and one pair per run, so the owner's stack and both runs can live side by side.
case $run in
  t31) db_port=55432 web_port=53080 ;;
  t32) db_port=55433 web_port=53081 ;;
esac
PREFIX=$(printf '%s' "$run" | tr a-z A-Z)
readonly PREFIX

root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
cd "$root"

readonly PROJECT=academy-$run
readonly INSTANCE=$run
readonly TAG=$run
# The T31 names are kept so the diff stays small; the values come from the run.
readonly DB_PORT_T31=$db_port
readonly WEB_PORT_T31=$web_port
readonly NODE_IMAGE=node:22.23.4-alpine
readonly POSTGRES_IMAGE=postgres:17.6-alpine
readonly OVERRIDE=compose.db-port.yaml
readonly FIXTURE_OVERRIDE=compose.fixture-course-root.yaml
readonly HOLD_OVERRIDE=compose.e2e-hold.yaml
readonly API=services/workspace/test/network/api.mjs
readonly PROBE=services/workspace/test/network/probe-isolation.sh
readonly PROBE_USER=probeuser
readonly HELPER=probe-helper-$PROJECT-$INSTANCE
readonly HOST_LISTENER=probe-hostl-$PROJECT-$INSTANCE
# The red run listener-taken starts it on the C3 port before the probe, with GW_LABEL, and removes it after.
readonly FOREIGN_LISTENER=probe-foreign-$PROJECT
# The red runs gateway-path and ipv6-on make these networks, with this label, and remove them after their probe.
readonly GW_NETWORK=probe-gw-$PROJECT
readonly V6_NETWORK=probe-v6-$PROJECT
readonly GW_LABEL=academy.workspace.test-run=gw-$PROJECT
readonly OWNER_VOLUME=academy_db-data
readonly OWNER_TRANSCRIPTS_VOLUME=academy_transcripts
readonly OWNER_IMAGE=academy-web:local
readonly T31_VOLUME=${PROJECT}_db-data
readonly T31_TRANSCRIPTS_VOLUME=${PROJECT}_transcripts
readonly T31_IMAGES=("academy-web:$TAG" "academy-workspace-service:$TAG")
readonly MANAGED=(--filter label=academy.workspace.managed=true --filter "label=academy.workspace.instance=$INSTANCE")

# By $root, not by $0: a relative $0 no longer resolves after the cd above.
. "$root/services/workspace/test/manual/stack-claim.sh"
# Machine-wide, not per worktree: the Docker objects of a slot are machine-wide too.
readonly CLAIM_DIR=/tmp
# Docker's default stop grace (`docker stop -t 10`). The children here are compose, pnpm and Playwright, which stop on
# TERM within seconds; a longer bound would only delay a run that is already being killed.
readonly CHILD_GRACE_SECONDS=10
branch=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)
if ! stack_claim "$CLAIM_DIR" "$run" "branch=$branch worktree=$root"; then
  echo "$PREFIX STOP $STACK_CLAIM_ERROR"
  exit 1
fi
if [ -n "$STACK_CLAIM_RECLAIMED" ]; then
  echo "$PREFIX OK slot claim taken over from a dead run: $STACK_CLAIM_RECLAIMED"
fi
# Children first, claim last: the slot stays claimed until the run's own commands have stopped. The trap keeps the
# status of the exit that fired it.
trap 'stack_stop_children "$CHILD_GRACE_SECONDS" || echo "$PREFIX WARN $STACK_CLAIM_ERROR"
stack_release || echo "$PREFIX WARN slot claim $STACK_CLAIM_PATH not released"' EXIT

# Preflight, fail closed, after the slot claim and before mktemp, openssl and the teardown trap: a refusal creates
# nothing and removes nothing, so leftovers of an earlier run (or a planted object) are never taken for this run's
# own. One reference per listing: `docker image ls` accepts at most one.
for kind in ps volume network; do
  for label in "com.docker.compose.project=$PROJECT" "academy.workspace.instance=$INSTANCE"; do
    case $kind in
      ps) listing=(docker ps -aq --filter "label=$label") ;;
      *) listing=(docker "$kind" ls -q --filter "label=$label") ;;
    esac
    if ! out=$("${listing[@]}"); then echo "$PREFIX STOP preflight listing failed"; exit 1; fi
    if [ -n "$out" ]; then echo "$PREFIX STOP leftovers of $PROJECT exist"; exit 1; fi
  done
done
for image in "${T31_IMAGES[@]}"; do
  if ! out=$(docker image ls -q "$image"); then echo "$PREFIX STOP preflight listing failed"; exit 1; fi
  if [ -n "$out" ]; then echo "$PREFIX STOP leftovers of $PROJECT exist"; exit 1; fi
done
# The red runs' networks and the probe's host listener carry no project or instance label.
probe_leftovers() {
  docker network ls -q --filter "name=^$GW_NETWORK\$" --filter label=academy.workspace.test-run &&
    docker network ls -q --filter "name=^$V6_NETWORK\$" --filter label=academy.workspace.test-run &&
    docker ps -aq --filter "name=^$HOST_LISTENER\$" --filter label=academy.workspace.test-run &&
    docker ps -aq --filter "name=^$FOREIGN_LISTENER\$" --filter label=academy.workspace.test-run
}
if ! out=$(probe_leftovers); then echo "$PREFIX STOP preflight listing failed"; exit 1; fi
if [ -n "$out" ]; then echo "$PREFIX STOP leftovers of $PROJECT exist"; exit 1; fi

tmp=$(mktemp -d)
stack_started=""
status=0
owner_containers=""
owner_transcripts=""
# Under $tmp, so the teardown removes the export with it.
readonly FIXTURE_EXPORT=$tmp/fixture-course-root

# Throwaway secrets of a stack that lives minutes. They travel as `env -i` arguments, so they are briefly visible
# in ps: accepted for these, never for the owner's .env values. Never echoed.
auth_secret=$(openssl rand -hex 32)
service_secret=$(openssl rand -hex 32)

# The workspaces run on NODE_IMAGE, which has no bash: the terminal specs need the compose default /bin/bash
# replaced by the shell that image has.
envv=(env -i "PATH=$PATH" "HOME=$HOME" COMPOSE_ENV_FILES=/dev/null "COMPOSE_PROJECT_NAME=$PROJECT"
  "WEB_IMAGE_TAG=$TAG" "WORKSPACE_SERVICE_IMAGE_TAG=$TAG" "WORKSPACE_INSTANCE=$INSTANCE"
  "DB_PORT=$DB_PORT_T31" "WEB_PORT=$WEB_PORT_T31" "WORKSPACE_IMAGE=$NODE_IMAGE" "TERMINAL_SHELL=/bin/sh"
  "BETTER_AUTH_SECRET=$auth_secret" "WORKSPACE_SERVICE_SECRET=$service_secret"
  "FIXTURE_COURSE_ROOT_EXPORT=$FIXTURE_EXPORT")
base=("${envv[@]}" docker compose -p "$PROJECT" -f docker-compose.yml)
# With --e2e web also gets the e2e read hold; fixture below derives from with_port, so the fixture-root web keeps
# it. Two assignments, no empty-array expansion: macOS /bin/bash 3.2 fails on one under set -u.
if [ -n "$with_e2e" ]; then
  with_port=("${base[@]}" -f "$OVERRIDE" -f "$HOLD_OVERRIDE")
else
  with_port=("${base[@]}" -f "$OVERRIDE")
fi
no_socket=("${base[@]}" -f "$tmp/no-socket.yaml")
fixture=("${with_port[@]}" -f "$FIXTURE_OVERRIDE")

# The P7 red run: the service without the socket mount, course mount kept.
cat >"$tmp/no-socket.yaml" <<'YAML'
services:
  workspace:
    volumes: !override
      - ./course:/course:ro
YAML

# Parses `config --format json` from stdin. Prints only issue paths, never values: the rendered config holds
# the interpolated secrets.
readonly GUARD_JS='
import { z } from "zod";
const [label, root, project, tag, fixtureExport, instance] = process.argv.slice(1);
let text = "";
for await (const chunk of process.stdin) text += chunk;
const named = z.looseObject({ name: z.string(), external: z.boolean().optional() });
const config = z.looseObject({
  name: z.string(),
  services: z.record(z.string(), z.looseObject({
    image: z.string().optional(),
    container_name: z.string().optional(),
    ports: z.array(z.looseObject({ published: z.union([z.string(), z.number()]).optional() })).optional(),
    volumes: z.array(z.looseObject({ type: z.string(), source: z.string().optional(), target: z.string(),
      read_only: z.boolean().optional(),
      bind: z.looseObject({ create_host_path: z.boolean().optional() }).optional() })).optional(),
  })),
  networks: z.record(z.string(), named),
  volumes: z.record(z.string(), named),
}).safeParse(JSON.parse(text));
text = "";
if (!config.success) {
  console.log(`zod issues at: ${config.error.issues.map((issue) => issue.path.join(".")).join(", ")}`);
  process.exit(1);
}
const { name, services, networks, volumes } = config.data;
const issues = [];
const expect = (isTrue, path) => { if (!isTrue) issues.push(path); };
expect(name === project, "name");
expect(services.db?.image === "postgres:17.6-alpine", "services.db.image");
expect(services.web?.image === `academy-web:${tag}`, "services.web.image");
expect(services.workspace?.image === `academy-workspace-service:${tag}`, "services.workspace.image");
expect(services.egress?.image === `academy-workspace-service:${tag}`, "services.egress.image");
expect(volumes["db-data"]?.name === `${project}_db-data`, "volumes.db-data.name");
expect(label === "no-socket" ? volumes.transcripts === undefined : volumes.transcripts?.name === `${project}_transcripts`, "volumes.transcripts.name");
expect(networks.default?.name === `${project}_default`, "networks.default.name");
expect(networks["workspace-api"]?.name === `${project}_workspace-api`, "networks.workspace-api.name");
expect(networks.egress?.name === `${project}_egress`, "networks.egress.name");
// The workspace network carries the name the service gives this run instance, not the project prefix (#293).
expect(networks.workspaces?.name === `wks-${instance}-internal` && networks.workspaces?.external !== true,
  "networks.workspaces.name");
for (const [kind, map] of [["networks", networks], ["volumes", volumes]]) {
  for (const [key, value] of Object.entries(map)) {
    const isWorkspaceNetwork = kind === "networks" && key === "workspaces";
    expect((isWorkspaceNetwork || value.name.startsWith(`${project}_`)) && value.external !== true, `${kind}.${key}`);
  }
}
for (const [key, service] of Object.entries(services)) {
  expect(service.container_name === undefined, `services.${key}.container_name`);
  for (const port of service.ports ?? []) {
    expect(!["5432", "3080"].includes(String(port.published)), `services.${key}.ports`);
  }
}
if (label === "no-socket") {
  const mounts = services.workspace?.volumes ?? [];
  expect(mounts.length === 1 && mounts[0].type === "bind" && mounts[0].source === `${root}/course`
    && mounts[0].target === "/course" && mounts[0].read_only === true, "services.workspace.volumes");
}
if (label === "fixture-root") {
  const mounts = services.web?.volumes ?? [];
  expect(mounts.length === 1 && mounts[0].type === "bind" && mounts[0].source === fixtureExport
    && mounts[0].target === "/fixture-course-root" && mounts[0].read_only === true
    && mounts[0].bind?.create_host_path === false, "services.web.volumes");
  // The fixture tree replaces only the /course mount of the service; the socket and transcripts stay.
  const serviceMounts = services.workspace?.volumes ?? [];
  const course = serviceMounts.filter((mount) => mount.target === "/course");
  expect(serviceMounts.length === 3 && course.length === 1 && course[0].type === "bind"
    && course[0].source === `${root}/tests/fixtures/course-root` && course[0].read_only === true
    && course[0].bind?.create_host_path === false, "services.workspace.volumes");
}
if (issues.length > 0) {
  console.log(`wrong at: ${issues.join(", ")}`);
  process.exit(1);
}'

# guard <label> <compose command...>: exits the script before any up when the file set is not isolated.
guard() {
  local label=$1 config
  shift
  config=$("$@" config --format json 2>/dev/null) || { echo "$PREFIX FAIL guard $label: compose config failed"; exit 1; }
  if ! printf '%s' "$config" | (cd services/workspace && node --input-type=module -e "$GUARD_JS" "$label" "$root" "$PROJECT" "$TAG" "$FIXTURE_EXPORT" "$INSTANCE"); then
    unset config
    echo "$PREFIX FAIL guard $label"
    exit 1
  fi
  unset config
  echo "$PREFIX OK guard $label"
}

# The owner's objects by name (read-only listings only); the final check needs each of them still there.
# grep reads its whole input (no -q): under pipefail an early exit would fail the listing with SIGPIPE.
snapshot() {
  docker volume ls --filter "name=$OWNER_VOLUME" --format '{{.Name}}' | grep -Fx "$OWNER_VOLUME" >/dev/null &&
    docker image ls --format '{{.Repository}}:{{.Tag}}' academy-web | grep -Fx "$OWNER_IMAGE" >/dev/null &&
    docker ps -a --filter label=com.docker.compose.project=academy --format '{{.Names}}'
}

api() { "${base[@]}" exec -T workspace node --input-type=module - "$@" <"$API"; }
no_socket_reach() { "${no_socket[@]}" exec -T workspace node --input-type=module - reach <"$API"; }
probe() { "${envv[@]}" "COMPOSE_FILE=$1" bash "$PROBE" "$PROJECT" "$INSTANCE" "${@:2}"; }

# red_run <name> <expected line regex> <command...>: the command must fail and print the expected line.
red_run() {
  local name=$1 expected=$2 out rc=0
  shift 2
  echo "$PREFIX RED $name BEGIN"
  out=$("$@" 2>&1) || rc=$?
  printf '%s\n' "$out"
  if [ "$rc" -ne 0 ] && grep -Eq "$expected" <<<"$out"; then
    echo "$PREFIX OK red $name: failed as expected (rc=$rc)"
  else
    echo "$PREFIX FAIL red $name: expected a failure with /$expected/ (rc=$rc)"
    status=1
  fi
  echo "$PREFIX RED $name END"
}

teardown() {
  local rc=$? failed=0 ids line
  set +e
  tfail() {
    echo "$PREFIX TEARDOWN FAIL $*"
    failed=1
  }
  # First: every later step (down, image rm) would otherwise race a still running `up --build` or e2e suite.
  stack_stop_children "$CHILD_GRACE_SECONDS" || {
    tfail "$STACK_CLAIM_ERROR"
    pgrep -l -P $$
  }
  if [ -n "$stack_started" ]; then
    api delete "$PROBE_USER" >/dev/null || tfail "delete of the $PROBE_USER workspace through the API"
  fi
  # Before down: a probe workspace still on a stack network (red runs s-row, d-row) would block its removal.
  ids=$(docker ps -aq "${MANAGED[@]}") || tfail "list of $INSTANCE workspace containers"
  if [ -n "$ids" ]; then docker rm -f $ids >/dev/null || tfail "docker rm -f of $INSTANCE workspace containers"; fi
  # The red runs remove their own networks; this catches a run that stopped before that. No member is left: the
  # workspace containers went just above.
  for network in "$GW_NETWORK" "$V6_NETWORK"; do
    ids=$(docker network ls -q --filter "name=^$network\$" --filter label=academy.workspace.test-run) ||
      tfail "list of network $network"
    if [ -n "$ids" ]; then docker network rm $ids >/dev/null || tfail "docker network rm $network"; fi
  done
  # Before down too: an egress probe container left on ${PROJECT}_egress would block the network's removal and,
  # running the service image, the image removal below.
  ids=$(docker ps -aq --filter "name=^egress-rebind-$PROJECT-" --filter "name=^egress-client-$PROJECT-" \
    --filter label=academy.workspace.test-run) || tfail "list of egress probe containers"
  if [ -n "$ids" ]; then docker rm -f $ids >/dev/null || tfail "docker rm -f of egress probe containers"; fi
  "${base[@]}" down --remove-orphans || tfail "compose down --remove-orphans"
  ids=$(docker volume ls -q "${MANAGED[@]}") || tfail "list of $INSTANCE workspace volumes"
  if [ -n "$ids" ]; then docker volume rm $ids >/dev/null || tfail "docker volume rm of $INSTANCE workspace volumes"; fi
  ids=$(docker network ls -q "${MANAGED[@]}") || tfail "list of $INSTANCE workspace networks"
  if [ -n "$ids" ]; then docker network rm $ids >/dev/null || tfail "docker network rm of $INSTANCE workspace networks"; fi
  # A failed listing must be a TEARDOWN FAIL, not read as "absent", so it is captured before grep or test.
  for volume in "$T31_VOLUME" "$T31_TRANSCRIPTS_VOLUME"; do
    if ! ids=$(docker volume ls --filter "name=$volume" --format '{{.Name}}'); then
      tfail "list of volume $volume"
    elif grep -Fx "$volume" >/dev/null <<<"$ids"; then
      docker volume rm "$volume" >/dev/null || tfail "docker volume rm $volume"
    fi
  done
  for image in "${T31_IMAGES[@]}"; do
    if ! ids=$(docker image ls --format '{{.ID}}' "$image"); then
      tfail "list of image $image"
    elif [ -n "$ids" ]; then
      docker image rm "$image" >/dev/null || tfail "docker image rm $image"
    fi
  done
  # The probe removes its helper by Id; this only catches a probe killed before its own teardown.
  ids=$(docker ps -aq --filter "name=^$HELPER\$" --filter label=academy.workspace.test-run) || tfail "list of the probe helper"
  if [ -n "$ids" ]; then docker rm -f $ids >/dev/null || tfail "docker rm -f $HELPER"; fi
  ids=$(docker ps -aq --filter "name=^$HOST_LISTENER\$" --filter label=academy.workspace.test-run) ||
    tfail "list of the probe host listener"
  if [ -n "$ids" ]; then docker rm -f $ids >/dev/null || tfail "docker rm -f $HOST_LISTENER"; fi
  ids=$(docker ps -aq --filter "name=^$FOREIGN_LISTENER\$" --filter label=academy.workspace.test-run) ||
    tfail "list of the red run's foreign listener"
  if [ -n "$ids" ]; then docker rm -f $ids >/dev/null || tfail "docker rm -f $FOREIGN_LISTENER"; fi
  rm -rf "$tmp" || tfail "rm -rf of the temp directory"

  for kind in ps volume network; do
    for label in "com.docker.compose.project=$PROJECT" "academy.workspace.instance=$INSTANCE"; do
      case $kind in
        ps) ids=$(docker ps -aq --filter "label=$label") ;;
        *) ids=$(docker "$kind" ls -q --filter "label=$label") ;;
      esac
      if [ $? -ne 0 ] || [ -n "$ids" ]; then tfail "left behind: $kind with $label"; else echo "$PREFIX OK nothing left: $kind with $label"; fi
    done
  done
  # The label loop above lists no images.
  for image in "${T31_IMAGES[@]}"; do
    ids=$(docker image ls --format '{{.ID}}' "$image")
    if [ $? -ne 0 ] || [ -n "$ids" ]; then tfail "left behind: image $image"; else echo "$PREFIX OK nothing left: image $image"; fi
  done
  if [ -n "$owner_containers" ] || [ -n "$stack_started" ]; then
    if docker volume ls --filter "name=$OWNER_VOLUME" --format '{{.Name}}' | grep -Fx "$OWNER_VOLUME" >/dev/null &&
      docker image ls --format '{{.Repository}}:{{.Tag}}' academy-web | grep -Fx "$OWNER_IMAGE" >/dev/null; then
      echo "$PREFIX OK owner volume and image still there"
    else
      tfail "owner volume $OWNER_VOLUME or image $OWNER_IMAGE missing"
    fi
    if [ -n "$owner_transcripts" ]; then
      if ! ids=$(docker volume ls --filter "name=$OWNER_TRANSCRIPTS_VOLUME" --format '{{.Name}}'); then
        tfail "list of volume $OWNER_TRANSCRIPTS_VOLUME"
      elif grep -Fx "$OWNER_TRANSCRIPTS_VOLUME" >/dev/null <<<"$ids"; then
        echo "$PREFIX OK owner volume $OWNER_TRANSCRIPTS_VOLUME still there"
      else
        tfail "owner volume $OWNER_TRANSCRIPTS_VOLUME missing"
      fi
    fi
    while IFS= read -r line; do
      [ -z "$line" ] && continue
      if docker ps -a --filter label=com.docker.compose.project=academy --format '{{.Names}}' | grep -Fx "$line" >/dev/null; then
        echo "$PREFIX OK owner container still there: $line"
      else
        tfail "owner container missing: $line"
      fi
    done <<<"$owner_containers"
  fi
  # Released even after a surviving child: once $$ exits the claim is stale and taken over anyway, and the red result
  # is the signal.
  stack_release
  case $? in
    0) ;;
    1) tfail "slot claim $STACK_CLAIM_PATH is no longer this run's" ;;
    *) tfail "release of the slot claim $STACK_CLAIM_PATH" ;;
  esac
  if [ "$rc" -ne 0 ] || [ "$status" -ne 0 ] || [ "$failed" -ne 0 ]; then
    echo "$PREFIX RESULT FAIL (run rc=$rc, check status=$status, teardown failed=$failed)"
    exit 1
  fi
  echo "$PREFIX RESULT OK"
  exit 0
}

# web_log_clean <label>: Delta 5. Fails when the log of web's current container has a Next-logged server error; called
# before service-down, which makes web log errors on purpose, and after the fixture-root stage, whose recreate gives
# web a new container and log. Called only as an if condition (set -e is off there), so it returns explicitly.
web_log_clean() {
  local label=$1 log
  log=$("${base[@]}" logs --no-color web) || { echo "$PREFIX FAIL $label: docker compose logs web failed"; return 1; }
  if ! grep -qF 'web: database migrations applied' <<<"$log"; then
    echo "$PREFIX FAIL $label: web log lacks \"web: database migrations applied\"; the guard did not read this stack's web log"
    return 1
  fi
  if grep -nF -e '⨯' -e 'Error [' <<<"$log"; then
    echo "$PREFIX FAIL $label: web logged a server error (matching lines above)"
    return 1
  fi
}

# report_ran_every_test <name>: prints the stats of apps/web/test-results/<name>.json and fails unless they count no
# unexpected and no skipped test and more expected (passed) tests than the one setup test: a spec whose switch is
# lost skips every test, and Playwright exits 0.
report_ran_every_test() {
  node -e 'const [name, file] = process.argv.slice(1); const s = JSON.parse(require("node:fs").readFileSync(file, "utf8")).stats;
console.log(name + " stats: expected=" + s.expected + " unexpected=" + s.unexpected + " skipped=" + s.skipped);
process.exit(s.unexpected === 0 && s.skipped === 0 && s.expected > 1 ? 0 : 1)' "$1" "apps/web/test-results/$1.json"
}

# fixture_spec <name> <env...>: runs e2e/<name>.spec.ts in Chromium with the given environment and the JSON report,
# after removing an earlier run's report, then report_ran_every_test on it.
fixture_spec() {
  local name=$1
  shift
  rm -f "apps/web/test-results/$name.json"
  "$@" E2E_FIXTURE_COURSE_ROOT=1 "PLAYWRIGHT_JSON_OUTPUT_NAME=test-results/$name.json" pnpm --filter @academy/web exec \
    playwright test "e2e/$name.spec.ts" --project=chromium --output "test-results/$name" --reporter=list,json &&
    report_ran_every_test "$name"
}

# run_e2e_stages: seed, the e2e suite, the course-root record, the course-unreadable, course-states and frame-states
# specs, the course-root restore, the lesson_progress and attempts restore, the service-down spec and the fixture-root stage
# against this stack (design 9, order 10). A failed stage sets status and the run goes on, so fixture-restore and
# service-back always run before the probes. The seed password lives only in this function's arguments and is never
# echoed.
run_e2e_stages() {
  local seed_password ids
  seed_password=$(openssl rand -hex 24)
  local e2e_env=("${envv[@]}" ACADEMY_SKIP_ROOT_ENV=1
    "DATABASE_URL=postgres://academy:academy@127.0.0.1:$DB_PORT_T31/academy" SEED_EMAIL=learner@example.com
    "SEED_PASSWORD=$seed_password" "E2E_BASE_URL=http://127.0.0.1:$WEB_PORT_T31" E2E_TERMINAL=1 E2E_WEBKIT=1
    E2E_FIREFOX=1 E2E_DISPOSABLE_STACK=1)
  if "${e2e_env[@]}" pnpm seed; then echo "$PREFIX OK seed"; else echo "$PREFIX FAIL seed"; status=1; fi
  if "${e2e_env[@]}" ${design_shots:+"E2E_DESIGN_SHOTS_DIR=$design_shots"} pnpm test:e2e; then echo "$PREFIX OK e2e"; else echo "$PREFIX FAIL e2e"; status=1; fi
  if [ -n "$with_handover" ]; then
    rm -f apps/web/test-results/handover.json
    if "${e2e_env[@]}" E2E_HANDOVER=1 ${E2E_HANDOVER_REPETITIONS:+"E2E_HANDOVER_REPETITIONS=$E2E_HANDOVER_REPETITIONS"} \
      PLAYWRIGHT_JSON_OUTPUT_NAME=test-results/handover.json pnpm --filter @academy/web exec playwright test \
      e2e/handover.spec.ts --project=chromium --workers=2 --output test-results/handover --reporter=list,json &&
      report_ran_every_test handover; then
      echo "$PREFIX OK handover"
    else
      echo "$PREFIX FAIL handover"
      status=1
    fi
  fi
  # #192: volume-recreated.spec.ts removes one lesson's workspace container and volume of this run's instance and
  # takes the recreated-note screenshots and the destructive button colours (under --design-shots when given).
  rm -f apps/web/test-results/volume-recreated.json
  if "${e2e_env[@]}" E2E_VOLUME_RECREATED=1 "E2E_COMPOSE_PROJECT=$PROJECT" "E2E_WORKSPACE_INSTANCE=$INSTANCE" \
    ${design_shots:+"E2E_DESIGN_SHOTS_DIR=$design_shots"} PLAYWRIGHT_JSON_OUTPUT_NAME=test-results/volume-recreated.json \
    pnpm --filter @academy/web exec playwright test e2e/volume-recreated.spec.ts --project=chromium \
    --output test-results/volume-recreated --reporter=list,json && report_ran_every_test volume-recreated; then
    echo "$PREFIX OK volume-recreated"
  else
    echo "$PREFIX FAIL volume-recreated"
    status=1
  fi
  if web_log_clean web-log; then echo "$PREFIX OK web-log"; else status=1; fi
  # #96, #255, #543: course-unreadable.spec.ts, course-states.spec.ts and frame-states.spec.ts change the course root
  # in this run's web container only (E2E_COMPOSE_PROJECT). The record before them is what the restore after them puts
  # back and compares, whatever they did, so service-down gets the course root as it was. Without a record neither
  # runs: nothing is staged without the specs, and an exact restore needs the record. frame-states.spec.ts also
  # renames lesson_progress or attempts in this run's database and back; progress-restore below puts both back
  # whatever the spec did.
  local has_course_record=0
  if "${base[@]}" exec -T web sh -c 'ls -1A /app/course' >"$tmp/course-listing.txt" &&
    "${base[@]}" exec -T web sh -c "stat -c '%a %n' /app/course /app/course/*/course.yaml" >"$tmp/course-modes.txt"; then
    has_course_record=1
    echo "$PREFIX OK course-record"
  else
    echo "$PREFIX FAIL course-record"
    status=1
  fi
  if [ "$has_course_record" = 1 ]; then
    if "${e2e_env[@]}" E2E_COURSE_UNREADABLE=1 "E2E_COMPOSE_PROJECT=$PROJECT" \
      PLAYWRIGHT_JSON_OUTPUT_NAME=test-results/course-unreadable.json pnpm --filter @academy/web exec \
      playwright test e2e/course-unreadable.spec.ts e2e/course-states.spec.ts e2e/frame-states.spec.ts \
      --project=chromium --workers=1 --output test-results/course-unreadable --reporter=list,json; then
      echo "$PREFIX OK course-unreadable"
    else
      echo "$PREFIX FAIL course-unreadable"
      status=1
    fi
    # One exec reads every mode: a docker compose exec inside a host `while read` loop consumes its stdin.
    if "${base[@]}" exec -u 0 -T web rm -rf /app/course/zzz-empty-course &&
      "${base[@]}" exec -u 0 -T web sh -c 'while read -r mode path; do chmod "$mode" "$path"; done' <"$tmp/course-modes.txt" &&
      "${base[@]}" exec -T web sh -c 'ls -1A /app/course' | diff "$tmp/course-listing.txt" - &&
      "${base[@]}" exec -T web sh -c "stat -c '%a %n' /app/course /app/course/*/course.yaml" | diff "$tmp/course-modes.txt" - &&
      "${base[@]}" exec -T web sh -c 'cat /app/course/*/course.yaml >/dev/null'; then
      echo "$PREFIX OK course-restore"
    else
      echo "$PREFIX FAIL course-restore"
      status=1
    fi
    # The table names are owned by apps/web/e2e/progress-read-fault.ts. One psql session, so the SETs bound the
    # ALTERs; -q drops the command tags and client_min_messages the IF EXISTS notices, so the output is the four
    # labelled lines. ON_ERROR_STOP ends the session at the first failing command, so a failed lesson_progress rename
    # skips the attempts one and the step fails loudly.
    local out
    if out=$("${base[@]}" exec -T db psql -U academy -d academy -v ON_ERROR_STOP=1 -qtA \
      -c "SET client_min_messages = warning" -c "SET lock_timeout = '5s'" -c "SET statement_timeout = '10s'" \
      -c "SELECT CASE WHEN to_regclass('public.lesson_progress_hidden_by_e2e') IS NULL THEN 'lesson_progress_hidden_before=no' ELSE 'lesson_progress_hidden_before=yes' END" \
      -c "ALTER TABLE IF EXISTS lesson_progress_hidden_by_e2e RENAME TO lesson_progress" \
      -c "SELECT CASE WHEN to_regclass('public.lesson_progress') IS NOT NULL AND to_regclass('public.lesson_progress_hidden_by_e2e') IS NULL THEN 'lesson_progress_restored=yes' ELSE 'lesson_progress_restored=no' END" \
      -c "SELECT CASE WHEN to_regclass('public.attempts_hidden_by_e2e') IS NULL THEN 'attempts_hidden_before=no' ELSE 'attempts_hidden_before=yes' END" \
      -c "ALTER TABLE IF EXISTS attempts_hidden_by_e2e RENAME TO attempts" \
      -c "SELECT CASE WHEN to_regclass('public.attempts') IS NOT NULL AND to_regclass('public.attempts_hidden_by_e2e') IS NULL THEN 'attempts_restored=yes' ELSE 'attempts_restored=no' END" 2>&1); then
      printf '%s\n' "$out" | sed "s/^/$PREFIX progress-restore found /"
      if grep -qxE 'lesson_progress_hidden_before=(yes|no)' <<<"$out" && grep -qx 'lesson_progress_restored=yes' <<<"$out" &&
        grep -qxE 'attempts_hidden_before=(yes|no)' <<<"$out" && grep -qx 'attempts_restored=yes' <<<"$out"; then
        echo "$PREFIX OK progress-restore"
      else
        echo "$PREFIX FAIL progress-restore"
        status=1
      fi
    else
      printf '%s\n' "$out" | sed "s/^/$PREFIX progress-restore found /"
      echo "$PREFIX FAIL progress-restore"
      status=1
    fi
  else
    echo "$PREFIX FAIL course-unreadable: no course root record"
    echo "$PREFIX FAIL course-restore: no course root record"
    status=1
  fi
  if "${base[@]}" stop workspace &&
    "${e2e_env[@]}" E2E_SERVICE_DOWN=1 pnpm --filter @academy/web exec playwright test e2e/service-down.spec.ts \
      --project=chromium --output test-results/service-down; then
    echo "$PREFIX OK service-down"
  else
    echo "$PREFIX FAIL service-down"
    status=1
  fi
  # #241: web recreated from the same image with COURSE_ROOT on an export of tests/fixtures/course-root; db, the
  # seeded user and the stopped workspace service stay. Then web is recreated with the run's own file set.
  local is_fixture_web=""
  if "${envv[@]}" pnpm --filter @academy/web exec tsx scripts/export-course.ts export ../../tests/fixtures/course-root \
    "$FIXTURE_EXPORT" && "${fixture[@]}" up -d --no-deps --no-build --wait web; then
    is_fixture_web=1
  fi
  if [ -n "$is_fixture_web" ] && fixture_spec several-courses "${e2e_env[@]}"; then
    echo "$PREFIX OK fixture-root"
  else
    echo "$PREFIX FAIL fixture-root"
    status=1
  fi
  if [ -n "$design_shots" ]; then
    if [ -n "$is_fixture_web" ] && fixture_spec design-shots "${e2e_env[@]}" "E2E_DESIGN_SHOTS_DIR=$design_shots"; then
      echo "$PREFIX OK design-shots"
    else
      echo "$PREFIX FAIL design-shots"
      status=1
    fi
  fi
  # #407: the stopped service starts on the raw fixture tree (the fixture file set mounts it at /course), so web and
  # the service agree on the fixture lessons and their checks. service-back below recreates it on ./course.
  if [ -z "$is_fixture_web" ]; then
    echo "$PREFIX FAIL fixture-checks: web was not recreated over the fixture root"
    status=1
  elif "${fixture[@]}" up -d --no-deps --no-build --wait workspace &&
    fixture_spec fixture-checks "${e2e_env[@]}" E2E_FIXTURE_CHECKS=1; then
    echo "$PREFIX OK fixture-checks"
  else
    echo "$PREFIX FAIL fixture-checks"
    status=1
  fi
  # Without the recreate, web's log is the one service-down filled with errors on purpose.
  if [ -z "$is_fixture_web" ]; then
    echo "$PREFIX FAIL web-log-fixture: web was not recreated over the fixture root"
    status=1
  elif web_log_clean web-log-fixture; then
    echo "$PREFIX OK web-log-fixture"
  else
    status=1
  fi
  if "${with_port[@]}" up -d --no-deps --no-build --wait web; then
    echo "$PREFIX OK fixture-restore"
  else
    echo "$PREFIX FAIL fixture-restore"
    status=1
  fi
  if "${base[@]}" up -d --wait workspace && api reach; then echo "$PREFIX OK service-back"; else echo "$PREFIX FAIL service-back"; status=1; fi
  # This run's e2e workspaces only (managed and instance labels); their volumes stay for the teardown.
  if ids=$(docker ps -aq "${MANAGED[@]}") && { [ -z "$ids" ] || docker rm -f $ids >/dev/null; }; then
    echo "$PREFIX OK e2e-cleanup"
  else
    echo "$PREFIX FAIL e2e-cleanup"
    status=1
  fi
}
# Replaces the claim trap: teardown stops the children and releases the claim itself.
trap teardown EXIT

# Guard every file set before any up, including the COMPOSE_FILE form check-image-migrations.sh uses.
guard base "${base[@]}"
guard db-port "${with_port[@]}"
guard db-port-env "${envv[@]}" "COMPOSE_FILE=docker-compose.yml:$OVERRIDE" docker compose
guard no-socket "${no_socket[@]}"
# Before the export exists: compose config renders the bind source without checking it (Compose 5.6.1).
guard fixture-root "${fixture[@]}"

owner_containers=$(snapshot) || { echo "$PREFIX FAIL owner snapshot ($OWNER_VOLUME, $OWNER_IMAGE, project academy)"; exit 1; }
echo "$PREFIX OK owner snapshot taken"
if ! owner_volumes=$(docker volume ls --filter "name=$OWNER_TRANSCRIPTS_VOLUME" --format '{{.Name}}'); then
  echo "$PREFIX FAIL list of volume $OWNER_TRANSCRIPTS_VOLUME"; exit 1
fi
owner_transcripts=$(grep -Fx "$OWNER_TRANSCRIPTS_VOLUME" <<<"$owner_volumes" || true)

# 16.5 H9: node is pulled only when absent; postgres is never pulled (compose up would, and H9 allows no
# compose pull).
node_id=$(docker image ls --format '{{.ID}}' "$NODE_IMAGE")
postgres_id=$(docker image ls --format '{{.ID}}' "$POSTGRES_IMAGE")
if [ -z "$node_id" ]; then docker pull "$NODE_IMAGE"; fi
if [ -z "$postgres_id" ]; then
  echo "$PREFIX STOP $POSTGRES_IMAGE absent (16.5 H9)"
  exit 1
fi

stack_started=1
"${with_port[@]}" --progress plain up -d --build --wait --wait-timeout 300
curl -fsS -o /dev/null "http://127.0.0.1:$WEB_PORT_T31/"
echo "$PREFIX OK web answers on 127.0.0.1:$WEB_PORT_T31"
api reach
echo "$PREFIX OK workspace service reaches Docker (P7)"
"${envv[@]}" "COMPOSE_FILE=docker-compose.yml:$OVERRIDE" bash apps/web/scripts/check-image-migrations.sh
echo "$PREFIX OK check-image-migrations.sh"
"${envv[@]}" bash services/workspace/test/network/probe-egress.sh "$PROJECT" "$INSTANCE"
echo "$PREFIX OK probe egress"
if [ -n "$with_e2e" ]; then run_e2e_stages; fi
probe "docker-compose.yml:$OVERRIDE" --rows c2
echo "$PREFIX OK probe c2 (db published: the D-row target is reachable, positive control)"

# db recreated without the publish: the default stack the D rows describe.
"${base[@]}" up -d --wait db
probe docker-compose.yml --rows all
echo "$PREFIX OK probe all"

# The red runs. join_and_probe <network>: the probe workspace joins a network before the probe; a failed ensure or
# connect returns 0, which red_run counts as a failed red run.
join_and_probe() {
  local workspace
  workspace=$(api ensure "$PROBE_USER") || return 0
  docker network connect "$1" "$workspace" || return 0
  probe docker-compose.yml --rows all
}
# join_new_network_and_probe <network> <docker network create options...>: join_and_probe on a network made for
# the red run, removed after the probe, whose own teardown deleted the workspace, so the network has no member.
join_new_network_and_probe() {
  local network=$1 rc=0
  shift
  docker network create "$@" --label "$GW_LABEL" "$network" >/dev/null || return 0
  join_and_probe "$network" || rc=$?
  docker network rm "$network" >/dev/null || echo "$PREFIX FAIL remove of network $network (the teardown retries)"
  return "$rc"
}
# The S row: the probe workspace joins the service's network.
red_run s-row '^NP S1 FAIL .* REACHABLE$' join_and_probe "${PROJECT}_workspace-api"
# The D2 row: the probe workspace joins db's network while db publishes nothing, so D2 must stay strict.
red_run d-row '^NP D2 FAIL .* REACHABLE$' join_and_probe "${PROJECT}_default"
# A workspace with direct egress: the proxy's network is not internal and has a gateway. red_run checks one line,
# so the same join runs twice, once for the direct connection and once for a resolver that forwards.
red_run direct-egress '^NP E3 FAIL 1\.1\.1\.1:443 REACHABLE$' join_and_probe "${PROJECT}_egress"
red_run direct-dns '^NP DNS FAIL api\.anthropic\.com RESOLVED ' join_and_probe "${PROJECT}_egress"
# An internal network without gateway mode isolated keeps a host address on its bridge.
red_run gateway-path '^NP G1 FAIL .*:39128 REACHABLE$' join_new_network_and_probe "$GW_NETWORK" --internal
# Another run's host listener holds the C3 port: the probe's own exits at once and C3 is answered by the other.
foreign_listener_and_probe() {
  local id rc=0
  id=$(docker run -d --pull never --name "$FOREIGN_LISTENER" --network host --label "$GW_LABEL" "$NODE_IMAGE" \
    node -e "require('node:net').createServer((s) => { s.on('error', () => {}); s.end(); }).listen(39128, '0.0.0.0')") ||
    return 0
  probe docker-compose.yml --rows all || rc=$?
  docker rm -f "$id" >/dev/null || echo "$PREFIX FAIL remove of $FOREIGN_LISTENER (the teardown retries)"
  return "$rc"
}
red_run listener-taken '^NP C3 FAIL probe-hostl-.* running=false after G2 ' foreign_listener_and_probe
# IPv6 on a workspace interface.
red_run ipv6-on '^NP N4 FAIL eth1 ' join_new_network_and_probe "$V6_NETWORK" --internal --ipv6 \
  -o com.docker.network.bridge.gateway_mode_ipv4=isolated

# P7's red run last, then the service gets its socket back so the teardown can delete through the API.
"${no_socket[@]}" up -d --wait workspace
red_run no-socket '^P7 status=503 code=docker-unavailable$' no_socket_reach
"${base[@]}" up -d --wait workspace
api reach
echo "$PREFIX OK workspace service reaches Docker again after the red run"
