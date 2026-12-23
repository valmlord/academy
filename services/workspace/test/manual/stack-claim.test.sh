#!/usr/bin/env bash
# Tests of stack-claim.sh (#653): no Docker, everything under its own mktemp dir, so the real /tmp slot links are never
# read or touched. Claimers are separate bash processes, because `( )` keeps the parent's $$ in bash 3.2 and the claim
# is keyed by $$. STACK_CLAIM_LIB points the test at a mutated copy of the library; STACK_CLAIM_ROUNDS sets the rounds
# of the race cases (T2, T8).
#   bash services/workspace/test/manual/stack-claim.test.sh
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
LIB=${STACK_CLAIM_LIB:-$here/stack-claim.sh}
N=${STACK_CLAIM_ROUNDS:-50}
RUN=t99
D=$(mktemp -d)
export LIB D RUN
# shellcheck source=stack-claim.sh
. "$LIB"
P=$(stack_claim_path "$D" "$RUN")
# A start no live process has, for planted stale records.
readonly EPOCH_START="Thu Jan 1 00:00:00 1970"
readonly BARRIER_SECONDS=10
readonly OUT_SECONDS=30
readonly CHILD_PID_SECONDS=10

passed=0
failed=0
# Direct background pids of this shell, one "<pid> <start>" line each, until reaped.
tracked=""
reaped_rc=0

# kill_child <pid> <start>: SIGKILL only while <pid> still has <start>, so a pid the system reused for an unrelated
# process is never signalled. The check and the kill are not atomic; a reuse within that gap and within the same
# start second is accepted, as in the claim itself.
kill_child() {
  local current
  current=$(stack_claim_start_of "$1")
  if [ -n "$current" ] && [ "$current" = "$2" ]; then
    kill -KILL "$1" 2>/dev/null || :
  fi
}

cleanup() {
  local pid start
  if [ -f "$D/children" ]; then
    while read -r pid start; do
      if [ -n "$pid" ]; then kill_child "$pid" "$start"; fi
    done <"$D/children"
  fi
  while read -r pid start; do
    if [ -n "$pid" ]; then
      kill_child "$pid" "$start"
      wait "$pid" 2>/dev/null || :
    fi
  done <<<"$tracked"
  rm -rf "$D"
}
trap cleanup EXIT

track() {
  tracked="$tracked$1 $(stack_claim_start_of "$1")
"
}

# reap <pid>: wait for it (its rc lands in reaped_rc) and drop it from the tracked list.
reap() {
  local pid start rest=""
  reaped_rc=0
  wait "$1" || reaped_rc=$?
  while read -r pid start; do
    if [ -n "$pid" ] && [ "$pid" != "$1" ]; then rest="$rest$pid $start
"; fi
  done <<<"$tracked"
  tracked=$rest
}

ok() {
  echo "ok $1 $2"
  passed=$((passed + 1))
}

bad() {
  echo "FAIL $1 $2: $3"
  failed=$((failed + 1))
}

# wait_files <seconds> <file>...: 0 once every file exists, 1 at the deadline.
wait_files() {
  local deadline=$((SECONDS + $1)) file
  shift
  for file in "$@"; do
    while [ ! -e "$file" ]; do
      if [ "$SECONDS" -gt "$deadline" ]; then return 1; fi
      sleep 0.05
    done
  done
  return 0
}

reset_dir() {
  rm -f "$D"/ready.* "$D"/out.* "$D"/reclaimed.* "$D"/go "$D"/done "$D"/rl.first "$D"/child.* "$P" "$P".reclaim.*
}

has_tokens() {
  local token
  for token in "$P".reclaim.*; do
    if [ -L "$token" ] || [ -e "$token" ]; then return 0; fi
  done
  return 1
}

# A pid that has exited and been waited for, for planted stale records.
dead_pid() {
  local pid
  sleep 0 &
  pid=$!
  track "$pid"
  reap "$pid"
  printf '%s\n' "$pid"
}

# The claimer: barrier, claim, report, stay alive until `done` so losers judge a live winner, release.
cat >"$D/claimer.sh" <<'EOF'
set -euo pipefail
. "$LIB"
id=$1
: >"$D/ready.$id"
deadline=$((SECONDS + 10))
while [ ! -e "$D/go" ]; do
  if [ "$SECONDS" -gt "$deadline" ]; then
    printf 'rc=9 pid=%s err=no go within 10 s\n' "$$" >"$D/out.$id.tmp"
    mv "$D/out.$id.tmp" "$D/out.$id"
    exit 0
  fi
  sleep 0.05
done
rc=0
stack_claim "$D" "$RUN" "claimer $id" || rc=$?
printf '%s\n' "$STACK_CLAIM_RECLAIMED" >"$D/reclaimed.$id"
printf 'rc=%s pid=%s err=%s\n' "$rc" "$$" "$STACK_CLAIM_ERROR" >"$D/out.$id.tmp"
mv "$D/out.$id.tmp" "$D/out.$id"
deadline=$((SECONDS + 30))
while [ ! -e "$D/done" ] && [ "$SECONDS" -le "$deadline" ]; do sleep 0.05; done
stack_release || :
EOF

# Parsed fields of out.<id>: out_rc, out_pid, out_err.
read_out() {
  local line
  line=$(cat "$D/out.$1")
  out_rc=${line#rc=}
  out_rc=${out_rc%% *}
  out_pid=${line#* pid=}
  out_pid=${out_pid%% *}
  out_err=${line#* err=}
}

# start_claimers <count>: ids 1..count, pids in claimer_pids.
start_claimers() {
  local i pid
  claimer_pids=""
  for i in $(seq 1 "$1"); do
    bash "$D/claimer.sh" "$i" &
    pid=$!
    track "$pid"
    claimer_pids="$claimer_pids $pid"
  done
}

reap_claimers() {
  local pid
  for pid in $claimer_pids; do reap "$pid"; done
}

# race_round <count>: one barrier round; 0 with every out.<id> written, 1 on a timeout (round_error set).
race_round() {
  local count=$1 i ready="" outs=""
  for i in $(seq 1 "$count"); do
    ready="$ready $D/ready.$i"
    outs="$outs $D/out.$i"
  done
  start_claimers "$count"
  # shellcheck disable=SC2086
  if ! wait_files "$BARRIER_SECONDS" $ready; then
    : >"$D/done"
    reap_claimers
    round_error="barrier timed out"
    return 1
  fi
  : >"$D/go"
  # shellcheck disable=SC2086
  if ! wait_files "$OUT_SECONDS" $outs; then
    : >"$D/done"
    reap_claimers
    round_error="no result within $OUT_SECONDS s"
    return 1
  fi
  return 0
}

# child_pair <id>: waits for child.<id>, appends "<pid> <start>" to children and prints it; 1 when the file is
# missing, not a pid, or the child is already gone.
child_pair() {
  local pid start
  if ! wait_files "$CHILD_PID_SECONDS" "$D/child.$1"; then return 1; fi
  pid=$(cat "$D/child.$1")
  case $pid in
    '' | *[!0-9]*) return 1 ;;
  esac
  start=$(stack_claim_start_of "$pid")
  if [ -z "$start" ]; then return 1; fi
  printf '%s %s\n' "$pid" "$start" >>"$D/children"
  printf '%s %s\n' "$pid" "$start"
}

# child_gone <pid> <start>: the orphaned child is reaped by init, not by us, so allow it a moment to disappear.
child_gone() {
  local deadline=$((SECONDS + 1)) current
  while :; do
    current=$(stack_claim_start_of "$1")
    if [ -z "$current" ] || [ "$current" != "$2" ]; then return 0; fi
    if [ "$SECONDS" -gt "$deadline" ]; then return 1; fi
    sleep 0.05
  done
}

t1() {
  local id=T1 name="own claim, lstart stable" pid record
  reset_dir
  cat >"$D/t1.sh" <<'EOF'
set -euo pipefail
. "$LIB"
rc=0
stack_claim "$D" "$RUN" "t1" || rc=$?
first=$(stack_claim_start_of $$)
sleep 1
second=$(stack_claim_start_of $$)
printf '%s\n' "$rc" "$$" "$STACK_CLAIM_RECORD" "$first" "$second" >"$D/out.t1.tmp"
mv "$D/out.t1.tmp" "$D/out.t1"
deadline=$((SECONDS + 30))
while [ ! -e "$D/done" ] && [ "$SECONDS" -le "$deadline" ]; do sleep 0.05; done
release_rc=0
stack_release || release_rc=$?
printf '%s\n' "$release_rc" >"$D/release.t1"
EOF
  bash "$D/t1.sh" &
  pid=$!
  track "$pid"
  if ! wait_files "$OUT_SECONDS" "$D/out.t1"; then
    : >"$D/done"
    reap "$pid"
    bad $id "$name" "no result within $OUT_SECONDS s"
    return
  fi
  local rc owner start1 start2 link
  { read -r rc; read -r owner; read -r record; read -r start1; read -r start2; } <"$D/out.t1"
  link=$(readlink "$P" 2>/dev/null) || link=""
  : >"$D/done"
  reap "$pid"
  local release_rc
  release_rc=$(cat "$D/release.t1" 2>/dev/null) || release_rc=missing
  rm -f "$D/release.t1" "$D/out.t1"
  if [ "$rc" != 0 ]; then bad $id "$name" "rc=$rc"; return; fi
  if [ "$link" != "$record" ]; then bad $id "$name" "link [$link] is not the record [$record]"; return; fi
  if [[ $record != "pid=$owner start="* ]]; then
    bad $id "$name" "record [$record] does not start with pid=$owner"
    return
  fi
  if [[ $record != "pid=$owner start=$start1 | "* ]] || [ "$start1" != "$start2" ]; then
    bad $id "$name" "start readings [$start1] [$start2] differ from the record [$record]"
    return
  fi
  if [ "$release_rc" != 0 ]; then bad $id "$name" "release rc=$release_rc"; return; fi
  if [ -L "$P" ]; then bad $id "$name" "link left after release"; return; fi
  ok $id "$name"
}

t2() {
  local id=T2 name="two concurrent claims" round winner wins losses i
  for round in $(seq 1 "$N"); do
    reset_dir
    if ! race_round 2; then bad $id "$name" "round $round: $round_error"; return; fi
    wins=0
    losses=0
    winner=""
    for i in 1 2; do
      read_out "$i"
      if [ "$out_rc" = 0 ]; then
        wins=$((wins + 1))
        winner=$out_pid
      fi
    done
    for i in 1 2; do
      read_out "$i"
      if [ "$out_rc" = 1 ] \
        && [[ $out_err == "$RUN is claimed by pid=$winner start="*"; use the other slot or wait" ]]; then
        losses=$((losses + 1))
      fi
    done
    : >"$D/done"
    reap_claimers
    if [ "$wins" != 1 ] || [ "$losses" != 1 ]; then
      read_out 1
      local first="rc=$out_rc err=$out_err"
      read_out 2
      bad $id "$name" "round $round: $wins winners, $losses losers naming the winner ($first; rc=$out_rc err=$out_err)"
      return
    fi
    if [ -L "$P" ]; then bad $id "$name" "round $round: link left after done"; return; fi
  done
  ok $id "$name"
}

t3() {
  local id=T3 name="owner SIGKILLed" round owner dead_record reclaimed
  for round in 1 2 3 4 5; do
    reset_dir
    if ! race_round 1; then bad $id "$name" "round $round: $round_error"; return; fi
    read_out 1
    if [ "$out_rc" != 0 ]; then
      : >"$D/done"
      reap_claimers
      bad $id "$name" "round $round: owner rc=$out_rc"
      return
    fi
    owner=$claimer_pids
    dead_record=$(readlink "$P")
    kill -KILL $owner
    reap $owner
    rm -f "$D/out.1" "$D/ready.1"
    if ! race_round 1; then bad $id "$name" "round $round: $round_error"; return; fi
    read_out 1
    reclaimed=$(cat "$D/reclaimed.1")
    : >"$D/done"
    reap_claimers
    if [ "$out_rc" != 0 ]; then bad $id "$name" "round $round: rc=$out_rc err=$out_err"; return; fi
    if [ "$reclaimed" != "$dead_record" ]; then
      bad $id "$name" "round $round: reclaimed [$reclaimed], dead record [$dead_record]"
      return
    fi
    if has_tokens; then bad $id "$name" "round $round: a reclaim token is left"; return; fi
  done
  ok $id "$name"
}

t4() {
  local id=T4 name="live pid, wrong start" rc=0
  reset_dir
  ln -sn "pid=$$ start=$EPOCH_START | run=$RUN planted" "$P"
  stack_claim "$D" "$RUN" "t4" || rc=$?
  if [ "$rc" != 0 ]; then bad $id "$name" "rc=$rc err=$STACK_CLAIM_ERROR"; return; fi
  if ! stack_release; then bad $id "$name" "release failed"; return; fi
  ok $id "$name"
}

t5() {
  local id=T5 name="live owner kept" rc=0 planted
  reset_dir
  planted="pid=$$ start=$(stack_claim_start_of $$) | run=$RUN planted"
  ln -sn "$planted" "$P"
  stack_claim "$D" "$RUN" "t5" || rc=$?
  if [ "$rc" != 1 ]; then bad $id "$name" "rc=$rc"; return; fi
  if [ "$STACK_CLAIM_ERROR" != "$RUN is claimed by $planted; use the other slot or wait" ]; then
    bad $id "$name" "err [$STACK_CLAIM_ERROR]"
    return
  fi
  if [ "$(readlink "$P")" != "$planted" ]; then bad $id "$name" "link changed"; return; fi
  ok $id "$name"
}

t6() {
  local id=T6 name="release by a non-owner" rc=0 own
  reset_dir
  if ! stack_claim "$D" "$RUN" "t6"; then bad $id "$name" "claim failed: $STACK_CLAIM_ERROR"; return; fi
  own=$STACK_CLAIM_RECORD
  STACK_CLAIM_RECORD="pid=1 start=$EPOCH_START | run=$RUN foreign"
  stack_release || rc=$?
  STACK_CLAIM_RECORD=$own
  if [ "$rc" != 1 ]; then bad $id "$name" "rc=$rc"; return; fi
  if [ "$(readlink "$P" 2>/dev/null)" != "$own" ]; then bad $id "$name" "link changed"; return; fi
  stack_release || :
  ok $id "$name"
}

t7() {
  local id=T7 name="not a link at the path" rc=0
  reset_dir
  mkdir "$P"
  stack_claim "$D" "$RUN" "t7" || rc=$?
  if [ "$rc" != 2 ]; then bad $id "$name" "directory: rc=$rc"; rm -rf "$P"; return; fi
  if [[ $STACK_CLAIM_ERROR != "$P "*"is not a claim link"* ]]; then
    bad $id "$name" "directory: err [$STACK_CLAIM_ERROR]"
    rm -rf "$P"
    return
  fi
  if [ -n "$(ls -A "$P")" ]; then bad $id "$name" "directory is not empty"; rm -rf "$P"; return; fi
  rmdir "$P"
  printf 'not a claim\n' >"$P"
  rc=0
  stack_claim "$D" "$RUN" "t7" || rc=$?
  if [ "$rc" != 2 ]; then bad $id "$name" "file: rc=$rc"; rm -f "$P"; return; fi
  if [[ $STACK_CLAIM_ERROR != *"is not a claim link"* ]]; then
    bad $id "$name" "file: err [$STACK_CLAIM_ERROR]"
    rm -f "$P"
    return
  fi
  if [ "$(cat "$P")" != "not a claim" ]; then bad $id "$name" "file content changed"; rm -f "$P"; return; fi
  rm -f "$P"
  ok $id "$name"
}

t8() {
  local id=T8 name="three reclaimers of one stale link" round wins winner others i
  for round in $(seq 1 "$N"); do
    reset_dir
    ln -sn "pid=$(dead_pid) start=$EPOCH_START | run=$RUN stale" "$P"
    if ! race_round 3; then bad $id "$name" "round $round: $round_error"; return; fi
    wins=0
    winner=""
    for i in 1 2 3; do
      read_out "$i"
      if [ "$out_rc" = 0 ]; then
        wins=$((wins + 1))
        winner=$out_pid
      fi
    done
    others=0
    for i in 1 2 3; do
      read_out "$i"
      if [ "$out_rc" = 3 ] || { [ "$out_rc" = 1 ] && [[ $out_err == "$RUN is claimed by pid=$winner start="* ]]; }; then
        others=$((others + 1))
      fi
    done
    local tokens_left=""
    if has_tokens; then tokens_left=1; fi
    : >"$D/done"
    reap_claimers
    if [ "$wins" != 1 ] || [ "$others" != 2 ]; then
      bad $id "$name" "round $round: $wins winners, $others expected losers"
      return
    fi
    if [ -n "$tokens_left" ]; then bad $id "$name" "round $round: a reclaim token is left"; return; fi
    if [ -L "$P" ]; then bad $id "$name" "round $round: link left after done"; return; fi
  done
  ok $id "$name"
}

t9() {
  local id=T9 name="interrupted reclaim" rc=0 pid stale token
  reset_dir
  pid=$(dead_pid)
  stale="pid=$pid start=$EPOCH_START | run=$RUN stale"
  token="$P.reclaim.$pid.$(printf '%s' "$EPOCH_START" | LC_ALL=C tr -cd '[:alnum:]')"
  ln -sn "$stale" "$P"
  ln -sn "pid=$pid start=$EPOCH_START | run=$RUN dead reclaimer" "$token"
  stack_claim "$D" "$RUN" "t9" || rc=$?
  if [ "$rc" != 3 ]; then bad $id "$name" "rc=$rc err=$STACK_CLAIM_ERROR"; rm -f "$token"; return; fi
  if [[ $STACK_CLAIM_ERROR != *"remove $P and $token"* ]]; then
    bad $id "$name" "err [$STACK_CLAIM_ERROR]"
    rm -f "$token"
    return
  fi
  if [ "$(readlink "$P")" != "$stale" ]; then bad $id "$name" "link changed"; rm -f "$token"; return; fi
  rm -f "$token"
  ok $id "$name"
}

t10() {
  local id=T10 name="subshells do not release" pid
  reset_dir
  cat >"$D/t10.sh" <<'EOF'
set -euo pipefail
. "$LIB"
stack_claim "$D" "$RUN" "t10" || exit 1
trap stack_release EXIT
x=$(echo a)
( : )
if [ "$(readlink "$STACK_CLAIM_PATH")" = "$STACK_CLAIM_RECORD" ]; then
  echo kept >"$D/out.t10"
else
  echo lost >"$D/out.t10"
fi
EOF
  bash "$D/t10.sh" &
  pid=$!
  track "$pid"
  reap "$pid"
  local seen
  seen=$(cat "$D/out.t10" 2>/dev/null) || seen=missing
  rm -f "$D/out.t10"
  if [ "$reaped_rc" != 0 ]; then bad $id "$name" "claimer rc=$reaped_rc"; return; fi
  if [ "$seen" != kept ]; then bad $id "$name" "link after the subshells: $seen"; return; fi
  if [ -L "$P" ]; then bad $id "$name" "link left after exit"; return; fi
  ok $id "$name"
}

t11() {
  local id=T11 name="SIGTERM releases" pid pair
  reset_dir
  cat >"$D/t11.sh" <<'EOF'
set -euo pipefail
. "$LIB"
stack_claim "$D" "$RUN" "t11" || exit 1
trap stack_release EXIT
sh -c 'echo $$ >"$D/child.11.tmp" && mv "$D/child.11.tmp" "$D/child.11"; exec sleep 30'
EOF
  bash "$D/t11.sh" &
  pid=$!
  track "$pid"
  if ! pair=$(child_pair 11); then
    kill -KILL "$pid" 2>/dev/null || :
    reap "$pid"
    bad $id "$name" "no valid child pid"
    return
  fi
  kill -TERM "$pid"
  reap "$pid"
  local link_left=""
  if [ -L "$P" ]; then link_left=1; fi
  kill_child "${pair%% *}" "${pair#* }"
  if [ -n "$link_left" ]; then bad $id "$name" "link left after TERM"; return; fi
  ok $id "$name"
}

# stop_case <id> <name> <child trap> <min elapsed> <max elapsed>: T13 and T14.
stop_case() {
  local id=$1 name=$2 child_trap=$3 min=$4 max=$5 pid pair started elapsed
  local num=${id#T}
  reset_dir
  cat >"$D/t$num.sh" <<EOF
set -euo pipefail
. "\$LIB"
stack_claim "\$D" "\$RUN" "t$num" || exit 1
trap 'stack_stop_children 5; stack_release' EXIT
sh -c '$child_trap echo \$\$ >"\$D/child.$num.tmp" && mv "\$D/child.$num.tmp" "\$D/child.$num"; exec sleep 30'
EOF
  bash "$D/t$num.sh" &
  pid=$!
  track "$pid"
  if ! pair=$(child_pair "$num"); then
    kill -KILL "$pid" 2>/dev/null || :
    reap "$pid"
    bad "$id" "$name" "no valid child pid"
    return
  fi
  started=$SECONDS
  kill -TERM "$pid"
  reap "$pid"
  elapsed=$((SECONDS - started))
  if ! child_gone "${pair%% *}" "${pair#* }"; then bad "$id" "$name" "child $pair is still alive"; return; fi
  if [ -L "$P" ]; then bad "$id" "$name" "link left"; return; fi
  if [ "$elapsed" -lt "$min" ] || [ "$elapsed" -gt "$max" ]; then
    bad "$id" "$name" "elapsed ${elapsed}s, expected ${min}-${max}s"
    return
  fi
  ok "$id" "$name"
}

t12() {
  local id=T12 name="won token, link changed meanwhile" pid live stale
  reset_dir
  live="pid=$$ start=$(stack_claim_start_of $$) | run=$RUN live"
  stale="pid=$(dead_pid) start=$EPOCH_START | run=$RUN stale"
  ln -sn "$live" "$P"
  cat >"$D/t12.sh" <<'EOF'
set -euo pipefail
. "$LIB"
# The first read returns the stale record, as for a reclaimer that read it before another run replaced it. A marker
# file, because the library calls readlink inside $( ), where a variable would not persist.
readlink() {
  if [ ! -e "$D/rl.first" ]; then
    : >"$D/rl.first"
    printf '%s\n' "$S"
    return 0
  fi
  command readlink "$@"
}
rc=0
stack_claim "$D" "$RUN" "t12" || rc=$?
printf 'rc=%s pid=%s err=%s\n' "$rc" "$$" "$STACK_CLAIM_ERROR" >"$D/out.t12"
EOF
  S=$stale bash "$D/t12.sh" &
  pid=$!
  track "$pid"
  reap "$pid"
  read_out t12
  if [ "$out_rc" != 1 ]; then bad $id "$name" "rc=$out_rc err=$out_err"; return; fi
  if [[ $out_err != *"$RUN is claimed by $live"* ]]; then bad $id "$name" "err [$out_err]"; return; fi
  if [ "$(readlink "$P")" != "$live" ]; then bad $id "$name" "link changed"; return; fi
  if [ ! -e "$D/rl.first" ]; then bad $id "$name" "the readlink shadow was never called"; return; fi
  if has_tokens; then bad $id "$name" "a reclaim token is left"; return; fi
  rm -f "$P"
  ok $id "$name"
}

t1
t2
t3
t4
t5
t6
t7
t8
t9
t10
t11
t12
stop_case T13 "TERM stops the child before release" "" 0 3
# The ignore is set before the pid file exists, so the test never signals a child that still takes TERM; an ignored
# disposition survives exec.
stop_case T14 "child ignores TERM" 'trap "" TERM;' 4 8

echo "stack-claim: $passed passed, $failed failed"
[ "$failed" -eq 0 ]
