"""Copy the module's shared grader files byte-identical into every lesson that uses them, or check the copies.

Usage, from anywhere:
    python3 -I shared_files.py sync    # copy each master over its copies, then check
    python3 -I shared_files.py check   # exit 1 and list every master, copy or tree file that is missing or differs

The masters live in lessons, not in a module-level directory, because `pnpm content:validate` reports every
subdirectory of a module that module.yaml does not list as a lesson. Each master is the copy in the first lesson
that uses it. The copies of sdd_grammar.py in 01-brief-to-slices and 03-slot-engine are declared by module 01,
which owns their master.

sync never deletes anything: a stray file in a tree copy is reported by check and removed by hand.
"""

from __future__ import annotations

import sys
from pathlib import Path

MODULE = Path(__file__).resolve().parent
L1, L2, L3, L4, L5, L6, L7, L8 = ("01-brief-to-slices", "02-contract-typespec", "03-slot-engine", "04-api-read-side",
                                  "05-api-bookings", "06-booking-page", "07-ci-gate", "08-deploy-and-change")

# (master lesson, path inside the lesson, [target lessons]); the path is the same in every target.
SHARED: list[tuple[str, str, list[str]]] = [
    (L1, "checks/final_runtime.py", [L2, L3, L4, L5, L6, L7, L8]),
    (L1, "checks/tsp_host.mjs", [L2, L3, L4, L5, L6, L7, L8]),
    (L7, "checks/ci_gate.py", [L8]),
    # 08's graders import these as libraries, so they must be the graders 05 ships.
    (L5, "checks/booking_probes.py", [L8]),
    (L5, "checks/verify_integrity.py", [L8]),
    (L5, "checks/verify_bookings_api.py", [L8]),
    (L4, "checks/verify_read_api.py", [L5, L8]),
    (L2, "checks/verify_contract.py", [L8]),
    (L6, "checks/verify_client_sync.py", [L8]),
    (L3, "checks/slot_probes.py", [L4, L5, L6, L8]),
    (L1, "checks/data/model.py", [L3, L4, L5, L6, L8]),
    (L1, "checks/data/tzdata-expected.json", [L3, L4, L5, L6, L7, L8]),
    (L2, "checks/data/openapi.expected.json", [L4, L5, L8]),
    (L2, "checks/data/tsp-js-allowlist.json", [L6, L7, L8]),
    (L4, "checks/data/conformance.json", [L5, L8]),
]

# (master lesson, directory inside the lesson, [target lessons]); each copy must hold exactly the master's files.
# build_refserver reads the reference server from this fixed path, so every lesson must build the same server.
SHARED_TREES: list[tuple[str, str, list[str]]] = [
    (L1, "checks/data/refserver", [L2, L3, L4, L5, L6, L7, L8]),
]


def pairs() -> list[tuple[Path, Path]]:
    return [(MODULE / master / rel, MODULE / lesson / rel) for master, rel, targets in SHARED for lesson in targets]


def tree_pairs() -> list[tuple[Path, Path]]:
    return [(MODULE / master / tree, MODULE / lesson / tree) for master, tree, targets in SHARED_TREES
            for lesson in targets]


def shown(path: Path) -> str:
    return path.relative_to(MODULE).as_posix()


def tree_files(root: Path) -> dict[str, Path]:
    """Every entry under root that is not a directory, by its POSIX path relative to root."""
    if not root.is_dir():
        return {}
    return {path.relative_to(root).as_posix(): path for path in sorted(root.rglob("*"))
            if path.is_symlink() or not path.is_dir()}


def same_bytes(master: Path, copy: Path) -> bool:
    # A link copy is reported even when it points at equal bytes: the checks mount must carry the file itself.
    return copy.is_file() and not copy.is_symlink() and copy.read_bytes() == master.read_bytes()


def sync() -> int:
    for master, copy in pairs():
        if master.is_file():
            copy.parent.mkdir(parents=True, exist_ok=True)
            copy.write_bytes(master.read_bytes())
    for master_root, copy_root in tree_pairs():
        for rel, source in tree_files(master_root).items():
            target = copy_root / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(source.read_bytes())
    return check()


def file_problems() -> list[str]:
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
    return problems


def tree_problems() -> list[str]:
    problems: list[str] = []
    missing_masters: set[Path] = set()
    for master_root, copy_root in tree_pairs():
        master_files = tree_files(master_root)
        if not master_files:
            if master_root not in missing_masters:
                missing_masters.add(master_root)
                problems.append(f"missing master: {shown(master_root)}")
            continue
        copy_files = tree_files(copy_root)
        name = shown(copy_root)
        problems += [f"missing: {name}/{rel}" for rel in sorted(master_files.keys() - copy_files.keys())]
        problems += [f"not in the master: {name}/{rel}" for rel in sorted(copy_files.keys() - master_files.keys())]
        problems += [f"differs from the master: {name}/{rel}" for rel in sorted(master_files.keys() & copy_files.keys())
                     if not same_bytes(master_files[rel], copy_files[rel])]
    return problems


def check() -> int:
    problems = file_problems() + tree_problems()
    for line in problems:
        print(line)
    print(f"shared files: {len(pairs())} copies, {len(tree_pairs())} trees, {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    commands = {"sync": sync, "check": check}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        print(__doc__)
        sys.exit(2)
    sys.exit(commands[sys.argv[1]]())
