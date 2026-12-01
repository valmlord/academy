"""Run every module's shared-file check; `pnpm content:validate` runs this after the lesson validator.

Usage, from anywhere:
    python3 -I check_shared_files.py   # exit 1 if any module line says FAILED

The modules are listed by name rather than found by a glob, so a module whose script disappears is reported
instead of being skipped. A shared_files.py in a module missing from the list is reported too, so a new module's
script cannot go unchecked.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

COURSE = Path(__file__).resolve().parent
MODULES = ["01-spec-driven-development", "02-agentic-patterns", "03-subagent-orchestration", "04-final-project",
           "05-legacy-code"]
SCRIPT_NAME = "shared_files.py"


def check_module(module: str) -> str:
    script = COURSE / module / SCRIPT_NAME
    if not script.is_file():
        return f"{module}: FAILED (no {SCRIPT_NAME})"
    # The child writes straight to our stdout, so ours must be flushed first to keep the lines in order.
    sys.stdout.flush()
    exit_code = subprocess.run([sys.executable, "-I", str(script), "check"], check=False).returncode
    return f"{module}: ok" if exit_code == 0 else f"{module}: FAILED (exit {exit_code})"


def unlisted_modules() -> list[str]:
    return sorted(script.parent.name for script in COURSE.glob(f"*/{SCRIPT_NAME}") if script.parent.name not in MODULES)


def main() -> int:
    failed = False
    for module in MODULES:
        line = check_module(module)
        print(line)
        failed = failed or "FAILED" in line
    for module in unlisted_modules():
        print(f"{module}: FAILED ({SCRIPT_NAME} not in the runner's list)")
        failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
