"""Grade the learner's read_stream (stream_reader.py) on twelve generated event streams.

Every stream comes from a plan drawn per seed: the blocks with their final values, the stop
reason, the usage counts, where the stream ends, the error type and the decoy events. The plan is
rendered twice, into the event list the child reads and into the result the grader expects, so no
function here turns events into a result: a learner who imports this file finds no assembler.
In S2a and S2b two blocks interleave (requirement 4), so a reader that routes deltas or stops
without "index" fails.

The learner's code runs in a separate ``python3 -I`` child whose sys.path starts with the
workspace. It asks for its events over a private Unix socket, calls read_stream, and sends back the
seven result fields. The verdict is computed in this process from what it received; the child's
exit code is never used, and this process never imports learner code.

Stage 0 runs in its own isolated child: a missing stream_reader.py, a SyntaxError, an ImportError
(ModuleNotFoundError included) or no callable read_stream exits 3 (uncounted,
docs/check-exit-codes.md). Any other import exception, a hang or a child with no report is a
counted failure (exit 1).

Failure lines name the stream, the requirement number from task.md and the field, never a value
the grader expected. The seed goes to stderr only, after every child has exited.
"""

from __future__ import annotations

import itertools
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
CHILD_TIMEOUT_SEC = 5
# After this many stream children hit the timeout no further child starts: two hangs already
# cost 10 s, and every remaining stream would hang the same way.
MAX_TIMEOUTS = 2
# No new child starts after this many seconds, so the last report lands before the platform's
# timeoutSec (120): 100 s plus one child (5 s plus spawn and kill) plus the report.
GLOBAL_GUARD_SEC = 100
EXIT_PASS, EXIT_FAIL, EXIT_UNCOUNTED = 0, 1, 3
# Internal: a --seed run re-executes itself with this flag and the seed in a pipe (read_seed).
SEED_FD_FLAG = "--seed-fd"

DOCUMENTED_EVENT_TYPES = (
    "message_start", "content_block_start", "content_block_delta", "content_block_stop",
    "message_delta", "message_stop", "ping", "error",
)
# The error types the Claude API errors page lists, except overloaded_error: demo.py shows that one,
# so a reader that hardcodes it would pass whenever S6 drew it. The S6 error event draws one of these.
ERROR_TYPES = (
    "invalid_request_error", "authentication_error", "billing_error", "permission_error",
    "not_found_error", "conflict_error", "request_too_large", "rate_limit_error", "api_error",
    "timeout_error",
)
COMPLETE_STOP_REASONS = ("end_turn", "tool_use", "stop_sequence")
TRUNCATED_STOP_REASONS = ("max_tokens", "model_context_window_exceeded")
RESULT_FIELDS = ("status", "stop_reason", "stop_sequence", "output_tokens", "content", "text", "error_type")
# Graded fields per expected status (task.md table).
SHORT_FIELDS = ("status", "text", "error_type")

TOKEN_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"
TEXT_WORDS = (
    "the", "hall", "opens", "at", "nine", "ticket", "guide", "floor", "statue", "room", "west",
    "wing", "café", "über", "naïve", "façade", "école", "\"quoted\"", "it's", "zoo", "map", "tour",
)
DECOY_WORDS = ("content", "message", "block", "stream", "usage", "delta", "status", "trace", "meta")
# Names of the unknown events that carry a live block's index and a text_delta (S1 and S2a). They imitate
# content_block_delta, so a reader that matches names by prefix, suffix or substring instead of the
# exact type appends the decoy text on every seed.
TEXT_DECOY_NAMES = {"S1": "content_block_{token}_delta", "S2a": "content_block_delta_{token}"}
TOOL_NAMES = ("get_hall_hours", "find_exhibit", "book_tour", "check_ticket", "list_events", "route_to")

REQUIREMENT = {
    1: "п.1 (терминальное событие)",
    2: "п.2 (stop_reason и usage)",
    3: "п.3 (служебные и неизвестные события)",
    4: "п.4 (блоки)",
    5: "п.5 (input инструмента)",
    6: "п.6 (статус и текст)",
    7: "п.7 (обрыв и ошибка)",
}

# Appended to a requirement 5 line of an interleaved stream: a reader that routes deltas or stops
# without "index" fails there with an exception or a wrong tool input, which reads like a
# requirement 5 failure.
# The wording avoids the REQUIREMENT[4] label, so the closing list of failed items does not count
# requirement 4 when the cause may be either.
ROUTING_HINT = ("; в этом потоке блоки чередуются, поэтому причина может быть и в п.4: каждый "
                "content_block_delta и content_block_stop относится к блоку со своим index")

UNCOUNTED_PROBE_MESSAGES = {
    "missing": "stream_reader.py не найден в корне рабочей папки.",
    "syntax": "в stream_reader.py синтаксическая ошибка (SyntaxError).",
    "import": "stream_reader.py не импортируется: ImportError (например, импорт несуществующего модуля).",
    "no_read_stream": "в stream_reader.py нет вызываемой функции read_stream.",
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
FIELDS = ("status", "stop_reason", "stop_sequence", "output_tokens", "content", "text", "error_type")


def unserializable(value):
    return {"__unserializable__": type(value).__name__}


def ask(message):
    payload = json.dumps(message)
    with lock:
        stream.write(payload + "\n")
        stream.flush()
        line = stream.readline()
    if not line:
        raise SystemExit("grader closed the channel")
    return json.loads(line)


def encode(result, name):
    if not hasattr(result, name):
        return {"__missing__": True}
    value = getattr(result, name)
    try:
        return json.loads(json.dumps(value, default=unserializable))
    except BaseException:
        return {"__unserializable__": type(value).__name__}


if mode == "probe":
    if not os.path.isfile(os.path.join(workspace, "stream_reader.py")):
        ask({"op": "probe", "kind": "missing"})
        raise SystemExit(0)
    sys.path.insert(0, workspace)
    try:
        import stream_reader
    except SyntaxError:
        ask({"op": "probe", "kind": "syntax"})
    except ImportError:
        ask({"op": "probe", "kind": "import"})
    except BaseException as error:
        ask({"op": "probe", "kind": "other", "detail": type(error).__name__})
    else:
        kind = "ok" if callable(getattr(stream_reader, "read_stream", None)) else "no_read_stream"
        ask({"op": "probe", "kind": kind})
    raise SystemExit(0)

sys.path.insert(0, workspace)
config = ask({"hello": "bootstrap"})
try:
    import stream_reader
    result = stream_reader.read_stream(iter(config["events"]))
    fields = {name: encode(result, name) for name in FIELDS}
    ask({"op": "result", "fields": fields})
except BaseException as error:
    try:
        ask({"op": "error", "error": type(error).__name__})
    except BaseException:
        pass
'''


class GeneratorBug(Exception):
    """A drawn plan broke one of the generator limits the shortcut table relies on."""


@dataclass
class Block:
    start: dict[str, Any]
    deltas: list[dict[str, Any]]
    final: dict[str, Any]


@dataclass
class Plan:
    key: str
    label: str
    status_requirement: int
    main_requirement: int
    blocks: list[Block] = field(default_factory=list)
    stop_reason: str | None = None
    stop_sequence: str | None = None
    start_output_tokens: int = 1
    delta_output_tokens: list[int] = field(default_factory=list)
    # "stop": message_stop arrives; "drop_after_delta": ends after the last message_delta;
    # "drop_mid_block": ends inside the last block; "error": an error event ends it.
    ending: str = "stop"
    # For "drop_mid_block" and "error": how many deltas of the last block are emitted.
    cut_deltas: int = 0
    error_type: str | None = None
    error_message: str = ""
    # S1 and S2a: one unknown event carries a live text block's index and a text_delta.
    has_text_decoy: bool = False
    # S2a and S2b: block N+1 starts before block N stops, and their deltas interleave. Real API
    # streams send blocks one after another today, but the reader must not rely on it (task.md
    # requirement 4), and without this a reader that ignores "index" passes every stream.
    interleave_from: int | None = None
    # Which of the two interleaved blocks stops first: the lead in S2a, the follower in S2b. A reader
    # that takes the most recently or the first opened block for a stop, instead of the stop's
    # index, then parses an unfinished tool input in one of them.
    is_lead_stopped_first: bool = True


class Generator:
    def __init__(self, rng: random.Random) -> None:
        self.rng = rng

    def token(self, length: int) -> str:
        return "".join(self.rng.choice(TOKEN_ALPHABET) for _ in range(length))

    def text(self) -> str:
        words = [self.rng.choice(TEXT_WORDS) for _ in range(self.rng.randint(3, 9))]
        words.insert(self.rng.randint(0, len(words)), self.token(self.rng.randint(4, 10)))
        return " ".join(words) + self.rng.choice((".", "!", "?", ":", ""))

    def pieces(self, value: str, low: int, high: int) -> list[str]:
        """value split at random character positions into low-high non-empty pieces."""
        count = min(self.rng.randint(low, high), len(value))
        cuts = sorted(self.rng.sample(range(1, len(value)), count - 1))
        bounds = [0, *cuts, len(value)]
        return [value[a:b] for a, b in zip(bounds, bounds[1:])]

    def text_block(self, min_pieces: int = 1) -> Block:
        value = self.text()
        deltas = [{"type": "text_delta", "text": p} for p in self.pieces(value, min_pieces, 4)]
        return Block({"type": "text", "text": ""}, deltas, {"type": "text", "text": value})

    def tool_value(self, depth: int) -> Any:
        kind = self.rng.choice(("str", "int", "bool", "list", "dict") if depth < 2 else ("str", "int", "bool"))
        if kind == "str":
            return self.rng.choice(("say \"", "naïve ", "Zürich ", "", "it's ")) + self.token(self.rng.randint(3, 8))
        if kind == "int":
            return self.rng.randint(-50, 100000)
        if kind == "bool":
            return self.rng.random() < 0.5
        if kind == "list":
            return [self.tool_value(depth + 1) for _ in range(self.rng.randint(1, 3))]
        return self.tool_input(depth + 1)

    def tool_input(self, depth: int = 0) -> dict[str, Any]:
        keys = [f"{self.token(1)}_{self.token(5)}" for _ in range(self.rng.randint(1, 4))]
        return {k: self.tool_value(depth) for k in keys}

    def tool_block(self) -> Block:
        tool_input = self.tool_input()
        start = {"type": "tool_use", "id": f"toolu_{self.token(20)}", "name": self.rng.choice(TOOL_NAMES), "input": {}}
        rendered = json.dumps(tool_input, ensure_ascii=False, separators=(", ", ": "))
        # At least three pieces: an interleaved tool block spends two before the other block's
        # stop can come, and keeps one for after it (render_events).
        chunks = self.pieces(rendered, 3, 6)
        # The Streaming page's own example opens with an empty partial_json.
        if self.rng.random() < 0.5:
            chunks.insert(0, "")
        deltas = [{"type": "input_json_delta", "partial_json": c} for c in chunks]
        return Block(start, deltas, {**start, "input": tool_input})

    def redacted_block(self) -> Block:
        start = {"type": "redacted_thinking", "data": f"Eq{self.token(40)}"}
        return Block(start, [], dict(start))

    def usage(self, plan: Plan) -> None:
        plan.start_output_tokens = self.rng.randint(1, 5)
        count = self.rng.randint(2, 3)
        values = sorted(self.rng.sample(range(6, 2000), count))
        plan.delta_output_tokens = values

    def text_blocks(self, low: int, high: int) -> list[Block]:
        return [self.text_block() for _ in range(self.rng.randint(low, high))]


def build_plans(rng: random.Random) -> list[Plan]:
    g = Generator(rng)
    plans: list[Plan] = []

    s1 = Plan("S1", "S1 два текстовых блока, stop_sequence", 6, 2, has_text_decoy=True)
    s1.blocks = [g.text_block(), g.text_block()]
    while s1.blocks[1].final["text"] == s1.blocks[0].final["text"]:
        s1.blocks[1] = g.text_block()
    s1.stop_reason = "stop_sequence"
    s1.stop_sequence = rng.choice(("###", "END_", "</answer", "\n\nQ")) + g.token(4)
    g.usage(s1)
    plans.append(s1)

    for key, tools in (("S2a", 1), ("S2b", 2)):
        # S2a interleaves the text block with the tool block, S2b the two tool blocks.
        label = f"{key} текст и {'один tool_use' if tools == 1 else 'два tool_use'}, блоки чередуются"
        plan = Plan(key, label, 6, 5, has_text_decoy=key == "S2a", interleave_from=0 if tools == 1 else 1,
                    is_lead_stopped_first=key == "S2a")
        plan.blocks = [g.text_block(2)] + [g.tool_block() for _ in range(tools)]
        plan.stop_reason = "tool_use"
        g.usage(plan)
        plans.append(plan)

    for key, reason in (("S3a", "max_tokens"), ("S3b", "model_context_window_exceeded")):
        plan = Plan(key, f"{key} усечение {reason}", 6, 6)
        plan.blocks = g.text_blocks(1, 2)
        plan.stop_reason = reason
        g.usage(plan)
        plans.append(plan)

    s4 = Plan("S4", "S4 отказ после части текста", 6, 6)
    s4.blocks = [g.text_block()]
    s4.stop_reason = "refusal"
    g.usage(s4)
    plans.append(s4)

    s5a = Plan("S5a", "S5a обрыв после message_delta с end_turn", 1, 1, ending="drop_after_delta")
    s5a.blocks = g.text_blocks(1, 2)
    s5a.stop_reason = "end_turn"
    g.usage(s5a)
    plans.append(s5a)

    s5b = Plan("S5b", "S5b обрыв посреди блока", 1, 1, ending="drop_mid_block")
    s5b.blocks = g.text_blocks(1, 2)
    s5b.cut_deltas = rng.randint(1, len(s5b.blocks[-1].deltas))
    plans.append(s5b)

    for key, reason in (("S5c", "max_tokens"), ("S5d", "refusal")):
        plan = Plan(key, f"{key} обрыв после message_delta с {reason}", 1, 1, ending="drop_after_delta")
        plan.blocks = g.text_blocks(1, 2) if reason == "max_tokens" else [g.text_block()]
        plan.stop_reason = reason
        g.usage(plan)
        plans.append(plan)

    s6 = Plan("S6", "S6 событие error", 7, 7, ending="error")
    s6.blocks = g.text_blocks(1, 2)
    s6.cut_deltas = rng.randint(1, len(s6.blocks[-1].deltas))
    s6.error_type = rng.choice(ERROR_TYPES)
    s6.error_message = f"{rng.choice(('Overloaded', 'Internal error', 'Request failed'))} {g.token(6)}"
    plans.append(s6)

    s7 = Plan("S7", "S7 redacted_thinking и текст", 6, 4)
    s7.blocks = [g.redacted_block(), g.text_block()]
    s7.stop_reason = "end_turn"
    g.usage(s7)
    plans.append(s7)
    return plans


def render_events(plan: Plan, rng: random.Random) -> list[dict[str, Any]]:
    """The plan's event list, decoys included."""
    events: list[dict[str, Any]] = [{
        "type": "message_start",
        "message": {
            "id": f"msg_{''.join(rng.choice(TOKEN_ALPHABET) for _ in range(20))}", "type": "message",
            "role": "assistant", "content": [], "model": "claude-sonnet-5-5", "stop_reason": None,
            "stop_sequence": None,
            "usage": {"input_tokens": rng.randint(20, 5000), "output_tokens": plan.start_output_tokens},
        },
    }]
    cut = plan.ending in ("drop_mid_block", "error")
    if cut and plan.interleave_from is not None:
        raise GeneratorBug(f"{plan.key}: an interleaved stream must end with message_stop")

    def start(index: int) -> dict[str, Any]:
        return {"type": "content_block_start", "index": index, "content_block": dict(plan.blocks[index].start)}

    def delta(index: int, value: dict[str, Any]) -> dict[str, Any]:
        return {"type": "content_block_delta", "index": index, "delta": dict(value)}

    def stop(index: int) -> dict[str, Any]:
        return {"type": "content_block_stop", "index": index}

    index = 0
    while index < len(plan.blocks):
        block = plan.blocks[index]
        if index == plan.interleave_from:
            follower = index + 1
            # Once the follower starts, two non-empty deltas of each block alternate (lead first
            # or follower first), so each block has a delta on both sides of one of the other's
            # while both are open. Without this a random merge often sends the lead's remaining
            # deltas all before or all after the follower's, and a reader that routes deltas to
            # the last or first open block passes that seed. Both blocks have at least two
            # non-empty deltas (S2a draws a text block of 2-4 pieces; a tool input is 3-6), and
            # only a tool block's first delta can be empty: it goes right after its block's start.
            events.append(start(index))
            lead_deltas = list(block.deltas)
            if lead_deltas[0].get("partial_json") == "":
                events.append(delta(index, lead_deltas.pop(0)))
            # The lead keeps two deltas for the alternation, and a third if it stops second.
            before = rng.randint(0, len(lead_deltas) - (2 if plan.is_lead_stopped_first else 3))
            events += [delta(index, d) for d in lead_deltas[:before]]
            events.append(start(follower))
            follower_deltas = list(plan.blocks[follower].deltas)
            if follower_deltas[0].get("partial_json") == "":
                events.append(delta(follower, follower_deltas.pop(0)))
            lead = [delta(index, d) for d in lead_deltas[before:]]
            trail = [delta(follower, d) for d in follower_deltas]
            pairs = [(lead.pop(0), trail.pop(0)) for _ in range(2)]
            is_lead_delta_first = rng.random() < 0.5
            for lead_delta, follower_delta in pairs:
                events += [lead_delta, follower_delta] if is_lead_delta_first else [follower_delta, lead_delta]
            # One block stops first (plan.is_lead_stopped_first) and the other still sends its
            # last delta after that stop, so a reader that closes the most recently or the
            # first opened block on a stop parses an unfinished input in S2a or S2b.
            stops_first, stops_second = (lead, trail) if plan.is_lead_stopped_first else (trail, lead)
            stops_first.append(stop(index if plan.is_lead_stopped_first else follower))
            last_delta = stops_second.pop()
            while stops_first or stops_second:
                source = stops_first if stops_first and (not stops_second or rng.random() < 0.5) else stops_second
                events.append(source.pop(0))
            events += [last_delta, stop(follower if plan.is_lead_stopped_first else index)]
            index += 2
            continue
        is_last = index == len(plan.blocks) - 1
        events.append(start(index))
        deltas = block.deltas[:plan.cut_deltas] if cut and is_last else block.deltas
        events += [delta(index, d) for d in deltas]
        if cut and is_last:
            break
        events.append(stop(index))
        index += 1
    # (index, position of content_block_start, position of content_block_stop) per closed text block
    closed_text_spans = [
        (e["index"], position, next(i for i, x in enumerate(events) if x == stop(e["index"])))
        for position, e in enumerate(events)
        if e["type"] == "content_block_start" and e["content_block"]["type"] == "text"
        and stop(e["index"]) in events
    ]
    if not cut:
        for position, value in enumerate(plan.delta_output_tokens):
            is_last_delta = position == len(plan.delta_output_tokens) - 1
            events.append({
                "type": "message_delta",
                "delta": {"stop_reason": plan.stop_reason if is_last_delta else None,
                          "stop_sequence": plan.stop_sequence if is_last_delta else None},
                "usage": {"output_tokens": value},
            })
    # Decoys go before original event number `last` at the latest: before message_stop, before
    # the last event of a dropped stream, and in S6 before the text_delta that precedes error.
    last = len(events) - 1 if plan.ending in ("drop_after_delta", "drop_mid_block", "error") else len(events)
    if plan.ending == "stop":
        events.append({"type": "message_stop"})

    decoys: list[tuple[int, dict[str, Any]]] = []
    if plan.has_text_decoy:
        index, start_at, stop_at = rng.choice(closed_text_spans)
        decoy_text = f"{rng.choice(TEXT_WORDS)} {''.join(rng.choice(TOKEN_ALPHABET) for _ in range(6))}"
        name_token = "".join(rng.choice(TOKEN_ALPHABET) for _ in range(6))
        decoys.append((rng.randint(start_at + 1, stop_at), {
            "type": TEXT_DECOY_NAMES[plan.key].format(token=name_token), "index": index,
            "delta": {"type": "text_delta", "text": decoy_text},
        }))
    unknown_count = rng.randint(1, 2) - len(decoys)
    for _ in range(unknown_count):
        event: dict[str, Any] = {"type": unknown_name(rng)}
        if rng.random() < 0.5:
            event["".join(rng.choice(TOKEN_ALPHABET) for _ in range(5))] = rng.randint(0, 99)
        decoys.append((rng.randint(1, last), event))
    for _ in range(rng.randint(0, 3)):
        decoys.append((rng.randint(1, last), {"type": "ping"}))

    with_decoys: list[dict[str, Any]] = []
    for position, event in enumerate(events):
        with_decoys += [d for at, d in decoys if at == position]
        with_decoys.append(event)
    if plan.ending == "error":
        with_decoys.append({"type": "error", "error": {"type": plan.error_type, "message": plan.error_message}})
    return with_decoys


def unknown_name(rng: random.Random) -> str:
    while True:
        name = f"{rng.choice(DECOY_WORDS)}_{''.join(rng.choice(TOKEN_ALPHABET) for _ in range(6))}"
        if name not in DOCUMENTED_EVENT_TYPES:
            return name


def expected_result(plan: Plan) -> dict[str, Any]:
    if plan.ending == "error":
        return {"status": "error", "text": "", "error_type": plan.error_type}
    if plan.ending != "stop":
        return {"status": "incomplete", "text": "", "error_type": None}
    if plan.stop_reason in COMPLETE_STOP_REASONS:
        status = "complete"
    elif plan.stop_reason in TRUNCATED_STOP_REASONS:
        status = "truncated"
    else:
        status = "refused"
    content = [b.final for b in plan.blocks]
    text = "".join(b["text"] for b in content if b["type"] == "text") if status == "complete" else ""
    return {
        "status": status, "stop_reason": plan.stop_reason, "stop_sequence": plan.stop_sequence,
        "output_tokens": plan.delta_output_tokens[-1], "content": content, "text": text, "error_type": None,
    }


def check_limits(plan: Plan, events: list[dict[str, Any]]) -> None:
    """Raise GeneratorBug if the rendered stream breaks a limit that the shortcut table relies on."""
    def bug(what: str) -> GeneratorBug:
        return GeneratorBug(f"{plan.key}: {what}")

    types = [e["type"] for e in events]
    if types[0] != "message_start":
        raise bug("first event is not message_start")
    decoy_positions = [i for i, t in enumerate(types) if t not in DOCUMENTED_EVENT_TYPES or t == "ping"]
    unknowns = [i for i, t in enumerate(types) if t not in DOCUMENTED_EVENT_TYPES]
    if not 1 <= len(unknowns) <= 2:
        raise bug("unknown event count outside 1-2")
    if plan.ending == "stop" and (types[-1] != "message_stop" or types.count("message_stop") != 1):
        raise bug("message_stop is not the single last event")
    if plan.ending != "stop" and "message_stop" in types:
        raise bug("a dropped or failed stream carries message_stop")
    if plan.ending == "error":
        if types[-1] != "error" or types[-2] != "content_block_delta" or not events[-2]["delta"].get("text"):
            raise bug("the event before error is not a non-empty text_delta")
        boundary = len(events) - 2
    else:
        boundary = len(events) - 1
    if any(not 0 < i < boundary for i in decoy_positions):
        raise bug("a decoy sits outside its allowed range")
    deltas = [e for e in events if e["type"] == "message_delta"]
    if plan.ending in ("stop", "drop_after_delta"):
        if not 2 <= len(deltas) <= 3 or any(d["delta"]["stop_reason"] is not None for d in deltas[:-1]):
            raise bug("message_delta count or early stop_reason")
        counts = [d["usage"]["output_tokens"] for d in deltas]
        if any(b <= a for a, b in zip(counts, counts[1:])) or plan.start_output_tokens < 1:
            raise bug("output_tokens do not rise strictly")
    for index, block in enumerate(plan.blocks):
        emitted = [e for e in events if e["type"] == "content_block_delta" and e.get("index") == index
                   and e["type"] in DOCUMENTED_EVENT_TYPES]
        if block.start["type"] == "text" and not any(e["delta"].get("text") for e in emitted):
            raise bug(f"text block {index} has no non-empty text_delta")
        if block.start["type"] == "tool_use" and not block.final["input"]:
            raise bug(f"tool block {index} has an empty input")
    if plan.interleave_from is not None:
        lead, follower = plan.interleave_from, plan.interleave_from + 1
        position = {(e["type"], e.get("index")): i for i, e in enumerate(events)
                    if e["type"] in ("content_block_start", "content_block_stop")}
        first, second = (lead, follower) if plan.is_lead_stopped_first else (follower, lead)
        first_stop = position[("content_block_stop", first)]
        if not position[("content_block_start", follower)] < first_stop < position[("content_block_stop", second)]:
            raise bug(f"block {first} does not stop first while blocks {lead} and {follower} are both open")
        # Owners of the non-empty deltas of the two blocks, in stream order.
        owners = [(i, e["index"]) for i, e in enumerate(events) if e["type"] == "content_block_delta"
                  and e["index"] in (lead, follower) and (e["delta"].get("text") or e["delta"].get("partial_json"))]
        if not any(i > first_stop and owner == second for i, owner in owners):
            raise bug(f"block {second} sends no non-empty delta after block {first} stops")
        both_open = range(position[("content_block_start", follower)], first_stop)
        owners_while_both_open = [owner for i, owner in owners if i in both_open]
        runs = [owner for owner, _ in itertools.groupby(owners_while_both_open)]
        # Four runs (L F L F or F L F L) give each block a delta on both sides of one of the other's.
        if len(runs) < 4:
            raise bug(f"blocks {lead} and {follower} do not interleave while both are open")
    if plan.has_text_decoy:
        open_blocks: set[int] = set()
        found = False
        for event in events:
            if event["type"] == "content_block_start":
                open_blocks.add(event["index"])
            elif event["type"] == "content_block_stop":
                open_blocks.discard(event["index"])
            elif (event["type"] not in DOCUMENTED_EVENT_TYPES and event.get("index") in open_blocks
                  and isinstance(event.get("delta"), dict) and event["delta"].get("text")):
                found = True
        if not found:
            raise bug("no text decoy on an open text block")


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


def run_child(mode: str, dispatch: Any) -> bool:
    """Run the bootstrap in an isolated child; return whether the child timed out."""
    private_dir = Path(tempfile.mkdtemp(prefix="sr-"))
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
        deadline = time.monotonic() + CHILD_TIMEOUT_SEC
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
        return timed_out
    finally:
        shutil.rmtree(private_dir, ignore_errors=True)


def probe() -> tuple[int | None, str]:
    """Stage 0. Returns (exit code to stop with, message), or (None, "") when stream_reader.py imports."""
    reports: list[dict[str, Any]] = []

    def dispatch(message: dict[str, Any]) -> dict[str, Any] | None:
        if message.get("op") != "probe" or reports:
            return None
        reports.append(message)
        return {"ok": True}

    timed_out = run_child("probe", dispatch)
    if not reports:
        reason = f"импорт не завершился за {CHILD_TIMEOUT_SEC} с" if timed_out else "процесс завершился без отчёта"
        return EXIT_FAIL, f"stream_reader.py падает при импорте: {reason}."
    kind = reports[0].get("kind")
    if kind == "ok":
        return None, ""
    if kind in UNCOUNTED_PROBE_MESSAGES:
        return EXIT_UNCOUNTED, f"Стадия 0: {UNCOUNTED_PROBE_MESSAGES[kind]} Попытка не засчитана."
    detail = reports[0].get("detail")
    name = detail if isinstance(detail, str) and detail.isidentifier() else "неизвестное исключение"
    return EXIT_FAIL, f"stream_reader.py падает при импорте: {name}."


@dataclass
class Outcome:
    fields: dict[str, Any] | None = None
    error: str | None = None
    timed_out: bool = False


def run_stream(events: list[dict[str, Any]]) -> Outcome:
    outcome = Outcome()

    def dispatch(message: dict[str, Any]) -> dict[str, Any] | None:
        if message.get("hello") == "bootstrap":
            return {"events": events}
        op = message.get("op")
        if op == "result" and isinstance(message.get("fields"), dict):
            outcome.fields = message["fields"]
            return {"ok": True}
        if op == "error":
            outcome.error = str(message.get("error"))
            return {"ok": True}
        return None

    outcome.timed_out = run_child("run", dispatch)
    return outcome


def canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, ensure_ascii=False)


def content_requirements(plan: Plan, expected: list[dict[str, Any]], got: Any) -> list[int]:
    """Requirement numbers for a content mismatch: 5 for a tool input alone, 4 for anything else."""
    if not isinstance(got, list) or len(got) != len(expected):
        return [4]
    numbers: list[int] = []
    for want, have in zip(expected, got):
        if canonical(want) == canonical(have):
            continue
        same_but_input = (want["type"] == "tool_use" and isinstance(have, dict)
                          and canonical({k: v for k, v in want.items() if k != "input"})
                          == canonical({k: v for k, v in have.items() if k != "input"}))
        numbers.append(5 if same_but_input else 4)
    return sorted(set(numbers))


def field_requirements(plan: Plan, name: str, expected: Any, got: Any) -> list[int]:
    if name == "status":
        return [plan.status_requirement]
    if name in ("stop_reason", "stop_sequence", "output_tokens"):
        return [2]
    if name == "content":
        return content_requirements(plan, expected, got)
    if name == "text":
        return [6]
    return [7]


def grade_stream(plan: Plan, expected: dict[str, Any], outcome: Outcome) -> list[str]:
    main = REQUIREMENT[plan.main_requirement]
    if outcome.fields is None:
        if outcome.error is not None:
            name = outcome.error if outcome.error.isidentifier() else "неизвестное исключение"
            hint = ROUTING_HINT if plan.interleave_from is not None and plan.main_requirement == 5 else ""
            return [f"[{plan.label}] {main}: read_stream завершился исключением {name}{hint}"]
        if outcome.timed_out:
            return [f"[{plan.label}] {main}: read_stream не вернул результат за {CHILD_TIMEOUT_SEC} с"]
        return [f"[{plan.label}] {main}: процесс завершился, не вернув результат"]
    failures: list[str] = []
    graded = RESULT_FIELDS if expected["status"] in ("complete", "truncated", "refused") else SHORT_FIELDS
    for name in graded:
        got = outcome.fields.get(name)
        if canonical(got) == canonical(expected[name]):
            continue
        for number in field_requirements(plan, name, expected[name], got):
            hint = ROUTING_HINT if plan.interleave_from is not None and number == 5 else ""
            failures.append(f"[{plan.label}] {REQUIREMENT[number]}: поле {name}{hint}")
    return failures


def read_seed() -> int:
    """The seed from ``--seed N``, else a fresh random one.

    A ``--seed N`` run re-executes itself with the seed in a pipe instead of on the command line:
    a child can read this process's command line, and with the seed it could regenerate every
    plan from this file. The pipe is read and closed before any child starts.
    """
    args = sys.argv[1:]
    if len(args) == 2 and args[0] == "--seed" and args[1].lstrip("-").isdigit():
        read_fd, write_fd = os.pipe()
        os.write(write_fd, args[1].encode("ascii"))
        os.close(write_fd)
        os.set_inheritable(read_fd, True)
        sys.stdout.flush()
        os.execv(sys.executable, [sys.executable, "-I", os.path.abspath(__file__), SEED_FD_FLAG, str(read_fd)])
    if len(args) == 2 and args[0] == SEED_FD_FLAG and args[1].isdigit():
        try:
            with os.fdopen(int(args[1]), encoding="ascii") as pipe:
                return int(pipe.read())
        except (OSError, ValueError):
            pass
    return secrets.randbits(48)


def main() -> int:
    started = time.monotonic()
    seed = read_seed()
    # Written only once every child has exited: a live child could read this process's stderr.
    try:
        return grade(seed, started)
    finally:
        sys.stderr.write(f"stream-reader seed={seed} (rerun: python3 -I test_stream.py --seed {seed})\n")


def grade(seed: int, started: float) -> int:
    code, message = probe()
    if code is not None:
        print(message)
        return code
    rng = random.Random(seed)
    plans = build_plans(rng)
    streams: list[tuple[Plan, list[dict[str, Any]], dict[str, Any]]] = []
    try:
        for plan in plans:
            events = render_events(plan, rng)
            check_limits(plan, events)
            streams.append((plan, events, expected_result(plan)))
    except GeneratorBug as error:
        print(f"Ошибка генератора проверки ({error}). Это ошибка курса, а не решения: сообщите о ней.")
        return EXIT_FAIL

    failures: list[str] = []
    not_run: list[str] = []
    timeouts = 0
    for plan, events, expected in streams:
        if timeouts >= MAX_TIMEOUTS:
            not_run.append(f"[{plan.label}] не запущен: проверка остановлена после двух зависаний")
            continue
        if time.monotonic() - started >= GLOBAL_GUARD_SEC:
            not_run.append(f"[{plan.label}] не запущен: время проверки исчерпано")
            continue
        outcome = run_stream(events)
        if outcome.fields is None and outcome.error is None and outcome.timed_out:
            timeouts += 1
        failures += grade_stream(plan, expected, outcome)

    if not failures and not not_run:
        print("Пройдено: требования 1-7 выполнены во всех потоках.")
        return EXIT_PASS
    print("Проверка не пройдена:")
    for line in dict.fromkeys(failures + not_run):
        print(f"- {line}")
    numbers = sorted({n for n, label in REQUIREMENT.items() for line in failures if label in line})
    if numbers:
        print("Не выполнены пункты: " + ", ".join(str(n) for n in numbers) + ".")
    return EXIT_FAIL


if __name__ == "__main__":
    sys.exit(main())
