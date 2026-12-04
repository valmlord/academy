import { describe, expect, it } from "vitest";
import { DockerEngine, type WorkspaceNetworkSettings } from "../../../src/docker/engine.js";
import { ensureNetwork, GATEWAY_MODE_IPV4_OPTION } from "../../../src/docker/objects.js";
import type { NetworkSummary } from "../../../src/docker/schemas.js";
import {
  DockerApiError,
  WorkspaceIdentityMismatchError,
  WorkspaceNetworkNotIsolatedError,
} from "../../../src/errors.js";
import { instanceNetworkName, type Labels, networkLabels } from "../../../src/identity.js";

// U-net (#293): the service is the only place that can refuse a workspace network that is not an internal,
// IPv6-less, isolated bridge, because compose adopts any network of the name without comparing options. The engine is the
// dependency here, faked; `ensureNetwork` is the unit under test.

const INSTANCE = "local";
const NAME = instanceNetworkName(INSTANCE);
const CONFLICT = 409;

interface CreateCall {
  name: string;
  labels: Labels;
  settings: WorkspaceNetworkSettings;
}

/** Literal values, not a spread of the service's constant, so a mutated constant does not follow into the fake. */
function isolatedNetwork(overrides: Partial<NetworkSummary> = {}): NetworkSummary {
  return {
    Id: "net-id",
    Name: NAME,
    Labels: networkLabels(INSTANCE),
    Driver: "bridge",
    Internal: true,
    EnableIPv6: false,
    Options: { [GATEWAY_MODE_IPV4_OPTION]: "isolated" },
    ...overrides,
  };
}

/** A daemon whose list answers come from `listAnswers` in turn and whose create answers `createAnswer`. */
class NetworkDaemon extends DockerEngine {
  readonly creates: CreateCall[] = [];
  readonly #listAnswers: NetworkSummary[][];
  readonly #createAnswer: () => Promise<string>;

  constructor(listAnswers: NetworkSummary[][], createAnswer: () => Promise<string>) {
    super({ socketPath: "/nonexistent/u-net.sock" });
    this.#listAnswers = listAnswers;
    this.#createAnswer = createAnswer;
  }

  override async listNetworks(): Promise<NetworkSummary[]> {
    return this.#listAnswers.shift() ?? [];
  }

  override async createNetwork(
    name: string,
    labels: Labels,
    settings: WorkspaceNetworkSettings,
  ): Promise<string> {
    this.creates.push({ name, labels, settings });
    return this.#createAnswer();
  }
}

const createdId = async (): Promise<string> => "new-net-id";
const nameTaken = async (): Promise<string> => {
  throw new DockerApiError("create network", CONFLICT);
};

const NOT_ISOLATED: ReadonlyArray<readonly [string, Partial<NetworkSummary>]> = [
  ["Internal false", { Internal: false }],
  ["EnableIPv6 true", { EnableIPv6: true }],
  ["the gateway mode option missing", { Options: {} }],
  ["gateway mode nat", { Options: { [GATEWAY_MODE_IPV4_OPTION]: "nat" } }],
  ["driver macvlan", { Driver: "macvlan" }],
];

describe("ensureNetwork, the workspace network (U-net)", () => {
  it("creates a missing instance network internal, IPv6-less and isolated, with our labels", async () => {
    const engine = new NetworkDaemon([[]], createdId);

    const name = await ensureNetwork(engine, INSTANCE);

    expect(name).toBe(NAME);
    expect(engine.creates).toEqual([
      {
        name: NAME,
        labels: networkLabels(INSTANCE),
        settings: {
          Internal: true,
          EnableIPv6: false,
          Options: { "com.docker.network.bridge.gateway_mode_ipv4": "isolated" },
        },
      },
    ]);
  });

  it("adopts a network of our name and labels that is internal and isolated", async () => {
    const engine = new NetworkDaemon([[isolatedNetwork()]], createdId);

    const name = await ensureNetwork(engine, INSTANCE);

    expect(name).toBe(NAME);
    expect(engine.creates).toEqual([]);
  });

  it.each(NOT_ISOLATED)(
    "refuses a network of our name that is not an internal, IPv6-less, isolated bridge, and creates nothing (%s)",
    async (_case, overrides) => {
      const engine = new NetworkDaemon([[isolatedNetwork(overrides)]], createdId);

      const failure = await ensureNetwork(engine, INSTANCE).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(WorkspaceNetworkNotIsolatedError);
      expect(failure).toMatchObject({ networkName: NAME });
      expect(engine.creates).toEqual([]);
    },
  );

  it("refuses a non-isolated network found by the re-list after a create 409", async () => {
    const engine = new NetworkDaemon([[], [isolatedNetwork({ Internal: false })]], nameTaken);

    const failure = await ensureNetwork(engine, INSTANCE).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkspaceNetworkNotIsolatedError);
    expect(engine.creates).toHaveLength(1);
  });

  it("refuses a foreign-labelled network with the identity error before looking at its options", async () => {
    const foreign = isolatedNetwork({
      Labels: networkLabels("other"),
      Internal: false,
      Options: {},
    });
    const engine = new NetworkDaemon([[foreign]], createdId);

    const failure = await ensureNetwork(engine, INSTANCE).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkspaceIdentityMismatchError);
    expect(engine.creates).toEqual([]);
  });
});
