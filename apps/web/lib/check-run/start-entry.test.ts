// @vitest-environment node
import { describe, expect, it } from "vitest";
import { getMaintenanceMarkers } from "../workspace/maintenance";
import { consoleCheckRunLog, getCheckRunRegistry } from "./process-registry";
import { productionCheckStartDeps } from "./start-entry";

describe("productionCheckStartDeps", () => {
  it("U-entry-1 productionCheckStartDeps passes the process registry, the console sink and the process markers, and no shippedKinds", () => {
    const deps = productionCheckStartDeps();

    expect(deps.registry).toBe(getCheckRunRegistry());
    expect(deps.log).toBe(consoleCheckRunLog);
    expect(deps.maintenance).toBe(getMaintenanceMarkers());
    expect(Object.keys(deps).sort()).toEqual(["log", "maintenance", "registry"]);
  });
});
