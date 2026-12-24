import "server-only";
import { cache } from "react";
import { getDb } from "../auth";
import type { ListedCourseRead } from "../course/courses";
import { type CheckMarksRead, readCheckMarks, settleCheckMarksRead } from "./check-marks";
import {
  type CourseActivity,
  readCourseActivity,
  settleCourseActivityRead,
} from "./course-activity";
import {
  type MentorRemarksRead,
  readMentorRemarks,
  settleMentorRemarksRead,
} from "./mentor-remarks";
import { type ProgressRead, readStoredProgress, settleProgressRead } from "./stored-progress";

// Wiring only, as lib/course/server.ts: cache() reads once per request and keeps nothing across requests, so
// the retry button reads again. The remarks getter is not cached: the dashboard calls it once per request, and
// cache() would key its course list by identity. getDb() runs inside each thunk, so a missing DATABASE_URL is a
// failed read too.

export const getStoredProgress = cache(
  (userId: string): Promise<ProgressRead> =>
    settleProgressRead(
      () => readStoredProgress(getDb(), userId),
      (line) => console.error(line),
    ),
);

export const getCheckMarks = cache(
  (userId: string): Promise<CheckMarksRead> =>
    settleCheckMarksRead(
      () => readCheckMarks(getDb(), userId),
      (line) => console.error(line),
    ),
);

export const getCourseActivity = cache(
  (userId: string): Promise<CourseActivity> =>
    settleCourseActivityRead(
      () => readCourseActivity(getDb(), userId),
      (line) => console.error(line),
    ),
);

export function getMentorRemarks(
  userId: string,
  courses: readonly ListedCourseRead[],
): Promise<MentorRemarksRead> {
  return settleMentorRemarksRead(
    () => readMentorRemarks(getDb(), userId, courses),
    (line) => console.error(line),
  );
}
