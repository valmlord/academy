import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DockerEngine, ENGINE_API_VERSION } from "../../../src/docker/engine.js";

const CONTAINER_ID = "c0ffee";

/** Removes one container through a daemon on a temp unix socket and returns the requests it got. */
async function removeThroughDaemon(options: { force: boolean; v?: boolean }): Promise<string[]> {
  const directory = await mkdtemp(join(tmpdir(), "wks-remove-"));
  const requests: string[] = [];
  const http = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    response.writeHead(204, { Connection: "close" }).end();
  });
  try {
    const socketPath = join(directory, "docker.sock");
    await new Promise<void>((resolve) => http.listen(socketPath, resolve));
    await new DockerEngine({ socketPath }).removeContainer(CONTAINER_ID, options);
    return requests;
  } finally {
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  }
}

describe("DockerEngine.removeContainer", () => {
  it.each([
    { row: "a capture helper's removal sends v=true", v: true, query: "force=true&v=true" },
    { row: "a removal without v sends v=false", v: undefined, query: "force=true&v=false" },
  ])("U-engine-remove-v: $row", async ({ v, query }) => {
    const requests = await removeThroughDaemon(
      v === undefined ? { force: true } : { force: true, v },
    );

    expect(requests).toEqual([`DELETE /${ENGINE_API_VERSION}/containers/${CONTAINER_ID}?${query}`]);
  });
});
