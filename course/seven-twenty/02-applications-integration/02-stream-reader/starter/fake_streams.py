"""Four recorded streams from a museum-guide bot, already decoded from SSE. They check nothing."""

from __future__ import annotations

from typing import Any

Event = dict[str, Any]


def message_start(output_tokens: int) -> Event:
    return {
        "type": "message_start",
        "message": {
            "id": "msg_01MuseumGuide", "type": "message", "role": "assistant", "content": [],
            "model": "claude-sonnet-5-5", "stop_reason": None, "stop_sequence": None,
            "usage": {"input_tokens": 412, "output_tokens": output_tokens},
        },
    }


def text_block(index: int, pieces: list[str]) -> list[Event]:
    events: list[Event] = [{"type": "content_block_start", "index": index, "content_block": {"type": "text", "text": ""}}]
    events += [{"type": "content_block_delta", "index": index, "delta": {"type": "text_delta", "text": p}} for p in pieces]
    events.append({"type": "content_block_stop", "index": index})
    return events


def message_delta(stop_reason: str | None, output_tokens: int) -> Event:
    return {"type": "message_delta", "delta": {"stop_reason": stop_reason, "stop_sequence": None},
            "usage": {"output_tokens": output_tokens}}


TOOL_CALL: list[Event] = [
    message_start(2),
    *text_block(0, ["Let me check ", "the opening hours ", "of the Egyptian hall."]),
    {"type": "ping"},
    {"type": "content_block_start", "index": 1,
     "content_block": {"type": "tool_use", "id": "toolu_01Hall", "name": "get_hall_hours", "input": {}}},
    {"type": "content_block_delta", "index": 1, "delta": {"type": "input_json_delta", "partial_json": ""}},
    {"type": "content_block_delta", "index": 1, "delta": {"type": "input_json_delta", "partial_json": "{\"hall\": \"Egyp"}},
    {"type": "content_block_delta", "index": 1, "delta": {"type": "input_json_delta", "partial_json": "tian\", \"day\": \"sunday\"}"}},
    {"type": "content_block_stop", "index": 1},
    message_delta(None, 31),
    message_delta("tool_use", 58),
    {"type": "message_stop"},
]

TRUNCATED: list[Event] = [
    message_start(3),
    *text_block(0, ["The museum has three floors. ", "The first floor holds ", "the Egyptian and the Gre"]),
    message_delta("max_tokens", 64),
    {"type": "message_stop"},
]

# Every block is closed and the message_delta says end_turn, but the connection dropped before
# message_stop: the answer may be missing its end.
DROPPED: list[Event] = [
    message_start(1),
    *text_block(0, ["Tickets cost 18 euros. ", "Students and visitors under 26 "]),
    {"type": "ping"},
    message_delta(None, 20),
    message_delta("end_turn", 27),
]

ERROR: list[Event] = [
    message_start(2),
    {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}},
    {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "The audio guide is "}},
    {"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}},
]

# (name, events, expected status, expected text)
STREAMS: list[tuple[str, list[Event], str, str]] = [
    ("tool call", TOOL_CALL, "complete", "Let me check the opening hours of the Egyptian hall."),
    ("truncated", TRUNCATED, "truncated", ""),
    ("dropped after message_delta", DROPPED, "incomplete", ""),
    ("error event", ERROR, "error", ""),
]
