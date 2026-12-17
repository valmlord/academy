"""Grade the learner's stdio MCP server (server.py) by talking to it over its stdin and stdout.

Every expected value is computed here from data drawn for this run (stock file, SKUs, ids,
method and tool names, versions), so this file holds no answer key. The learner's server runs in
``python3 -I`` children whose sys.path starts with the workspace; the verdict comes only from the
lines this process read from the children's stdout, never from their exit codes.

Stage 0 decides three uncounted cases (exit 3, docs/check-exit-codes.md) before any scenario: no
regular server.py, a server.py that does not compile, and an ImportError when it is imported. Any
other import failure is a counted failure (exit 1).

Requirement numbers R1-R12 are the ones task.md lists; every failure line names one. The seed goes
to stderr after every child has exited; ``--seed N`` replays a run.
"""

from __future__ import annotations

import json
import os
import queue
import random
import re
import secrets
import shutil
import stat
import subprocess
import sys
import tempfile
import threading
import time
import warnings
from dataclasses import dataclass, field
from pathlib import Path
from typing import IO, Any, Callable

WORKSPACE = Path.cwd()
SERVER_FILE = "server.py"
EXIT_PASS, EXIT_FAIL, EXIT_UNCOUNTED = 0, 1, 3

PROTOCOL_VERSION = "2026-07-28"
# The previous revision is sent on every run: a half dual-era server that still accepts it is the likeliest
# version bug, and a random pick among old revisions left it untested on most runs.
LEGACY_VERSION = "2025-11-25"
KNOWN_METHODS = ("server/discover", "tools/list", "tools/call")
# Dates next to the supported one: a server that compares a prefix ("2026", "2026-07") instead of the
# whole string accepts them.
NEIGHBOUR_VERSIONS = ("2026-07-27", "2026-07-29")
META_VERSION = "io.modelcontextprotocol/protocolVersion"
META_CAPABILITIES = "io.modelcontextprotocol/clientCapabilities"
META_CLIENT_INFO = "io.modelcontextprotocol/clientInfo"
METHOD_NOT_FOUND, INVALID_PARAMS, UNSUPPORTED_VERSION = -32601, -32602, -32022

# Course rules printed in task.md: a response within 5 s, exit within 3 s of EOF, the whole check
# within 90 s so a slow server is reported before the platform's 120 s timeoutSec kill.
RESPONSE_TIMEOUT_SEC = 5.0
EXIT_TIMEOUT_SEC = 3.0
STAGE0_TIMEOUT_SEC = 10.0
TOTAL_BUDGET_SEC = 90.0
# After the process exits, how long a reader thread may take to hand over the last lines.
DRAIN_WAIT_SEC = 1.0
SESSION_COUNT = 3
STDERR_KEEP_BYTES = 4096
STDERR_SHOWN_LINES = 20
RECEIVED_SHOWN_CHARS = 300
# One stdout line longer than this is not a plausible MCP message here; reading stops at it.
MAX_LINE_BYTES = 1 << 20

SKU_RE = re.compile(r"[A-Z]{3}-[0-9]{4}")
SKU_PATTERN = "^[A-Z]{3}-[0-9]{4}$"
TOOL_NAME = "get_stock"
SENTENCE_END = re.compile(r"[.!?](?=\s|$)")
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
TOKEN_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"
PRODUCT_WORDS = ("blue", "kettle", "steel", "mug", "large", "tray", "oak", "lamp", "glass", "pan")
STOCK_ITEM_RANGE = (6, 10)
NOISE_FIELD_RANGE = (3, 5)
NOISE_VALUE_CHARS = (200, 400)
QUANTITY_MAX = 500
CALL_OK_COUNT = 3
# Requests per run, summed over the scenario list in build_steps; IdSource draws exactly this many ids.
REQUEST_COUNT = 32
ID_INT_MAX = 10**6

REQUIREMENT_TITLES = {
    1: "кадрирование stdout и время ответа",
    2: "id и форма ответа",
    3: "уведомления без ответа",
    4: "запрос без опоры на предыдущие",
    5: "server/discover",
    6: "tools/list",
    7: "tools/call: успешный результат",
    8: "tools/call: ошибки исполнения инструмента",
    9: "ошибки протокола",
    10: "проверка _meta и версии",
    11: "initialize",
    12: "выход по EOF",
}

STAGE0_MESSAGES = {
    "not_regular": "нужен обычный файл server.py в корне рабочей папки, не ссылка.",
}

BOOTSTRAP = r'''
import runpy, sys
workspace = sys.argv[1]
path = workspace + "/server.py"
sys.argv[:] = [path]
sys.path.insert(0, workspace)
runpy.run_path(path, run_name="__main__")
'''

BOOTSTRAP0 = r'''
import os, runpy, sys
workspace, report_fd = sys.argv[1], int(sys.argv[2])
path = workspace + "/server.py"
sys.argv[:] = [path]
sys.path.insert(0, workspace)
try:
    runpy.run_path(path, run_name="academy_stage0")
except ImportError as error:
    report = "import " + type(error).__name__ + " " + str(error)[:200].replace("\n", " ")
except BaseException as error:
    report = "other " + type(error).__name__
else:
    report = "ok"
os.write(report_fd, (report + "\n").encode("utf-8", "replace"))
os._exit(0)
'''

Failure = tuple[int, str]


class BudgetExceeded(Exception):
    pass


class Clock:
    """The 90 s budget, counted from the grader's start."""

    def __init__(self) -> None:
        self.deadline = time.monotonic() + TOTAL_BUDGET_SEC

    def remaining(self) -> float:
        return self.deadline - time.monotonic()

    def cap(self, seconds: float) -> float:
        return max(0.0, min(seconds, self.remaining()))


# -- run data ------------------------------------------------------------------------------


def token(rng: random.Random, length: int) -> str:
    return "".join(rng.choice(TOKEN_ALPHABET) for _ in range(length))


def draw_sku(rng: random.Random) -> str:
    return "".join(rng.choice(LETTERS) for _ in range(3)) + "-" + f"{rng.randrange(10000):04d}"


def build_stock(rng: random.Random) -> list[dict[str, Any]]:
    """6-10 records shaped like sample_stock.json, with random noise fields and long values; exactly one has quantity 0."""
    item_count = rng.randint(*STOCK_ITEM_RANGE)
    skus: list[str] = []
    while len(skus) < item_count:
        sku = draw_sku(rng)
        if sku not in skus:
            skus.append(sku)
    records = []
    for sku in skus:
        record: dict[str, Any] = {
            "sku": sku,
            "quantity": rng.randint(0, QUANTITY_MAX),
            "location": f"{rng.choice(LETTERS[:8])}-{rng.randrange(100):02d}",
        }
        noise_count = rng.randint(*NOISE_FIELD_RANGE)
        noise_names: list[str] = []
        while len(noise_names) < noise_count:
            # A letter first keeps the name an identifier; the length keeps it apart from sku/quantity/location.
            name = rng.choice(TOKEN_ALPHABET[:26]) + token(rng, rng.randint(9, 14))
            if name not in noise_names:
                noise_names.append(name)
        for name in noise_names:
            words = []
            target = rng.randint(*NOISE_VALUE_CHARS)
            while len(" ".join(words)) < target:
                words.append(token(rng, rng.randint(2, 9)))
            record[name] = " ".join(words)[:target]
        items = list(record.items())
        rng.shuffle(items)
        records.append(dict(items))
    for record in records:
        if record["quantity"] == 0:
            record["quantity"] = rng.randint(1, QUANTITY_MAX)
    rng.choice(records)["quantity"] = 0
    return records


def bad_sku_strings(rng: random.Random, valid: str) -> list[str]:
    candidates = [
        valid.lower(),
        f"{rng.choice(PRODUCT_WORDS)} {rng.choice(PRODUCT_WORDS)}",
        str(rng.randint(1000, 9999999)),
        valid.replace("-", " "),
        "",
    ]
    return [c for c in candidates if not SKU_RE.search(c)]


class IdSource:
    """Request ids: random integers and strings, unique in the run, with one id 0 and at least 3 of each type."""

    def __init__(self, rng: random.Random, count: int) -> None:
        kinds = ["int", "int", "int", "str", "str", "str"] + [rng.choice(("int", "str")) for _ in range(count - 6)]
        rng.shuffle(kinds)
        zero_at = rng.choice([i for i, kind in enumerate(kinds) if kind == "int"])
        digits_at = rng.choice([i for i, kind in enumerate(kinds) if kind == "str"])
        used: set[Any] = set()
        self.ids: list[Any] = []
        for index, kind in enumerate(kinds):
            while True:
                if index == zero_at:
                    value: Any = 0
                elif index == digits_at:
                    value = str(rng.randint(1, 9999))
                elif kind == "int":
                    value = rng.randint(1, ID_INT_MAX)
                else:
                    value = f"req-{token(rng, 8)}"
                key = (type(value).__name__, value)
                if key not in used:
                    used.add(key)
                    self.ids.append(value)
                    break

    def next(self) -> Any:
        return self.ids.pop()


# -- steps ---------------------------------------------------------------------------------


@dataclass
class Step:
    label: str
    requirement: int
    message: dict[str, Any]
    check: Callable[[dict[str, Any]], list[Failure]] | None = None  # None for a notification
    # Steps of one group ask the same thing in different positions; R4 compares their outcomes.
    group: str = ""
    first_in_session: bool = False
    pinned_after_success: bool = False
    passed: bool = False
    failed_own_requirement: bool = False
    sent: str | None = None
    received: str | None = None

    @property
    def is_notification(self) -> bool:
        return self.check is None


def valid_meta(rng: random.Random) -> dict[str, Any]:
    return {
        META_VERSION: PROTOCOL_VERSION,
        META_CAPABILITIES: {},
        META_CLIENT_INFO: {"name": f"grader-{token(rng, 4)}", "version": "1.0"},
    }


def is_int(value: Any) -> bool:
    return type(value) is int


def expect_result(response: dict[str, Any], requirement: int) -> tuple[dict[str, Any] | None, list[Failure]]:
    if "result" in response and isinstance(response["result"], dict):
        return response["result"], []
    error = response.get("error")
    if isinstance(error, dict):
        return None, [(requirement, f"нужен result, а пришла ошибка JSON-RPC {error.get('code')!r}")]
    return None, [(requirement, "нужен result (объект)")]


def expect_error(response: dict[str, Any], requirement: int, code: int | None) -> tuple[dict[str, Any] | None, list[Failure]]:
    error = response.get("error")
    if not isinstance(error, dict):
        wanted = "ошибка JSON-RPC" if code is None else f"ошибка JSON-RPC с code {code}"
        return None, [(requirement, f"нужна {wanted}, а пришёл result")]
    if code is not None and not (is_int(error.get("code")) and error["code"] == code):
        return error, [(requirement, f"error.code должен быть {code}, а пришёл {error.get('code')!r}")]
    return error, []


def check_cache_hints(result: dict[str, Any], requirement: int) -> list[Failure]:
    failures: list[Failure] = []
    if result.get("resultType") != "complete":
        failures.append((requirement, "в result нужен resultType: \"complete\""))
    ttl = result.get("ttlMs")
    if not (is_int(ttl) and ttl >= 0):
        failures.append((requirement, "ttlMs должен быть целым числом >= 0 (не строкой и не true/false)"))
    if result.get("cacheScope") not in ("public", "private"):
        failures.append((requirement, "cacheScope должен быть \"public\" или \"private\""))
    return failures


def check_discover(response: dict[str, Any]) -> list[Failure]:
    result, failures = expect_result(response, 5)
    if result is None:
        return failures
    failures += check_cache_hints(result, 5)
    versions = result.get("supportedVersions")
    if not (isinstance(versions, list) and PROTOCOL_VERSION in versions):
        failures.append((5, f"supportedVersions должен быть списком, в котором есть \"{PROTOCOL_VERSION}\""))
    capabilities = result.get("capabilities")
    if not (isinstance(capabilities, dict) and isinstance(capabilities.get("tools"), dict)):
        failures.append((5, "capabilities.tools должен быть объектом: сервер с инструментами объявляет tools"))
    return failures


def sentence_count(text: str) -> int:
    return sum(1 for piece in SENTENCE_END.split(text) if any(ch.isalpha() for ch in piece))


def check_tool_definition(tool: Any) -> list[Failure]:
    if not isinstance(tool, dict):
        return [(6, "элемент tools должен быть объектом")]
    failures: list[Failure] = []
    if tool.get("name") != TOOL_NAME:
        failures.append((6, f"name инструмента должен быть \"{TOOL_NAME}\", а пришёл {tool.get('name')!r}"))
    schema = tool.get("inputSchema")
    sku = schema.get("properties", {}).get("sku") if isinstance(schema, dict) and isinstance(schema.get("properties"), dict) else None
    if not (isinstance(schema, dict) and schema.get("type") == "object"):
        failures.append((6, "inputSchema должен быть объектом JSON Schema с type: \"object\""))
    elif not isinstance(sku, dict) or sku.get("type") != "string":
        failures.append((6, "inputSchema.properties.sku должен быть {\"type\": \"string\", ...}"))
    elif sku.get("pattern") != SKU_PATTERN:
        failures.append((6, f"inputSchema.properties.sku.pattern должен быть ровно {SKU_PATTERN}"))
    elif not (isinstance(schema.get("required"), list) and "sku" in schema["required"]):
        failures.append((6, "inputSchema.required должен содержать \"sku\""))
    elif schema.get("additionalProperties") is not False:
        failures.append((6, "inputSchema.additionalProperties должен быть false"))
    description = tool.get("description")
    if not isinstance(description, str):
        failures.append((6, "у инструмента нужен description (строка)"))
    else:
        problems = []
        if sentence_count(description) < 3:
            problems.append("в нём меньше 3 предложений")
        if "sku" not in description.lower():
            problems.append("в нём нет слова sku")
        if not SKU_RE.search(description):
            problems.append("в нём нет примера кода вида ABC-1234")
        if problems:
            failures.append((6, "description не по правилу курса: " + ", ".join(problems)))
    return failures


def check_tools_list(response: dict[str, Any]) -> list[Failure]:
    result, failures = expect_result(response, 6)
    if result is None:
        return failures
    failures += check_cache_hints(result, 6)
    tools = result.get("tools")
    if not (isinstance(tools, list) and len(tools) == 1):
        failures.append((6, "tools должен быть списком ровно из одного инструмента"))
        return failures
    return failures + check_tool_definition(tools[0])


def joined_text(result: dict[str, Any]) -> str | None:
    content = result.get("content")
    if not (isinstance(content, list) and content):
        return None
    texts = []
    for item in content:
        if not (isinstance(item, dict) and item.get("type") == "text" and isinstance(item.get("text"), str)):
            return None
        texts.append(item["text"])
    return " ".join(texts)


def make_call_ok_check(record: dict[str, Any]) -> Callable[[dict[str, Any]], list[Failure]]:
    def check(response: dict[str, Any]) -> list[Failure]:
        result, failures = expect_result(response, 7)
        if result is None:
            return failures
        if result.get("resultType") != "complete":
            failures.append((7, "в result нужен resultType: \"complete\""))
        if result.get("isError", False) is not False:
            failures.append((7, "успешный вызов: isError отсутствует или false"))
        content = result.get("content")
        if not (isinstance(content, list) and len(content) == 1 and isinstance(content[0], dict)
                and content[0].get("type") == "text" and isinstance(content[0].get("text"), str)):
            failures.append((7, "content должен быть списком ровно из одного элемента {\"type\": \"text\", \"text\": ...}"))
            return failures
        try:
            shaped = json.loads(content[0]["text"])
        except ValueError:
            failures.append((7, "text должен быть JSON-объектом с ключами sku, quantity, location"))
            return failures
        if not isinstance(shaped, dict):
            failures.append((7, "text должен быть JSON-объектом с ключами sku, quantity, location"))
            return failures
        extra = sorted(set(shaped) - {"sku", "quantity", "location"})
        missing = sorted({"sku", "quantity", "location"} - set(shaped))
        if extra:
            failures.append((7, "в объекте лишние ключи (модели нужны только sku, quantity, location): " + ", ".join(extra[:6])))
        if missing:
            failures.append((7, "в объекте нет ключей: " + ", ".join(missing)))
        for key in ("sku", "quantity", "location"):
            if key in shaped and not (type(shaped[key]) is type(record[key]) and shaped[key] == record[key]):
                failures.append((7, f"{key} = {shaped[key]!r}, а в STOCK_FILE у этой записи {record[key]!r}"))
        return failures
    return check


def make_tool_error_check(must_contain_sku: str | None) -> Callable[[dict[str, Any]], list[Failure]]:
    """R8: (a) when must_contain_sku is set, the text names that SKU; (b) otherwise sku and an example."""
    def check(response: dict[str, Any]) -> list[Failure]:
        if isinstance(response.get("error"), dict):
            return [(8, "ошибка в аргументах или неизвестный sku - это result с isError: true, а не ошибка JSON-RPC")]
        result, failures = expect_result(response, 8)
        if result is None:
            return failures
        if result.get("resultType") != "complete":
            failures.append((8, "в result нужен resultType: \"complete\""))
        if result.get("isError") is not True:
            failures.append((8, "нужен isError: true"))
        text = joined_text(result)
        if text is None:
            failures.append((8, "content должен быть непустым списком элементов {\"type\": \"text\", \"text\": ...}"))
            return failures
        if must_contain_sku is not None:
            if must_contain_sku not in text:
                failures.append((8, "текст ошибки должен называть sku, которого нет на складе"))
        else:
            problems = []
            if "sku" not in text.lower():
                problems.append("слово sku")
            if not SKU_RE.search(text):
                problems.append("пример верного кода вида ABC-1234")
            if problems:
                failures.append((8, "в тексте ошибки нет: " + ", ".join(problems)))
        return failures
    return check


def make_error_code_check(requirement: int, code: int) -> Callable[[dict[str, Any]], list[Failure]]:
    def check(response: dict[str, Any]) -> list[Failure]:
        return expect_error(response, requirement, code)[1]
    return check


def make_version_check(requested: str) -> Callable[[dict[str, Any]], list[Failure]]:
    def check(response: dict[str, Any]) -> list[Failure]:
        error, failures = expect_error(response, 10, UNSUPPORTED_VERSION)
        if error is None or failures:
            return failures
        data = error.get("data")
        if not (isinstance(data, dict) and isinstance(data.get("supported"), list)
                and PROTOCOL_VERSION in data["supported"]):
            failures.append((10, f"error.data.supported должен быть списком с \"{PROTOCOL_VERSION}\""))
        if not (isinstance(data, dict) and data.get("requested") == requested):
            failures.append((10, "error.data.requested должен быть версией из запроса"))
        return failures
    return check


def check_initialize(response: dict[str, Any]) -> list[Failure]:
    error, failures = expect_error(response, 11, None)
    if error is None:
        return failures
    message = error.get("message")
    text = (message if isinstance(message, str) else "") + json.dumps(error.get("data"))
    if PROTOCOL_VERSION not in text:
        failures.append((11, f"в message или data ошибки нужно назвать поддерживаемую версию {PROTOCOL_VERSION}"))
    return failures


def request(ids: IdSource, method: str, params: dict[str, Any] | None) -> dict[str, Any]:
    message: dict[str, Any] = {"jsonrpc": "2.0", "id": ids.next(), "method": method}
    if params is not None:
        message["params"] = params
    return message


def params_for(rng: random.Random, method: str, records: list[dict[str, Any]]) -> dict[str, Any]:
    """Valid params (besides _meta) for a known method."""
    if method == "tools/call":
        return {"name": TOOL_NAME, "arguments": {"sku": rng.choice(records)["sku"]}}
    return {}


def method_cover(rng: random.Random, count: int) -> list[str]:
    """count methods in random order, each known method at least once, so no method is skipped on a run."""
    methods = list(KNOWN_METHODS) + [rng.choice(KNOWN_METHODS) for _ in range(count - len(KNOWN_METHODS))]
    rng.shuffle(methods)
    return methods


def future_version(rng: random.Random) -> str:
    return f"2027-{rng.randint(1, 12):02d}-{rng.randint(1, 28):02d}"


def same_year_version(rng: random.Random) -> str:
    """A random 2026 date other than the supported revision, so a year check fails it."""
    while True:
        version = f"2026-{rng.randint(1, 12):02d}-{rng.randint(1, 28):02d}"
        if version != PROTOCOL_VERSION:
            return version


def keep_id_zero_off_twins(sessions: list[list[Step]]) -> None:
    """Move id 0 off an R4 twin: a server that drops id 0 would otherwise fail a twin and read as R4."""
    steps = [step for session in sessions for step in session if "id" in step.message]
    is_twin = [step.first_in_session or step.pinned_after_success for step in steps]
    zero = next(i for i, step in enumerate(steps) if is_int(step.message["id"]) and step.message["id"] == 0)
    if not is_twin[zero]:
        return
    other = next(i for i, twin in enumerate(is_twin) if not twin)
    steps[zero].message["id"], steps[other].message["id"] = steps[other].message["id"], 0


def build_steps(rng: random.Random, records: list[dict[str, Any]]) -> list[list[Step]]:
    """Three sessions: fixed first requests (R4), the rest shuffled, four notifications placed inside."""
    ids = IdSource(rng, REQUEST_COUNT)
    skus = {r["sku"] for r in records}

    def meta() -> dict[str, Any]:
        return valid_meta(rng)

    def call(arguments: Any, name: str | None = TOOL_NAME) -> dict[str, Any]:
        params: dict[str, Any] = {"_meta": meta(), "arguments": arguments}
        if name is not None:
            params["name"] = name
        return request(ids, "tools/call", params)

    # One successful call always hits the item with quantity 0 (build_stock plants it), so a truthiness check
    # on the quantity fails on every run, not only when the draw happens to give 0.
    empty_record = next(r for r in records if r["quantity"] == 0)
    # call_ok[0] opens session 1 as an R4 twin; the empty item goes to a later call, so a quantity bug is
    # reported as R7 and never read as state dependence.
    others = rng.sample([r for r in records if r is not empty_record], CALL_OK_COUNT - 1)
    ok_records = [others[0], empty_record, *others[1:]]
    call_ok = [Step("tools/call get_stock с sku из STOCK_FILE", 7, call({"sku": r["sku"]}), make_call_ok_check(r),
                    group="call_ok") for r in ok_records]
    tools_list = [Step("tools/list", 6, request(ids, "tools/list", {"_meta": meta()}), check_tools_list,
                       group="tools_list") for _ in range(2)]
    # The first two are the R4 twins (one opens session 3, one is pinned after a success): both are future
    # dates on the same method, so only session state can make one pass and the other fail. The other three
    # cover every method once, so a server that skips the check for one method fails on every run.
    twin_method = rng.choice(KNOWN_METHODS)
    versions = [future_version(rng), future_version(rng), LEGACY_VERSION, same_year_version(rng),
                rng.choice(NEIGHBOUR_VERSIONS)]
    methods = [twin_method, twin_method] + method_cover(rng, len(KNOWN_METHODS))
    version_steps = []
    for position, (version, method) in enumerate(zip(versions, methods)):
        version_meta = dict(meta(), **{META_VERSION: version})
        params = dict(params_for(rng, method, records), _meta=version_meta)
        version_steps.append(Step(f"{method} с версией {version} в _meta", 10, request(ids, method, params),
                                  make_version_check(version), group="version" if position < 2 else ""))

    unknown_sku = draw_sku(rng)
    while unknown_sku in skus:
        unknown_sku = draw_sku(rng)
    # Every class of malformed string is sent on every run: a server that, say, upper-cases the input
    # before matching accepts only the lowercase one.
    bad_string_steps = [
        Step(f"tools/call get_stock с sku не в формате ABC-1234 ({json.dumps(bad)})", 8, call({"sku": bad}),
             make_tool_error_check(None))
        for bad in bad_sku_strings(rng, rng.choice(records)["sku"])
    ]
    shuffled_steps = [
        Step("server/discover", 5, request(ids, "server/discover", {"_meta": meta()}), check_discover),
        Step("tools/call get_stock с sku, которого нет на складе", 8, call({"sku": unknown_sku}),
             make_tool_error_check(unknown_sku)),
        Step("tools/call get_stock без sku (arguments: {})", 8, call({}), make_tool_error_check(None)),
        Step("tools/call get_stock с sku-числом", 8, call({"sku": rng.randint(1000, 999999)}),
             make_tool_error_check(None)),
        Step("неизвестный метод", 9,
             request(ids, f"x-{token(rng, 6)}/{token(rng, 6)}", {"_meta": meta()}),
             make_error_code_check(9, METHOD_NOT_FOUND)),
        Step("tools/call с неизвестным именем инструмента", 9, call({"sku": rng.choice(records)["sku"]},
             name=f"{TOOL_NAME}_{token(rng, 5)}"), make_error_code_check(9, INVALID_PARAMS)),
        Step("tools/call без params.name", 9, call({"sku": rng.choice(records)["sku"]}, name=None),
             make_error_code_check(9, INVALID_PARAMS)),
        Step("initialize (рукопожатие старых ревизий)", 11,
             request(ids, "initialize", {"protocolVersion": LEGACY_VERSION, "capabilities": {},
                                         "clientInfo": {"name": "legacy-client", "version": "1.0"}}),
             check_initialize),
        call_ok[1], call_ok[2], tools_list[1], *version_steps[2:], *bad_string_steps,
    ]
    # Every method gets each _meta case, and each case is the request's only error: a tools/call without
    # params would also lack `name`, and the -32602 from the name check would hide a missing _meta check.
    # So "params omitted" and "params: {}" go only to the methods that need nothing besides _meta.
    no_params_method, empty_params_method = rng.sample(("server/discover", "tools/list"), 2)
    meta_steps = [
        Step(f"{no_params_method} без params", 10, request(ids, no_params_method, None),
             make_error_code_check(10, INVALID_PARAMS)),
        Step(f"{empty_params_method} с params: {{}}", 10, request(ids, empty_params_method, {}),
             make_error_code_check(10, INVALID_PARAMS)),
        Step("tools/call без _meta (name и arguments верные)", 10,
             request(ids, "tools/call", params_for(rng, "tools/call", records)),
             make_error_code_check(10, INVALID_PARAMS)),
    ]
    for method in KNOWN_METHODS:
        for missing in (META_VERSION, META_CAPABILITIES):
            partial = {k: v for k, v in meta().items() if k != missing}
            meta_steps.append(Step(f"{method} без {missing} в _meta", 10,
                                   request(ids, method, dict(params_for(rng, method, records), _meta=partial)),
                                   make_error_code_check(10, INVALID_PARAMS)))
    shuffled_steps += meta_steps

    sessions: list[list[Step]] = [[call_ok[0]], [tools_list[0]], [version_steps[0]]]
    for session in sessions:
        session[0].first_in_session = True
    rng.shuffle(shuffled_steps)
    for index, step in enumerate(shuffled_steps):
        sessions[index % SESSION_COUNT].append(step)
    for session in sessions[1:]:
        rest = session[1:]
        rng.shuffle(rest)
        session[1:] = rest
    pinned = version_steps[1]
    pinned.pinned_after_success = True
    pinned_session = sessions[rng.randrange(2)]
    pinned_session.insert(rng.randint(1, len(pinned_session)), pinned)

    notifications = [
        Step("уведомление notifications/initialized", 3,
             {"jsonrpc": "2.0", "method": "notifications/initialized", "params": {"_meta": meta()}}),
        Step("уведомление notifications/x-... без params", 3,
             {"jsonrpc": "2.0", "method": f"notifications/x-{token(rng, 6)}"}),
        Step("tools/list без id (это уведомление)", 3,
             {"jsonrpc": "2.0", "method": "tools/list", "params": {"_meta": meta()}}),
        Step("метод x-.../... без id (это уведомление)", 3,
             {"jsonrpc": "2.0", "method": f"x-{token(rng, 6)}/{token(rng, 6)}", "params": {"_meta": meta()}}),
    ]
    for notification in notifications:
        session = rng.choice(sessions)
        # Never first (R4 fixes the first message) and never last (a request must follow it).
        session.insert(rng.randint(1, len(session) - 1), notification)
    keep_id_zero_off_twins(sessions)
    # Every drawn id must be sent, or the id 0 and digit-string cases could silently drop out of a run.
    assert not ids.ids, f"REQUEST_COUNT is {REQUEST_COUNT}, but {len(ids.ids)} ids were left unused"
    return sessions


# -- talking to the server -----------------------------------------------------------------


def child_env(temp_dir: Path, stock_path: Path) -> dict[str, str]:
    return {"PATH": "/usr/bin:/bin", "LC_ALL": "C.UTF-8", "HOME": str(temp_dir), "STOCK_FILE": str(stock_path)}


def read_lines(stream: IO[bytes], lines: queue.Queue[bytes | None]) -> None:
    try:
        while True:
            line = stream.readline(MAX_LINE_BYTES)
            if not line:
                break
            lines.put(line)
    except (OSError, ValueError):
        pass
    lines.put(None)


class StderrTail:
    def __init__(self, stream: IO[bytes]) -> None:
        self.data = b""
        self.lock = threading.Lock()
        self.thread = threading.Thread(target=self.drain, args=(stream,), daemon=True)
        self.thread.start()

    def drain(self, stream: IO[bytes]) -> None:
        try:
            for chunk in iter(lambda: stream.read1(4096), b""):
                with self.lock:
                    self.data = (self.data + chunk)[-STDERR_KEEP_BYTES:]
        except (OSError, ValueError):
            pass

    def last_lines(self) -> list[str]:
        with self.lock:
            text = self.data.decode("utf-8", errors="replace")
        return text.splitlines()[-STDERR_SHOWN_LINES:]


@dataclass
class Report:
    requirement: int
    label: str
    detail: str
    sent: str | None = None
    received: str | None = None


@dataclass
class Session:
    number: int
    steps: list[Step]
    clock: Clock
    workspace: Path
    env: dict[str, str]
    reports: list[Report] = field(default_factory=list)
    unchecked: list[str] = field(default_factory=list)
    answered_ids: list[Any] = field(default_factory=list)
    process: subprocess.Popen[bytes] | None = None
    lines: queue.Queue[bytes | None] = field(default_factory=queue.Queue)
    stderr: StderrTail | None = None
    stdout_closed: bool = False
    junk_reported: bool = False

    def fail(self, requirement: int, label: str, detail: str, sent: str | None = None, received: str | None = None) -> None:
        self.reports.append(Report(requirement, f"{label} (сессия {self.number})", detail, sent, received))

    def start(self) -> None:
        self.process = subprocess.Popen(
            [sys.executable, "-I", "-c", BOOTSTRAP, str(self.workspace)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            cwd=self.workspace, env=self.env, start_new_session=True,
        )
        assert self.process.stdout is not None and self.process.stderr is not None
        threading.Thread(target=read_lines, args=(self.process.stdout, self.lines), daemon=True).start()
        self.stderr = StderrTail(self.process.stderr)

    def kill(self) -> None:
        if self.process is None:
            return
        try:
            os.killpg(self.process.pid, 9)
        except (ProcessLookupError, PermissionError):
            pass
        self.process.wait()

    def note_junk(self, raw: bytes, why: str) -> None:
        if self.junk_reported:
            return
        self.junk_reported = True
        self.fail(1, "stdout", f"в stdout строка, которая не является сообщением MCP ({why}); "
                               "логи пишите в stderr", received=show(raw))

    def parse(self, raw: bytes) -> dict[str, Any] | None:
        """A JSON-RPC object from one stdout line, or None after reporting why it is not one."""
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            self.note_junk(raw, "не UTF-8")
            return None
        if not raw.endswith(b"\n") and len(raw) >= MAX_LINE_BYTES:
            self.note_junk(raw, "строка длиннее 1 МБ")
            return None
        if not text.strip():
            self.note_junk(raw, "пустая строка")
            return None
        try:
            message = json.loads(text)
        except ValueError:
            self.note_junk(raw, "не JSON")
            return None
        if not isinstance(message, dict) or message.get("jsonrpc") != "2.0":
            self.note_junk(raw, "не объект с \"jsonrpc\": \"2.0\"")
            return None
        return message

    def next_line(self, timeout: float) -> bytes | None:
        """The next stdout line; None on EOF; raises queue.Empty on timeout."""
        if self.stdout_closed:
            return None
        line = self.lines.get(timeout=timeout)
        if line is None:
            self.stdout_closed = True
        return line

    def await_response(self, step: Step, sent: str, notifications: list[Step]) -> tuple[dict[str, Any], str] | str:
        """The response to step's request, or a reason ("silence", "eof", "budget") it did not come."""
        wait_end = time.monotonic() + RESPONSE_TIMEOUT_SEC
        while True:
            timeout = min(wait_end - time.monotonic(), self.clock.remaining())
            if timeout <= 0:
                return "budget" if self.clock.remaining() <= 0 else "silence"
            try:
                raw = self.next_line(timeout)
            except queue.Empty:
                continue
            if raw is None:
                return "eof"
            message = self.parse(raw)
            if message is None:
                continue
            if "method" in message and "result" not in message and "error" not in message:
                self.fail(1, "stdout", "сервер написал в stdout запрос или уведомление: здесь он только отвечает",
                          received=show(raw))
                continue
            has_id = "id" in message and message["id"] is not None
            if notifications and not has_id:
                self.fail(3, notifications[-1].label, "на уведомление пришёл ответ (строка без id): "
                          "сообщение без ключа id не получает ответа",
                          sent=json.dumps(notifications[-1].message), received=show(raw))
                continue
            if has_id and any(same_id(message["id"], seen) for seen in self.answered_ids):
                self.fail(2, step.label, "второй ответ на уже отвеченный запрос: на каждый запрос ровно один ответ",
                          received=show(raw))
                continue
            return message, show(raw)

    def run(self) -> None:
        self.start()
        assert self.process is not None and self.process.stdin is not None
        notifications: list[Step] = []
        for index, step in enumerate(self.steps):
            if self.clock.remaining() <= 0:
                self.unchecked += [s.label for s in self.steps[index:] if not s.is_notification]
                raise BudgetExceeded
            sent = json.dumps(step.message)
            try:
                self.process.stdin.write((sent + "\n").encode("utf-8"))
                self.process.stdin.flush()
            except (BrokenPipeError, OSError):
                self.stop_early(step, sent, "eof", notifications, index)
                return
            if step.is_notification:
                notifications.append(step)
                continue
            outcome = self.await_response(step, sent, notifications)
            if isinstance(outcome, str):
                if outcome == "budget":
                    self.unchecked += [s.label for s in self.steps[index:] if not s.is_notification]
                    raise BudgetExceeded
                self.stop_early(step, sent, outcome, notifications, index)
                return
            notifications = []
            response, received = outcome
            failures = self.check_response(step, response)
            for requirement, detail in failures:
                self.fail(requirement, step.label, detail, sent, received)
            step.passed = not failures
            step.failed_own_requirement = any(requirement == step.requirement for requirement, _ in failures)
            step.sent, step.received = sent, received
        self.finish()

    def check_response(self, step: Step, response: dict[str, Any]) -> list[Failure]:
        sent_id = step.message["id"]
        failures: list[Failure] = []
        if "id" not in response or not same_id(response["id"], sent_id):
            failures.append((2, f"id ответа должен совпадать с id запроса по значению и типу: отправлен "
                                f"{json.dumps(sent_id)}, пришёл {json.dumps(response.get('id'))}"))
        self.answered_ids.append(sent_id)
        has_result, has_error = "result" in response, "error" in response
        if has_result == has_error:
            failures.append((2, "в ответе должно быть ровно одно из полей result и error"))
            return failures
        if has_result and not isinstance(response["result"], dict):
            failures.append((2, "result должен быть объектом"))
            return failures
        if has_error:
            error = response["error"]
            if not (isinstance(error, dict) and is_int(error.get("code"))
                    and isinstance(error.get("message"), str) and error["message"]):
                failures.append((2, "error должен быть объектом с целым code и непустой строкой message"))
                return failures
        assert step.check is not None
        return failures + step.check(response)

    def stop_early(self, step: Step, sent: str, reason: str, notifications: list[Step], index: int) -> None:
        if reason == "silence":
            detail = f"нет ответа за {RESPONSE_TIMEOUT_SEC:.0f} с: не забыт ли flush?"
            if step.message.get("id") == 0 and is_int(step.message.get("id")):
                detail = (f"нет ответа за {RESPONSE_TIMEOUT_SEC:.0f} с. Запрос с id 0 - это запрос: id 0 не "
                          "означает, что id нет. Если дело не в этом, не забыт ли flush?")
            self.fail(1, step.label, detail, sent, "нет ответа")
        elif notifications:
            self.fail(3, notifications[-1].label, "процесс завершился после уведомления, не ответив на следующий "
                      "запрос", json.dumps(notifications[-1].message), "нет ответа")
        else:
            self.fail(1, step.label, "процесс сервера завершился, не ответив на запрос", sent, "нет ответа")
        step.failed_own_requirement = True
        step.sent, step.received = sent, "нет ответа"
        self.unchecked += [s.label for s in self.steps[index + 1:] if not s.is_notification]
        self.kill()

    def finish(self) -> None:
        """Close stdin, expect an exit within 3 s (R12), then judge any line left on stdout (R1)."""
        assert self.process is not None and self.process.stdin is not None
        try:
            self.process.stdin.close()
        except (BrokenPipeError, OSError):
            pass
        try:
            self.process.wait(timeout=self.clock.cap(EXIT_TIMEOUT_SEC))
        except subprocess.TimeoutExpired:
            if self.clock.remaining() <= 0:
                self.kill()
                raise BudgetExceeded from None
            self.fail(12, "закрытие stdin", f"процесс не завершился за {EXIT_TIMEOUT_SEC:.0f} с после закрытия stdin "
                                            "(EOF): сервер должен выходить, когда stdin закрыт")
        self.kill()
        drain_end = time.monotonic() + DRAIN_WAIT_SEC
        while not self.stdout_closed and time.monotonic() < drain_end:
            try:
                raw = self.next_line(max(0.0, drain_end - time.monotonic()))
            except queue.Empty:
                break
            if raw is None:
                break
            if self.parse(raw) is not None:
                self.fail(1, "stdout", "строка в stdout после последнего ответа: сервер пишет только ответы на запросы",
                          received=show(raw))


def report_state_dependence(sessions: list[Session]) -> None:
    """R4: a first or pinned request failed its own requirement while a twin elsewhere in the run passed.

    Only that contrast shows the answer depends on what came before in the session; a request that
    fails in every position is reported under its own requirement alone.
    """
    steps = [step for session in sessions for step in session.steps]
    for session in sessions:
        for step in session.steps:
            if not (step.first_in_session or step.pinned_after_success) or not step.failed_own_requirement:
                continue
            if not any(twin.passed for twin in steps if twin.group == step.group and twin is not step):
                continue
            if step.first_in_session:
                detail = ("первым сообщением новой сессии этот запрос обслужен неверно, а такой же запрос "
                          "позже в сессии прошёл: каждый запрос обслуживается без опоры на предыдущие")
            else:
                detail = ("неподдерживаемая версия после успешного запроса в той же сессии не отклонена, а "
                          "первым сообщением сессии отклонена: версию проверяют в каждом запросе")
            session.fail(4, step.label, detail, step.sent, step.received)


def same_id(a: Any, b: Any) -> bool:
    return type(a) is type(b) and a == b


def show(raw: bytes) -> str:
    return raw.decode("utf-8", errors="replace").rstrip("\n")[:RECEIVED_SHOWN_CHARS]


# -- stage 0 -------------------------------------------------------------------------------


def stage0(clock: Clock, env: dict[str, str]) -> tuple[int, str] | None:
    """The stage-0 verdict (exit code, message), or None when server.py may be run."""
    path = WORKSPACE / SERVER_FILE
    try:
        mode = os.lstat(path).st_mode
    except OSError:
        mode = None
    if mode is None or not stat.S_ISREG(mode):
        return EXIT_UNCOUNTED, f"Стадия 0: {STAGE0_MESSAGES['not_regular']} Попытка не засчитана."
    try:
        source = path.read_bytes()
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            compile(source, SERVER_FILE, "exec")
    except (SyntaxError, ValueError) as error:
        lineno = getattr(error, "lineno", None)
        message = getattr(error, "msg", None) or str(error)
        where = f"{SERVER_FILE}, строка {lineno}" if isinstance(lineno, int) and lineno > 0 else SERVER_FILE
        return EXIT_UNCOUNTED, f"Стадия 0: server.py не компилируется: {where}: {message}. Попытка не засчитана."
    except (MemoryError, RecursionError) as error:
        return EXIT_FAIL, (f"server.py не удалось скомпилировать: {type(error).__name__} (слишком глубокая "
                           "вложенность выражений).")
    return import_probe(clock, env)


def import_probe(clock: Clock, env: dict[str, str]) -> tuple[int, str] | None:
    read_fd, write_fd = os.pipe()
    try:
        process = subprocess.Popen(
            [sys.executable, "-I", "-c", BOOTSTRAP0, str(WORKSPACE), str(write_fd)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            cwd=WORKSPACE, env=env, pass_fds=(write_fd,), start_new_session=True,
        )
    finally:
        os.close(write_fd)
    timed_out = False
    try:
        process.wait(timeout=clock.cap(STAGE0_TIMEOUT_SEC))
    except subprocess.TimeoutExpired:
        timed_out = True
    try:
        os.killpg(process.pid, 9)
    except (ProcessLookupError, PermissionError):
        pass
    process.wait()
    os.set_blocking(read_fd, False)
    try:
        report = os.read(read_fd, 4096).decode("utf-8", errors="replace")
    except BlockingIOError:
        report = ""
    finally:
        os.close(read_fd)
    first = report.split("\n", 1)[0]
    if first == "ok":
        return None
    if first.startswith("import "):
        _, name, *detail = first.split(" ", 2)
        text = f"{name}: {detail[0]}" if detail and detail[0] else name
        return EXIT_UNCOUNTED, f"Стадия 0: server.py не импортируется: {text}. Попытка не засчитана."
    if first.startswith("other "):
        name = first.split(" ", 1)[1]
        name = name if name.isidentifier() else "неизвестное исключение"
        return EXIT_FAIL, f"server.py падает при импорте: {name}."
    if timed_out:
        if clock.remaining() <= 0:
            return EXIT_FAIL, f"R1: проверка не уложилась в {TOTAL_BUDGET_SEC:.0f} с: сервер отвечает слишком медленно"
        return EXIT_FAIL, (f"server.py не импортировался за {STAGE0_TIMEOUT_SEC:.0f} с: код на уровне модуля не "
                           "завершается. Вероятно, main() вызывается без if __name__ == \"__main__\" и не выходит, "
                           "когда stdin закрыт (EOF).")
    return EXIT_FAIL, "server.py падает при импорте: процесс завершился без отчёта."


# -- verdict -------------------------------------------------------------------------------


def print_reports(sessions: list[Session], budget_hit: bool) -> int:
    failed = sorted({r.requirement for s in sessions for r in s.reports} | ({1} if budget_hit else set()))
    unchecked = any(s.unchecked for s in sessions)
    if not failed and not unchecked:
        print("Пройдено: R1-R12 выполнены во всех сценариях.")
        return EXIT_PASS
    print("Проверка не пройдена:")
    for session in sessions:
        if not session.reports and not session.unchecked:
            continue
        seen: set[tuple[int, str, str]] = set()
        for report in sorted(session.reports, key=lambda r: r.requirement):
            key = (report.requirement, report.label, report.detail)
            if key in seen:
                continue
            seen.add(key)
            print(f"- R{report.requirement}: {report.label}: {report.detail}")
            if report.sent is not None:
                print(f"  запрос: {report.sent}")
            if report.received is not None:
                print(f"  ответ: {report.received}")
        if session.unchecked:
            print(f"- не проверено (сессия {session.number} остановилась): " + "; ".join(session.unchecked))
        if session.stderr is not None and session.reports:
            tail = session.stderr.last_lines()
            print(f"  stderr сессии {session.number} (последние {STDERR_SHOWN_LINES} строк):"
                  + ("" if tail else " пусто"))
            for line in tail:
                print(f"    {line}")
    if budget_hit:
        print(f"- R1: проверка не уложилась в {TOTAL_BUDGET_SEC:.0f} с: сервер отвечает слишком медленно")
    names = ", ".join(f"R{n} ({REQUIREMENT_TITLES[n]})" for n in failed)
    print(f"Не выполнены требования: {names}.")
    return EXIT_FAIL


def grade(seed: int, clock: Clock, temp_dir: Path) -> int:
    rng = random.Random(seed)
    records = build_stock(rng)
    stock_path = temp_dir / "stock.json"
    stock_path.write_text(json.dumps(records, indent=2), encoding="utf-8")
    env = child_env(temp_dir, stock_path)
    verdict = stage0(clock, env)
    if verdict is not None:
        print(verdict[1])
        return verdict[0]
    sessions = [Session(number, steps, clock, WORKSPACE, env)
                for number, steps in enumerate(build_steps(rng, records), start=1)]
    budget_hit = False
    try:
        for session in sessions:
            try:
                session.run()
            finally:
                session.kill()
    except BudgetExceeded:
        budget_hit = True
        started = [s for s in sessions if s.process is not None]
        for session in sessions[len(started):]:
            session.unchecked += [s.label for s in session.steps if not s.is_notification]
    report_state_dependence(sessions)
    return print_reports(sessions, budget_hit)


def main() -> int:
    clock = Clock()
    if len(sys.argv) == 3 and sys.argv[1] == "--seed":
        seed = int(sys.argv[2])
    else:
        seed = secrets.randbits(48)
    temp_dir = Path(tempfile.mkdtemp(prefix="mcp-"))
    try:
        return grade(seed, clock, temp_dir)
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)
        # Written only once every child has exited: a live child could read this process's stderr.
        sys.stderr.write(f"mcp-server seed={seed} (для автора курса: --seed {seed})\n")


if __name__ == "__main__":
    sys.exit(main())
