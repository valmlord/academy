import { describe, expect, it } from "vitest";
import {
  ALLOWED_HOSTS,
  ALLOWED_PORT,
  isAllowedTarget,
  parseConnectTarget,
} from "../../../src/egress/policy.js";

function isAllowed(requestTarget: string): boolean {
  const target = parseConnectTarget(requestTarget);
  return target !== null && isAllowedTarget(target);
}

describe("U-egress-policy", () => {
  it("allows exactly the three reviewed hosts on port 443", () => {
    expect(ALLOWED_HOSTS).toEqual([
      "api.anthropic.com",
      "registry.npmjs.org",
      "platform.claude.com",
    ]);
    expect(ALLOWED_PORT).toBe(443);
  });

  it.each([
    ["api.anthropic.com:443"],
    ["API.Anthropic.COM:443"],
    ["registry.npmjs.org:443"],
    ["platform.claude.com:443"],
  ])("allows %s", (requestTarget) => {
    expect(isAllowed(requestTarget)).toBe(true);
  });

  it.each(ALLOWED_HOSTS.flatMap((host) => [[`${host}:80`], [`${host}:8443`]]))(
    "refuses an allowed host on another port (%s)",
    (requestTarget) => {
      expect(isAllowed(requestTarget)).toBe(false);
    },
  );

  it.each([
    ["api.anthropic.com.:443"],
    ["x.api.anthropic.com:443"],
    ["api.anthropic.com.evil.com:443"],
    ["anthropic.com:443"],
    ["1.1.1.1:443"],
    ["[::1]:443"],
    ["[2607:6bc0::10]:443"],
    ["user@api.anthropic.com:443"],
    ["api.anthropic.com:0443"],
    ["api.anthropic.com:443:443"],
    ["api.anthropic.com"],
    [""],
    ["api.anthropic.com:443 "],
    ["api%2eanthropic.com:443"],
    [`${"a".repeat(296)}.com:443`],
  ])("refuses %j", (requestTarget) => {
    expect(isAllowed(requestTarget)).toBe(false);
  });

  it("parses a matching target into a lower-cased host and a numeric port", () => {
    expect(parseConnectTarget("API.Anthropic.COM:443")).toEqual({
      host: "api.anthropic.com",
      port: 443,
    });
    expect(parseConnectTarget("[::1]:443")).toBeNull();
  });
});
