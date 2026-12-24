# One isolated-stack run per slot (#653). Sourced by isolated-stack.sh and stack-claim.test.sh; sourcing only defines
# the functions below. The claim is one symlink whose target text is the owner record
#   pid=<pid> start=<ps lstart of pid> | run=<run> <desc> at=<UTC time>
# made with `ln -sn`, which is atomic and refuses an existing link. A holder is live while its pid exists with the
# same start time; a pid alone could belong to a later, unrelated process. Every function checks each rc itself and
# never relies on errexit, because the script calls them in `if` conditions, where bash turns errexit off.
# bash 3.2 (macOS /bin/bash): no BASHPID, so the owner is `$$`.

# stack_claim_path <dir> <run>: the claim link of the slot, per uid, so two users of one machine never collide.
stack_claim_path() {
  printf '%s/academy-isolated-stack-%s-%s.lock\n' "$1" "$(id -u)" "$2"
}

# stack_claim_start_of <pid>: the start time of <pid>, empty when it is gone. Pinned to LC_ALL=C TZ=UTC because
# lstart is localised and in local time, so two sessions would otherwise read one process differently; BSD ps pads
# the field with spaces, hence the squeeze and trim. Returns 0 even under pipefail when ps finds no such pid.
stack_claim_start_of() {
  local out
  out=$(LC_ALL=C TZ=UTC ps -o lstart= -p "$1" 2>/dev/null) || out=""
  out=$(printf '%s' "$out" | tr -s ' ')
  out=${out# }
  out=${out% }
  printf '%s\n' "$out"
}

# stack_claim <dir> <run> <desc>: 0 claimed (sets STACK_CLAIM_PATH, STACK_CLAIM_RECORD, STACK_CLAIM_RECLAIMED), 1 held
# by a live owner or lost a race, 2 refused, 3 stale holder whose reclaim token exists. rc != 0 sets
# STACK_CLAIM_ERROR. Text read from a link is passed through `tr -cd '[:print:]'` before it reaches a message, because
# anyone who can write the directory can plant it. readlink is called by its bare name so the test can shadow it.
stack_claim() {
  local dir=$1 run=$2 desc=$3
  local path me record holder shown current hpid hstart cur token re
  # Set once the next attempt is the last one: its refusal is reported as rc 1, never reclaimed again.
  local is_final_attempt=""
  # The reclaim token this call holds while it replaces a stale link; removed whatever the attempt returns.
  local held_token=""
  STACK_CLAIM_ERROR=""
  STACK_CLAIM_RECLAIMED=""
  if [ ! -d "$dir" ]; then
    STACK_CLAIM_ERROR="$dir is not a directory"
    return 2
  fi
  path=$(stack_claim_path "$dir" "$run")
  me=$(stack_claim_start_of $$)
  # Fail closed: a record with no start would look stale to every reader and be taken over at once.
  if [ -z "$me" ]; then
    STACK_CLAIM_ERROR="cannot read the start time of pid $$ with ps"
    return 2
  fi
  record="pid=$$ start=$me | run=$run $desc at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  re='^pid=([0-9]+) start=([^|]+) \| '
  while :; do
    # `-d` follows a link, so `-L` decides; `ln -sn` into a real directory would "succeed" inside it.
    if { [ -e "$path" ] || [ -d "$path" ]; } && [ ! -L "$path" ]; then
      [ -z "$held_token" ] || rm -f "$held_token"
      STACK_CLAIM_ERROR="$path is not a claim link (a directory or a file); remove it by hand"
      return 2
    fi
    if ln -sn "$record" "$path" 2>/dev/null; then
      [ -z "$held_token" ] || rm -f "$held_token"
      if [ ! -L "$path" ] || [ "$(readlink "$path")" != "$record" ]; then
        STACK_CLAIM_ERROR="$path does not hold this run's record after ln"
        return 2
      fi
      STACK_CLAIM_PATH=$path
      STACK_CLAIM_RECORD=$record
      if [ -n "$held_token" ]; then
        STACK_CLAIM_RECLAIMED=$shown
      fi
      return 0
    fi
    if [ -n "$is_final_attempt" ]; then
      [ -z "$held_token" ] || rm -f "$held_token"
      current=$(readlink "$path" 2>/dev/null) || current=""
      current=$(printf '%s' "$current" | LC_ALL=C tr -cd '[:print:]')
      STACK_CLAIM_ERROR="$run is claimed by $current; use the other slot or wait"
      return 1
    fi
    # The owner may have released between the attempt and this read: one more attempt.
    if ! holder=$(readlink "$path" 2>/dev/null); then
      is_final_attempt=1
      continue
    fi
    shown=$(printf '%s' "$holder" | LC_ALL=C tr -cd '[:print:]')
    if ! [[ $holder =~ $re ]]; then
      STACK_CLAIM_ERROR="$path holds no claim record: $shown; remove it by hand"
      return 2
    fi
    hpid=${BASH_REMATCH[1]}
    hstart=${BASH_REMATCH[2]}
    cur=$(stack_claim_start_of "$hpid")
    if [ -n "$cur" ] && [ "$cur" = "$hstart" ]; then
      STACK_CLAIM_ERROR="$run is claimed by $shown; use the other slot or wait"
      return 1
    fi
    # Stale. The token name is fixed by the stale owner, so concurrent reclaimers of it race on one atomic ln and
    # only the winner removes the link; a later stale owner gets a new name, so a dead reclaimer's token never
    # blocks it.
    token="$path.reclaim.$hpid.$(printf '%s' "$hstart" | LC_ALL=C tr -cd '[:alnum:]')"
    if { [ -e "$token" ] || [ -d "$token" ]; } && [ ! -L "$token" ]; then
      STACK_CLAIM_ERROR="$token is not a claim link (a directory or a file); remove it by hand"
      return 2
    fi
    if ! ln -sn "$record" "$token" 2>/dev/null; then
      if ! current=$(readlink "$path" 2>/dev/null); then
        is_final_attempt=1
        continue
      fi
      if [ "$current" = "$holder" ]; then
        STACK_CLAIM_ERROR="$run is claimed by $shown, whose process is gone, but $token exists: another run is"
      STACK_CLAIM_ERROR+=" reclaiming it now, or one died mid-reclaim. If ps shows no isolated-stack.sh $run, remove"
      STACK_CLAIM_ERROR+=" $path and $token"
        return 3
      fi
      current=$(printf '%s' "$current" | LC_ALL=C tr -cd '[:print:]')
      STACK_CLAIM_ERROR="$run is claimed by $current; use the other slot or wait"
      return 1
    fi
    if [ ! -L "$token" ] || [ "$(readlink "$token")" != "$record" ]; then
      STACK_CLAIM_ERROR="$token does not hold this run's record after ln"
      return 2
    fi
    # Re-read under the token: a reclaimer that read the stale record before another one replaced it must not
    # remove the new owner's link.
    current=$(readlink "$path" 2>/dev/null) || current=""
    if [ "$current" != "$holder" ]; then
      rm -f "$token"
      is_final_attempt=1
      continue
    fi
    if ! rm -f "$path"; then
      rm -f "$token"
      STACK_CLAIM_ERROR="cannot remove the stale claim $path"
      return 2
    fi
    held_token=$token
    is_final_attempt=1
  done
}

# stack_release: 0 removed, 1 nothing of ours there (left in place), 2 rm failed. Compares before removing, so a link
# that another run took over after ours went stale is never removed.
stack_release() {
  local current
  if [ -z "${STACK_CLAIM_PATH:-}" ]; then
    return 1
  fi
  if ! current=$(readlink "$STACK_CLAIM_PATH" 2>/dev/null); then
    return 1
  fi
  if [ "$current" != "${STACK_CLAIM_RECORD:-}" ]; then
    return 1
  fi
  if ! rm -f "$STACK_CLAIM_PATH"; then
    return 2
  fi
  return 0
}

# stack_stop_children <grace seconds>: TERM to every direct child of $$, KILL to what is left after the grace. 0 when
# no child is left, 1 (STACK_CLAIM_ERROR set) when one survived SIGKILL. pgrep and pkill never match themselves, so
# they run as plain commands: inside `$(...)` the substitution's subshell is itself a child of $$ and would count.
# Both pkill calls end in `|| :`: no match is rc 1, and this runs from EXIT traps under errexit, where a bare rc 1
# would end the trap before the release.
stack_stop_children() {
  local grace=$1 deadline
  pkill -TERM -P $$ || :
  deadline=$((SECONDS + grace))
  while pgrep -P $$ >/dev/null; do
    if [ "$SECONDS" -gt "$deadline" ]; then
      break
    fi
    sleep 0.2
  done
  if ! pgrep -P $$ >/dev/null; then
    return 0
  fi
  pkill -KILL -P $$ || :
  deadline=$((SECONDS + 1))
  while pgrep -P $$ >/dev/null; do
    if [ "$SECONDS" -gt "$deadline" ]; then
      STACK_CLAIM_ERROR="children of pid $$ still alive after SIGKILL"
      return 1
    fi
    sleep 0.2
  done
  return 0
}
