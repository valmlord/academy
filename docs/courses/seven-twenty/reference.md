# Reference program: Claude Certified Developer - Foundations (CCDV-F)

The course prepares for one exam and follows its official guide. Methodologists justify any
deviation in the module design.

Official sources:
- Exam guide v1.1, effective December 7, 2026 (exam code CCDV-F), the authority for scope and
  weights:
  https://cc.sj-cdn.net/instructor/6nizmqk8tpzpfjvt6qmmav7rh/public/1794946771/Claude_Certified_Developer_-_Foundations_Exam_Guide_Updated_Dec_7.pdf
  Section 15 (Document Control) lists two versions: 1.0, initial publication, July 2026, and 1.1,
  "Revised objectives, descriptions, and sample items", December 2026. Use only 1.1.
- Certification announcement: https://claude.com/changelog/claude-certifications
- Credential: https://www.credly.com/org/anthropic/badge/claude-certified-developer-foundations
- Technical docs: https://platform.claude.com/docs (Messages API, Agent SDK, Managed Agents, MCP)
  and https://code.claude.com/docs (Claude Code).

Exam: 70 scenario-based multiple-choice items (60 scored, 10 unscored and not identified; each item
states how many responses to select), 120 minutes (about 1:43 per item), proctored online and/or
at a test center (per program policy) via Pearson, scaled score 720 of 100-1,000 to pass, no
prerequisites, no named scenario bank, no out-of-scope list. Access through the Claude Partner
Network.

## Domains (official order and weights)

1. Agents and Workflows, 17%. Workflow vs agent by requirements, error tolerance and audit;
   orchestrator and subagents; self-hosted harness vs managed sandboxed runtime; Agent SDK
   definitions, custom loops, hooks; diagnosing loop termination, isolation, memory, context.
2. Applications and Integration, 20%. Messages API mechanics (tool use, streaming, vision,
   thinking, caching, structured output, stop reasons, batch); surface and boundary behaviour;
   configuration and SDLC (CLAUDE.md, settings, version pinning, CI); resilience (streaming
   terminal events, error classes, Files API).
3. Claude Code, 8%. Surfaces, sessions, CLAUDE.md precedence, settings, permission modes, headless
   mode; choosing and packaging Skills, plugins, Rules, hooks, subagents, commands.
4. Eval, Testing, and Debugging, 10%. Golden sets, regression and behavioural checks, LLM-as-judge
   calibrated on human labels; diagnosing hallucination, refusal, under-acting, format drift.
5. Model Selection and Optimization, 12%. Tokens, sampling, adaptive thinking, effort; model tiers
   and release planning with regression evals; cost drivers, cache breakpoints, batch, budgets.
6. Prompt and Context Engineering, 15%. Long-session context management; prompt revision;
   structured output and defensive parsing; grounding and citation, full context vs retrieval.
7. Security and Safety, 8%. Layered prompt-injection defence; deterministic guardrails and least
   privilege; API key handling (server-side proxy, scoped keys, rotation, monitoring).
8. Tools and MCP, 10%. Tool schemas and descriptions, result shaping, errors, approval; MCP servers
   (tools, resources, prompts, stdio/HTTP, auth); built-in tools vs custom tools vs Skills vs MCP.

## Module order

01 exam format + Domain 1; 02 Domain 2; 03 Domain 6; 04 Domain 5; 05 Domain 8; 06 Domain 4;
07 Domain 7; 08 Domain 3; 09 mock exam. Heavier domains first; Domain 2 first after 01 because
structured output, caching and tool use there are used by Domains 6, 5 and 8.
