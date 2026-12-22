import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const GRADER_PATH = fileURLToPath(new URL("../../grader/bug_hunt.py", import.meta.url));

/** The grader targets the lesson image's Python 3.12; an older host python3 fails some rows correctly. */
const PROBE = "import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)";
const PROBE_TIMEOUT_MS = 10_000;
const RUN_TIMEOUT_MS = 10_000;
const DEFAULT_CANDIDATES = ["python3.12", "python3"];

function probeOutcome(interpreter: string): string {
  const result = spawnSync(interpreter, ["-I", "-c", PROBE], { timeout: PROBE_TIMEOUT_MS });
  if (result.error !== undefined) {
    const code = "code" in result.error ? String(result.error.code) : result.error.name;
    return code === "ENOENT" ? "not found" : `failed (${code})`;
  }
  return result.status === 0 ? "ok" : `exit ${String(result.status)}`;
}

/**
 * The first Python 3.12+ interpreter: `ACADEMY_TEST_PYTHON` alone when set, so an explicit choice never falls
 * back silently, else `python3.12`, else `python3`. Throws, naming every candidate and its outcome, when none
 * qualifies, so a grader test file fails instead of skipping.
 */
export function resolveTestPython(): string {
  const explicit = process.env.ACADEMY_TEST_PYTHON;
  const candidates = explicit === undefined || explicit === "" ? DEFAULT_CANDIDATES : [explicit];
  const outcomes: string[] = [];
  for (const candidate of candidates) {
    const outcome = probeOutcome(candidate);
    if (outcome === "ok") return candidate;
    outcomes.push(`${candidate}: ${outcome}`);
  }
  throw new Error(
    `no Python 3.12+ interpreter for the bug-hunt grader tests (${outcomes.join("; ")}); ` +
      "set ACADEMY_TEST_PYTHON to the path of a Python 3.12+ interpreter",
  );
}

export interface GraderDirs {
  work: string;
  checks: string;
}

export interface GraderInput {
  /** The `key.json` text; `null` leaves the key out, so a run that opens it crashes. */
  key: string | null;
  /** The `findings.json` content; `null` writes no file. */
  findings: string | Buffer | null;
  /** Runs after the files are written, for entries that are not a plain file. */
  arrange?: (dirs: GraderDirs) => Promise<void>;
}

export interface GraderRun {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** One grader run in a fresh directory pair, laid out like the slot: the grader beside the key, cwd the work dir. */
export async function runGrader(python: string, input: GraderInput): Promise<GraderRun> {
  const base = await mkdtemp(join(tmpdir(), "wks-bug-hunt-"));
  const dirs: GraderDirs = { work: join(base, "work"), checks: join(base, "checks") };
  try {
    await mkdir(dirs.work);
    await mkdir(dirs.checks);
    await copyFile(GRADER_PATH, join(dirs.checks, "bug_hunt.py"));
    if (input.key !== null) await writeFile(join(dirs.checks, "key.json"), input.key);
    if (input.findings !== null) await writeFile(join(dirs.work, "findings.json"), input.findings);
    if (input.arrange !== undefined) await input.arrange(dirs);
    const result = spawnSync(python, ["-I", join(dirs.checks, "bug_hunt.py")], {
      cwd: dirs.work,
      env: { PATH: process.env.PATH ?? "" },
      timeout: RUN_TIMEOUT_MS,
      encoding: "utf8",
    });
    if (result.error !== undefined) throw result.error;
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}
