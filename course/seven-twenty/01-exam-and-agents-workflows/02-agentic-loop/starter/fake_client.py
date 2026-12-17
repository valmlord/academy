"""A scripted stand-in for the Messages API, for running demo.py by hand. It checks nothing."""

import copy
from typing import Any

SCRIPT: list[dict[str, Any]] = [
    {
        "stop_reason": "tool_use",
        "content": [
            {"type": "text", "text": "Let me look up the customer first."},
            {"type": "tool_use", "id": "toolu_01", "name": "get_customer",
             "input": {"email": "maria@example.com"}},
        ],
    },
    {
        "stop_reason": "tool_use",
        "content": [
            {"type": "text", "text": "I'll check both orders."},
            {"type": "tool_use", "id": "toolu_02", "name": "lookup_order", "input": {"order_id": "A-1001"}},
            {"type": "tool_use", "id": "toolu_03", "name": "lookup_order", "input": {"order_id": "A-1002"}},
        ],
    },
    {
        "stop_reason": "tool_use",
        "content": [
            {"type": "tool_use", "id": "toolu_04", "name": "process_refund",
             "input": {"order_id": "A-1002", "amount": 620}},
        ],
    },
    {
        "stop_reason": "end_turn",
        "content": [
            {"type": "text", "text": "Order A-1001 is on its way. The refund for A-1002 needs approval by a human agent."},
        ],
    },
]


class FakeClient:
    """Returns the scripted responses in order, ignoring what it is sent; records every request."""

    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []

    def create(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> dict[str, Any]:
        self.requests.append({"messages": copy.deepcopy(messages), "tools": copy.deepcopy(tools)})
        step = min(len(self.requests), len(SCRIPT)) - 1
        return copy.deepcopy(SCRIPT[step])
