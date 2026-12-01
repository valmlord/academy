// Removes the workspace container and then the volume of one lesson. It removes nothing unless: the expected
// compose project is set, non-empty and not `academy`; the expected instance is set, non-empty, not `local` and
// matches ^[a-z0-9][a-z0-9-]{0,15}$; the user, course and lesson each match ^[A-Za-z0-9_-]{1,64}$ (the workspace
// service's user id regex, services/workspace/src/identity.ts), so a longer id or one with another character is
// refused; exactly one running container carries the compose labels of that project and of service workspace, and
// its environment holds exactly one WORKSPACE_INSTANCE entry, equal to the expected instance; exactly one container
// and exactly one volume carry the six labels managed=true, instance, role, user, course and lesson with these
// values, and each one's labels read back with inspect hold them. Both objects are found before either is removed.
// The inspect of the service container prints only its WORKSPACE_INSTANCE entry, and no error message holds docker
// output.

import { z } from "zod";
import { type DockerRun, OWNER_COMPOSE_PROJECT } from "./stack-web-container.ts";

// docker-compose.yml's default for the workspace service's WORKSPACE_INSTANCE.
export const OWNER_WORKSPACE_INSTANCE = "local";

const EXPECTED_INSTANCE_VARIABLE = "E2E_WORKSPACE_INSTANCE";
// The workspace service's instance regex (services/workspace/src/config.ts).
const INSTANCE_PATTERN = /^[a-z0-9][a-z0-9-]{0,15}$/;
// The workspace service's user id regex (services/workspace/src/identity.ts).
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const CONTAINER_ID = /^[0-9a-f]{64}$/;
// Docker's name rule for local volumes; a line that could read as an option never reaches `docker volume rm`.
const VOLUME_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/;
const INSTANCE_ENV_TEMPLATE =
  '{{range .Config.Env}}{{if eq (index (split . "=") 0) "WORKSPACE_INSTANCE"}}{{println .}}{{end}}{{end}}';

// Six of the label keys on every object the workspace service makes (services/workspace/src/identity.ts, LABEL).
const LABEL = {
  managed: "academy.workspace.managed",
  instance: "academy.workspace.instance",
  role: "academy.workspace.role",
  user: "academy.workspace.user",
  course: "academy.workspace.course",
  lesson: "academy.workspace.lesson",
} as const;

const Labels = z.record(z.string(), z.string());

/** A refusal; never built with a cause and never given docker output. */
export class WorkspaceObjectsLookupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceObjectsLookupError";
  }
}

export class WorkspaceDockerCommandError extends Error {
  constructor(subcommand: string, subject: string, cause: unknown) {
    super(`docker ${subcommand} failed for ${subject}`, { cause });
    this.name = "WorkspaceDockerCommandError";
  }
}

/** The shell's E2E_WORKSPACE_INSTANCE; a value from the root .env does not count. */
export function expectedInstanceFromShell(
  env: Record<string, string | undefined>,
  rootEnvKeys: readonly string[],
): string | undefined {
  if (rootEnvKeys.includes(EXPECTED_INSTANCE_VARIABLE)) return undefined;
  return env[EXPECTED_INSTANCE_VARIABLE];
}

export interface StackTarget {
  project: string | undefined;
  instance: string | undefined;
}

export interface LessonWorkspaceTarget extends StackTarget {
  user: string;
  course: string;
  lesson: string;
}

interface CheckedStack {
  project: string;
  instance: string;
}

/** The project and instance rules of the guard; makes no docker call. */
export function checkStackTarget({ project, instance }: StackTarget): void {
  checkedStack({ project, instance });
}

function checkedStack({ project, instance }: StackTarget): CheckedStack {
  if (project === undefined || project === "") {
    throw new WorkspaceObjectsLookupError("no compose project expected for this run");
  }
  if (project === OWNER_COMPOSE_PROJECT) {
    throw new WorkspaceObjectsLookupError(
      `the expected project is the owner's project ${OWNER_COMPOSE_PROJECT}`,
    );
  }
  if (instance === undefined || instance === "") {
    throw new WorkspaceObjectsLookupError(
      `no workspace instance expected for this run: set ${EXPECTED_INSTANCE_VARIABLE} in the shell`,
    );
  }
  if (instance === OWNER_WORKSPACE_INSTANCE) {
    throw new WorkspaceObjectsLookupError(
      `the expected instance is the owner's instance ${OWNER_WORKSPACE_INSTANCE}`,
    );
  }
  if (!INSTANCE_PATTERN.test(instance)) {
    throw new WorkspaceObjectsLookupError(
      `the expected instance ${JSON.stringify(instance)} does not match ${INSTANCE_PATTERN.source}`,
    );
  }
  return { project, instance };
}

function checkLessonIds({ user, course, lesson }: LessonWorkspaceTarget): void {
  for (const [field, value] of [
    ["user", user],
    ["course", course],
    ["lesson", lesson],
  ] as const) {
    if (!ID_PATTERN.test(value)) {
      throw new WorkspaceObjectsLookupError(
        `the ${field} id ${JSON.stringify(value)} does not match ${ID_PATTERN.source}`,
      );
    }
  }
}

/** Calls docker and replaces a failure with a WorkspaceDockerCommandError naming `subject`. */
function dockerFor(docker: DockerRun, subject: string): DockerRun {
  return async (args) => {
    try {
      return await docker(args);
    } catch (error: unknown) {
      throw new WorkspaceDockerCommandError(args[0] ?? "", subject, error);
    }
  };
}

function nonEmptyLines(text: string): string[] {
  return text.split("\n").filter((line) => line !== "");
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // The caller refuses with its own message; the parser's would quote the answer.
    return undefined;
  }
}

/** `running` lists what `docker ps` lists; `any state` adds `-a`, so a stopped container counts too. */
type ContainerStates = "running" | "any state";

async function onlyContainerId(
  docker: DockerRun,
  states: ContainerStates,
  filters: readonly string[],
  what: string,
): Promise<string> {
  const stateFlags = states === "any state" ? ["-a"] : [];
  const filterFlags = filters.flatMap((f) => ["--filter", f]);
  const ids = nonEmptyLines(
    await docker(["ps", ...stateFlags, "-q", "--no-trunc", ...filterFlags]),
  );
  const [id] = ids;
  if (ids.length !== 1 || id === undefined) {
    throw new WorkspaceObjectsLookupError(`${ids.length} ${what} found, expected one`);
  }
  if (!CONTAINER_ID.test(id)) {
    throw new WorkspaceObjectsLookupError(`the docker ps line for ${what} is not a container id`);
  }
  return id;
}

async function checkServiceInstanceWith(
  { project, instance }: CheckedStack,
  docker: DockerRun,
): Promise<void> {
  const serviceId = await onlyContainerId(
    docker,
    "running",
    [`label=com.docker.compose.project=${project}`, "label=com.docker.compose.service=workspace"],
    `running workspace service containers of project ${project}`,
  );
  const entries = nonEmptyLines(
    await docker(["inspect", "--format", INSTANCE_ENV_TEMPLATE, serviceId]),
  );
  if (entries.length !== 1) {
    throw new WorkspaceObjectsLookupError(
      `the workspace service of project ${project} has ${entries.length} WORKSPACE_INSTANCE entries, expected one`,
    );
  }
  if (entries[0] !== `WORKSPACE_INSTANCE=${instance}`) {
    throw new WorkspaceObjectsLookupError(
      `the workspace service of project ${project} does not run with WORKSPACE_INSTANCE=${instance}`,
    );
  }
}

/**
 * Refuses unless the target passes checkStackTarget and the project's one running workspace service container runs
 * with the expected instance.
 */
export async function checkServiceInstance(target: StackTarget, docker: DockerRun): Promise<void> {
  const stack = checkedStack(target);
  await checkServiceInstanceWith(
    stack,
    dockerFor(docker, `the workspace service of project ${stack.project}`),
  );
}

function labelValues(
  instance: string,
  role: "container" | "volume",
  { user, course, lesson }: LessonWorkspaceTarget,
): Record<string, string> {
  return {
    [LABEL.managed]: "true",
    [LABEL.instance]: instance,
    [LABEL.role]: role,
    [LABEL.user]: user,
    [LABEL.course]: course,
    [LABEL.lesson]: lesson,
  };
}

function labelFilters(values: Record<string, string>): string[] {
  return Object.entries(values).map(([key, value]) => `label=${key}=${value}`);
}

function checkInspectedLabels(
  inspected: string,
  expected: Record<string, string>,
  what: string,
): void {
  const labels = Labels.safeParse(parsedJson(inspected));
  if (!labels.success) {
    throw new WorkspaceObjectsLookupError(`the labels of the ${what} are not a string map`);
  }
  for (const [key, value] of Object.entries(expected)) {
    if (labels.data[key] !== value) {
      throw new WorkspaceObjectsLookupError(`the inspected ${what} label ${key} is not ${value}`);
    }
  }
}

async function lessonContainerId(
  instance: string,
  target: LessonWorkspaceTarget,
  docker: DockerRun,
): Promise<string> {
  const expected = labelValues(instance, "container", target);
  const id = await onlyContainerId(
    docker,
    "any state",
    labelFilters(expected),
    "workspace containers of the lesson",
  );
  const inspected = await docker(["inspect", "--format", "{{json .Config.Labels}}", id]);
  checkInspectedLabels(inspected, expected, "workspace container");
  return id;
}

async function lessonVolumeName(
  instance: string,
  target: LessonWorkspaceTarget,
  docker: DockerRun,
): Promise<string> {
  const expected = labelValues(instance, "volume", target);
  const names = nonEmptyLines(
    await docker(["volume", "ls", "-q", ...labelFilters(expected).flatMap((f) => ["--filter", f])]),
  );
  const [name] = names;
  if (names.length !== 1 || name === undefined) {
    throw new WorkspaceObjectsLookupError(
      `${names.length} workspace volumes of the lesson found, expected one`,
    );
  }
  if (!VOLUME_NAME.test(name)) {
    throw new WorkspaceObjectsLookupError("the docker volume ls line is not a volume name");
  }
  const inspected = await docker(["volume", "inspect", "--format", "{{json .Labels}}", name]);
  checkInspectedLabels(inspected, expected, "workspace volume");
  return name;
}

/** Removes the lesson's one workspace container, then its one volume; every check runs before the first removal. */
export async function removeLessonWorkspace(
  target: LessonWorkspaceTarget,
  docker: DockerRun,
): Promise<void> {
  const stack = checkedStack(target);
  checkLessonIds(target);
  const run = dockerFor(docker, `the workspace of lesson ${target.course}/${target.lesson}`);
  await checkServiceInstanceWith(stack, run);
  const containerId = await lessonContainerId(stack.instance, target, run);
  const volumeName = await lessonVolumeName(stack.instance, target, run);
  await run(["rm", "-f", containerId]);
  await run(["volume", "rm", volumeName]);
}
