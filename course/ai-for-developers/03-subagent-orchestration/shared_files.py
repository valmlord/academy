"""Copy the module's shared grader files byte-identical into every lesson that uses them, or check the copies.

Usage, from anywhere:
    python3 -I shared_files.py sync    # copy each master over its copies
    python3 -I shared_files.py check   # exit 1 and list every copy that is missing or differs

sync never deletes anything: a stray file in a tree copy is reported by check and removed by hand.

Why the masters live in a lesson and not in a module-level directory: `pnpm content:validate` reports every
subdirectory of a module that module.yaml does not list as a lesson ("lesson directory not listed in
module.yaml"). So each file's master is the copy in the first lesson that uses it (design #43, 4.1).
"""

from __future__ import annotations

import sys
from pathlib import Path

MODULE = Path(__file__).resolve().parent
L1, L2, L3, L4, L5, L6 = ("01-read-only-reviewer", "02-role-contracts", "03-coder-reviewer-summarizer",
                          "04-fan-out-synthesizer", "05-citation-gates", "06-handoff-trace")

# (master lesson, path inside the lesson, [(target lesson, path inside the lesson)]).
SHARED: list[tuple[str, str, list[tuple[str, str]]]] = [
    (L1, "checks/agent_defs.py", [(lesson, "checks/agent_defs.py") for lesson in (L2, L3, L4, L5)]),
    (L2, "checks/orchestra_runtime.py", [(lesson, "checks/orchestra_runtime.py") for lesson in (L3, L4, L5, L6)]),
    (L2, "checks/fake_claude.py", [(lesson, "checks/fake_claude.py") for lesson in (L3, L4, L5)]),
    (L2, "checks/data/cli_flags.json", [(lesson, "checks/data/cli_flags.json") for lesson in (L3, L4, L5)]),
    (L2, "checks/data/role_flags.json", [(lesson, "checks/data/role_flags.json") for lesson in (L3, L4, L5)]),
    (L2, "checks/data/result_templates.json",
     [(lesson, "checks/data/result_templates.json") for lesson in (L3, L4, L5)]),
    (L3, "checks/launch.py",
     [(L3, "starter/devtools/launch.py")]
     + [(lesson, path) for lesson in (L4, L5) for path in ("checks/launch.py", "starter/devtools/launch.py")]),
]

# (master lesson, directory inside the lesson, [target lessons]); the directory is the same in every target and
# each copy must hold exactly the master's files. The L1 reference config is copied into every probe project the
# role-call, pipeline, fan-out and gate-wiring checks build, so all four lessons must grade against the same one.
SHARED_TREES: list[tuple[str, str, list[str]]] = [
    (L2, "checks/data/l1-reference-claude-config", [L3, L4, L5]),
]


def pairs() -> list[tuple[Path, Path]]:
    return [(MODULE / master / source, MODULE / lesson / target)
            for master, source, targets in SHARED for lesson, target in targets]


def tree_pairs() -> list[tuple[Path, Path]]:
    return [(MODULE / master / tree, MODULE / lesson / tree) for master, tree, targets in SHARED_TREES
            for lesson in targets]


def tree_files(root: Path) -> dict[str, Path]:
    """Every entry under root that is not a directory, by its POSIX path relative to root."""
    if not root.is_dir():
        return {}
    return {path.relative_to(root).as_posix(): path for path in sorted(root.rglob("*"))
            if path.is_symlink() or not path.is_dir()}


def same_bytes(master: Path, copy: Path) -> bool:
    # A link copy is reported even when it points at equal bytes: the checks mount must carry the file itself.
    return not copy.is_symlink() and copy.read_bytes() == master.read_bytes()


def sync() -> int:
    for master, copy in pairs():
        copy.parent.mkdir(parents=True, exist_ok=True)
        copy.write_bytes(master.read_bytes())
    for master_root, copy_root in tree_pairs():
        for rel, source in tree_files(master_root).items():
            target = copy_root / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(source.read_bytes())
    return check()


def compare_tree(master_root: Path, copy_root: Path) -> list[str]:
    master_files, copy_files = tree_files(master_root), tree_files(copy_root)
    name = copy_root.relative_to(MODULE).as_posix()
    problems = [f"missing: {name}/{rel}" for rel in sorted(master_files.keys() - copy_files.keys())]
    problems += [f"not in the master: {name}/{rel}" for rel in sorted(copy_files.keys() - master_files.keys())]
    problems += [f"differs from the master: {name}/{rel}" for rel in sorted(master_files.keys() & copy_files.keys())
                 if not copy_files[rel].is_file() or not same_bytes(master_files[rel], copy_files[rel])]
    return problems


def check() -> int:
    problems = []
    for master, copy in pairs():
        if not copy.is_file():
            problems.append(f"missing: {copy.relative_to(MODULE)}")
        elif not same_bytes(master, copy):
            problems.append(f"differs from {master.relative_to(MODULE)}: {copy.relative_to(MODULE)}")
    for master_root, copy_root in tree_pairs():
        problems += compare_tree(master_root, copy_root)
    for line in problems:
        print(line)
    # demo_l4.py and selftest_shared.py show this last line as the result, so it keeps the "shared files:" form.
    print(f"shared files: {len(pairs())} copies, {len(tree_pairs())} trees, {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    commands = {"sync": sync, "check": check}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        print(__doc__)
        sys.exit(2)
    sys.exit(commands[sys.argv[1]]())
