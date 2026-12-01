"""Copy the module's shared grader files byte-identical into every lesson that uses them, or check the copies.

Usage, from anywhere:
    python3 -I shared_files.py sync    # copy each master over its copies, then check
    python3 -I shared_files.py check   # exit 1 and list every master or copy that is missing or differs

The masters live in lessons, not in a module-level directory, because `pnpm content:validate` reports every
subdirectory of a module that module.yaml does not list as a lesson. Each master is the copy in the first lesson
that uses it.
"""

from __future__ import annotations

import sys
from pathlib import Path

MODULE = Path(__file__).resolve().parent
L1, L2, L3 = "01-code-over-rules", "02-architecture-checks", "03-failure-analysis"

# (master lesson, path inside the lesson, [target lessons]); the path is the same in every target.
SHARED: list[tuple[str, str, list[str]]] = [
    (L1, "checks/grader_runtime.py", [L2, L3]),
    (L2, "checks/root_render.py", [L3]),
]


def pairs() -> list[tuple[Path, Path]]:
    return [(MODULE / master / rel, MODULE / lesson / rel) for master, rel, targets in SHARED for lesson in targets]


def shown(path: Path) -> str:
    return path.relative_to(MODULE).as_posix()


def same_bytes(master: Path, copy: Path) -> bool:
    # A link copy is reported even when it points at equal bytes: the checks mount must carry the file itself.
    return not copy.is_symlink() and copy.read_bytes() == master.read_bytes()


def sync() -> int:
    for master, copy in pairs():
        if master.is_file():
            copy.parent.mkdir(parents=True, exist_ok=True)
            copy.write_bytes(master.read_bytes())
    return check()


def check() -> int:
    problems: list[str] = []
    missing_masters: set[Path] = set()
    for master, copy in pairs():
        if not master.is_file():
            if master not in missing_masters:
                missing_masters.add(master)
                problems.append(f"missing master: {shown(master)}")
        elif not copy.is_file():
            problems.append(f"missing: {shown(copy)}")
        elif not same_bytes(master, copy):
            problems.append(f"differs from {shown(master)}: {shown(copy)}")
    for line in problems:
        print(line)
    print(f"shared files: {len(pairs())} copies, {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    commands = {"sync": sync, "check": check}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        print(__doc__)
        sys.exit(2)
    sys.exit(commands[sys.argv[1]]())
