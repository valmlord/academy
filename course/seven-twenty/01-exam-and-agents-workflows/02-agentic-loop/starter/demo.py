"""Run run_loop against the scripted FakeClient and print what the model was sent last."""

from __future__ import annotations

import json
from typing import Any

from fake_client import FakeClient
from harness import run_loop

REFUND_APPROVAL_LIMIT_USD = 500
DEMO_MAX_ITERATIONS = 8

TOOLS = [
    {"name": "get_customer", "description": "Find a customer by email.",
     "input_schema": {"type": "object", "properties": {"email": {"type": "string"}}, "required": ["email"]}},
    {"name": "lookup_order", "description": "Get the status of one order.",
     "input_schema": {"type": "object", "properties": {"order_id": {"type": "string"}}, "required": ["order_id"]}},
    {"name": "process_refund", "description": "Refund an order.",
     "input_schema": {"type": "object", "properties": {"order_id": {"type": "string"}, "amount": {"type": "number"}},
                      "required": ["order_id", "amount"]}},
]


def get_customer(tool_input: dict[str, Any]) -> str:
    return json.dumps({"customer_id": "C-77", "email": tool_input["email"]})


def lookup_order(tool_input: dict[str, Any]) -> str:
    if tool_input["order_id"] == "A-1002":
        raise LookupError("order A-1002 is archived")
    return json.dumps({"order_id": tool_input["order_id"], "status": "shipped"})


def process_refund(tool_input: dict[str, Any]) -> str:
    return json.dumps({"refunded": tool_input["amount"]})


def refund_gate(name: str, tool_input: dict[str, Any]) -> str | None:
    if name == "process_refund" and tool_input.get("amount", 0) > REFUND_APPROVAL_LIMIT_USD:
        return f"refunds above {REFUND_APPROVAL_LIMIT_USD} USD need a human's approval"
    return None


if __name__ == "__main__":
    client = FakeClient()
    result = run_loop(
        client,
        [{"role": "user", "content": "Where are my orders A-1001 and A-1002? Refund A-1002."}],
        TOOLS,
        {"get_customer": get_customer, "lookup_order": lookup_order, "process_refund": process_refund},
        pre_tool_use=refund_gate,
        max_iterations=DEMO_MAX_ITERATIONS,
    )
    print(json.dumps(client.requests[-1]["messages"], indent=2, ensure_ascii=False))
    print(f"model calls: {len(client.requests)}")
    print(result)
