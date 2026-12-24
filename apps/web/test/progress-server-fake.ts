import { FIRST_RUN_PROGRESS } from "@/lib/course/view";
import { type MentorRemarksRead, NO_MENTOR_REMARKS } from "@/lib/progress/mentor-remarks";
import type * as progressServer from "@/lib/progress/server";
import type { ProgressRead } from "@/lib/progress/stored-progress";

// `@/lib/progress/server` for page tests, minus server-only and the database: getStoredProgress and
// getMentorRemarks answer the reads the test set. A test mocks the module with
// `vi.mock("@/lib/progress/server", async () => (await import("@/test/progress-server-fake")).progressServerFake)`;
// a test that sets a read puts FIRST_RUN_PROGRESS and NO_MENTOR_REMARKS back in afterEach.

let current: ProgressRead = FIRST_RUN_PROGRESS;
let currentRemarks: MentorRemarksRead = NO_MENTOR_REMARKS;

export interface MentorRemarksCall {
  userId: string;
  courseIds: string[];
}

let remarksCalls: MentorRemarksCall[] = [];

export function useStoredProgress(progress: ProgressRead): void {
  current = progress;
}

/** Sets the remarks read and forgets the calls recorded so far. */
export function useMentorRemarks(read: MentorRemarksRead): void {
  currentRemarks = read;
  remarksCalls = [];
}

/** Every getMentorRemarks call since the last useMentorRemarks: the user id and the ids of the courses passed. */
export function mentorRemarksCalls(): readonly MentorRemarksCall[] {
  return remarksCalls;
}

export const progressServerFake: typeof progressServer = {
  getStoredProgress: async () => current,
  getMentorRemarks: async (userId, courses) => {
    remarksCalls.push({
      userId,
      courseIds: courses.map((read) =>
        read.kind === "course" ? read.tree.id : read.error.courseId,
      ),
    });
    return currentRemarks;
  },
};
