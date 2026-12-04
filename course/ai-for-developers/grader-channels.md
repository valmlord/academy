# Grader channels (ai-for-developers)

What each command grader passes to the processes it starts, from the #187 audit. Rule G, rule L and
residuals (1) to (7) are #163's (ADR-0002 item 12). The Rule L section lists every grader read of a learner path
in modules 00 to 05. Verdicts:

- "paths only": argv holds only paths, fixed literals, published names and fd numbers;
- "fixed literals";
- "R1": the receiving process is learner code, or the server learner code is tested against. The material
  is named here, and no expected value rides along.

When a call site changes, its row changes in the same commit. Rows name file and function, not line
numbers. A row on a shared file covers every copy that the module's `shared_files.py check` keeps identical.
Paths are relative to this directory; `checks/` is the lesson's `checks/` directory. A path without its module
directory is in the module the row number names; a bare file name there is unique or a shared file.

| Row | File :: function | Verdict | R1 material |
|---|---|---|---|
| 00-1 | `00-introduction/02-agent-loop/checks/test_harness.py :: run_scenario` (`Popen`) | paths only; config over an AF_UNIX socket in a 0700 dir; the harness it starts is learner code (#100) | |
| 00-2 | `00-introduction/02-agent-loop/checks/test_harness.py :: main`, the grader's own `--seed` | paths only; given only by an audit | |
| 00-3 | `00-introduction/06-permissions-security/checks/verify_hook.py :: run_hook` | paths only; the hook is learner code (#100); its reads are rule L row L00-6 | |
| 01-1, 01-2 | `01-spec-driven-development/{01-verification,05-pocock-pipeline,07-integrity-control}/checks/sdd_seam.py :: _spawn_server`, `run_one.start_tests` | paths only; the server holds the learner's module in check (A), the test child runs the learner's tests in check (B) (#100) | |
| 01-3 | `01-spec-driven-development/{01-verification,07-integrity-control}/checks/sdd_stophook.py :: run_probe` | paths only; the stop hook is learner code (#100) | |
| 01-4 | `01-spec-driven-development/07-integrity-control/checks/verify_linter.py :: run_linter` | paths only; `check_artifacts.py` is learner code (#100) | |
| 02-1 | `02-agentic-patterns/{01-code-over-rules,02-architecture-checks,03-failure-analysis}/checks/grader_runtime.py :: run_child` | R1; the child imports and runs learner code (#100) | the source text of the `checks/` probe or of `SUITE_BOOTSTRAP` (passed with `-c`) and the record nonce, in argv for the child's whole life |
| 02-2 | `grader_runtime.py :: run_command` | per caller (02-7 to 02-10) | |
| 02-3 | `02-agentic-patterns/01-code-over-rules/checks/verify_pokayoke.py :: main`, `run_child(PROBE)` | R1, as 02-1 (#100) | from `late_fee_grid.json`: each point's `amount` and `days`; from `statement_grid.json`: `today`, plus `id`, `customer`, `currency`, `amount`, `paid`, `issuedOn` and `dueOn` of each invoice; `POSITIONAL_PROBE` and `MARKER_FEE`; no `expected` field |
| 02-4, 02-6, 02-11 | `run_suite` from `suite_problems` in `verify_pokayoke.py`, `verify_workspace.py` and `verify_deps.py` | R1, as 02-1 (#100) | the `SUITE_BOOTSTRAP` source and the nonce |
| 02-5 | `02-agentic-patterns/02-architecture-checks/checks/verify_workspace.py :: main`, the probe | R1, as 02-1 (#100) | the `behaviour.json` `inputs` (`entries`, `statement`, `csv`); not the top-level `entryLines`, `statement` or `csv` expected values |
| 02-7 | `verify_workspace.py :: make_problems`, `make -s check` in a copy | paths only; the Makefile is learner code (#100) | the planted violation files, in the scratch |
| 02-8 to 02-10 | `verify_workspace.py :: make_problems` (the linter), `02-architecture-checks/checks/verify_arch.py :: run_linter`, `03-failure-analysis/checks/verify_deps.py :: gate_problems` | paths only; `check_architecture.py` and the gate `check_deps.py` are learner code (#100) | |
| 02-12 | `02-agentic-patterns/03-failure-analysis/checks/verify_deps.py :: main`, the probe | R1, as 02-1 (#100) | dicts drawn in code from the run's seed (`hidden_dicts`); no `checks/data` value |
| 02-13 | `verify_deps.py :: main`, the grader's own `--seed` | audit only | |
| 03-1 | `03-subagent-orchestration/{02-role-contracts,...,06-handoff-trace}/checks/orchestra_runtime.py :: run_process` | per caller (03-6 to 03-8) | |
| 03-2 | `orchestra_runtime.py :: run_reporting_child` | R1; the child imports learner code (#100) | the record nonce, random per run, in argv |
| 03-3 | `orchestra_runtime.py :: FakeClaudeServer` | AF_UNIX path socket in a 0700 dir below `$TMPDIR`, closed by mode; the dir was fixed by #187 (item f) | |
| 03-4 | `orchestra_runtime.py :: install_fake_claude` | R1; the wrapper holds the socket path | the fake CLI's replies to learner code over its socket: role outputs built from the lesson's `checks/data` templates and plan |
| 03-5, 03-9, 03-10 | `02-role-contracts/checks/verify_role_call.py :: main`, `05-citation-gates/checks/verify_citation_gate.py :: run_child`, `06-handoff-trace/checks/verify_trace_attribution.py :: main` | paths only, plus 03-2's nonce; the children import learner code (#100) | |
| 03-6 to 03-8 | `pipeline_command` through `run_process` from `run_once` in `verify_pipeline.py` (03), `verify_fan_out.py` (04) and `verify_gate_wired.py` (05) | paths only; `pipeline/run.py` is learner code (#100) | |
| 04-1, 04-7, 04-8 | `04-final-project/{01-brief-to-slices,...,08-deploy-and-change}/checks/final_runtime.py :: run_child`, `run_filter`, `BackgroundChild` | per caller | |
| 04-2 to 04-4 | `final_runtime.py :: run_with_result_pipe`, `compile_contract` (starts `tsp_host.mjs`), `build_refserver` | paths only | |
| 04-5 | `final_runtime.py :: RefServerLauncher` | argv paths only; handshake over an AF_UNIX socket in a 0700 dir below `$TMPDIR`, after the peer and tracer checks; the dir was fixed by #187 (item f) | the reference engine's answers on its loopback port, which learner code is tested against |
| 04-6, 04-12 | `final_runtime.py :: build_in_fresh_copy` (`make -s build`); `ci_gate.py :: Gate.make_ci` (`make -s ci`), `Gate.gen` (`make -s gen`), `plant_contract_change` and `compiled_signature` (`compile_contract`) | paths only; the learner Makefile targets are learner code (#100) | |
| 04-9 | `final_runtime.py :: free_loopback_port`, `http_probe`, `check_port_owner` | R1: the port is drawn free and another process can still bind it first. On Linux, a connection that `http_probe`, `OpenConnection._connect` or `PipelinedFlood._open` opens to a port registered by `BackgroundChild(listen_port=...)` is checked before its first byte: the accepted row must have the check's own uid; each listener row on a `_COVERING` address must have that uid and an inode held by a process in the server's session. A mismatch raises `PortOwnershipError` and the check exits 1; no listener or no accepted row raises `ProbeTransportError`; neither sends a byte (#274). The reference port is never registered (R1 as 04-5) | probe requests (method, target, body drawn per run; no expected value), sent after that check returns |
| 04-10 | `04-final-project/{07-ci-gate,08-deploy-and-change}/checks/ci_gate.py :: git` | fixed literals | |
| 04-11 | `ci_gate.py :: Gate.make_ci`, the reference server start | R1, as 04-5 | as 04-5; the port reaches the learner's `make -s ci` in `CALENDAR_API_URL` |
| 04-13, 04-14 | `verify_contract.py :: evaluate`; `verify_client_sync.py :: generate`, `evaluate` | paths only | |
| 04-15 | `03-slot-engine/checks/verify_slots.py :: build_engine`, `evaluate` | paths only; the engine from `learner_executable` is learner code (#100) | |
| 04-16 to 04-20 | `verify_read_api.py :: evaluate`, `verify_bookings_api.py :: evaluate`, `verify_integrity.py :: evaluate`, `probe_server`, `verify_hidden.py :: limit_problems`, `verify_visible_change.py :: by_id_problems` | build and start paths only; the server from `learner_executable`, started by `BackgroundChild`, is learner code (#100); the loopback client is 04-9's (`listen_port` registered) | |
| 04-21 | `08-deploy-and-change/checks/verify_visible_gate.py :: run_gate`, `07-ci-gate/checks/verify_ci.py :: evaluate` | as 04-5 and 04-10 to 04-12; the learner Makefile targets are learner code (#100) | as 04-5 |
| 04-22 | `06-booking-page/checks/verify_page.py :: evaluate` | reference server port R1, as 04-5; `build-web` and `serve-web` paths only (#100); the loopback client is 04-9's (`listen_port` registered) | as 04-5 |
| 04-23 to 04-25 | `verify_integrity.py :: Runner.contention_round`, `PipelinedFlood._open`; `booking_probes.py :: OpenConnection._connect` | R1, as 04-9: each connection is checked before its first byte; a `PortOwnershipError` or `GraderError` in a flood thread is re-raised by `PipelinedFlood.stop` | as 04-9 |
| 05-1 | `05-legacy-code/02-agent-memory/checks/verify_memory_layout.py :: run_command` | R1; the learner's tests run (#100) | the `BOOTSTRAP` source in argv while learner tests run; the nonce goes on a pipe |
| 05-2, 05-3 | `05-legacy-code/{03-characterization-tests,04-safe-refactoring}/checks/char_runner.py :: run_one`, `04-safe-refactoring/checks/verify_pricing.py :: run_probe` | paths only; the learner's suite and the learner's `shipping/` run (#100) | |
| 05-4 | `05-legacy-code/05-gradual-rollout/checks/verify_agent_gate.py :: run_gate` | paths only; `agent_gate.py` is learner code (#100) | the patch text given to the learner's `agent_gate.py`, as a file in the scratch |
| 05-5, 05-6 | `verify_agent_gate.py :: build_base` (git); `gate_probes.py :: git` | fixed literals | |

## Learner code a grader starts (#100)

- the module 00 harness (00-1) and hook (00-3);
- the module 01 seam server holding the learner's module and test child running the learner's tests (01-1, 01-2),
  the learner's stop hook (01-3) and `check_artifacts.py` (01-4);
- the module 02 probe and suite children that import learner code (02-1, 02-3 to 02-6, 02-11, 02-12), the learner's
  `check_architecture.py` (02-8, 02-9) and gate `check_deps.py` (02-10);
- learner Makefile targets (02-7, 04-6, 04-12, 04-21, 04-22);
- the module 03 children that import learner code (03-2, 03-5, 03-9, 03-10) and the learner pipelines (03-6 to 03-8);
- the learner's slot engine (04-15) and servers (04-16 to 04-20), from `learner_executable`;
- the module 05 children that run learner tests or learner `shipping/` code (05-1 to 05-3), and `agent_gate.py` (05-4).

## Rule L (learner paths a grader reads)

| Row | File :: function | Verdict |
|---|---|---|
| L00-1 | `00-introduction/01-models-and-effort/checks/verify_routing.py :: load_answers` | refuses (exit 3) |
| L00-2 | `03-cost-economics/checks/verify_estimate.py :: load_answers` | refuses (exit 3) |
| L00-3 | `04-context-and-planning/checks/verify_plan.py :: main` | refuses (exit 1) |
| L00-4 | `05-memory-agents-md/checks/verify_memory.py`, snapshot and imports | refuses (exit 1) |
| L00-5 | `06-permissions-security/checks/verify_permissions.py`, settings, Makefile and `changed_scripts` | refuses (exit 1) |
| L00-6 | `verify_hook.py`, settings and hook reads | R1, row 00-3 |
| L00-7 | `test_harness.py :: main` | R1, row 00-1 |
| L01-1 | `01-spec-driven-development/02-skills/checks/verify_skills.py :: read_learner_file, work_files` | refuses (exit 1); the tree walk refuses a link at `.claude`, at or below `.claude/rules`, or with a memory name, and skips other links and every entry named `.git`, `__pycache__` or `node_modules` |
| L01-2 | `03-domain-ontology/checks/verify_glossary.py :: read_learner_text` | refuses (exit 1) |
| L01-3 | `04-spec-adr-tasks/checks/verify_sdd.py :: read_learner_text, read_adr_files` | refuses (exit 1) |
| L01-4 | `01-verification/checks/verify_late_fee.py :: stage0, test_count_problems, main`; `sdd_static.py :: parse_python`; `sdd_grammar.py :: test_method_names` | R1, rows 01-1, 01-2 |
| L01-5, L01-6 | `{01-verification,07-integrity-control}/checks/sdd_stophook.py :: load_settings, hook_file_problems`; `sdd_probegen.py :: prepare`; `verify_stop_hook.py :: main`, `verify_stop_integrity.py :: main` | R1, row 01-3 |
| L01-7 | `05-pocock-pipeline/checks/verify_reminders.py :: stage0, artifact_problems, main`; `sdd_static.py :: parse_python`; `sdd_trace.py :: test_name_problems`; `sdd_grammar.py :: load_root, test_method_names` | R1, rows 01-1, 01-2 |
| L01-8 | `07-integrity-control/checks/verify_change.py :: code_problems, stage0, main`; `sdd_static.py :: parse_python`; `sdd_trace.py :: test_name_problems`; `sdd_grammar.py :: load_root, lint, test_method_names` | R1, rows 01-1, 01-2 |
| L01-9 | `07-integrity-control/checks/verify_linter.py :: main, run_linter` (copies `scripts/*.py`) | R1, row 01-4 |
| L02-1 | `02-agentic-patterns/01-code-over-rules/checks/verify_placement.py :: load_placement, main, other_memory_files` | refuses (exit 3); links not followed |
| L02-2 | `01-code-over-rules/checks/verify_pokayoke.py :: parse_all` and the static stage | R1, row 02-3; judges the copy the probe runs (#277) |
| L02-3 | `grader_runtime.py :: copy_workspace` | R1, rows 02-1, 02-4 to 02-6, 02-11, 02-12; dereferences links into the copy |
| L02-4 | `02-architecture-checks/checks/verify_arch.py :: run_linter`, the `lint-output.txt` read, `normalise_path` | R1, rows 02-8 to 02-10 |
| L02-5 | `02-architecture-checks/checks/verify_workspace.py :: static_problems`, `normalise_path` | R1, row 02-5; judges the copy (#277) |
| L02-6 | `03-failure-analysis/checks/verify_failure_log.py :: stage0` | refuses (exit 3) |
| L02-7 | `03-failure-analysis/checks/verify_deps.py :: gate_problems, workspace_static_problems` | R1, rows 02-10, 02-12; static stage judges the copy (#277) |
| L02-8 | `04-closed-environments/checks/verify_contour.py :: evaluate` | refuses (exit 1); the token scan skips links |
| L03-1 | `03-subagent-orchestration/01-read-only-reviewer/checks/verify_reviewer.py :: check_settings, load_agents`; `agent_defs.py :: parse_agent_file` | refuses (exit 1) |
| L03-2 | `02-role-contracts/checks/verify_contracts.py :: read_contract_files` | refuses (exit 1) |
| L03-3 | `02-role-contracts/checks/verify_role_call.py :: main` | R1, row 03-5; schemas and contracts from the copy (#277) |
| L03-4 | `grade` in `verify_pipeline.py`, `verify_fan_out.py`, `verify_gate_wired.py` | R1, rows 03-6 to 03-8; from the copy (#277) |
| L03-5 | `verify_citation_gate.py :: run_child`, `verify_trace_attribution.py :: main` | R1, rows 03-9, 03-10 |
| L03-6 | `orchestra_runtime.py :: copy_workspace` | R1, rows 03-5 to 03-10; dereferences links |
| L03-7 | `orchestra_runtime.py`: material walk, `MaterialWatch`, `call_texts`, snapshots; `gate_oracle.py :: disk_reader` | R1, rows 03-4, 03-6 to 03-8 |
| L04-1 | `04-final-project/01-brief-to-slices/checks/verify_spec_form.py :: read_learner_text, read_single_adr` | refuses (exit 1) a link at `docs`, `docs/adr`, `docs/spec.md`, `docs/tasks.md` or the single ADR name, and a non-regular file at those file names; two or more ADR names of any type fail the count; links not followed |
| L04-2 | `01-brief-to-slices/checks/verify_examples.py :: read_learner_text, markdown_files` | refuses (exit 1) a link at `docs` or `docs/spec.md` and a non-regular `docs/spec.md`, before the block count; the `docs/` scan skips links and non-regular files; links not followed |
| L04-3 | `final_runtime.py :: copy_contract`, from `02-contract-typespec/checks/verify_contract.py :: evaluate` and `06-booking-page/checks/verify_client_sync.py :: evaluate` | refuses (exit 1); links not followed |
| L04-4 | `03-slot-engine/checks/verify_cases.py :: evaluate, case_names, read_cases, spec_requirement_ids` | refuses (exit 1) a link at `testdata`, `testdata/slots`, `docs`, `docs/spec.md` and a non-regular `docs/spec.md`, before the file count; a linked `*.json` is a problem line; links not followed |
| L04-5 | `06-booking-page/checks/verify_client_sync.py :: regular_file` | refuses (exit 1); links not followed |
| L04-6 | `08-deploy-and-change/checks/verify_docker.py :: read_regular, build_path_link, other_compose_inputs` | refuses (exit 1) a link at `compose.yaml`, a Dockerfile or any build-path directory (build paths are walked once compose.yaml parses with both services); links not followed; a link with a compose input name counts as that input |
| L04-7 | `final_runtime.py :: take_snapshot`, from `open_workbench` | R1, rows 04-6, 04-12, 04-15 to 04-22; links that stay inside are kept as links, others dropped; an entry swapped for a link during the copy is followed |
| L04-8 | `final_runtime.py :: learner_executable` | R1, rows 04-15 to 04-20; resolves the program the learner's `make -s build` wrote in the run copy |
| L04-9 | `07-ci-gate/checks/ci_gate.py :: read_client, namespace_candidates, plant_contract_change, compiled_signature, contract_fields, plant_contract_type_change, fresh_repository` | R1, rows 04-6, 04-12, 04-21; reads the run copy after `make -s build`; its `compile_contract` calls refuse links through L04-3 |
| L04-10 | `08-deploy-and-change/checks/verify_visible_change.py :: contract_problems`; `verify_hidden.py :: spec_problems, evaluate` | R1, rows 04-16 to 04-20; the contract and client reads refuse links through L04-3 and L04-5 |
| L05-1 | `05-legacy-code/02-agent-memory/checks/memory_resolver.py` and `verify_memory_layout.py :: copy_for_command` | R1, row 05-1. Links already refused by `lstat`; the read after it is by name. |
| L05-2 | `legacy_static.py :: collect_tests` (L3 and L4) | R1: learner tests can load `ctypes` without an `import` statement (`mock.patch("ctypes.CDLL").getter()`), and the `char_bootstrap` audit hook does not cover `ctypes`, so they can read `checks/` through libc. R1 while the `char_bootstrap` ctypes route is open (follow-up listed in the #275 PR body); closing it reopens this row (#275 design D2b). |
| L05-3 | `char_runner.py :: read_variant` on the workspace `shipping/` (L4) | R1, rows 05-2 and 05-3. R1 while the `char_bootstrap` ctypes route is open (follow-up listed in the #275 PR body); closing it reopens this row (#275 design D2b). |
| L05-4 | `verify_pricing.py :: regular_files`, `shipping_problems` | R1, row 05-3. Bytes read once (#275). |
| L05-5 | `verify_agent_gate.py :: stage0` | R1, row 05-4. Bytes read once (#275). |
