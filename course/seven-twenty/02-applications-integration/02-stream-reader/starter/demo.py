"""Run read_stream on the four recorded streams and print expected and actual status and text."""

from __future__ import annotations

import copy

from fake_streams import STREAMS
from stream_reader import read_stream

if __name__ == "__main__":
    for name, events, expected_status, expected_text in STREAMS:
        result = read_stream(iter(copy.deepcopy(events)))
        print(f"== {name}")
        print(f"   status  ожидается: {expected_status!r:14} получено: {result.status!r}")
        print(f"   text    ожидается: {expected_text!r}")
        print(f"           получено:  {result.text!r}")
        if name == "tool call":
            print(f"   content получено:  {result.content!r}")
