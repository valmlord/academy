// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DockerRun } from "./stack-web-container";
import {
  checkServiceInstance,
  checkStackTarget,
  expectedInstanceFromShell,
  type LessonWorkspaceTarget,
  removeLessonWorkspace,
  WorkspaceDockerCommandError,
  WorkspaceObjectsLookupError,
} from "./stack-workspace-objects";

const PROJECT = "academy-t31";
const INSTANCE = "t31";
const SERVICE_ID = "0123456789abcdef".repeat(4);
const CONTAINER_ID = "fedcba9876543210".repeat(4);
const OTHER_ID = "00112233445566778899aabbccddeeff".repeat(2);
const VOLUME = "wks-t31-0123456789abcdef0123";
const OTHER_VOLUME = "wks-t31-ffffffffffffffffffff";
const SENTINEL = "sentinel-secret-192";

const TARGET: LessonWorkspaceTarget = {
  project: PROJECT,
  instance: INSTANCE,
  user: "user_A-1",
  course: "ai-for-developers",
  lesson: "legacy-memory",
};

const ENV_TEMPLATE =
  '{{range .Config.Env}}{{if eq (index (split . "=") 0) "WORKSPACE_INSTANCE"}}{{println .}}{{end}}{{end}}';

function sixLabels(role: "container" | "volume"): Record<string, string> {
  return {
    "academy.workspace.managed": "true",
    "academy.workspace.instance": INSTANCE,
    "academy.workspace.role": role,
    "academy.workspace.user": TARGET.user,
    "academy.workspace.course": TARGET.course,
    "academy.workspace.lesson": TARGET.lesson,
  };
}

function filterArgs(role: "container" | "volume"): string[] {
  return Object.entries(sixLabels(role)).flatMap(([key, value]) => [
    "--filter",
    `label=${key}=${value}`,
  ]);
}

const SERVICE_PS = [
  "ps",
  "-q",
  "--no-trunc",
  "--filter",
  `label=com.docker.compose.project=${PROJECT}`,
  "--filter",
  "label=com.docker.compose.service=workspace",
];
const SERVICE_INSPECT = ["inspect", "--format", ENV_TEMPLATE, SERVICE_ID];
const CONTAINER_PS = ["ps", "-a", "-q", "--no-trunc", ...filterArgs("container")];
const CONTAINER_INSPECT = ["inspect", "--format", "{{json .Config.Labels}}", CONTAINER_ID];
const VOLUME_LS = ["volume", "ls", "-q", ...filterArgs("volume")];
const VOLUME_INSPECT = ["volume", "inspect", "--format", "{{json .Labels}}", VOLUME];
const CONTAINER_RM = ["rm", "-f", CONTAINER_ID];
const VOLUME_RM = ["volume", "rm", VOLUME];

interface Answers {
  servicePs: string;
  serviceEnv: string;
  containerPs: string;
  containerLabels: string;
  volumeLs: string;
  volumeLabels: string;
  failOn?: readonly string[];
}

const ONE_OF_EACH: Answers = {
  servicePs: `${SERVICE_ID}\n`,
  serviceEnv: `\n\nWORKSPACE_INSTANCE=${INSTANCE}\n\n`,
  containerPs: `${CONTAINER_ID}\n`,
  containerLabels: JSON.stringify({ ...sixLabels("container"), "academy.workspace.schema": "1" }),
  volumeLs: `${VOLUME}\n`,
  volumeLabels: JSON.stringify(sixLabels("volume")),
};

class UnexpectedDockerCallError extends Error {
  constructor(args: readonly string[]) {
    super(`the fake docker got an unexpected call: docker ${args.join(" ")}`);
    this.name = "UnexpectedDockerCallError";
  }
}

class DockerFailedError extends Error {
  constructor(args: readonly string[]) {
    super(`Command failed: docker ${args.join(" ")}`);
    this.name = "DockerFailedError";
  }
}

const same = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/** Answers the guard's commands for TARGET and records every call. */
function fakeDocker(answers: Answers): { docker: DockerRun; calls: string[][] } {
  const calls: string[][] = [];
  const table: [readonly string[], string][] = [
    [SERVICE_PS, answers.servicePs],
    [SERVICE_INSPECT, answers.serviceEnv],
    [CONTAINER_PS, answers.containerPs],
    [CONTAINER_INSPECT, answers.containerLabels],
    [VOLUME_LS, answers.volumeLs],
    [VOLUME_INSPECT, answers.volumeLabels],
    [CONTAINER_RM, `${CONTAINER_ID}\n`],
    [VOLUME_RM, `${VOLUME}\n`],
  ];
  const docker: DockerRun = async (args) => {
    calls.push([...args]);
    if (answers.failOn !== undefined && same(args, answers.failOn)) {
      throw new DockerFailedError(args);
    }
    const answer = table.find(([command]) => same(command, args));
    if (answer === undefined) throw new UnexpectedDockerCallError(args);
    return answer[1];
  };
  return { docker, calls };
}

/** The guard's rejection, which must be a WorkspaceObjectsLookupError. */
async function refusal(
  answers: Answers,
  target: Partial<LessonWorkspaceTarget> = {},
): Promise<{ error: WorkspaceObjectsLookupError; calls: string[][] }> {
  const { docker, calls } = fakeDocker(answers);
  const outcome = await removeLessonWorkspace({ ...TARGET, ...target }, docker).then(
    () => new Error("expected WorkspaceObjectsLookupError, the removal resolved"),
    (error: unknown) => error,
  );
  if (!(outcome instanceof WorkspaceObjectsLookupError)) throw outcome;
  return { error: outcome, calls };
}

function removals(calls: readonly string[][]): string[][] {
  return calls.filter((args) => args[0] === "rm" || (args[0] === "volume" && args[1] === "rm"));
}

describe("removeLessonWorkspace", () => {
  it.each([undefined, "", "local", "Bad_Name"])(
    "refuses the expected instance %j with no docker call",
    async (instance) => {
      const { error, calls } = await refusal(ONE_OF_EACH, { instance });

      expect(error.message).toMatch(/instance/);
      expect(calls).toEqual([]);
    },
  );

  it.each([undefined, "", "academy"])(
    "refuses the expected project %j with no docker call",
    async (project) => {
      const { error, calls } = await refusal(ONE_OF_EACH, { project });

      expect(error.message).toMatch(/project/);
      expect(calls).toEqual([]);
    },
  );

  it.each([
    ["user", { user: "a,b" }],
    ["course", { course: "x=y" }],
    ["lesson", { lesson: "l".repeat(65) }],
  ] as const)(
    "refuses a %s id outside ^[A-Za-z0-9_-]{1,64}$ with no docker call",
    async (field, target) => {
      const { error, calls } = await refusal(ONE_OF_EACH, target);

      expect(error.message).toContain(`the ${field} id`);
      expect(calls).toEqual([]);
    },
  );

  it.each([
    ["no workspace service", { servicePs: "" }, "0 running workspace service containers"],
    [
      "two workspace services",
      { servicePs: `${SERVICE_ID}\n${OTHER_ID}\n` },
      "2 running workspace service containers",
    ],
    [
      "the service runs as local",
      { serviceEnv: "WORKSPACE_INSTANCE=local\n" },
      `does not run with WORKSPACE_INSTANCE=${INSTANCE}`,
    ],
    ["no WORKSPACE_INSTANCE entry", { serviceEnv: "\n\n" }, "0 WORKSPACE_INSTANCE entries"],
  ])(
    "refuses when the project's workspace service is not the expected instance: %s",
    async (_case, answers, fragment) => {
      const { error, calls } = await refusal({ ...ONE_OF_EACH, ...answers });

      expect(error.message).toContain(fragment);
      expect(removals(calls)).toEqual([]);
    },
  );

  it.each([
    ["no container", { containerPs: "" }, "0 workspace containers of the lesson"],
    [
      "two containers",
      { containerPs: `${CONTAINER_ID}\n${OTHER_ID}\n` },
      "2 workspace containers of the lesson",
    ],
    ["no volume", { volumeLs: "" }, "0 workspace volumes of the lesson"],
    [
      "two volumes",
      { volumeLs: `${VOLUME}\n${OTHER_VOLUME}\n` },
      "2 workspace volumes of the lesson",
    ],
  ])(
    "removes neither object unless exactly one of each matches: %s",
    async (_case, answers, fragment) => {
      const { error, calls } = await refusal({ ...ONE_OF_EACH, ...answers });

      expect(error.message).toContain(fragment);
      expect(removals(calls)).toEqual([]);
    },
  );

  it.each([
    [
      "container",
      {
        containerLabels: JSON.stringify({
          ...sixLabels("container"),
          "academy.workspace.lesson": "other",
        }),
      },
    ],
    [
      "volume",
      {
        volumeLabels: JSON.stringify({
          ...sixLabels("volume"),
          "academy.workspace.instance": "t32",
        }),
      },
    ],
  ])("refuses when the inspected labels of the accepted %s differ", async (what, answers) => {
    const { error, calls } = await refusal({ ...ONE_OF_EACH, ...answers });

    expect(error.message).toContain(`the inspected workspace ${what} label`);
    expect(removals(calls)).toEqual([]);
  });

  it("removes the one container, then the one volume, after every check", async () => {
    const { docker, calls } = fakeDocker(ONE_OF_EACH);

    await removeLessonWorkspace(TARGET, docker);

    expect(calls).toEqual([
      SERVICE_PS,
      SERVICE_INSPECT,
      CONTAINER_PS,
      CONTAINER_INSPECT,
      VOLUME_LS,
      VOLUME_INSPECT,
      CONTAINER_RM,
      VOLUME_RM,
    ]);
  });

  it("removes the lesson's stopped container, which only docker ps -a lists", async () => {
    const { docker: listsEveryState, calls } = fakeDocker(ONE_OF_EACH);
    const runningOnly = CONTAINER_PS.filter((arg) => arg !== "-a");
    const docker: DockerRun = async (args) =>
      same(args, runningOnly) ? "" : listsEveryState(args);

    await removeLessonWorkspace(TARGET, docker);

    expect(removals(calls)).toEqual([CONTAINER_RM, VOLUME_RM]);
  });

  it.each([
    [
      "service environment line",
      { serviceEnv: `WORKSPACE_INSTANCE=${SENTINEL}\n` },
      "does not run with WORKSPACE_INSTANCE",
    ],
    [
      "service environment lines",
      { serviceEnv: `WORKSPACE_INSTANCE=${INSTANCE}\nWORKSPACE_INSTANCE=${SENTINEL}\n` },
      "2 WORKSPACE_INSTANCE entries",
    ],
    [
      "container labels",
      {
        containerLabels: JSON.stringify({
          ...sixLabels("container"),
          "academy.workspace.user": SENTINEL,
        }),
      },
      "the inspected workspace container label",
    ],
    [
      "container labels that are not JSON",
      { containerLabels: `{"${SENTINEL}": x` },
      "the labels of the workspace container are not a string map",
    ],
    [
      "volume labels",
      { volumeLabels: JSON.stringify({ ...sixLabels("volume"), [SENTINEL]: 1 }) },
      "the labels of the workspace volume are not a string map",
    ],
    [
      "a volume line",
      { volumeLs: `-${SENTINEL}\n` },
      "the docker volume ls line is not a volume name",
    ],
  ])("names no docker output when it refuses: %s", async (_case, answers, fragment) => {
    const { error } = await refusal({ ...ONE_OF_EACH, ...answers });

    expect(error.message).toContain(fragment);
    expect(error.message).not.toContain(SENTINEL);
    expect(error.cause).toBeUndefined();
  });

  it.each([
    ["container removal", CONTAINER_RM, "rm"],
    ["service lookup", SERVICE_PS, "ps"],
  ])("fails with the course and lesson when docker fails: %s", async (_case, failOn, sub) => {
    const { docker } = fakeDocker({ ...ONE_OF_EACH, failOn });

    const outcome = await removeLessonWorkspace(TARGET, docker).catch((error: unknown) => error);

    expect(outcome).toBeInstanceOf(WorkspaceDockerCommandError);
    expect(outcome).toHaveProperty(
      "message",
      `docker ${sub} failed for the workspace of lesson ${TARGET.course}/${TARGET.lesson}`,
    );
    expect(outcome).toHaveProperty("cause", expect.any(DockerFailedError));
  });
});

describe("checkServiceInstance", () => {
  it("accepts the project's one workspace service running the expected instance", async () => {
    const { docker, calls } = fakeDocker(ONE_OF_EACH);

    await checkServiceInstance({ project: PROJECT, instance: INSTANCE }, docker);

    expect(calls).toEqual([SERVICE_PS, SERVICE_INSPECT]);
  });

  it("refuses a service running another instance", async () => {
    const { docker } = fakeDocker({ ...ONE_OF_EACH, serviceEnv: "WORKSPACE_INSTANCE=local\n" });

    const outcome = await checkServiceInstance(
      { project: PROJECT, instance: INSTANCE },
      docker,
    ).catch((error: unknown) => error);

    expect(outcome).toBeInstanceOf(WorkspaceObjectsLookupError);
  });
});

describe("checkStackTarget", () => {
  it.each([
    [{ project: "academy", instance: INSTANCE }, "the owner's project academy"],
    [{ project: PROJECT, instance: "local" }, "the owner's instance local"],
  ])("refuses %j without docker", (target, fragment) => {
    const check = (): void => checkStackTarget(target);

    expect(check).toThrow(WorkspaceObjectsLookupError);
    expect(check).toThrow(fragment);
  });

  it("accepts a project and instance of an isolated stack", () => {
    expect(() => checkStackTarget({ project: PROJECT, instance: INSTANCE })).not.toThrow();
  });
});

describe("expectedInstanceFromShell", () => {
  it("takes the shell value and ignores one from the root .env", () => {
    const env = { E2E_WORKSPACE_INSTANCE: INSTANCE };

    const fromShell = expectedInstanceFromShell(env, []);
    const fromRootEnv = expectedInstanceFromShell(env, ["E2E_WORKSPACE_INSTANCE"]);

    expect(fromShell).toBe(INSTANCE);
    expect(fromRootEnv).toBeUndefined();
  });
});
