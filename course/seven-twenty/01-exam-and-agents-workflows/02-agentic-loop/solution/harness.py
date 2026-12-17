"""An agentic loop over a Messages API shaped client. Reference solution."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal, Protocol

Message = dict[str, Any]


class Client(Protocol):
    def create(self, messages: list[Message], tools: list[dict[str, Any]]) -> dict[str, Any]: ...


@dataclass(frozen=True)
class LoopResult:
    status: Literal["end_turn", "max_iterations"]
    final_text: str


def run_loop(
    client: Client,
    messages: list[Message],
    tools: list[dict[str, Any]],
    handlers: dict[str, Callable[[dict[str, Any]], str]],
    pre_tool_use: Callable[[str, dict[str, Any]], str | None] | None = None,
    max_iterations: int = 10,
) -> LoopResult:
    """Run the conversation until the model ends its turn or the cap is reached.

    The client:
      ``client.create(messages=..., tools=...)`` returns
      ``{"stop_reason": "tool_use" | "end_turn", "content": [blocks]}``. A block is
      ``{"type": "text", "text": str}`` or
      ``{"type": "tool_use", "id": str, "name": str, "input": dict}``.
      One call to ``client.create`` is one model call.

    (a) An ``end_turn`` response carries exactly one text block; ``final_text`` is that
        block's ``text``. Text inside a ``tool_use`` response never ends the loop.

    After a ``tool_use`` response, the next request's ``messages`` are the previous request's
    messages unchanged, then ``{"role": "assistant", "content": <the response content,
    unchanged>}``, then exactly one ``{"role": "user", "content": [...]}`` that holds only
    ``tool_result`` blocks: one per ``tool_use`` block, in the order of the ``tool_use``
    blocks, each with ``"tool_use_id"`` equal to that block's ``id``. Pass the same ``tools``
    on every call. (The order of results is this task's rule; the API itself matches results
    by ``tool_use_id``.)

    (g) ``handlers[name](input) -> str`` is called with the ``tool_use`` block's ``input``
        dict, once per allowed block. On success the result is
        ``{"type": "tool_result", "tool_use_id": id, "content": <the returned str,
        unchanged>}``; ``is_error`` may be absent or ``False``.

    (b) If the handler raises, the result is
        ``{"type": "tool_result", "tool_use_id": id, "content": str(exc), "is_error": True}``
        with content exactly ``str(exc)``, and the loop goes on.

    (c) ``pre_tool_use`` is ``None`` (every call is allowed) or a callable
        ``(name, input) -> str | None``, called once per ``tool_use`` block before that
        block's handler. ``None`` allows the call. A string is a deny reason, always
        non-empty: the handler is not called and the result is
        ``{"type": "tool_result", "tool_use_id": id, "content": <the reason, exactly>,
        "is_error": True}``. The loop goes on.

    (f) At least one grader scenario passes ``pre_tool_use=None`` and the others pass a
        callable; both must work.

    (d) ``max_iterations`` counts model calls. If the ``max_iterations``-th call returns
        ``tool_use``, return ``LoopResult("max_iterations", "")`` at once: run neither the gate
        nor the handlers for that response, and make no further model call.

    (e) Returns ``LoopResult("end_turn", final_text)`` or
        ``LoopResult("max_iterations", "")``.
    """
    for call_number in range(1, max_iterations + 1):
        response = client.create(messages=messages, tools=tools)
        content = response["content"]
        if response["stop_reason"] == "end_turn":
            text_blocks = [block for block in content if block["type"] == "text"]
            return LoopResult("end_turn", text_blocks[0]["text"])
        if call_number == max_iterations:
            break
        results = [_run_tool(block, handlers, pre_tool_use) for block in content if block["type"] == "tool_use"]
        messages = messages + [
            {"role": "assistant", "content": content},
            {"role": "user", "content": results},
        ]
    return LoopResult("max_iterations", "")


def _run_tool(
    block: dict[str, Any],
    handlers: dict[str, Callable[[dict[str, Any]], str]],
    pre_tool_use: Callable[[str, dict[str, Any]], str | None] | None,
) -> dict[str, Any]:
    result: dict[str, Any] = {"type": "tool_result", "tool_use_id": block["id"]}
    reason = pre_tool_use(block["name"], block["input"]) if pre_tool_use is not None else None
    if reason is not None:
        return {**result, "content": reason, "is_error": True}
    try:
        return {**result, "content": handlers[block["name"]](block["input"])}
    except Exception as exc:  # any handler failure goes back to the model, by design (b)
        return {**result, "content": str(exc), "is_error": True}
