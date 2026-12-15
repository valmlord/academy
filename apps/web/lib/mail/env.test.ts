// @vitest-environment node
import { describe, expect, it } from "vitest";
import { InvalidSmtpConfigError, readSmtpConfig, type SmtpEnv } from "./env";

const FULL: SmtpEnv = {
  SMTP_HOST: "smtp.canary-host.example",
  SMTP_PORT: "587",
  SMTP_USER: "canary-user",
  SMTP_PASSWORD: "canary-password",
  SMTP_FROM: "academy@canary-from.example",
};

function refusal(env: SmtpEnv): InvalidSmtpConfigError {
  try {
    readSmtpConfig(env);
  } catch (error: unknown) {
    if (error instanceof InvalidSmtpConfigError) return error;
    throw error;
  }
  throw new Error("expected InvalidSmtpConfigError, but the configuration was accepted");
}

describe("readSmtpConfig", () => {
  it.each([
    {
      kind: "unset",
      env: {
        SMTP_HOST: undefined,
        SMTP_PORT: undefined,
        SMTP_USER: undefined,
        SMTP_PASSWORD: undefined,
        SMTP_FROM: undefined,
      },
    },
    {
      kind: "empty",
      env: { SMTP_HOST: "", SMTP_PORT: "", SMTP_USER: "", SMTP_PASSWORD: "", SMTP_FROM: "" },
    },
  ])("answers null when all five variables are $kind", ({ env }) => {
    expect(readSmtpConfig(env)).toBeNull();
  });

  it("reads a full configuration", () => {
    expect(readSmtpConfig(FULL)).toEqual({
      host: "smtp.canary-host.example",
      port: 587,
      user: "canary-user",
      password: "canary-password",
      from: "academy@canary-from.example",
    });
  });

  it("reads a configuration without user and password as one without authentication", () => {
    expect(readSmtpConfig({ ...FULL, SMTP_USER: "", SMTP_PASSWORD: undefined })).toMatchObject({
      user: null,
      password: null,
    });
  });

  it.each(["SMTP_HOST", "SMTP_PORT", "SMTP_FROM"] as const)(
    "refuses a configuration without %s and names it",
    (name) => {
      const error = refusal({ ...FULL, [name]: "" });

      expect(error.message).toContain(`${name} is missing`);
    },
  );

  it.each(["0", "65536", "x", "0587", "-1", "58 7"])("refuses SMTP_PORT %s", (port) => {
    const error = refusal({ ...FULL, SMTP_PORT: port });

    expect(error.message).toContain("SMTP_PORT must be an integer from 1 to 65535");
  });

  it.each(["canary-from", "a@b@c", "canary from@example.com"])("refuses SMTP_FROM %s", (from) => {
    const error = refusal({ ...FULL, SMTP_FROM: from });

    expect(error.message).toContain("SMTP_FROM must be one address");
  });

  it.each([
    { kind: "a user without a password", user: "canary-user", password: "" },
    { kind: "a password without a user", user: "", password: "canary-password" },
  ])("refuses $kind", ({ user, password }) => {
    const error = refusal({ ...FULL, SMTP_USER: user, SMTP_PASSWORD: password });

    expect(error.message).toContain("SMTP_USER and SMTP_PASSWORD must be both set or both empty");
  });

  it("never puts a value into a message", () => {
    const refusedEnvs: SmtpEnv[] = [
      { ...FULL, SMTP_HOST: "" },
      { ...FULL, SMTP_PORT: "canary-port" },
      { ...FULL, SMTP_FROM: "canary-from" },
      { ...FULL, SMTP_PASSWORD: "" },
    ];

    const messages = refusedEnvs.map((env) => refusal(env).message);

    for (const message of messages) expect(message).not.toContain("canary");
  });
});
