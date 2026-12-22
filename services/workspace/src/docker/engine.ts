import { IncomingMessage } from "node:http";
import { Duplex } from "node:stream";
import Docker from "dockerode";
import type { z } from "zod";
import {
  DockerApiError,
  DockerResponseShapeError,
  OperationAbortedError,
  throwIfAborted,
} from "../errors.js";
import type { Labels, ListFilter } from "../identity.js";
import { type WatchedArchive, watchArchive } from "../transcripts/source.js";
import { classifyDockerError } from "./classify.js";
import {
  type ContainerInspect,
  type ContainerSummary,
  containerInspectSchema,
  containerListSchema,
  describeIssuePath,
  type EngineVersion,
  type ExecInspect,
  engineVersionSchema,
  execInspectSchema,
  type ImageInspect,
  idHandleSchema,
  imageInspectSchema,
  type NetworkSummary,
  networkListSchema,
  type VolumeInspect,
  volumeHandleSchema,
  volumeInspectSchema,
  volumeListSchema,
} from "./schemas.js";
import type {
  CaptureHelperCreateBody,
  CheckCleanupExecCreateBody,
  CheckExecCreateBody,
  CheckExecStartBody,
  ContainerCreateBody,
  ExecCreateBody,
  ExecStartBody,
  KillExecCreateBody,
  SlotObserveExecCreateBody,
  SweepExecCreateBody,
} from "./spec.js";
import { checkExecStartBody, detachedExecStartBody, execStartBody } from "./spec.js";

// The only module that talks to dockerode (U-boundary). The Engine API is HTTP over the daemon's unix socket;
// every response is validated before use.

/** The network create fields the caller decides; the engine sends them as given. */
export interface WorkspaceNetworkSettings {
  Internal: boolean;
  EnableIPv6: boolean;
  Options: Readonly<Record<string, string>>;
}

/** Every path is prefixed with it, so a daemon upgrade cannot change the shape of a response (ADR-0002). */
export const ENGINE_API_VERSION = "v1.44";
/**
 * docker-modem's `req.setTimeout`: a socket inactivity timeout. It bounds a silent daemon, not the duration
 * of a call whose response keeps trickling (design 10).
 */
export const ENGINE_TIMEOUT_MS = 30_000;

/** The code Node gives a cut response; `classifyDockerError` reads it as Docker unavailable. */
const CONNECTION_RESET = "ECONNRESET";

/** The inactivity timeout ended an archive response before its reader took every byte. */
class ArchiveInactiveError extends Error {
  readonly code = CONNECTION_RESET;

  constructor() {
    super("get archive: the response socket was idle for the engine timeout");
    this.name = "ArchiveInactiveError";
  }
}

/**
 * docker-modem answers the inactivity timeout with `req.destroy()`, which drops what the response still buffers and,
 * when the daemon already sent every byte, ends it cleanly with bytes missing. This listener, prepended on the
 * socket's `timeout`, destroys the response with an error, so its reader sees the timeout.
 */
function failOnInactivity(response: IncomingMessage): void {
  const socket = response.socket;
  const onTimeout = (): void => {
    response.destroy(new ArchiveInactiveError());
  };
  socket.prependOnceListener("timeout", onTimeout);
  // A keep-alive socket serves later requests, whose timeouts must not meet this response's listener.
  response.once("close", () => {
    socket.removeListener("timeout", onTimeout);
  });
}

export interface EngineOptions {
  /** Defaults to docker-modem's choice: `DOCKER_HOST`, else the platform's default socket. */
  socketPath?: string;
  timeoutMs?: number;
}

function parseResponse<T>(operation: string, schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const path = describeIssuePath(result.error.issues[0]?.path ?? []);
  throw new DockerResponseShapeError(operation, path);
}

/**
 * Every dockerode call goes through here, so no raw dockerode error (with Docker's message) leaves the engine. A call
 * whose `signal` already aborted is refused before Node opens a connection.
 */
async function call(
  operation: string,
  request: () => Promise<unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  throwIfAborted(signal, operation);
  try {
    return await request();
  } catch (error: unknown) {
    // After the abort the rejection is Node's AbortError or a failure that lost the race to it; either way the
    // caller ended the call, so it is not reported as Docker's answer.
    if (signal?.aborted === true) throw new OperationAbortedError(operation);
    throw classifyDockerError(operation, error);
  }
}

/**
 * dockerode's option for `signal`, spread into a call's options. The key is left out without a signal:
 * docker-modem removes only a truthy `abortSignal` from the query, so `abortSignal: undefined` would reach the URL.
 */
function abortOption(signal: AbortSignal | undefined): { abortSignal?: AbortSignal } {
  return signal === undefined ? {} : { abortSignal: signal };
}

const NOT_FOUND = 404;

/** An inspect whose 404 means "absent", so callers branch on `null` instead of on an error status. */
async function inspectOrNull<T>(
  operation: string,
  schema: z.ZodType<T>,
  request: () => Promise<unknown>,
  signal?: AbortSignal,
): Promise<T | null> {
  let value: unknown;
  try {
    value = await call(operation, request, signal);
  } catch (error: unknown) {
    if (error instanceof DockerApiError && error.statusCode === NOT_FOUND) return null;
    throw error;
  }
  return parseResponse(operation, schema, value);
}

/** Start and stop answer it when the container is already in the requested state. */
const NOT_MODIFIED = 304;

/** A start or stop whose 304 is success: the caller wants the state, not the transition. */
async function changeState(
  operation: string,
  request: () => Promise<unknown>,
  signal?: AbortSignal,
): Promise<void> {
  try {
    await call(operation, request, signal);
  } catch (error: unknown) {
    if (error instanceof DockerApiError && error.statusCode === NOT_MODIFIED) return;
    throw error;
  }
}

export class DockerEngine {
  readonly #docker: Docker;

  constructor(options: EngineOptions = {}) {
    this.#docker = new Docker({
      version: ENGINE_API_VERSION,
      timeout: options.timeoutMs ?? ENGINE_TIMEOUT_MS,
      ...(options.socketPath === undefined ? {} : { socketPath: options.socketPath }),
    });
  }

  async ping(): Promise<void> {
    await call("ping", () => this.#docker.ping());
  }

  async version(): Promise<EngineVersion> {
    return parseResponse(
      "version",
      engineVersionSchema,
      await call("version", () => this.#docker.version()),
    );
  }

  /** By Id or name; `null` when no such container exists. */
  inspectContainer(ref: string, signal?: AbortSignal): Promise<ContainerInspect | null> {
    return inspectOrNull(
      "inspect container",
      containerInspectSchema,
      () => this.#docker.getContainer(ref).inspect(abortOption(signal)),
      signal,
    );
  }

  inspectVolume(name: string, signal?: AbortSignal): Promise<VolumeInspect | null> {
    return inspectOrNull(
      "inspect volume",
      volumeInspectSchema,
      () => this.#docker.getVolume(name).inspect(abortOption(signal)),
      signal,
    );
  }

  inspectImage(name: string): Promise<ImageInspect | null> {
    return inspectOrNull("inspect image", imageInspectSchema, () =>
      this.#docker.getImage(name).inspect(),
    );
  }

  /**
   * Stopped containers included: reconcile and GC act on them. The filter comes only from `listFilter`, so
   * a list never reaches the owner's or another instance's objects.
   */
  async listContainers(filter: ListFilter, signal?: AbortSignal): Promise<ContainerSummary[]> {
    const response = await call(
      "list containers",
      () => this.#docker.listContainers({ all: true, filters: filter, ...abortOption(signal) }),
      signal,
    );
    return parseResponse("list containers", containerListSchema, response);
  }

  async listVolumes(filter: ListFilter, signal?: AbortSignal): Promise<VolumeInspect[]> {
    const response = await call(
      "list volumes",
      () => this.#docker.listVolumes({ filters: filter, ...abortOption(signal) }),
      signal,
    );
    return parseResponse("list volumes", volumeListSchema, response).Volumes;
  }

  async listNetworks(filter: ListFilter): Promise<NetworkSummary[]> {
    const response = await call("list networks", () =>
      this.#docker.listNetworks({ filters: filter }),
    );
    return parseResponse("list networks", networkListSchema, response);
  }

  /**
   * Idempotent: Docker answers an existing name with that volume instead of a conflict, so a create proves
   * nothing about whose volume it is; the caller checks the labels by inspecting (design 6.1 `ensureVolume`).
   * Returns the volume's name.
   */
  async createVolume(name: string, labels: Labels): Promise<string> {
    const handle = await call("create volume", () =>
      this.#docker.createVolume({ _query: {}, _body: { Name: name, Labels: { ...labels } } }),
    );
    return parseResponse("create volume", volumeHandleSchema, handle).name;
  }

  /** 404 and 409 (in use) reach the caller as `DockerApiError`. */
  async removeVolume(name: string): Promise<void> {
    await call("remove volume", () => this.#docker.getVolume(name).remove());
  }

  /**
   * Returns the new network's Id. An existing name is answered with 409 (`DockerApiError`), which the caller
   * reads as "someone else holds this name" and resolves by listing (design 6.1 `ensureNetwork`).
   */
  async createNetwork(
    name: string,
    labels: Labels,
    settings: WorkspaceNetworkSettings,
  ): Promise<string> {
    const { Internal, EnableIPv6, Options } = settings;
    const handle = await call("create network", () =>
      this.#docker.createNetwork({
        _query: {},
        _body: { Name: name, Labels: { ...labels }, Internal, EnableIPv6, Options: { ...Options } },
      }),
    );
    return parseResponse("create network", idHandleSchema, handle).id;
  }

  /** By Id, never by name: a name alone does not prove which object it is. */
  async removeNetwork(id: string): Promise<void> {
    await call("remove network", () => this.#docker.getNetwork(id).remove());
  }

  /**
   * Returns the new container's Id. A taken name is 409 and a missing image or network is 404, both as
   * `DockerApiError`: the name is the cross-process lock the caller resolves by re-inspecting (design 6.1).
   */
  async createContainer(
    name: string,
    body: ContainerCreateBody | CaptureHelperCreateBody,
  ): Promise<string> {
    const handle = await call("create container", () =>
      this.#docker.createContainer({ _query: { name }, _body: body }),
    );
    return parseResponse("create container", idHandleSchema, handle).id;
  }

  /** 304 (already running) is success; 404 reaches the caller, whose retry is keyed on it (design 6.1). */
  async startContainer(id: string): Promise<void> {
    await changeState("start container", () => this.#docker.getContainer(id).start());
  }

  /** 304 (already stopped) is success. */
  async stopContainer(id: string, timeoutSeconds: number, signal?: AbortSignal): Promise<void> {
    await changeState(
      "stop container",
      () => this.#docker.getContainer(id).stop({ t: timeoutSeconds, ...abortOption(signal) }),
      signal,
    );
  }

  /**
   * By Id. Without `force` a running container is refused with 409, which GC reads as "it started
   * meanwhile" (design 5.1). Docker's volume flag `v` takes the container's anonymous volumes, never a named one;
   * it is set to true only for a capture helper.
   */
  async removeContainer(
    id: string,
    options: { force: boolean; v?: boolean },
    signal?: AbortSignal,
  ): Promise<void> {
    await call(
      "remove container",
      () =>
        this.#docker.getContainer(id).remove({
          force: options.force,
          v: options.v === true,
          ...abortOption(signal),
        }),
      signal,
    );
  }

  /**
   * Extracts an in-memory tar at `path` inside the container; works on a never-started container, whose volume
   * Docker mounts for the copy (P1). Ownership and modes come from the tar headers.
   */
  async putArchive(id: string, path: string, tar: Buffer): Promise<void> {
    await call("put archive", () => this.#docker.getContainer(id).putArchive(tar, { path }));
  }

  /**
   * Whether `path` exists in the container, by `HEAD /archive` (also on a never-started container, P2). Docker
   * answers 404 for a missing path and for a missing container alike, so both read as `false`.
   */
  async pathExists(id: string, path: string): Promise<boolean> {
    let response: unknown;
    try {
      response = await call("stat path", () => this.#docker.getContainer(id).infoArchive({ path }));
    } catch (error: unknown) {
      if (error instanceof DockerApiError && error.statusCode === NOT_FOUND) return false;
      throw error;
    }
    destroyStream("stat path", response);
    return true;
  }

  /**
   * A tar of `path` inside the container, also a stopped one; `null` when Docker answers 404, which it does for a
   * missing path and a missing container alike. Docker holds that container's lock until it has stopped sending,
   * which after a destroy can take seconds; a capture therefore reads from a helper container (ADR-0013 item 10).
   * The inactivity timeout counts the time the response's socket carries no byte (a silent daemon, or a
   * reader that stopped taking bytes) and then ends the stream with an error that `error()` keeps and
   * `classifyDockerError` reads as Docker unavailable.
   */
  async getArchive(id: string, path: string): Promise<WatchedArchive | null> {
    let response: unknown;
    try {
      response = await call("get archive", () =>
        this.#docker.getContainer(id).getArchive({ path }),
      );
    } catch (error: unknown) {
      const isNotFound = error instanceof DockerApiError && error.statusCode === NOT_FOUND;
      if (isNotFound) return null;
      throw error;
    }
    if (!(response instanceof IncomingMessage)) {
      throw new DockerResponseShapeError("get archive", "stream");
    }
    const archive = watchArchive(response);
    failOnInactivity(response);
    return archive;
  }

  /** Returns the new exec's Id; a stopped container is 409 and a missing one 404, both as `DockerApiError`. */
  async createExec(
    containerId: string,
    body:
      | ExecCreateBody
      | KillExecCreateBody
      | SweepExecCreateBody
      | CheckExecCreateBody
      | CheckCleanupExecCreateBody
      | SlotObserveExecCreateBody,
    signal?: AbortSignal,
  ): Promise<string> {
    const handle = await call(
      "create exec",
      () =>
        this.#docker
          .getContainer(containerId)
          .exec({ _query: {}, _body: body, ...abortOption(signal) }),
      signal,
    );
    return parseResponse("create exec", idHandleSchema, handle).id;
  }

  /**
   * Starts the exec attached, with a TTY, and returns the hijacked socket (raw TTY bytes both ways). The
   * socket inherited docker-modem's inactivity timeout, which would cut an idle shell after `ENGINE_TIMEOUT_MS`;
   * a terminal is idle for minutes, so the timeout is switched off (I-exec-idle).
   */
  async startExec(execId: string): Promise<Duplex> {
    return this.#startHijacked("start exec", execId, execStartBody());
  }

  /**
   * Starts a check exec attached without a TTY and returns the hijacked socket: it carries the checks tar to the
   * exec's stdin and Docker's framed stdout and stderr back. A check may print nothing for longer than the
   * inactivity timeout, so it is switched off here too; bounding a check's duration is its caller's job.
   */
  async startAttachedExec(execId: string): Promise<Duplex> {
    return this.#startHijacked("start attached exec", execId, checkExecStartBody());
  }

  async #startHijacked(
    operation: string,
    execId: string,
    body: ExecStartBody | CheckExecStartBody,
  ): Promise<Duplex> {
    const stream = await call(operation, () =>
      this.#docker.getExec(execId).start({ _body: body, hijack: true, stdin: true }),
    );
    if (!isHijackedStream(stream)) throw new DockerResponseShapeError(operation, "stream");
    stream.setTimeout(0);
    return stream;
  }

  /**
   * Starts the exec detached and resolves once Docker started it. dockerode always asks docker-modem for a stream
   * here, so it resolves with the response itself, which would keep its socket open: it is destroyed like a HEAD
   * response. Docker sends the headers only after the process was started, so this cannot cancel the start.
   */
  async startDetachedExec(execId: string, signal?: AbortSignal): Promise<void> {
    const response = await call(
      "start detached exec",
      () =>
        this.#docker
          .getExec(execId)
          .start({ _body: detachedExecStartBody(), ...abortOption(signal) }),
      signal,
    );
    destroyStream("start detached exec", response);
  }

  /** The TTY size of a running exec; an exec that ended answers 404 or 409 (`DockerApiError`). */
  async resizeExec(execId: string, cols: number, rows: number): Promise<void> {
    await call("resize exec", () => this.#docker.getExec(execId).resize({ h: rows, w: cols }));
  }

  async inspectExec(execId: string, signal?: AbortSignal): Promise<ExecInspect> {
    return parseResponse(
      "inspect exec",
      execInspectSchema,
      await call(
        "inspect exec",
        () => this.#docker.getExec(execId).inspect(abortOption(signal)),
        signal,
      ),
    );
  }
}

/** The hijacked exec socket: a Duplex that can drop docker-modem's inactivity timeout. */
type HijackedStream = Duplex & { setTimeout(timeoutMs: number): unknown };

function isHijackedStream(value: unknown): value is HijackedStream {
  return value instanceof Duplex && typeof Reflect.get(value, "setTimeout") === "function";
}

/**
 * dockerode resolves `HEAD /archive` and a detached exec start with the response stream itself. An unconsumed
 * stream keeps its socket open, so every successful one ends here, before its result is used.
 */
function destroyStream(operation: string, response: unknown): void {
  if (
    typeof response !== "object" ||
    response === null ||
    !("destroy" in response) ||
    typeof response.destroy !== "function"
  ) {
    throw new DockerResponseShapeError(operation, "destroy");
  }
  response.destroy();
}
