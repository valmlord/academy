import { describe, expect, it } from "vitest";
import {
  buildCaptureHelperSpec,
  buildContainerSpec,
  type ContainerSpecInput,
} from "../../../src/docker/spec.js";
import { type WorkspaceKey, workspaceId, workspaceNames } from "../../../src/identity.js";

const INSTANCE = "local";
const KEY: WorkspaceKey = {
  userId: "user-1",
  courseId: "sample-course",
  lessonId: "with-workspace",
};
const ID = workspaceId(INSTANCE, KEY);
const NAMES = workspaceNames(INSTANCE, ID);
const INPUT: ContainerSpecInput = {
  image: "academy-workspace:dev",
  instance: INSTANCE,
  key: KEY,
  names: NAMES,
  limits: { nanoCpus: 2_000_000_000, memoryBytes: 2 * 1024 ** 3, pidsLimit: 512 },
};
// Changes with any change of the create body outside Image and Labels, and such a change re-creates every workspace at its next start (ADR-0002 item 5 as amended by #92).
const SPEC_DIGEST_PIN = "2a4256fbfdffc432b1c54c68bbdac0200b84b9bb0b7d0ead7eba2eac2dfefa71";

describe("buildContainerSpec", () => {
  it("has exactly the allowlisted top-level keys", () => {
    const spec = buildContainerSpec(INPUT);

    expect(Object.keys(spec).sort()).toEqual(
      ["Cmd", "Env", "HostConfig", "Image", "Labels", "StopTimeout", "User", "WorkingDir"].sort(),
    );
  });

  it("has exactly the allowlisted HostConfig keys", () => {
    const spec = buildContainerSpec(INPUT);

    expect(Object.keys(spec.HostConfig).sort()).toEqual(
      [
        "CapDrop",
        "Init",
        "Memory",
        "MemorySwap",
        "Mounts",
        "NanoCpus",
        "NetworkMode",
        "OomScoreAdj",
        "PidsLimit",
        "ReadonlyRootfs",
        "RestartPolicy",
        "SecurityOpt",
        "Tmpfs",
      ].sort(),
    );
  });

  it("gives every allowlisted key its exact value", () => {
    const spec = buildContainerSpec(INPUT);

    expect(spec).toStrictEqual({
      Image: "academy-workspace:dev",
      User: "1000:1000",
      Env: [
        "HOME=/workspace/home",
        "HTTPS_PROXY=http://egress:3128",
        "NO_PROXY=localhost,127.0.0.1,::1",
        "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1",
      ],
      WorkingDir: "/workspace/home/work",
      Cmd: ["sleep", "infinity"],
      Labels: {
        "academy.workspace.managed": "true",
        "academy.workspace.schema": "1",
        "academy.workspace.instance": "local",
        "academy.workspace.role": "container",
        "academy.workspace.id": ID,
        "academy.workspace.user": "user-1",
        "academy.workspace.course": "sample-course",
        "academy.workspace.lesson": "with-workspace",
        "academy.workspace.spec": SPEC_DIGEST_PIN,
      },
      StopTimeout: 10,
      HostConfig: {
        NanoCpus: 2_000_000_000,
        Memory: 2_147_483_648,
        MemorySwap: 2_147_483_648,
        PidsLimit: 512,
        OomScoreAdj: 500,
        Tmpfs: { "/tmp": "rw,nosuid,nodev,exec,size=256m,mode=1777" },
        CapDrop: ["ALL"],
        SecurityOpt: ["no-new-privileges:true"],
        ReadonlyRootfs: true,
        Init: true,
        RestartPolicy: { Name: "no" },
        NetworkMode: "wks-local-internal",
        Mounts: [
          {
            Type: "volume",
            Source: `wks-local-${ID}-files`,
            Target: "/workspace",
            VolumeOptions: { NoCopy: true },
          },
        ],
      },
    });
  });

  it("takes the three limits from the input and keeps swap equal to memory", () => {
    const spec = buildContainerSpec({
      ...INPUT,
      limits: { nanoCpus: 500_000_000, memoryBytes: 128 * 1024 ** 2, pidsLimit: 64 },
    });

    expect(spec.HostConfig).toMatchObject({
      NanoCpus: 500_000_000,
      Memory: 134_217_728,
      MemorySwap: 134_217_728,
      PidsLimit: 64,
    });
  });
});

describe("buildCaptureHelperSpec", () => {
  it("U-helper-spec: is exactly the allowlisted body, from the given image Id and the workspace's limits", () => {
    const imageId = "sha256:0123456789abcdef";

    const spec = buildCaptureHelperSpec({ ...INPUT, image: imageId });

    expect(spec).toEqual({
      Image: imageId,
      Entrypoint: [],
      Cmd: ["true"],
      User: "1000:1000",
      Env: [],
      NetworkDisabled: true,
      Labels: {
        "academy.workspace.managed": "true",
        "academy.workspace.schema": "1",
        "academy.workspace.instance": INSTANCE,
        "academy.workspace.role": "capture",
        "academy.workspace.id": ID,
      },
      HostConfig: {
        NanoCpus: 2_000_000_000,
        Memory: 2 * 1024 ** 3,
        MemorySwap: 2 * 1024 ** 3,
        PidsLimit: 512,
        OomScoreAdj: 500,
        CapDrop: ["ALL"],
        SecurityOpt: ["no-new-privileges:true"],
        ReadonlyRootfs: true,
        RestartPolicy: { Name: "no" },
        NetworkMode: "none",
        Mounts: [
          {
            Type: "volume",
            Source: NAMES.volume,
            Target: "/workspace",
            ReadOnly: true,
            VolumeOptions: {
              NoCopy: true,
              Labels: {
                "academy.workspace.managed": "true",
                "academy.workspace.schema": "1",
                "academy.workspace.instance": INSTANCE,
                "academy.workspace.role": "volume",
                "academy.workspace.id": ID,
                "academy.workspace.user": "user-1",
                "academy.workspace.course": "sample-course",
                "academy.workspace.lesson": "with-workspace",
              },
            },
          },
        ],
      },
    });
  });
});
