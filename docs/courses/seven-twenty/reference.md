# Reference program: Claude Certified Architect - Foundations (CCAR-F)

The course prepares for one exam and follows its official guide. Methodologists justify any
deviation in the module design.

Official sources:
- Exam guide v1.0 (effective July 2026), the authority for scope and weights:
  https://everpath-course-content.s3-accelerate.amazonaws.com/instructor/6nizmqk8tpzpfjvt6qmmav7rh/public/1783542750/Claude+Certified+Architect+%E2%80%93+Foundations+Exam+Guide.pdf
- Certification announcement: https://claude.com/changelog/claude-certifications
- Claude Academy FAQ: https://academy.claude.com/help/faq
- Technical docs: https://platform.claude.com/docs and https://code.claude.com/docs (Agent SDK,
  Claude Code). Where they differ from the guide, lessons teach the guide's answer and note the
  current behaviour in one line.

Exam: 60 items (multiple-choice and multiple-response, each item states how many to select),
120 minutes, 4 of 6 scenarios at random, scaled score 720 of 100-1000 to pass, proctored by
Pearson VUE. Scenarios: customer support agent, code generation with Claude Code, multi-agent
research system, developer productivity, Claude Code in CI, structured data extraction.

## Domains (official order and weights)

1. Agentic Architecture & Orchestration, 27%. The stop_reason-driven loop and its anti-patterns;
   coordinator and subagents, Task tool, explicit context passing, parallel spawning; hooks and
   prerequisite gates for rules that must hold; decomposition; sessions (resume, fork).
2. Tool Design & MCP Integration, 18%. Tool descriptions as the selection mechanism; structured
   MCP errors (isError, retryable, empty vs failed); tools per agent and tool_choice; MCP in
   Claude Code (.mcp.json, env expansion, resources); choosing built-in tools.
3. Claude Code Configuration & Workflows, 20%. CLAUDE.md hierarchy and imports, .claude/rules
   with paths; commands and skills (context: fork, allowed-tools); plan mode vs direct
   execution; iterative refinement; CI with -p, --output-format json, --json-schema.
4. Prompt Engineering & Structured Output, 20%. Explicit criteria; few-shot; tool_use with JSON
   schema; validation and retry loops; Message Batches; multi-pass and independent review.
5. Context Management & Reliability, 15%. Preserving facts across long sessions; escalation and
   ambiguity; error propagation across agents; large codebase exploration; human review and
   confidence calibration; provenance in multi-source synthesis.

## Module order

01 exam format + Domain 1; 02 Domain 3; 03 Domain 2; 04 Domain 4; 05 Domain 5; 06 mock exam.
Heaviest domain first; Domain 2 before Domain 4 because structured output builds on tool
definitions and tool_choice. Out of scope (per the guide): fine-tuning, embeddings, computer use,
vision, streaming, pricing and rate limits, prompt caching beyond knowing it exists.
