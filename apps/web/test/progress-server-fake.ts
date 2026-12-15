import { FIRST_RUN_PROGRESS } from "@/lib/course/view";
import type * as progressServer from "@/lib/progress/server";
import type { ProgressRead } from "@/lib/progress/stored-progress";

// `@/lib/progress/server` for page tests, minus server-only and the database: getStoredProgress answers the
// read the test set. A test mocks the module with
// `vi.mock("@/lib/progress/server", async () => (await import("@/test/progress-server-fake")).progressServerFake)`;
// a test that sets a read puts FIRST_RUN_PROGRESS back in afterEach.

let current: ProgressRead = FIRST_RUN_PROGRESS;

export function useStoredProgress(progress: ProgressRead): void {
  current = progress;
}

export const progressServerFake: typeof progressServer = {
  getStoredProgress: async () => current,
};
