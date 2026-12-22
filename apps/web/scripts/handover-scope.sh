#!/usr/bin/env bash
# Decides whether CI's AC68 handover job runs (#334), and with how many repetitions per case:
#   bash apps/web/scripts/handover-scope.sh <event name> >> "$GITHUB_OUTPUT"
# Run from the root of the checkout. stdout is exactly two lines, `run=true|false` and `repetitions=5|10`, set only
# from literals: on a pull request the script and the file names are the PR's, so nothing read reaches stdout. The
# reason and the changed files, each quoted with %q, go to stderr. schedule: the full set. pull_request and push:
# 5 repetitions, and the job runs when the last commit (HEAD^1 to HEAD; on a pull request HEAD is GitHub's merge of
# the PR into the base) changes a file the handover depends on. Any doubt runs it: a skipped handover is silent, a
# needless one costs time.
set -euo pipefail

event=${1:-}
run=false
repetitions=5

case $event in
  schedule)
    run=true
    repetitions=10
    echo "schedule: the full set" >&2
    ;;
  pull_request | push)
    if ! git rev-parse --verify -q 'HEAD^1' >/dev/null; then
      run=true
      echo "no parent to diff against, running" >&2
    # A push of several commits (a rebase merge, a direct push) would be judged by its last commit only.
    elif [ "$event" = push ] && [ "$(git rev-parse 'HEAD^1')" != "${HANDOVER_PUSH_BEFORE:-}" ]; then
      run=true
      echo "push holds more than the last commit, running" >&2
    else
      list=$(mktemp)
      trap 'rm -f "$list"' EXIT
      # --no-renames: a move out of a listed path must list its old path too.
      git diff -z --no-renames --name-only 'HEAD^1' HEAD >"$list"
      echo "changed files:" >&2
      while IFS= read -r -d '' file; do
        printf '  %q\n' "$file" >&2
        case $file in
          apps/web/* | packages/db/* | packages/lesson-schema/* | docker-compose.yml | compose.db-port.yaml | \
            compose.e2e-hold.yaml | compose.e2e-workspace-down.yaml | .github/workflows/ci.yml | package.json | \
            pnpm-lock.yaml | pnpm-workspace.yaml | turbo.json | tsconfig.base.json | .nvmrc | .dockerignore | .env.example)
            run=true
            ;;
        esac
      done <"$list"
      echo "a file the handover depends on changed: $run" >&2
    fi
    ;;
  *)
    printf "unknown event '%s': handover-scope.sh knows pull_request, push and schedule\n" "$event" >&2
    exit 2
    ;;
esac

printf 'run=%s\nrepetitions=%s\n' "$run" "$repetitions"
