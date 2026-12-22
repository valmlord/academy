import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import { CONFIG_DEFAULTS, CONFIG_VARIABLES, type ConfigVariable } from "../../src/config.js";
import { WORKSPACE_NETWORK_DRIVER, WORKSPACE_NETWORK_SETTINGS } from "../../src/docker/objects.js";
import { instanceNetworkName, networkLabels } from "../../src/identity.js";

// U-compose (design 12.1): the compose files are the deployment's security boundary (no host port for the
// service, an internal network, db unpublished by default), so their shape is asserted, not trusted.

const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

const serviceSchema = z.looseObject({
  ports: z.array(z.string()).optional(),
  volumes: z.array(z.string()).optional(),
  networks: z.array(z.string()).optional(),
  environment: z.record(z.string(), z.string()).optional(),
  env_file: z.unknown().optional(),
  depends_on: z.unknown().optional(),
  read_only: z.boolean().optional(),
  cap_drop: z.array(z.string()).optional(),
  security_opt: z.array(z.string()).optional(),
  init: z.boolean().optional(),
});

const composeSchema = z.looseObject({
  services: z.record(z.string(), serviceSchema),
  networks: z
    .record(
      z.string(),
      z.looseObject({
        name: z.string().optional(),
        driver: z.string().optional(),
        internal: z.boolean().optional(),
        enable_ipv6: z.boolean().optional(),
        driver_opts: z.record(z.string(), z.string()).optional(),
        labels: z.record(z.string(), z.string()).optional(),
      }),
    )
    .optional(),
  volumes: z.record(z.string(), z.unknown()).optional(),
});

function readYaml(file: string): unknown {
  return parse(readFileSync(`${REPO_ROOT}${file}`, "utf8"));
}

const compose = composeSchema.parse(readYaml("docker-compose.yml"));

function service(name: string): z.infer<typeof serviceSchema> {
  const found = compose.services[name];
  if (found === undefined) throw new Error(`docker-compose.yml has no service ${name}`);
  return found;
}

/** The 8.1 "Compose passes" column: fixed values and `${VAR:-default}` forms, never `env_file`. */
const EXPECTED_ENVIRONMENT: Readonly<Record<ConfigVariable | "DOCKER_HOST", string>> = {
  WORKSPACE_SERVICE_SECRET:
    "${WORKSPACE_SERVICE_SECRET:?set WORKSPACE_SERVICE_SECRET in .env, see .env.example}",
  WORKSPACE_INSTANCE: "${WORKSPACE_INSTANCE:-local}",
  WORKSPACE_HOST: "0.0.0.0",
  WORKSPACE_PORT: "4100",
  COURSE_ROOT: "/course",
  TRANSCRIPT_STORE_ROOT: "/transcripts",
  WORKSPACE_IMAGE: "${WORKSPACE_IMAGE:-}",
  WORKSPACE_CPU_LIMIT: "${WORKSPACE_CPU_LIMIT:-2}",
  WORKSPACE_MEMORY_LIMIT: "${WORKSPACE_MEMORY_LIMIT:-2g}",
  WORKSPACE_PIDS_LIMIT: "${WORKSPACE_PIDS_LIMIT:-512}",
  ENVIRONMENT_IDLE_STOP_MINUTES: "${ENVIRONMENT_IDLE_STOP_MINUTES:-30}",
  ENVIRONMENT_IDLE_WARNING_MINUTES: "${ENVIRONMENT_IDLE_WARNING_MINUTES:-5}",
  ENVIRONMENT_START_SLOW_SECONDS: "${ENVIRONMENT_START_SLOW_SECONDS:-10}",
  TERMINAL_SHELL: "${TERMINAL_SHELL:-/bin/bash}",
  TERMINAL_SCROLLBACK_LINES: "${TERMINAL_SCROLLBACK_LINES:-1000}",
  WORKSPACE_AGENT_API_KEY: "${WORKSPACE_AGENT_API_KEY:-}",
  WORKSPACE_MENTOR_MODEL: "${WORKSPACE_MENTOR_MODEL:-claude-sonnet-5-5}",
  WORKSPACE_MENTOR_BUDGET_USD: "${WORKSPACE_MENTOR_BUDGET_USD:-1.00}",
  DOCKER_HOST: "unix:///var/run/docker.sock",
};

const DEFAULT_FORM = /^\$\{([A-Z_]+):-(.*)\}$/;

describe("docker-compose.yml (U-compose)", () => {
  it("publishes no port of the workspace service and keeps it off the default network", () => {
    const workspace = service("workspace");

    expect(workspace.ports).toBeUndefined();
    expect(workspace.networks).toEqual(["workspace-api"]);
  });

  it("mounts exactly the Docker socket, the course read-only and the transcript store", () => {
    expect(service("workspace").volumes).toEqual([
      "/var/run/docker.sock:/var/run/docker.sock",
      "./course:/course:ro",
      "transcripts:/transcripts",
    ]);
  });

  it("declares the volume transcripts and mounts it in no service but workspace", () => {
    expect(Object.keys(compose.volumes ?? {})).toContain("transcripts");
    for (const [name, other] of Object.entries(compose.services)) {
      if (name === "workspace") continue;
      const mounts = other.volumes ?? [];
      expect(
        mounts.filter((mount) => mount.startsWith("transcripts:")),
        name,
      ).toEqual([]);
    }
  });

  it("hardens the workspace service: read-only rootfs, no capabilities, init, no-new-privileges", () => {
    const workspace = service("workspace");

    expect(workspace.read_only).toBe(true);
    expect(workspace.cap_drop).toEqual(["ALL"]);
    expect(workspace.security_opt).toEqual(["no-new-privileges:true"]);
    expect(workspace.init).toBe(true);
    expect(workspace.env_file).toBeUndefined();
    expect(workspace.depends_on).toBeUndefined();
  });

  it("makes workspace-api an internal network that web joins and db does not", () => {
    expect(compose.networks?.["workspace-api"]?.internal).toBe(true);
    expect(service("web").networks).toEqual(["default", "workspace-api"]);
    expect(service("db").networks ?? []).not.toContain("workspace-api");
  });

  it("publishes no db port by default", () => {
    expect(service("db").ports).toBeUndefined();
  });

  it("passes exactly the config variables plus DOCKER_HOST, in the 8.1 forms", () => {
    const environment = service("workspace").environment;

    expect(Object.keys(environment ?? {}).sort()).toEqual(
      [...CONFIG_VARIABLES, "DOCKER_HOST"].sort(),
    );
    expect(environment).toEqual(EXPECTED_ENVIRONMENT);
  });

  it("gives every ${VAR:-default} the default config.ts applies", () => {
    const environment = service("workspace").environment ?? {};
    let compared = 0;
    for (const name of CONFIG_VARIABLES) {
      const match = DEFAULT_FORM.exec(environment[name] ?? "");
      // The instance is required by config.ts (no default there); compose names the owner's instance.
      if (match === null || name === "WORKSPACE_INSTANCE") continue;
      expect(match[1], name).toBe(name);
      expect(match[2], name).toBe(CONFIG_DEFAULTS[name]);
      compared += 1;
    }

    expect(compared).toBe(12);
  });

  it("refuses to start without the secret (the :? form)", () => {
    expect(service("workspace").environment?.WORKSPACE_SERVICE_SECRET).toMatch(
      /^\$\{WORKSPACE_SERVICE_SECRET:\?[^}]+\}$/,
    );
  });
});

describe("docker-compose.yml, web and the service (#32)", () => {
  it("lets web start without the workspace service: depends_on names db only (U-compose-independent)", () => {
    const dependsOn = z.record(z.string(), z.unknown()).parse(service("web").depends_on);

    expect(Object.keys(dependsOn)).toEqual(["db"]);
    expect(dependsOn).not.toHaveProperty("workspace");
  });

  it("passes web the service address, the shared secret and the terminal settings", () => {
    const environment = service("web").environment ?? {};

    expect(environment).toMatchObject({
      WORKSPACE_SERVICE_URL: "http://workspace:4100",
      WORKSPACE_SERVICE_SECRET:
        "${WORKSPACE_SERVICE_SECRET:?set WORKSPACE_SERVICE_SECRET in .env, see .env.example}",
      TERMINAL_RECONNECT_ATTEMPTS: "${TERMINAL_RECONNECT_ATTEMPTS:-5}",
      TERMINAL_RELAY_MAX_SECONDS: "${TERMINAL_RELAY_MAX_SECONDS:-900}",
      ENVIRONMENT_START_SLOW_SECONDS: "${ENVIRONMENT_START_SLOW_SECONDS:-10}",
      CHECK_STREAM_RECONNECT_ATTEMPTS: "${CHECK_STREAM_RECONNECT_ATTEMPTS:-5}",
      CHECK_STATUS_TEXT_GAP_MS: "${CHECK_STATUS_TEXT_GAP_MS:-150}",
    });
  });
});

describe("docker-compose.yml, the public origin (#331)", () => {
  it("passes web ACADEMY_PUBLIC_ORIGIN, empty unless set", () => {
    const environment = service("web").environment ?? {};

    expect(environment.ACADEMY_PUBLIC_ORIGIN).toBe("${ACADEMY_PUBLIC_ORIGIN:-}");
  });

  it("passes ACADEMY_PUBLIC_ORIGIN to no other service", () => {
    const others = Object.entries(compose.services).filter(([name]) => name !== "web");

    const holders = others
      .filter(([, definition]) => definition.environment?.ACADEMY_PUBLIC_ORIGIN !== undefined)
      .map(([name]) => name);

    expect(others.length).toBeGreaterThan(0);
    expect(holders).toEqual([]);
  });
});

// #88: the egress proxy sits alone on its own network, which is not internal; #293 also puts it on the workspace
// network, the workspaces' only way out.
describe("docker-compose.yml, the egress proxy (U-compose)", () => {
  const rawServices = z
    .looseObject({ services: z.record(z.string(), z.record(z.string(), z.unknown())) })
    .parse(readYaml("docker-compose.yml")).services;

  it("runs the egress entry of the workspace service image, hardened, with nothing mounted or passed", () => {
    expect(rawServices["egress"]).toEqual({
      image: "academy-workspace-service:${WORKSPACE_SERVICE_IMAGE_TAG:-local}",
      command: ["node", "dist/egress/main.js"],
      init: true,
      restart: "unless-stopped",
      user: "65534:65534",
      read_only: true,
      cap_drop: ["ALL"],
      security_opt: ["no-new-privileges:true"],
      mem_limit: "256m",
      pids_limit: 64,
      cpus: 1,
      networks: ["egress", "workspaces"],
      logging: { driver: "json-file", options: { "max-size": "10m", "max-file": "3" } },
      healthcheck: {
        test: [
          "CMD",
          "node",
          "-e",
          "const s=require('node:net').connect(3128,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))",
        ],
        interval: "10s",
        timeout: "3s",
        retries: 10,
        start_period: "5s",
      },
    });
    expect(rawServices["egress"]?.["image"]).toBe(rawServices["workspace"]?.["image"]);
  });

  it("has no build, ports, volumes, environment, env_file or depends_on", () => {
    const egress = service("egress");

    expect(rawServices["egress"]).not.toHaveProperty("build");
    expect(egress.ports).toBeUndefined();
    expect(egress.volumes).toBeUndefined();
    expect(egress.environment).toBeUndefined();
    expect(egress.env_file).toBeUndefined();
    expect(egress.depends_on).toBeUndefined();
  });

  it("puts the proxy alone on egress, a network that is not internal", () => {
    const members = Object.entries(compose.services)
      .filter(([, other]) => (other.networks ?? []).includes("egress"))
      .map(([name]) => name);

    expect(compose.networks).toHaveProperty("egress");
    expect(compose.networks?.["egress"]?.internal).toBeUndefined();
    expect(members).toEqual(["egress"]);
    expect(service("egress").networks).toEqual(["egress", "workspaces"]);
  });
});

describe("docker-compose.yml, the workspace network (U-compose-net)", () => {
  // The workspace service gets this same text as WORKSPACE_INSTANCE, so compose substitutes one value into both.
  const COMPOSE_INSTANCE = "${WORKSPACE_INSTANCE:-local}";
  const workspaces = compose.networks?.["workspaces"];

  it("declares network workspaces with the service's name for the default instance", () => {
    expect(workspaces?.name).toBe(instanceNetworkName(COMPOSE_INSTANCE));
  });

  it("makes it an internal, IPv6-less, isolated bridge with exactly the service's options", () => {
    expect(workspaces?.driver).toBe(WORKSPACE_NETWORK_DRIVER);
    expect(workspaces?.internal).toBe(true);
    expect(workspaces?.enable_ipv6).toBe(false);
    expect(workspaces?.driver_opts).toEqual(WORKSPACE_NETWORK_SETTINGS.Options);
  });

  it("labels it with the service's network labels", () => {
    expect(workspaces?.labels).toEqual(networkLabels(COMPOSE_INSTANCE));
  });

  it("puts only egress on it, and egress on exactly egress and workspaces", () => {
    const members = Object.entries(compose.services)
      .filter(([, other]) => (other.networks ?? []).includes("workspaces"))
      .map(([name]) => name);

    expect(members).toEqual(["egress"]);
    expect(service("egress").networks).toEqual(["egress", "workspaces"]);
  });
});

// U-compose-key (#115): stated as the effect, so a renamed key, an env_file or a new service is caught too, not
// only the variable's own name under web.
describe("docker-compose.yml, the agent API key (U-compose-key)", () => {
  const AGENT_KEY_VARIABLE = "WORKSPACE_AGENT_API_KEY";
  const others = Object.entries(compose.services).filter(([name]) => name !== "workspace");

  it("checks web, the service that shares a network with the workspace service", () => {
    expect(others.map(([name]) => name)).toContain("web");
  });

  it.each(others)(
    "gives %s no way to the key: no value refers to it, no key looks like it, no env_file",
    (_name, other) => {
      const environment = other.environment ?? {};

      expect(JSON.stringify(other)).not.toContain(AGENT_KEY_VARIABLE);
      expect(
        Object.values(environment).filter((value) => value.includes(AGENT_KEY_VARIABLE)),
      ).toEqual([]);
      expect(Object.keys(environment).filter((key) => /AGENT_API_KEY|ANTHROPIC/.test(key))).toEqual(
        [],
      );
      expect(other.env_file).toBeUndefined();
    },
  );

  it("names the key in no top-level secrets or configs entry", () => {
    expect(JSON.stringify(compose["secrets"] ?? {})).not.toContain(AGENT_KEY_VARIABLE);
    expect(JSON.stringify(compose["configs"] ?? {})).not.toContain(AGENT_KEY_VARIABLE);
  });

  it("passes the workspace service no variable under the agent CLI's own prefix", () => {
    const names = Object.keys(service("workspace").environment ?? {});

    expect(names.filter((name) => name.startsWith("ANTHROPIC_"))).toEqual([]);
  });
});

// U6 (#241, #407): web reads the image's course and the workspace service ./course unless a stack
// names the fixture override, which gives web the export and the service the raw fixture tree.
describe("the course root of web and of the workspace service (U6)", () => {
  it("gives web in docker-compose.yml no volumes and no COURSE_ROOT", () => {
    const web = service("web");

    expect(web.volumes).toBeUndefined();
    expect(web.environment ?? {}).not.toHaveProperty("COURSE_ROOT");
  });

  it("binds the export read-only as web's COURSE_ROOT and the fixture tree read-only at the service's /course", () => {
    expect(readYaml("compose.fixture-course-root.yaml")).toEqual({
      services: {
        web: {
          environment: { COURSE_ROOT: "/fixture-course-root" },
          volumes: [
            {
              type: "bind",
              source:
                "${FIXTURE_COURSE_ROOT_EXPORT:?set FIXTURE_COURSE_ROOT_EXPORT to an export of tests/fixtures/course-root}",
              target: "/fixture-course-root",
              read_only: true,
              bind: { create_host_path: false },
            },
          ],
        },
        workspace: {
          volumes: [
            {
              type: "bind",
              source: "./tests/fixtures/course-root",
              target: "/course",
              read_only: true,
              bind: { create_host_path: false },
            },
          ],
        },
      },
    });
  });
});

describe("compose.db-port.yaml (U-compose)", () => {
  it("adds only the loopback db port", () => {
    expect(readYaml("compose.db-port.yaml")).toEqual({
      services: { db: { ports: ["127.0.0.1:${DB_PORT:-5432}:5432"] } },
    });
  });
});

// ADR-0008 item 9 as amended by #359: among the root compose files, only compose.e2e-hold.yaml sets
// ACADEMY_E2E_READ_HOLD, and only on web. The other two overlays are pinned whole above (U6, U-compose).
describe("the e2e read hold (#359)", () => {
  it("sets ACADEMY_E2E_READ_HOLD to 1 on web and nothing else in compose.e2e-hold.yaml", () => {
    expect(readYaml("compose.e2e-hold.yaml")).toEqual({
      services: { web: { environment: { ACADEMY_E2E_READ_HOLD: "1" } } },
    });
  });

  it("passes ACADEMY_E2E_READ_HOLD to no service of docker-compose.yml and gives none an env_file", () => {
    const services = Object.entries(compose.services);

    const holders = services
      .filter(
        ([, definition]) =>
          definition.environment?.ACADEMY_E2E_READ_HOLD !== undefined ||
          definition.env_file !== undefined,
      )
      .map(([name]) => name);

    expect(Object.keys(compose.services).length).toBeGreaterThan(0);
    expect(holders).toEqual([]);
  });
});

// ADR-0014 item 2: the VPS overlay, pinned whole. Its instance and CPU defaults are the host tool's
// (scripts/vps/academyvps/config.py DEFAULTS), which differ from docker-compose.yml's laptop ones.
describe("compose.vps.yaml (#313)", () => {
  it("caps db, web and the service, rotates their logs, checks db over TCP and sets the VPS defaults", () => {
    const logging = { driver: "json-file", options: { "max-size": "10m", "max-file": "3" } };
    expect(readYaml("compose.vps.yaml")).toEqual({
      services: {
        db: {
          mem_limit: "512m",
          cpus: 1,
          logging,
          healthcheck: {
            test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U $${POSTGRES_USER} -d $${POSTGRES_DB}"],
          },
        },
        web: { mem_limit: "768m", cpus: 1, logging },
        workspace: {
          mem_limit: "384m",
          cpus: 1,
          logging,
          environment: {
            WORKSPACE_INSTANCE: "${WORKSPACE_INSTANCE:-vps}",
            WORKSPACE_CPU_LIMIT: "${WORKSPACE_CPU_LIMIT:-1.5}",
          },
        },
      },
      networks: {
        workspaces: {
          name: "wks-${WORKSPACE_INSTANCE:-vps}-internal",
          labels: { "academy.workspace.instance": "${WORKSPACE_INSTANCE:-vps}" },
        },
      },
    });
  });
});
