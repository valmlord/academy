"""Read a Messages API event stream into one result. Reference solution."""

from __future__ import annotations

import json
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any, Literal

Event = dict[str, Any]
Status = Literal["complete", "truncated", "refused", "incomplete", "error"]

COMPLETE_STOP_REASONS = ("end_turn", "tool_use", "stop_sequence")
TRUNCATED_STOP_REASONS = ("max_tokens", "model_context_window_exceeded")


@dataclass
class StreamResult:
    status: Status
    stop_reason: str | None = None
    stop_sequence: str | None = None
    output_tokens: int | None = None
    content: list[dict[str, Any]] = field(default_factory=list)
    text: str = ""
    error_type: str | None = None


def status_for(stop_reason: str | None) -> Status:
    if stop_reason in COMPLETE_STOP_REASONS:
        return "complete"
    if stop_reason in TRUNCATED_STOP_REASONS:
        return "truncated"
    if stop_reason == "refusal":
        return "refused"
    # A message_stop without a known stop reason is not a usable answer.
    return "incomplete"


def read_stream(events: Iterable[Event]) -> StreamResult:
    """See the starter's docstring: requirements R1-R7 of task.md."""
    blocks: dict[int, dict[str, Any]] = {}
    partial_json: dict[int, str] = {}
    stop_reason: str | None = None
    stop_sequence: str | None = None
    output_tokens: int | None = None

    for event in events:
        kind = event.get("type")
        if kind == "content_block_start":
            index = event["index"]
            blocks[index] = dict(event["content_block"])
            if blocks[index].get("type") == "tool_use":
                partial_json[index] = ""
        elif kind == "content_block_delta":
            index, delta = event["index"], event["delta"]
            if delta.get("type") == "text_delta":
                blocks[index]["text"] += delta["text"]
            elif delta.get("type") == "input_json_delta":
                partial_json[index] += delta["partial_json"]
        elif kind == "content_block_stop":
            index = event["index"]
            if index in partial_json:
                blocks[index]["input"] = json.loads(partial_json.pop(index))
        elif kind == "message_delta":
            delta = event.get("delta", {})
            if delta.get("stop_reason") is not None:
                stop_reason = delta["stop_reason"]
                stop_sequence = delta.get("stop_sequence")
            output_tokens = event.get("usage", {}).get("output_tokens", output_tokens)
        elif kind == "error":
            return StreamResult("error", error_type=event["error"]["type"])
        elif kind == "message_stop":
            content = [blocks[i] for i in sorted(blocks)]
            status = status_for(stop_reason)
            text = "".join(b["text"] for b in content if b.get("type") == "text") if status == "complete" else ""
            return StreamResult(status, stop_reason, stop_sequence, output_tokens, content, text)
        # message_start, ping and unknown event types carry nothing this reader needs.

    return StreamResult("incomplete")
