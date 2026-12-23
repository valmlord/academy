"""Self-test of verify_reviewer.py: the untouched starter fails, the reference passes, and the model rules hold.

Run with the pinned interpreter (3.10 or later), from anywhere:

    <python3.12> -I selftest_reviewer.py

Each case builds a workspace in a temporary directory (the starter, then the reference overlaid on it and the
files in reference/_deleted.txt removed, then the case's own change) and runs the check there as the grader
does. Every line prints `ok` or `XX`; the exit code is 1 when any line is `XX`.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path

sys.dont_write_bytecode = True

CHECKS = Path(__file__).resolve().parent
LESSON = CHECKS.parent
STARTER = LESSON / "starter"
REFERENCE = CHECKS / "reference"
DELETED_LIST = REFERENCE / "_deleted.txt"
VERIFY = CHECKS / "verify_reviewer.py"
REVIEWER_FILE = Path(".claude/agents/code-reviewer.md")
SETTINGS_FILE = Path(".claude/settings.json")
REVIEWER_MODEL_LINE = "model: claude-sonnet-5-5"
RULE_2_MARK = "R5 (правило курса 2)"
EFFECT_MARK = "R5: "
FAILED_MARK = "не выполнено: "
CHECK_TIMEOUT_SEC = 60

Change = Callable[[Path], None]


def build_workspace(root: Path, *, use_reference: bool) -> None:
    shutil.copytree(STARTER, root, dirs_exist_ok=True)
    if not use_reference:
        return
    shutil.copytree(REFERENCE, root, dirs_exist_ok=True, ignore=shutil.ignore_patterns(DELETED_LIST.name))
    for line in DELETED_LIST.read_text(encoding="utf-8").splitlines():
        if line.strip():
            (root / line.strip()).unlink()


def set_reviewer_model(model: str) -> Change:
    def change(root: Path) -> None:
        path = root / REVIEWER_FILE
        text = path.read_text(encoding="utf-8")
        if text.count(REVIEWER_MODEL_LINE) != 1:
            raise AssertionError(f"{REVIEWER_FILE}: expected one line {REVIEWER_MODEL_LINE!r}")
        path.write_text(text.replace(REVIEWER_MODEL_LINE, f"model: {model}"), encoding="utf-8")
    return change


def set_subagent_model_env(model: str) -> Change:
    def change(root: Path) -> None:
        path = root / SETTINGS_FILE
        settings = json.loads(path.read_text(encoding="utf-8"))
        settings["env"] = {"CLAUDE_CODE_SUBAGENT_MODEL": model}
        path.write_text(json.dumps(settings, indent=2) + "\n", encoding="utf-8")
    return change


def run_check(*, use_reference: bool, change: Change | None) -> tuple[int, str]:
    with tempfile.TemporaryDirectory(prefix="selftest-reviewer-") as scratch:
        root = Path(scratch)
        build_workspace(root, use_reference=use_reference)
        if change is not None:
            change(root)
        completed = subprocess.run([sys.executable, "-I", str(VERIFY)], cwd=root, capture_output=True,
                                   text=True, timeout=CHECK_TIMEOUT_SEC, check=False)
        return completed.returncode, completed.stdout + completed.stderr


def expect(label: str, *, use_reference: bool, change: Change | None, exit_code: int,
           must_contain: str | None = None, must_not_contain: str | None = None) -> bool:
    code, output = run_check(use_reference=use_reference, change=change)
    is_ok = (code == exit_code and (must_contain is None or must_contain in output)
             and (must_not_contain is None or must_not_contain not in output))
    print(f"{'ok' if is_ok else 'XX'}  {label} (exit {code})")
    if not is_ok:
        print("    " + output.strip().replace("\n", "\n    "))
    return is_ok


def main() -> int:
    results = [
        expect("untouched starter fails", use_reference=False, change=None, exit_code=1, must_contain=FAILED_MARK),
        expect("reference passes", use_reference=True, change=None, exit_code=0, must_not_contain=FAILED_MARK),
        expect("env model claude-opus-5-6 without FORCE is a known ID and the reference still passes",
               use_reference=True, change=set_subagent_model_env("claude-opus-5-6"), exit_code=0,
               must_not_contain=FAILED_MARK),
        expect("reviewer on claude-sonnet-5-6 is a known ID and fails only because it is not Sonnet 5.5",
               use_reference=True, change=set_reviewer_model("claude-sonnet-5-6"), exit_code=1,
               must_contain=EFFECT_MARK, must_not_contain=RULE_2_MARK),
        expect("reviewer on claude-mythos-5-2 is a known ID and fails only because it is not Sonnet 5.5",
               use_reference=True, change=set_reviewer_model("claude-mythos-5-2"), exit_code=1,
               must_contain=EFFECT_MARK, must_not_contain=RULE_2_MARK),
        expect("reviewer on alias sonnet follows the Sonnet 5 main session and fails R5",
               use_reference=True, change=set_reviewer_model("sonnet"), exit_code=1,
               must_contain=EFFECT_MARK, must_not_contain=RULE_2_MARK),
        expect("reviewer on unknown ID claude-sonnet-5-7 fails course rule 2",
               use_reference=True, change=set_reviewer_model("claude-sonnet-5-7"), exit_code=1,
               must_contain=RULE_2_MARK),
    ]
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
