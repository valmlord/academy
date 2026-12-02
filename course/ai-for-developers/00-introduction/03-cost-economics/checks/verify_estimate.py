"""Grade answers.json against values computed from the pristine prices and logs in data/.

Numeric fields out of tolerance are named (they cannot be enumerated). The enum fields
(largest_component, cheaper_per_task) get one joint pass/fail signal, never a per-field result or a
count of wrong fields: a count lets a coordinate search find the key field by field within the
attempt cap (student run C8). The lever is not graded here (Stepan's decision 2026-10-28): cost-quiz
Q2 and the mentor assess it.

Exit codes (ADR-0007 rule 3, ADR-0001 item 8): 0 passed; 3 format error, not counted toward the
attempt limit and decided before any expected value is computed; 1 wrong answer, counted.
"""

import errno
import json
import math
import os
import stat
import sys
from pathlib import Path
from typing import Any

CHECKS_DIR = Path(__file__).resolve().parent
DATA = CHECKS_DIR / "data"
ANSWER_NAME = "answers.json"
# A link could point at the grader's own reference answer, and a FIFO would block the read, so only a regular
# file in the working directory is graded (rule L, #275). O_PATH needs only search permission on the directory.
DIRECTORY_FLAGS = os.O_PATH | os.O_DIRECTORY | os.O_NOFOLLOW
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
LINK_MESSAGE = "{path}: символическая ссылка; нужен обычный файл или папка, а не ссылка"
NOT_REGULAR_MESSAGE = "{path}: не обычный файл; нужен обычный файл"
SESSIONS = ("a", "b", "c")
COMPONENTS = ("output", "uncached-input", "cache-read")
REPRICE_TIER = "mid"
# Tolerance from the design: 1% of the expected value, never tighter than a tenth of a cent.
RELATIVE_TOLERANCE = 0.01
ABSOLUTE_TOLERANCE_USD = 0.001
TOKENS_PER_PRICE_UNIT = 1_000_000
PASSED_EXIT = 0
FORMAT_ERROR_EXIT = 3
COUNTED_EXIT = 1


class AnswerFormatError(Exception):
    pass


def reject_constant(name: str) -> None:
    raise AnswerFormatError(f"answers.json: недопустимое значение {name}: нужен строгий JSON")


def load_rows(name: str) -> list[dict[str, Any]]:
    lines = (DATA / "sessions" / f"{name}.jsonl").read_text(encoding="utf-8").splitlines()
    return [json.loads(line) for line in lines if line.strip()]


def components(rows: list[dict[str, Any]], prices: dict[str, Any], tier: str | None = None) -> dict[str, float]:
    total = {c: 0.0 for c in COMPONENTS}
    for row in rows:
        price = prices["tiers"][tier or row["tier"]]
        total["uncached-input"] += row["input_tokens"] * price["inputPerMTok"] / TOKENS_PER_PRICE_UNIT
        total["cache-read"] += (
            row["cache_read_input_tokens"] * price["inputPerMTok"] * price["cacheReadMultiplier"] / TOKENS_PER_PRICE_UNIT
        )
        total["output"] += row["output_tokens"] * price["outputPerMTok"] / TOKENS_PER_PRICE_UNIT
    return total


def expected_values() -> dict[str, Any]:
    prices = json.loads((DATA / "prices.json").read_text(encoding="utf-8"))
    rows = {name: load_rows(name) for name in SESSIONS}
    parts = {name: components(rows[name], prices) for name in SESSIONS}
    cost = {name: sum(parts[name].values()) for name in SESSIONS}
    miss = next(r["turn"] for r in rows["b"][1:] if r["cache_read_input_tokens"] == 0)
    return {
        "session_cost_usd": cost,
        "a_repriced_on_mid_tier_usd": sum(components(rows["a"], prices, REPRICE_TIER).values()),
        "b_cache_miss_turn": miss,
        "largest_component": {name: max(parts[name], key=parts[name].__getitem__) for name in SESSIONS},
        "cheaper_per_task": "a" if cost["a"] < cost["c"] else "c",
    }


def number_problem(value: Any) -> str:
    """Empty for a finite number, otherwise what is wrong with the value."""
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return "ожидается число"
    try:
        is_finite = math.isfinite(value)
    except OverflowError:
        # An int too large for a float: the tolerance arithmetic would overflow on it too.
        return "число слишком большое"
    # NaN and Infinity are rejected while parsing, so a non-finite value is a literal like 1e999.
    return "" if is_finite else "число слишком большое"


def refuse_if_not_regular(cwd_fd: int, open_error: OSError) -> None:
    """Refuses a non-link, non-regular entry whose open failed with an errno other than ENOENT, ELOOP, ENOTDIR.

    A socket opens with ENXIO and a FIFO or directory the grader may not read with EACCES; both are refused
    here as not regular. An unreadable regular file, a link, or an lstat that fails returns, and the caller
    re-raises.
    """
    try:
        mode = os.stat(ANSWER_NAME, dir_fd=cwd_fd, follow_symlinks=False).st_mode
    except OSError:
        return
    if not stat.S_ISLNK(mode) and not stat.S_ISREG(mode):
        raise AnswerFormatError(NOT_REGULAR_MESSAGE.format(path=ANSWER_NAME)) from open_error


def read_answer_bytes() -> bytes | None:
    """The answer file's bytes, read once from one descriptor; None when there is no such file.

    A link or a non-regular file is refused, including a socket or a FIFO the open itself fails on (ENXIO,
    EACCES); any other OS error propagates, an unreadable regular file among them.
    """
    cwd_fd = os.open(".", DIRECTORY_FLAGS)
    try:
        try:
            file_fd = os.open(ANSWER_NAME, FILE_FLAGS, dir_fd=cwd_fd)
        except OSError as error:
            if error.errno == errno.ENOENT:
                return None
            if error.errno not in (errno.ELOOP, errno.ENOTDIR):
                refuse_if_not_regular(cwd_fd, error)
                raise
            try:
                mode = os.stat(ANSWER_NAME, dir_fd=cwd_fd, follow_symlinks=False).st_mode
            except OSError:
                return None
            if stat.S_ISLNK(mode):
                raise AnswerFormatError(LINK_MESSAGE.format(path=ANSWER_NAME)) from error
            return None
        # Checked before open(): it refuses a directory descriptor with its own error.
        if not stat.S_ISREG(os.fstat(file_fd).st_mode):
            os.close(file_fd)
            raise AnswerFormatError(NOT_REGULAR_MESSAGE.format(path=ANSWER_NAME))
        with open(file_fd, "rb") as handle:
            return handle.read()
    finally:
        os.close(cwd_fd)


def load_answers() -> dict[str, Any]:
    answer_bytes = read_answer_bytes()
    if answer_bytes is None:
        raise AnswerFormatError("answers.json не найден в корне рабочего места")
    try:
        text = answer_bytes.decode("utf-8")
    except UnicodeDecodeError as error:
        raise AnswerFormatError("answers.json: файл не в кодировке UTF-8") from error
    try:
        data = json.loads(text, parse_constant=reject_constant)
    except json.JSONDecodeError as error:
        raise AnswerFormatError(f"answers.json: невалидный JSON (строка {error.lineno})") from error
    except RecursionError as error:
        raise AnswerFormatError("answers.json: невалидный JSON (слишком глубокая вложенность)") from error
    except ValueError as error:
        # Outside JSONDecodeError, json.loads raises ValueError only for an integer longer than
        # Python's int-string conversion limit (sys.get_int_max_str_digits, 4300 digits by default).
        raise AnswerFormatError("answers.json: невалидный JSON (слишком длинное число)") from error
    if not isinstance(data, dict):
        raise AnswerFormatError("answers.json: ожидается объект")
    errors: list[str] = []
    for group in ("session_cost_usd", "largest_component"):
        if not isinstance(data.get(group), dict) or set(data[group]) != set(SESSIONS):
            errors.append(f"answers.json: {group}: ожидается объект с ключами a, b, c")
    if not errors:
        for name in SESSIONS:
            problem = number_problem(data["session_cost_usd"][name])
            if problem:
                errors.append(f"answers.json: session_cost_usd.{name}: {problem}")
            if data["largest_component"][name] not in COMPONENTS:
                errors.append(f"answers.json: largest_component.{name}: ожидается одно из {'|'.join(COMPONENTS)}")
    problem = number_problem(data.get("a_repriced_on_mid_tier_usd"))
    if problem:
        errors.append(f"answers.json: a_repriced_on_mid_tier_usd: {problem}")
    miss = data.get("b_cache_miss_turn")
    if not isinstance(miss, int) or isinstance(miss, bool):
        errors.append("answers.json: b_cache_miss_turn: ожидается целое число")
    if data.get("cheaper_per_task") not in ("a", "c"):
        errors.append("answers.json: cheaper_per_task: ожидается \"a\" или \"c\"")
    if errors:
        raise AnswerFormatError("\n".join(errors))
    return data


def within_tolerance(actual: float, expected: float) -> bool:
    return abs(actual - expected) <= max(RELATIVE_TOLERANCE * expected, ABSOLUTE_TOLERANCE_USD)


def main() -> int:
    try:
        answers = load_answers()
    except AnswerFormatError as error:
        print("Ошибка формата (попытка не засчитывается):")
        print(error)
        return FORMAT_ERROR_EXIT
    expected = expected_values()
    numeric_misses: list[str] = []
    for name in SESSIONS:
        if not within_tolerance(answers["session_cost_usd"][name], expected["session_cost_usd"][name]):
            numeric_misses.append(f"session_cost_usd.{name}")
    if not within_tolerance(answers["a_repriced_on_mid_tier_usd"], expected["a_repriced_on_mid_tier_usd"]):
        numeric_misses.append("a_repriced_on_mid_tier_usd")
    if answers["b_cache_miss_turn"] != expected["b_cache_miss_turn"]:
        numeric_misses.append("b_cache_miss_turn")
    enums_right = (
        all(answers["largest_component"][n] == expected["largest_component"][n] for n in SESSIONS)
        and answers["cheaper_per_task"] == expected["cheaper_per_task"]
    )
    if not numeric_misses and enums_right:
        print("Пройдено: все поля верны.")
        return PASSED_EXIT
    if numeric_misses:
        print("Вне допуска или неверны: " + ", ".join(numeric_misses))
    if not enums_right:
        print("Поля-перечисления (largest_component, cheaper_per_task): не все верны.")
    return COUNTED_EXIT


if __name__ == "__main__":
    sys.exit(main())
