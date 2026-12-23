import { readEveryCourse } from "../course/courses";
import { nodeCourseFs } from "../course/node-fs";
import { courseRoot } from "../course/root";
import { workspaceClient } from "../workspace/client";
import { type AccountFiles, createAccountFiles } from "./files";

// The app's account file removal, shared by the auth wiring and the account deletion sweep's startup step. The
// workspace client carries the server-only marker, so only modules that Next bundles import this one.

export function createAppAccountFiles(): AccountFiles {
  return createAccountFiles({
    // Not lib/course/server: its reads are per-request cache() of React, and both instances outlive requests.
    readCourses: () =>
      readEveryCourse({ fs: nodeCourseFs, root: () => courseRoot(process.env, process.cwd()) }),
    workspace: workspaceClient,
    log: (line) => console.error(line),
  });
}
