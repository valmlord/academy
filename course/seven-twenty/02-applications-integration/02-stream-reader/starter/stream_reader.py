"""Read a Messages API event stream into one result. Write the body of read_stream."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any, Literal

Event = dict[str, Any]
Status = Literal["complete", "truncated", "refused", "incomplete", "error"]


@dataclass
class StreamResult:
    status: Status
    stop_reason: str | None = None
    stop_sequence: str | None = None
    output_tokens: int | None = None
    content: list[dict[str, Any]] = field(default_factory=list)
    text: str = ""
    error_type: str | None = None


def read_stream(events: Iterable[Event]) -> StreamResult:
    """Consume decoded stream events (dicts, already parsed from SSE) and return one StreamResult.

    Event shapes (as on the Streaming messages page):
      {"type": "message_start", "message": {"id": ..., "type": "message", "role": "assistant",
          "content": [], "model": ..., "stop_reason": None, "stop_sequence": None,
          "usage": {"input_tokens": int, "output_tokens": int}}}
      {"type": "content_block_start", "index": int, "content_block": {...}}
          text:              {"type": "text", "text": ""}
          tool_use:          {"type": "tool_use", "id": str, "name": str, "input": {}}
          redacted_thinking: {"type": "redacted_thinking", "data": str}
      {"type": "content_block_delta", "index": int, "delta": {"type": "text_delta", "text": str}}
      {"type": "content_block_delta", "index": int,
          "delta": {"type": "input_json_delta", "partial_json": str}}
      {"type": "content_block_stop", "index": int}
      {"type": "message_delta", "delta": {"stop_reason": str | None, "stop_sequence": str | None},
          "usage": {"output_tokens": int}}
      {"type": "message_stop"}
      {"type": "ping"}
      {"type": "error", "error": {"type": str, "message": str}}

    Ping and unknown events appear only after message_start and before message_stop (or before
    the last event of a dropped stream, or before error).

    R1 Terminal event. status is "complete", "truncated" or "refused" only if message_stop
       arrived. content_block_stop closes one block only.
    R2 stop_reason and stop_sequence come from message_delta, never from message_start (null
       there) and never from the blocks. A stream may carry 1-3 message_delta events; the
       earlier ones have stop_reason None. Take both stop_reason and stop_sequence from the same
       last message_delta whose stop_reason is not None. output_tokens is the
       value in the last message_delta (cumulative), not a sum and not including message_start.
    R3 ping and any event type outside the list above are ignored, wherever they appear and
       whatever fields they carry. An unknown event may carry "index" and "delta": dispatch on
       the event "type".
    R4 content is the list of blocks by index. Events of different blocks can interleave, so
       every content_block_delta and content_block_stop belongs to the block with its "index",
       never to the most recently opened block. A text block starts as {"type": "text", "text": ""}
       and gets each text_delta appended. A block that arrives whole (start and stop, no deltas;
       here redacted_thinking) is kept exactly as in content_block_start.
    R5 A tool_use block's "input" is the concatenation of its input_json_delta.partial_json
       strings, parsed with json.loads. The input {} in content_block_start is not the result.
       (Guidance, not graded: parse at that block's content_block_stop.) The check streams never
       contain a tool_use block without an input_json_delta.
    R6 end_turn, tool_use and stop_sequence give "complete"; max_tokens and
       model_context_window_exceeded give "truncated"; refusal gives "refused". text is the
       concatenation of all text blocks in index order only when status is "complete"; for every
       other status it is "". The check streams never contain a message_stop whose stop_reason
       is None or a value not listed here.
    R7 If the events end without message_stop, status is "incomplete". An error event gives
       status "error" with error_type = error.type. (Guidance, not graded: stop reading after
       it.) error_type is None for every other status.

    Graded fields: every field for complete, truncated and refused; status, text and error_type
    for incomplete and error.
    """
    raise NotImplementedError("write the reader here (task.md, requirements 1-7)")
