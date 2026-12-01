"""Copy the module's shared grader files byte-identical into every lesson that uses them, or check the copies.

Usage, from anywhere:
    python3 -I shared_files.py sync    # copy each master over its copies, then check
    python3 -I shared_files.py check   # exit 1 and list every master or copy that is missing or differs

The masters live in lessons, not in a module-level directory, because `pnpm content:validate` reports every
subdirectory of a module that module.yaml does not list as a lesson. sdd_grammar.py is also copied into two
module 04 lessons; it is declared here so that one sync of its master reaches every copy. That is also why
every path below is printed relative to the course directory: a module 04 path is not inside this module.
"""

from __future__ import annotations

import sys
from pathlib import Path

MODULE = Path(__file__).resolve().parent
COURSE = MODULE.parent
VERIFICATION, SKILLS, ONTOLOGY, SPEC, POCOCK, INTEGRITY = (
    f"{MODULE.name}/{lesson}" for lesson in ("01-verification", "02-skills", "03-domain-ontology",
                                             "04-spec-adr-tasks", "05-pocock-pipeline", "07-integrity-control"))
FINAL_BRIEF, FINAL_SLOTS = "04-final-project/01-brief-to-slices", "04-final-project/03-slot-engine"

# The seam harness of L1, L5 and L7: sdd_seam.py runs the four seam fixtures, sdd_accept.py draws the acceptance
# cases with sdd_seam's oracle, sdd_static.py holds the stage 0 rules.
SEAM_FILES = ["checks/sdd_seam.py", "checks/sdd_accept.py", "checks/sdd_static.py",
              *[f"checks/fixtures/seam_{part}.py" for part in ("bootstrap", "interface", "proxy", "server")]]
# The stop-hook pair and the phrase list only sdd_stophook.py reads.
STOP_HOOK_FILES = ["checks/sdd_stophook.py", "checks/sdd_probegen.py", "checks/data/missing_file_phrases.json"]

# (master lesson, path inside the lesson, [target lessons]); the path is the same in every target.
SHARED: list[tuple[str, str, list[str]]] = [
    (VERIFICATION, "checks/sdd_grammar.py", [SKILLS, ONTOLOGY, SPEC, POCOCK, INTEGRITY, FINAL_BRIEF, FINAL_SLOTS]),
    *[(VERIFICATION, path, [POCOCK, INTEGRITY]) for path in SEAM_FILES],
    *[(VERIFICATION, path, [INTEGRITY]) for path in STOP_HOOK_FILES],
    (POCOCK, "checks/sdd_trace.py", [INTEGRITY]),
]


def pairs() -> list[tuple[Path, Path]]:
    return [(COURSE / master / rel, COURSE / lesson / rel) for master, rel, targets in SHARED for lesson in targets]


def shown(path: Path) -> str:
    return path.relative_to(COURSE).as_posix()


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
