"""The fake docker the tests put first on PATH. The harness writes this file as <tmp>/shim/docker.

It answers from table.json beside it (argv prefix -> answers consumed in order, the last repeating) and appends
one JSON line per call to log.jsonl: argv, its environment's keys, PATH, HOME, DOCKER_CONFIG and, for -i, the
sha256 of stdin (a stdin it cannot read fails the call).
"""
import hashlib
import json
import os
import sys

UNSCRIPTED_EXIT = 97
UNREADABLE_STDIN_EXIT = 98
# Python's own locale coercion sets LC_CTYPE inside this process to one of these; it never came from the tool.
COERCED_LC_CTYPE = ("C.UTF-8", "UTF-8")
# CoreFoundation sets this inside every Python process on macOS (`env -i PATH=/usr/bin python3 -I` lists it,
# `env -i PATH=/usr/bin /usr/bin/env` does not), so on macOS it never came from the tool either.
MACOS_ADDED_KEY = "__CF_USER_TEXT_ENCODING"


def _added_by_this_process(key: str) -> bool:
    if key == "LC_CTYPE":
        return os.environ[key] in COERCED_LC_CTYPE
    return key == MACOS_ADDED_KEY and sys.platform == "darwin"


def main() -> int:
    here = os.path.dirname(os.path.abspath(__file__))
    argv = sys.argv[1:]
    keys = sorted(key for key in os.environ if not _added_by_this_process(key))
    entry: dict[str, object] = {"argv": argv, "env_keys": keys}
    entry.update({key: os.environ.get(key) for key in ("PATH", "HOME", "DOCKER_CONFIG")})
    if "-i" in argv:
        try:
            entry["stdin_sha256"] = hashlib.sha256(sys.stdin.buffer.read()).hexdigest()
        except OSError:
            entry["stdin_unreadable"] = True
    with open(os.path.join(here, "table.json"), encoding="utf-8") as file:
        table = json.load(file)
    counts_path = os.path.join(here, "counts.json")
    counts: dict[str, int] = {}
    if os.path.exists(counts_path):
        with open(counts_path, encoding="utf-8") as file:
            counts = json.load(file)
    # The longest matching prefix answers, so a row can override a shorter, more general one.
    matches = [(len(row["prefix"]), i) for i, row in enumerate(table) if argv[: len(row["prefix"])] == row["prefix"]]
    if not matches:
        entry["unscripted"] = True
    with open(os.path.join(here, "log.jsonl"), "a", encoding="utf-8") as file:
        file.write(json.dumps(entry) + "\n")
    if not matches or entry.get("stdin_unreadable"):
        return UNREADABLE_STDIN_EXIT if matches else UNSCRIPTED_EXIT
    index = max(matches)[1]
    answers = table[index]["answers"]
    used = counts.get(str(index), 0)
    counts[str(index)] = used + 1
    with open(counts_path, "w", encoding="utf-8") as file:
        json.dump(counts, file)
    answer = answers[min(used, len(answers) - 1)]
    if answer.get("replace"):
        os.replace(answer["replace"][0], answer["replace"][1])
    sys.stdout.write(answer.get("stdout", ""))
    sys.stderr.write(answer.get("stderr", ""))
    return int(answer.get("exit", 0))


if __name__ == "__main__":
    sys.exit(main())
