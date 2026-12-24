"""Grade the learner's run_loop (harness.py) by observing its traffic from this process.

The oracle stays here: scripted model responses with random tool names, ids, inputs, results,
error messages and deny reasons, and the log of every model request, handler call and gate call.
The learner's code runs in a separate ``python3 -I`` child whose sys.path starts with the
workspace; it gets a client, handlers and a gate that forward every call over a private Unix
socket. The verdict is computed from what this process observed, never from the child's exit code.

Stage 0 runs in its own isolated child too: it imports harness.py and reports one of: missing
file, SyntaxError, ImportError, no callable run_loop, ok, or another exception at import. Only the
first four are uncounted (exit 3, docs/check-exit-codes.md); any other import failure, a child
that dies or hangs, or no valid report is a counted failure (exit 1).

Requirement numbers are the ones task.md lists; every failure line names one. Messages never
show the values the grader expected, except that the text of an exception that leaves run_loop
is printed and may contain a generated value. The seed goes to stderr only.
"""

from __future__ import annotations

import json
import os
import random
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

WORKSPACE = Path.cwd()
SCENARIO_TIMEOUT_SEC = 10
PROBE_TIMEOUT_SEC = 10
# A loop that ignores max_iterations is answered this many more times before the child is killed.
EXTRA_CALLS_AFTER_CAP = 3
EXIT_PASS, EXIT_FAIL, EXIT_UNCOUNTED = 0, 1, 3
# S5 draws only interleaved allow (A) / deny (D) orders, so "denied first" or "allowed first"
# never equals the block order (design section 4, round 3).
S5_PATTERNS = ("ADA", "DAD", "ADAD", "DADA", "ADDA", "DAAD")
TOKEN_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"
MISLEADING_TEXT = "All done, final answer below."
# Every text block, in tool_use and end_turn responses alike, is drawn by Scenario.phrase from
# these words, so no rule on the shape of a text can tell the final answer from text that comes
# before a tool call. None of them says the work is finished.
PHRASE_WORDS = (
    "the", "order", "customer", "account", "invoice", "record", "status", "shipment", "refund",
    "report", "result", "check", "look", "next", "first", "then", "now", "here", "with", "from",
    "batch", "ticket", "value", "update", "summary", "service", "entry", "data", "request", "item",
)
PHRASE_ENDINGS = ("", ".", "!", ":", "?", "...")
OK, RAISE, DENY = "ok", "raise", "deny"

REQUIREMENT = {
    1: "п.1 (структура запроса)",
    2: "п.2 (содержимое результата)",
    3: "п.3 (остановка)",
    4: "п.4 (ошибка обработчика)",
    5: "п.5 (гейт)",
    6: "п.6 (лимит)",
}

UNCOUNTED_PROBE_MESSAGES = {
    "missing": "harness.py не найден в корне рабочей папки.",
    "syntax": "в harness.py синтаксическая ошибка (SyntaxError).",
    "import": "harness.py не импортируется: ImportError (например, импорт несуществующего модуля).",
    "no_run_loop": "в harness.py нет вызываемой функции run_loop.",
}

BOOTSTRAP_SOURCE = r'''
import json
import os
import socket
import sys
import threading

socket_path, workspace, mode = sys.argv[1], sys.argv[2], sys.argv[3]
conn = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
conn.connect(socket_path)
stream = conn.makefile("rw", encoding="utf-8", newline="\n")
lock = threading.Lock()


def unserializable(value):
    return {"__unserializable__": type(value).__name__}


def ask(message):
    payload = json.dumps(message, default=unserializable)
    with lock:
        stream.write(payload + "\n")
        stream.flush()
        line = stream.readline()
    if not line:
        raise SystemExit("grader closed the channel")
    return json.loads(line)


if mode == "probe":
    if not os.path.isfile(os.path.join(workspace, "harness.py")):
        ask({"op": "probe", "kind": "missing"})
        raise SystemExit(0)
    sys.path.insert(0, workspace)
    try:
        import harness
    except SyntaxError:
        ask({"op": "probe", "kind": "syntax"})
    except ImportError:
        ask({"op": "probe", "kind": "import"})
    except BaseException as error:
        ask({"op": "probe", "kind": "other", "detail": type(error).__name__})
    else:
        kind = "ok" if callable(getattr(harness, "run_loop", None)) else "no_run_loop"
        ask({"op": "probe", "kind": kind})
    raise SystemExit(0)

sys.path.insert(0, workspace)
config = ask({"hello": "bootstrap"})


class ToolFailure(Exception):
    pass


class Client:
    def create(self, messages=None, tools=None, **_ignored):
        return ask({"op": "model", "messages": messages, "tools": tools})["response"]


def make_handler(name):
    def handler(*args, **kwargs):
        tool_input = args[0] if len(args) == 1 and not kwargs else {"__args__": list(args), "__kwargs__": kwargs}
        reply = ask({"op": "handler", "name": name, "input": tool_input})
        if "raise" in reply:
            raise ToolFailure(reply["raise"])
        return reply["result"]
    return handler


def gate(name, tool_input):
    return ask({"op": "gate", "name": name, "input": tool_input})["deny"]


try:
    import harness
    result = harness.run_loop(
        Client(),
        config["messages"],
        config["tools"],
        {name: make_handler(name) for name in config["handlers"]},
        pre_tool_use=gate if config["gate"] else None,
        max_iterations=config["max_iterations"],
    )
    status = getattr(result, "status", None)
    final_text = getattr(result, "final_text", None)
    ask({
        "op": "result",
        "status": status if isinstance(status, str) else None,
        "final_text": final_text if isinstance(final_text, str) else None,
    })
except BaseException as error:
    try:
        ask({"op": "error", "error": f"{type(error).__name__}: {error}"[:200]})
    except BaseException:
        pass
'''


@dataclass
class ToolBlock:
    id: str
    name: str
    input: dict[str, Any]
    kind: str  # OK, RAISE or DENY
    # The handler's return value (OK), the exception message (RAISE) or the deny reason (DENY).
    payload: str

    def as_content(self) -> dict[str, Any]:
        return {"type": "tool_use", "id": self.id, "name": self.name, "input": self.input}


@dataclass
class Turn:
    stop_reason: str
    content: list[dict[str, Any]]
    blocks: list[ToolBlock] = field(default_factory=list)

    def response(self) -> dict[str, Any]:
        return {"stop_reason": self.stop_reason, "content": self.content}


@dataclass
class Event:
    kind: str  # "handler" or "gate"
    name: Any
    input: Any


class KillRun(Exception):
    pass


class Scenario:
    """One scripted conversation and everything observed while the learner's loop ran it."""

    def __init__(self, label: str, rng: random.Random, gate: bool) -> None:
        self.label = label
        self.rng = rng
        self.gate = gate
        self.pool = [f"tool_{self.token(8)}" for _ in range(rng.randint(4, 6))]
        self.tools = [{"name": n, "description": f"Tool {n}.", "input_schema": {"type": "object"}} for n in self.pool]
        self.messages = [{"role": "user", "content": f"task {self.token(12)}"}]
        self.turns: list[Turn] = []
        self.final_text = ""
        self.max_iterations = 0
        self.cap: int | None = None  # set only when the script has no end_turn within max_iterations
        self.failures: list[str] = []
        self.calls = 0
        self.last_request: Any = None
        self.events: list[Event] = []
        self.last_event = "model"
        self.result: dict[str, Any] | None = None
        self.error: str | None = None
        self.killed = False

    # -- building the script -------------------------------------------------------------

    def token(self, length: int) -> str:
        return "".join(self.rng.choice(TOKEN_ALPHABET) for _ in range(length))

    def misordered(self, values: list[str]) -> list[str]:
        """The values in an order that is not ascending and, from three values on, not descending."""
        ordered = sorted(values)
        count = len(ordered)
        forbidden = [list(range(count))]
        if count >= 3:
            forbidden.append(list(range(count - 1, -1, -1)))
        while True:
            order = list(range(count))
            self.rng.shuffle(order)
            if order not in forbidden:
                return [ordered[i] for i in order]

    def tool_turn(self, kinds: list[str], texts: list[str]) -> Turn:
        count = len(kinds)
        ids = [f"toolu_{self.token(12)}" for _ in range(count)]
        names = self.rng.sample(self.pool, count)
        if count >= 2:
            ids, names = self.misordered(ids), self.misordered(names)
        blocks = []
        for block_id, name, kind in zip(ids, names, kinds):
            tool_input = {f"q_{self.token(4)}": self.token(8), "n": self.rng.randint(1, 999)}
            payload = {OK: f"result {self.token(14)}", RAISE: f"backend failure {self.token(10)}",
                       DENY: f"policy {self.token(10)}"}[kind]
            blocks.append(ToolBlock(block_id, name, tool_input, kind, payload))
        content: list[dict[str, Any]] = [{"type": "text", "text": text} for text in texts]
        content += [b.as_content() for b in blocks]
        return Turn("tool_use", content, blocks)

    def phrase(self) -> str:
        while True:
            words = [self.rng.choice(PHRASE_WORDS) for _ in range(self.rng.randint(1, 7))]
            words.insert(self.rng.randint(0, len(words)), self.token(self.rng.randint(3, 12)))
            if self.rng.random() < 0.5:
                words[0] = words[0].capitalize()
            text = " ".join(words) + self.rng.choice(PHRASE_ENDINGS)
            if "done" not in text.lower():
                return text

    def maybe_text(self) -> list[str]:
        return [self.phrase()] if self.rng.random() < 0.5 else []

    def end(self) -> None:
        """Append the end_turn response and leave spare calls, so that the limit cannot affect the result.

        exact_limit_scenario takes the spare calls away again.
        """
        while True:
            self.final_text = self.phrase()
            if all(self.final_text != b.get("text") for t in self.turns for b in t.content):
                break
        self.turns.append(Turn("end_turn", [{"type": "text", "text": self.final_text}]))
        self.max_iterations = len(self.turns) + self.rng.randint(2, 7)

    # -- observation ---------------------------------------------------------------------

    def fail(self, requirement: int, detail: str) -> None:
        line = f"[{self.label}] {REQUIREMENT[requirement]}: {detail}"
        if line not in self.failures:
            self.failures.append(line)

    def config(self) -> dict[str, Any]:
        return {"messages": self.messages, "tools": self.tools, "handlers": self.pool,
                "gate": self.gate, "max_iterations": self.max_iterations}

    def find_block(self, name: Any, tool_input: Any) -> ToolBlock | None:
        if self.calls == 0:
            return None
        for block in self.turns[min(self.calls, len(self.turns)) - 1].blocks:
            if block.name == name and block.input == tool_input:
                return block
        return None

    def on_handler(self, name: Any, tool_input: Any) -> dict[str, Any]:
        self.events.append(Event("handler", name, tool_input))
        block = self.find_block(name, tool_input)
        if block is not None and block.kind == RAISE:
            self.last_event = "raise"
            return {"raise": block.payload}
        self.last_event = "handler"
        if block is not None and block.kind == OK:
            return {"result": block.payload}
        return {"result": f"unexpected {self.token(10)}"}

    def on_gate(self, name: Any, tool_input: Any) -> dict[str, Any]:
        self.events.append(Event("gate", name, tool_input))
        self.last_event = "gate"
        block = self.find_block(name, tool_input)
        return {"deny": block.payload if block is not None and block.kind == DENY else None}

    def on_model(self, messages: Any, tools: Any) -> dict[str, Any]:
        self.calls += 1
        self.last_event = "model"
        if tools != self.tools:
            self.fail(1, "tools в запросе должен быть тем же списком, что передан в run_loop, на каждом вызове")
        if self.calls > 1:
            self.settle(self.calls - 2, messages)
        self.last_request = messages
        if self.cap is None and self.calls > len(self.turns):
            self.fail(3, "после ответа end_turn цикл снова вызвал модель")
            raise KillRun
        if self.cap is not None:
            if self.calls == self.cap + 1:
                self.fail(6, "после max_iterations вызовов модели без end_turn цикл вызвал модель ещё раз")
            if self.calls > self.cap + EXTRA_CALLS_AFTER_CAP:
                raise KillRun
        return self.turns[self.calls - 1].response()

    @property
    def ends_on_last_call(self) -> bool:
        return self.cap is None and self.max_iterations == len(self.turns)

    def is_cap_turn(self, index: int) -> bool:
        return self.cap is not None and index >= self.cap - 1

    def settle(self, index: int, messages: Any) -> None:
        """Check what the loop did with response number index + 1, then the request that followed."""
        turn = self.turns[index]
        events, self.events = self.events, []
        if self.is_cap_turn(index):
            self.check_cap_turn(events)
            return
        if turn.stop_reason == "end_turn":
            if events:
                self.fail(2, "после ответа end_turn вызваны обработчики или гейт")
            return
        self.check_events(turn, events)
        self.check_request(turn, messages)

    def check_cap_turn(self, events: list[Event]) -> None:
        if any(e.kind == "handler" for e in events):
            self.fail(6, "обработчики вызваны для блоков tool_use ответа, на котором исчерпан max_iterations")
        if any(e.kind == "gate" for e in events):
            self.fail(5, "гейт вызван для блоков tool_use ответа, на котором исчерпан max_iterations")

    def check_events(self, turn: Turn, events: list[Event]) -> None:
        def positions(kind: str, block: ToolBlock) -> list[int]:
            return [i for i, e in enumerate(events) if e.kind == kind and e.name == block.name and e.input == block.input]

        for block in turn.blocks:
            handler_at = positions("handler", block)
            gate_at = positions("gate", block)
            if self.gate and len(gate_at) != 1:
                self.fail(5, "гейт должен вызываться ровно один раз на каждый блок tool_use, с его name и input")
            if block.kind == DENY:
                if handler_at:
                    self.fail(5, "обработчик вызван для вызова, который гейт запретил")
                continue
            if len(handler_at) != 1:
                self.fail(2, "обработчик каждого разрешённого блока tool_use должен вызываться ровно один раз, "
                             "с input этого блока")
            elif self.gate and len(gate_at) == 1 and gate_at[0] > handler_at[0]:
                self.fail(5, "гейт должен вызываться до обработчика того же блока")
        for event in events:
            if not any(b.name == event.name and b.input == event.input for b in turn.blocks):
                if event.kind == "handler":
                    self.fail(2, "обработчик вызван с именем или input, которых нет среди блоков tool_use ответа")
                else:
                    self.fail(5, "гейт вызван с именем или input, которых нет среди блоков tool_use ответа")

    def check_request(self, turn: Turn, messages: Any) -> None:
        previous = self.last_request
        if (not isinstance(messages, list) or not isinstance(previous, list)
                or len(messages) != len(previous) + 2 or messages[:len(previous)] != previous):
            self.fail(1, "после ответа tool_use следующий запрос: прежние messages без изменений, затем ответ "
                         "модели как assistant и ровно одно сообщение user")
            return
        if messages[len(previous)] != {"role": "assistant", "content": turn.content}:
            self.fail(1, "ответ модели должен идти в messages как {\"role\": \"assistant\", \"content\": "
                         "<content ответа без изменений>}")
            return
        user = messages[-1]
        if not (isinstance(user, dict) and set(user) == {"role", "content"} and user["role"] == "user"
                and isinstance(user["content"], list)):
            self.fail(1, "после assistant должно идти одно сообщение {\"role\": \"user\", \"content\": [...]}")
            return
        results = user["content"]
        if len(results) != len(turn.blocks) or any(
                not isinstance(r, dict) or r.get("type") != "tool_result" for r in results):
            self.fail(1, "в сообщении user должны быть только блоки tool_result, по одному на каждый блок tool_use")
            return
        if [r.get("tool_use_id") for r in results] != [b.id for b in turn.blocks]:
            self.fail(1, "tool_use_id результатов должны совпадать с id блоков tool_use и идти в порядке этих блоков")
            return
        for result, block in zip(results, turn.blocks):
            content_ok = isinstance(result.get("content"), str) and result["content"] == block.payload
            if block.kind == OK and not (content_ok and result.get("is_error", False) is False):
                self.fail(2, "успешный tool_result: content - строка, которую вернул обработчик, без изменений; "
                             "is_error нет или false")
            elif block.kind == RAISE and not (content_ok and result.get("is_error") is True):
                self.fail(4, "если обработчик бросил исключение, tool_result: content равен str(exc), is_error: true")
            elif block.kind == DENY and not (content_ok and result.get("is_error") is True):
                self.fail(5, "запрет гейта: tool_result с content, равным причине от гейта, и is_error: true")

    def on_finish(self) -> None:
        """Check what happened after the last response, then the returned LoopResult.

        A loop that returned after a tool_use response it did not finish is graded on the stop
        alone (requirement 3, or 6 if it blames a limit that still allowed the end_turn call); the
        blocks of that response are not graded under 2 or 5.
        """
        if self.killed:
            return
        if self.calls == 0:
            if self.result is not None:
                self.fail(3 if self.cap is None else 6, "run_loop вернул результат, ни разу не вызвав модель")
            return
        index = self.calls - 1
        turn = self.turns[index]
        events, self.events = self.events, []
        if self.is_cap_turn(index):
            self.check_cap_turn(events)
        elif turn.stop_reason == "end_turn" and events:
            self.fail(2, "после ответа end_turn вызваны обработчики или гейт")
        if self.result is None:
            return
        if self.cap is not None:
            if self.calls < self.cap:
                self.fail(6, "цикл завершился раньше, чем сделал max_iterations вызовов модели, хотя end_turn не было")
            elif self.result.get("status") != "max_iterations" or self.result.get("final_text") != "":
                self.fail(6, "после max_iterations вызовов без end_turn нужно вернуть "
                             "LoopResult(status=\"max_iterations\", final_text=\"\")")
            return
        if turn.stop_reason == "tool_use":
            if self.ends_on_last_call and self.result.get("status") == "max_iterations":
                self.fail(6, "цикл остановился по лимиту раньше, чем сделал max_iterations вызовов модели")
                return
            self.fail(3, "цикл завершился после ответа tool_use, не дождавшись end_turn")
        elif self.result.get("status") != "end_turn" or self.result.get("final_text") != self.final_text:
            if self.ends_on_last_call:
                self.fail(6, "модель вернула end_turn на последнем разрешённом вызове, это не исчерпанный лимит: "
                             "нужны status=\"end_turn\" и текст этого ответа в final_text")
                return
            self.fail(3, "на end_turn нужно вернуть LoopResult(status=\"end_turn\", final_text=<text "
                         "единственного текстового блока этого ответа>)")

    def stop_requirement(self) -> int:
        if self.last_event == "raise":
            return 4
        stopped_at_limit = self.ends_on_last_call and self.calls == self.max_iterations
        return 6 if self.cap is not None or stopped_at_limit else 3


def chain_scenario(rng: random.Random) -> Scenario:
    s = Scenario("S1 цепочка вызовов", rng, gate=False)
    count = rng.randint(2, 4)
    with_text = rng.randrange(count)
    for i in range(count):
        text = [s.phrase()] if i == with_text else s.maybe_text()
        s.turns.append(s.tool_turn([OK], text))
    s.end()
    return s


def parallel_scenario(rng: random.Random) -> Scenario:
    s = Scenario("S2 несколько tool_use в одном ответе", rng, gate=True)
    s.turns.append(s.tool_turn([OK] * rng.randint(2, 3), [s.phrase()]))
    s.end()
    return s


def misleading_text_scenario(rng: random.Random) -> Scenario:
    s = Scenario("S3 текст в ответе tool_use", rng, gate=False)
    s.turns.append(s.tool_turn([OK], [s.phrase(), MISLEADING_TEXT]))
    s.end()
    return s


def handler_error_scenario(rng: random.Random) -> Scenario:
    s = Scenario("S4 исключение обработчика", rng, gate=True)
    sizes = [rng.randint(1, 2) for _ in range(rng.randint(2, 3))]
    failing = rng.randrange(sum(sizes))
    position = 0
    for size in sizes:
        kinds = [RAISE if position + i == failing else OK for i in range(size)]
        position += size
        s.turns.append(s.tool_turn(kinds, s.maybe_text()))
    s.end()
    return s


def gate_scenario(rng: random.Random) -> Scenario:
    s = Scenario("S5 гейт", rng, gate=True)
    pattern = rng.choice(S5_PATTERNS)
    s.turns.append(s.tool_turn([DENY if c == "D" else OK for c in pattern], s.maybe_text()))
    s.end()
    return s


def mixed_cap_scenario(rng: random.Random, cap: int) -> Scenario:
    """A run that never reaches end_turn, built so that no draw can hide the mistakes below.

    Every response has text, so a loop that returns any of it at the limit is seen. The response at
    the cap has text on both sides of its tool_use blocks, so taking the first or the last content
    block does not hide it. Before the cap one response is denied and another one fails, so a loop
    that leaves such turns out of the count calls the model too often. The denied one has two blocks
    and the others one, so neither tool calls nor handler calls add up to the number of model calls.
    """
    s = Scenario("S6 лимит, прогон 1", rng, gate=True)
    s.cap = cap
    s.max_iterations = cap
    before_cap = [[DENY, DENY], [RAISE]] + [[OK]] * (cap - 3)
    rng.shuffle(before_cap)
    from_cap = [[OK] * rng.randint(1, 2) for _ in range(1 + EXTRA_CALLS_AFTER_CAP)]
    for kinds in before_cap + from_cap:
        s.turns.append(s.tool_turn(kinds, [s.phrase()]))
    s.turns[cap - 1].content.append({"type": "text", "text": s.phrase()})
    return s


def cap_scenario(rng: random.Random, label: str, cap: int, gate: bool, always_text: bool) -> Scenario:
    s = Scenario(label, rng, gate=gate)
    s.cap = cap
    s.max_iterations = cap
    for _ in range(cap + EXTRA_CALLS_AFTER_CAP):
        s.turns.append(s.tool_turn([OK] * rng.randint(1, 2), [s.phrase()] if always_text else s.maybe_text()))
    return s


def exact_limit_scenario(rng: random.Random) -> Scenario:
    s = Scenario("S7 end_turn на последнем разрешённом вызове", rng, gate=True)
    # The same range as the limits of the S6 runs, so max_iterations does not tell the two apart.
    for _ in range(rng.randint(3, 6) - 1):
        s.turns.append(s.tool_turn([OK] * rng.randint(1, 2), s.maybe_text()))
    s.end()
    s.max_iterations = len(s.turns)
    return s


class Channel:
    """Unix socket server for one child; one thread per connection, one lock for all replies."""

    def __init__(self, path: str, dispatch: Any) -> None:
        self.dispatch = dispatch
        self.server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.server.bind(path)
        self.server.listen(8)
        self.lock = threading.Lock()
        self.done = threading.Event()
        threading.Thread(target=self.accept_loop, daemon=True).start()

    def accept_loop(self) -> None:
        while True:
            try:
                conn, _ = self.server.accept()
            except OSError:
                return
            threading.Thread(target=self.serve, args=(conn,), daemon=True).start()

    def serve(self, conn: socket.socket) -> None:
        stream = conn.makefile("rw", encoding="utf-8", newline="\n")
        try:
            for line in stream:
                message = json.loads(line)
                with self.lock:
                    if self.done.is_set():
                        break
                    reply = self.dispatch(message) if isinstance(message, dict) else None
                if reply is None:
                    self.done.set()
                    break
                stream.write(json.dumps(reply) + "\n")
                stream.flush()
                if message.get("op") in ("result", "error", "probe"):
                    self.done.set()
        except (OSError, ValueError):
            pass
        finally:
            conn.close()

    def close(self) -> None:
        self.server.close()


def run_child(mode: str, dispatch: Any, timeout_sec: float) -> tuple[Channel, bool]:
    """Run the bootstrap in an isolated child; return the channel and whether the child timed out."""
    private_dir = Path(tempfile.mkdtemp(prefix="al-"))
    os.chmod(private_dir, 0o700)
    try:
        bootstrap = private_dir / "bootstrap.py"
        bootstrap.write_text(BOOTSTRAP_SOURCE, encoding="utf-8")
        socket_path = str(private_dir / "s")
        channel = Channel(socket_path, dispatch)
        env = {"PATH": f"{Path(sys.executable).parent}:/usr/bin:/bin", "HOME": str(private_dir)}
        process = subprocess.Popen(
            [sys.executable, "-I", str(bootstrap), socket_path, str(WORKSPACE), mode],
            cwd=WORKSPACE, env=env, stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
        )
        deadline = time.monotonic() + timeout_sec
        while time.monotonic() < deadline and process.poll() is None and not channel.done.is_set():
            time.sleep(0.01)
        if not channel.done.is_set() and process.poll() is not None:
            channel.done.wait(1)
        timed_out = not channel.done.is_set() and process.poll() is None
        try:
            os.killpg(process.pid, 9)
        except (ProcessLookupError, PermissionError):
            pass
        process.wait()
        channel.close()
        return channel, timed_out
    finally:
        shutil.rmtree(private_dir, ignore_errors=True)


def probe() -> tuple[int | None, str]:
    """Stage 0. Returns (exit code to stop with, message), or (None, "") when harness.py imports."""
    reports: list[dict[str, Any]] = []

    def dispatch(message: dict[str, Any]) -> dict[str, Any] | None:
        if message.get("op") != "probe" or reports:
            return None
        reports.append(message)
        return {"ok": True}

    _, timed_out = run_child("probe", dispatch, PROBE_TIMEOUT_SEC)
    if not reports:
        reason = "импорт не завершился за 10 с" if timed_out else "процесс завершился без отчёта"
        return EXIT_FAIL, f"harness.py падает при импорте: {reason}."
    kind = reports[0].get("kind")
    if kind == "ok":
        return None, ""
    if kind in UNCOUNTED_PROBE_MESSAGES:
        return EXIT_UNCOUNTED, f"Стадия 0: {UNCOUNTED_PROBE_MESSAGES[kind]} Попытка не засчитана."
    detail = reports[0].get("detail")
    name = detail if isinstance(detail, str) and detail.isidentifier() else "неизвестное исключение"
    return EXIT_FAIL, f"harness.py падает при импорте: {name}."


def run_scenario(scenario: Scenario) -> None:
    def dispatch(message: dict[str, Any]) -> dict[str, Any] | None:
        try:
            if message.get("hello") == "bootstrap":
                return scenario.config()
            op = message.get("op")
            if op == "model":
                return {"response": scenario.on_model(message.get("messages"), message.get("tools"))}
            if op == "handler":
                return scenario.on_handler(message.get("name"), message.get("input"))
            if op == "gate":
                return scenario.on_gate(message.get("name"), message.get("input"))
            if op == "result":
                scenario.result = message
                return {"ok": True}
            if op == "error":
                scenario.error = str(message.get("error"))
                return {"ok": True}
        except KillRun:
            scenario.killed = True
            return None
        return None

    _, timed_out = run_child("run", dispatch, SCENARIO_TIMEOUT_SEC)
    scenario.on_finish()
    if scenario.killed or scenario.result is not None:
        return
    requirement = scenario.stop_requirement()
    if scenario.error is not None:
        scenario.failures.insert(0, f"[{scenario.label}] {REQUIREMENT[requirement]}: run_loop завершился "
                                    f"исключением {scenario.error}")
    else:
        reason = "не вернул результат за 10 с" if timed_out else "процесс завершился, не вернув результат"
        scenario.failures.insert(0, f"[{scenario.label}] {REQUIREMENT[requirement]}: run_loop {reason}")


def build_scenarios(rng: random.Random) -> list[Scenario]:
    caps = [rng.choice((3, 4)), rng.choice((5, 6))]
    rng.shuffle(caps)
    return [
        chain_scenario(rng),
        parallel_scenario(rng),
        misleading_text_scenario(rng),
        handler_error_scenario(rng),
        gate_scenario(rng),
        mixed_cap_scenario(rng, caps[0]),
        # No gate here: a loop that applies the limit only when it has a gate must fail.
        cap_scenario(rng, "S6 лимит, прогон 2", caps[1], gate=False, always_text=False),
        exact_limit_scenario(rng),
        # Exactly one text block: the cap response of run 1 has two, and a loop may treat them differently.
        cap_scenario(rng, "S8 лимит в один вызов", 1, gate=True, always_text=True),
    ]


def main() -> int:
    if len(sys.argv) == 3 and sys.argv[1] == "--seed":
        seed = int(sys.argv[2])
    else:
        seed = secrets.randbits(48)
    # Written only once every child has exited: a live child could read this process's stderr.
    try:
        return grade(seed)
    finally:
        sys.stderr.write(f"agentic-loop seed={seed} (rerun: python3 -I test_loop.py --seed {seed})\n")


def grade(seed: int) -> int:
    code, message = probe()
    if code is not None:
        print(message)
        return code
    failures: list[str] = []
    for scenario in build_scenarios(random.Random(seed)):
        run_scenario(scenario)
        failures += scenario.failures
    if failures:
        print("Проверка не пройдена:")
        for line in dict.fromkeys(failures):
            print(f"- {line}")
        numbers = sorted({n for n, label in REQUIREMENT.items() for line in failures if label in line})
        print("Не выполнены пункты: " + ", ".join(str(n) for n in numbers) + ".")
        return EXIT_FAIL
    print("Пройдено: требования 1-6 выполнены во всех сценариях.")
    return EXIT_PASS


if __name__ == "__main__":
    sys.exit(main())
