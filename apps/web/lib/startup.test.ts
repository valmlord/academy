// @vitest-environment node
import { inspect } from "node:util";
import { MigrationError, type MigrationStage } from "@academy/db";
import { describe, expect, it, vi } from "vitest";
import { READ_HOLD_ON_LINE } from "./e2e-read-hold";
import { connectHint, migrateOnStartup, type StartupDeps } from "./startup";

// The real exit never returns; the fake throws so the code after it does not run either.
class ExitCalled extends Error {
  constructor(readonly code: number) {
    super(`exit(${code})`);
  }
}

const VALID_AUTH_ENV = {
  BETTER_AUTH_SECRET: "canary-auth-secret-u".padEnd(32, "x"),
  BETTER_AUTH_SECRETS: undefined,
};

// pnpm dev: the service and terminal variables unset, which is allowed.
const UNSET_WORKSPACE_ENV = {
  WORKSPACE_SERVICE_URL: undefined,
  WORKSPACE_SERVICE_SECRET: undefined,
  TERMINAL_RECONNECT_ATTEMPTS: undefined,
  TERMINAL_RELAY_MAX_SECONDS: undefined,
  ENVIRONMENT_START_SLOW_SECONDS: undefined,
  CHECK_STREAM_RECONNECT_ATTEMPTS: undefined,
  CHECK_STATUS_TEXT_GAP_MS: undefined,
};

const UNSET_SMTP_ENV = {
  SMTP_HOST: undefined,
  SMTP_PORT: undefined,
  SMTP_USER: undefined,
  SMTP_PASSWORD: undefined,
  SMTP_FROM: undefined,
};

const SMTP_NOT_CONFIGURED_LINE = "web: SMTP not configured; mail links are written to this log";

function fakeDeps(
  databaseUrl: string | undefined,
  migrate: StartupDeps["migrate"],
  authEnv: StartupDeps["authEnv"] = VALID_AUTH_ENV,
  workspaceEnv: StartupDeps["workspaceEnv"] = UNSET_WORKSPACE_ENV,
  publicOriginEnv: StartupDeps["publicOriginEnv"] = { ACADEMY_PUBLIC_ORIGIN: undefined },
  readHoldEnv: StartupDeps["readHoldEnv"] = { ACADEMY_E2E_READ_HOLD: undefined },
  smtpEnv: StartupDeps["smtpEnv"] = UNSET_SMTP_ENV,
) {
  const deps = {
    databaseUrl,
    authEnv,
    workspaceEnv,
    publicOriginEnv,
    smtpEnv,
    readHoldEnv,
    migrate: vi.fn(migrate),
    exit: vi.fn((code: number): never => {
      throw new ExitCalled(code);
    }),
    logError: vi.fn((_line: string) => {}),
    logInfo: vi.fn((_line: string) => {}),
  };
  return deps;
}

async function run(deps: StartupDeps): Promise<void> {
  try {
    await migrateOnStartup(deps);
  } catch (error: unknown) {
    if (!(error instanceof ExitCalled)) throw error;
  }
}

// What a logger prints: every argument of every call, rendered the way console.* renders it.
function printed(deps: ReturnType<typeof fakeDeps>): string {
  return [...deps.logError.mock.calls, ...deps.logInfo.mock.calls]
    .flat()
    .map((argument) => inspect(argument, { depth: Number.POSITIVE_INFINITY }))
    .join("\n");
}

function errorLine(deps: ReturnType<typeof fakeDeps>): string {
  expect(deps.logError).toHaveBeenCalledOnce();
  return String(deps.logError.mock.calls[0]?.[0]);
}

describe("migrateOnStartup", () => {
  it("exits with 1 and logs the stage and the connect hint without the connection string when the connection fails", async () => {
    const url = "postgres://academy:canary-pass-u1@db:5432/academy";
    const cause = Object.assign(new Error(`connect ECONNREFUSED ${url}`), {
      code: "ECONNREFUSED",
      connectionString: url,
    });
    const deps = fakeDeps(url, async () => {
      throw new MigrationError(
        "connect",
        "could not open the migration session (ECONNREFUSED)",
        cause,
      );
    });

    await run(deps);

    expect(deps.exit.mock.calls).toEqual([[1]]);
    const line = errorLine(deps);
    expect(line).toContain("MigrationError stage connect");
    expect(line).toContain(connectHint);
    expect(printed(deps)).not.toContain("canary-pass-u1");
  });

  const unlistedUrl = "postgres://academy:canary-pass-u1b@h/db";
  const errorNamedByUrl = new Error("boom");
  errorNamedByUrl.name = unlistedUrl;
  it.each([
    {
      kind: "an Error with the URL in its message",
      value: new Error(`connect to ${unlistedUrl} failed`),
      name: ": Error",
    },
    { kind: "a bare string", value: unlistedUrl, name: ": unknown" },
    { kind: "an Error whose name is the URL", value: errorNamedByUrl, name: ": unknown" },
  ])(
    "logs only the name of an unlisted error, never its message: $kind",
    async ({ value, name }) => {
      const deps = fakeDeps("postgres://academy:secret@db:5432/academy", async () => {
        throw value;
      });

      await run(deps);

      expect(deps.exit.mock.calls).toEqual([[1]]);
      expect(printed(deps)).not.toContain("canary-pass-u1b");
      expect(errorLine(deps)).toContain(name);
    },
  );

  const stageFailures: { stage: MigrationStage; message: string }[] = [
    {
      stage: "apply",
      message:
        "applying migrations from /x failed (unknown); no migration from this run was applied",
    },
    {
      stage: "lock",
      message:
        "could not acquire the migration lock within 60000 ms (55P03): another migrateDatabase may hold it",
    },
  ];
  it.each(stageFailures)(
    "adds the database hint only to connection failures: stage $stage",
    async ({ stage, message }) => {
      const deps = fakeDeps("postgres://academy:secret@db:5432/academy", async () => {
        throw new MigrationError(stage, message, new Error("cause"));
      });

      await run(deps);

      expect(deps.exit.mock.calls).toEqual([[1]]);
      const line = errorLine(deps);
      expect(line).toContain(`stage ${stage}`);
      expect(line).toContain(message);
      expect(line).not.toContain(connectHint);
      expect(line).not.toContain("docker compose");
    },
  );

  it.each([undefined, ""])(
    "exits with 1 without calling migrate when DATABASE_URL is missing: %j",
    async (databaseUrl) => {
      const deps = fakeDeps(databaseUrl, async () => {});

      await run(deps);

      expect(deps.exit.mock.calls).toEqual([[1]]);
      expect(deps.migrate).not.toHaveBeenCalled();
      expect(errorLine(deps)).toContain("DATABASE_URL is not set");
    },
  );

  it("applies migrations and does not exit when the database is reachable", async () => {
    const url = "postgres://academy:canary-pass-u3@db:5432/academy";
    const deps = fakeDeps(url, async () => {});

    await run(deps);

    expect(deps.migrate.mock.calls).toEqual([[url]]);
    expect(deps.exit).not.toHaveBeenCalled();
    expect(printed(deps)).not.toContain("canary-pass-u3");
    expect(deps.logInfo).toHaveBeenCalledWith("web: database migrations applied");
  });

  it.each([
    { kind: "missing", secret: undefined },
    { kind: "short", secret: "canary-short-secret-u" },
  ])("exits with 1 before migrating when BETTER_AUTH_SECRET is $kind", async ({ secret }) => {
    const deps = fakeDeps("postgres://academy:secret@db:5432/academy", async () => {}, {
      BETTER_AUTH_SECRET: secret,
      BETTER_AUTH_SECRETS: undefined,
    });

    await run(deps);

    expect(deps.migrate).not.toHaveBeenCalled();
    expect(deps.exit.mock.calls).toEqual([[1]]);
    expect(errorLine(deps)).toContain("InvalidAuthSecretError");
    expect(printed(deps)).not.toContain("canary-");
  });
});

// U-startup (#32 design 10.3): the workspace service settings are refused by name and rule before migrating,
// and never by contacting the service.
describe("migrateOnStartup with the workspace service settings", () => {
  // The compose values; the URL names a host that resolves nowhere here, so a contact would fail.
  const COMPOSE_WORKSPACE_ENV = {
    WORKSPACE_SERVICE_URL: "http://workspace.invalid:4100",
    WORKSPACE_SERVICE_SECRET: "canary-service-secret-u".padEnd(32, "x"),
    TERMINAL_RECONNECT_ATTEMPTS: "5",
    TERMINAL_RELAY_MAX_SECONDS: "900",
    ENVIRONMENT_START_SLOW_SECONDS: "10",
    CHECK_STREAM_RECONNECT_ATTEMPTS: "5",
    CHECK_STATUS_TEXT_GAP_MS: "150",
  };
  const URL_U = "postgres://academy:secret@db:5432/academy";

  it("starts with valid settings while the service is unreachable", async () => {
    const deps = fakeDeps(URL_U, async () => {}, VALID_AUTH_ENV, COMPOSE_WORKSPACE_ENV);

    await run(deps);

    expect(deps.exit).not.toHaveBeenCalled();
    expect(deps.migrate).toHaveBeenCalledOnce();
  });

  it("starts with every service and terminal variable unset", async () => {
    const deps = fakeDeps(URL_U, async () => {});

    await run(deps);

    expect(deps.exit).not.toHaveBeenCalled();
    expect(deps.migrate).toHaveBeenCalledOnce();
  });

  it.each([
    {
      case: "a short secret",
      change: { WORKSPACE_SERVICE_SECRET: "canary-short-u" },
      line: "web: InvalidWorkspaceServiceConfigError: WORKSPACE_SERVICE_SECRET must be at least 32 characters when WORKSPACE_SERVICE_URL is set",
    },
    {
      case: "no secret",
      change: { WORKSPACE_SERVICE_SECRET: undefined },
      line: "web: InvalidWorkspaceServiceConfigError: WORKSPACE_SERVICE_SECRET must be at least 32 characters when WORKSPACE_SERVICE_URL is set",
    },
    {
      case: "an https URL",
      change: { WORKSPACE_SERVICE_URL: "https://canary-host-u:4100" },
      line: "web: InvalidWorkspaceServiceConfigError: WORKSPACE_SERVICE_URL must be an http: URL",
    },
    {
      case: "a URL that does not parse",
      change: { WORKSPACE_SERVICE_URL: "canary-url-u" },
      line: "web: InvalidWorkspaceServiceConfigError: WORKSPACE_SERVICE_URL must be an http: URL",
    },
    ...["0", "21", "x"].map((value) => ({
      case: `TERMINAL_RECONNECT_ATTEMPTS=${value}`,
      change: { TERMINAL_RECONNECT_ATTEMPTS: value },
      line: "web: InvalidWorkspaceServiceConfigError: TERMINAL_RECONNECT_ATTEMPTS must be an integer from 1 to 20",
    })),
    ...["119", "3601", "x"].map((value) => ({
      case: `TERMINAL_RELAY_MAX_SECONDS=${value}`,
      change: { TERMINAL_RELAY_MAX_SECONDS: value },
      line: "web: InvalidWorkspaceServiceConfigError: TERMINAL_RELAY_MAX_SECONDS must be an integer from 120 to 3600",
    })),
    ...["0", "121", "x"].map((value) => ({
      case: `ENVIRONMENT_START_SLOW_SECONDS=${value}`,
      change: { ENVIRONMENT_START_SLOW_SECONDS: value },
      line: "web: InvalidWorkspaceServiceConfigError: ENVIRONMENT_START_SLOW_SECONDS must be an integer from 1 to 120",
    })),
    ...["0", "21", "x"].map((value) => ({
      case: `CHECK_STREAM_RECONNECT_ATTEMPTS=${value}`,
      change: { CHECK_STREAM_RECONNECT_ATTEMPTS: value },
      line: "web: InvalidWorkspaceServiceConfigError: CHECK_STREAM_RECONNECT_ATTEMPTS must be an integer from 1 to 20",
    })),
    ...["49", "1001", "x"].map((value) => ({
      case: `CHECK_STATUS_TEXT_GAP_MS=${value}`,
      change: { CHECK_STATUS_TEXT_GAP_MS: value },
      line: "web: InvalidWorkspaceServiceConfigError: CHECK_STATUS_TEXT_GAP_MS must be an integer from 50 to 1000",
    })),
  ])("exits with 1 before migrating for $case, naming the variable", async ({ change, line }) => {
    const deps = fakeDeps(URL_U, async () => {}, VALID_AUTH_ENV, {
      ...COMPOSE_WORKSPACE_ENV,
      ...change,
    });

    await run(deps);

    expect(deps.migrate).not.toHaveBeenCalled();
    expect(deps.exit.mock.calls).toEqual([[1]]);
    expect(errorLine(deps)).toBe(line);
    expect(printed(deps)).not.toContain("canary-");
  });

  it.each([
    ["TERMINAL_RECONNECT_ATTEMPTS", "1"],
    ["TERMINAL_RECONNECT_ATTEMPTS", "20"],
    ["TERMINAL_RELAY_MAX_SECONDS", "120"],
    ["TERMINAL_RELAY_MAX_SECONDS", "3600"],
    ["ENVIRONMENT_START_SLOW_SECONDS", "1"],
    ["ENVIRONMENT_START_SLOW_SECONDS", "120"],
    ["CHECK_STREAM_RECONNECT_ATTEMPTS", "1"],
    ["CHECK_STREAM_RECONNECT_ATTEMPTS", "20"],
    ["CHECK_STATUS_TEXT_GAP_MS", "50"],
    ["CHECK_STATUS_TEXT_GAP_MS", "1000"],
  ])("accepts %s=%s at the edge of its range", async (name, value) => {
    const deps = fakeDeps(URL_U, async () => {}, VALID_AUTH_ENV, {
      ...COMPOSE_WORKSPACE_ENV,
      [name]: value,
    });

    await run(deps);

    expect(deps.exit).not.toHaveBeenCalled();
  });
});

describe("migrateOnStartup with ACADEMY_PUBLIC_ORIGIN (U-startup-origin)", () => {
  const URL_U = "postgres://academy:secret@db:5432/academy";

  it("exits with 1 before migrating for an invalid public origin, naming the rule and not the value", async () => {
    const deps = fakeDeps(URL_U, async () => {}, VALID_AUTH_ENV, UNSET_WORKSPACE_ENV, {
      ACADEMY_PUBLIC_ORIGIN: "http://academy.example",
    });

    await run(deps);

    expect(deps.migrate).not.toHaveBeenCalled();
    expect(deps.exit.mock.calls).toEqual([[1]]);
    expect(errorLine(deps)).toBe(
      "web: InvalidPublicOriginError: ACADEMY_PUBLIC_ORIGIN is invalid: scheme",
    );
    expect(printed(deps)).not.toContain("academy.example");
  });

  it.each(["https://academy.example", undefined, ""])(
    "migrates with ACADEMY_PUBLIC_ORIGIN=%s",
    async (value) => {
      const deps = fakeDeps(URL_U, async () => {}, VALID_AUTH_ENV, UNSET_WORKSPACE_ENV, {
        ACADEMY_PUBLIC_ORIGIN: value,
      });

      await run(deps);

      expect(deps.migrate).toHaveBeenCalledOnce();
      expect(deps.exit).not.toHaveBeenCalled();
    },
  );
});

describe("migrateOnStartup with ACADEMY_E2E_READ_HOLD (#359)", () => {
  const URL_H = "postgres://academy:secret@db:5432/academy";

  it("exits with 1 before migrating when the read hold is on next to a public origin, naming the rule and not the origin", async () => {
    const deps = fakeDeps(
      URL_H,
      async () => {},
      VALID_AUTH_ENV,
      UNSET_WORKSPACE_ENV,
      { ACADEMY_PUBLIC_ORIGIN: "https://academy.example" },
      { ACADEMY_E2E_READ_HOLD: "1" },
    );

    await run(deps);

    expect(deps.migrate).not.toHaveBeenCalled();
    expect(deps.exit.mock.calls).toEqual([[1]]);
    expect(errorLine(deps)).toBe(
      "web: InvalidReadHoldConfigError: ACADEMY_E2E_READ_HOLD is refused: public-origin",
    );
    expect(printed(deps)).not.toContain("academy.example");
  });

  it("exits with 1 before migrating for a non-empty switch value other than 1, naming the rule and not the value", async () => {
    const deps = fakeDeps(
      URL_H,
      async () => {},
      VALID_AUTH_ENV,
      UNSET_WORKSPACE_ENV,
      { ACADEMY_PUBLIC_ORIGIN: undefined },
      { ACADEMY_E2E_READ_HOLD: "canary-hold-u" },
    );

    await run(deps);

    expect(deps.migrate).not.toHaveBeenCalled();
    expect(deps.exit.mock.calls).toEqual([[1]]);
    expect(errorLine(deps)).toBe(
      "web: InvalidReadHoldConfigError: ACADEMY_E2E_READ_HOLD is refused: value",
    );
    expect(printed(deps)).not.toContain("canary-hold-u");
  });

  it("starts with the read hold on and an empty public origin and says so before migrating", async () => {
    // An empty origin is compose's form of an unset ${ACADEMY_PUBLIC_ORIGIN:-}.
    const deps = fakeDeps(
      URL_H,
      async () => {},
      VALID_AUTH_ENV,
      UNSET_WORKSPACE_ENV,
      { ACADEMY_PUBLIC_ORIGIN: "" },
      { ACADEMY_E2E_READ_HOLD: "1" },
    );

    await run(deps);

    expect(deps.logInfo.mock.calls).toEqual([
      [SMTP_NOT_CONFIGURED_LINE],
      [READ_HOLD_ON_LINE],
      ["web: database migrations applied"],
    ]);
    expect(deps.exit).not.toHaveBeenCalled();
  });

  it("reports an invalid public origin before the read hold", async () => {
    const deps = fakeDeps(
      URL_H,
      async () => {},
      VALID_AUTH_ENV,
      UNSET_WORKSPACE_ENV,
      { ACADEMY_PUBLIC_ORIGIN: "http://academy.example" },
      { ACADEMY_E2E_READ_HOLD: "1" },
    );

    await run(deps);

    expect(errorLine(deps)).toBe(
      "web: InvalidPublicOriginError: ACADEMY_PUBLIC_ORIGIN is invalid: scheme",
    );
  });
});

describe("migrateOnStartup with the SMTP settings (#223)", () => {
  const URL_S = "postgres://academy:secret@db:5432/academy";
  const FULL_SMTP_ENV = {
    SMTP_HOST: "smtp.canary-host.example",
    SMTP_PORT: "587",
    SMTP_USER: "canary-smtp-user",
    SMTP_PASSWORD: "canary-smtp-password",
    SMTP_FROM: "academy@canary-from.example",
  };

  function withSmtp(smtpEnv: StartupDeps["smtpEnv"]): ReturnType<typeof fakeDeps> {
    return fakeDeps(
      URL_S,
      async () => {},
      VALID_AUTH_ENV,
      UNSET_WORKSPACE_ENV,
      { ACADEMY_PUBLIC_ORIGIN: undefined },
      { ACADEMY_E2E_READ_HOLD: undefined },
      smtpEnv,
    );
  }

  it("exits with 1 before migrating for a partial configuration, naming the missing variable and no value", async () => {
    const deps = withSmtp({ ...FULL_SMTP_ENV, SMTP_FROM: "" });

    await run(deps);

    expect(deps.migrate).not.toHaveBeenCalled();
    expect(deps.exit.mock.calls).toEqual([[1]]);
    expect(errorLine(deps)).toBe(
      "web: InvalidSmtpConfigError: SMTP_FROM is missing; SMTP_HOST, SMTP_PORT and SMTP_FROM are required together",
    );
    expect(printed(deps)).not.toContain("canary");
  });

  it("says once that mail links go to the log when every SMTP variable is empty, then migrates", async () => {
    const deps = withSmtp({
      SMTP_HOST: "",
      SMTP_PORT: "",
      SMTP_USER: "",
      SMTP_PASSWORD: "",
      SMTP_FROM: "",
    });

    await run(deps);

    expect(deps.exit).not.toHaveBeenCalled();
    expect(deps.logInfo.mock.calls).toEqual([
      [SMTP_NOT_CONFIGURED_LINE],
      ["web: database migrations applied"],
    ]);
  });

  it("starts without the not-configured line for a full configuration and prints no value", async () => {
    const deps = withSmtp(FULL_SMTP_ENV);

    await run(deps);

    expect(deps.exit).not.toHaveBeenCalled();
    expect(deps.logInfo.mock.calls).toEqual([["web: database migrations applied"]]);
    expect(printed(deps)).not.toContain("canary");
  });
});
