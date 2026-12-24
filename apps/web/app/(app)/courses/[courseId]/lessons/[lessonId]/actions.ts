"use server";

import { isAccountDeletionStarted } from "@/lib/account/deletion-record";
import { getDb } from "@/lib/auth";
import { launchCheckRun } from "@/lib/check-run/driver";
import { getCheckRunRegistry } from "@/lib/check-run/process-registry";
import {
  type AttemptResult,
  type CheckStateResult,
  createCheckReads,
  type HistoryResult,
  lookupCheckTarget,
} from "@/lib/check-run/reads";
import {
  createCheckStartAction,
  productionCheckStartDeps,
  type StartCheckResult,
} from "@/lib/check-run/start-entry";
import { getCourseById, getQuizFile } from "@/lib/course/server";
import {
  readAttempt,
  readAttemptHistory,
  readCheckState,
  readPracticeLocked,
} from "@/lib/progress/check-state";
import {
  readLessonStarted,
  recordLessonStarted as writeLessonStarted,
} from "@/lib/progress/lesson-started";
import { createQuestionCheck } from "@/lib/quiz/check-question";
import { createQuizRead } from "@/lib/quiz/read";
import { createQuizRestart } from "@/lib/quiz/restart";
import { createQuizSend } from "@/lib/quiz/send";
import {
  type QuestionAnswer,
  type QuizAnswer,
  type QuizView,
  type RestartAnswer,
  toQuestionAnswer,
  toQuizAnswer,
  toQuizView,
  toRestartAnswer,
} from "@/lib/quiz/view";
import { getSession } from "@/lib/session";
import { mintForSession } from "@/lib/terminal/mint";
import { workspaceCheckRunPort } from "@/lib/workspace/check-run-client";
import { workspaceClient } from "@/lib/workspace/client";
import {
  type ActivityResult,
  type AgentKeyResult,
  createEnvironmentActions,
  type EnvironmentResult,
  type IdleResult,
  type LessonStartedResult,
  type MaintenanceResult,
  type OpenTerminalResult,
} from "@/lib/workspace/environment";
import { decideMaintenance, getMaintenanceMarkers } from "@/lib/workspace/maintenance";
import { workspaceTranscriptCapturePort } from "@/lib/workspace/transcript-client";

// The lesson page's environment actions (#32 design 3.3 layer 1), check reads, attempt history read,
// check start, quiz send, quiz question check and quiz restart. Each passes the data access layer's
// session read in, which the logic calls first; the arguments are typed unknown because a browser can
// send anything.

const environment = createEnvironmentActions({
  getCourseById,
  client: workspaceClient,
  mintTicket: mintForSession,
  now: () => Date.now(),
  recordStarted: (lesson) => writeLessonStarted(getDb(), lesson),
  readStarted: (lesson) => readLessonStarted(getDb(), lesson),
  log: (line) => console.error(line),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  decideMaintenance: (key) => decideMaintenance(getDb(), getMaintenanceMarkers(), key),
  readPracticeLocked: (target) => readPracticeLocked(getDb(), target),
  readDeletionStarted: (userId) => isAccountDeletionStarted(getDb(), userId),
});

// The registry is the live source, so a running check shows as running; results still come only from
// the database (R34-17).
const checkReads = createCheckReads({
  lookupTarget: (userId, courseId, lessonId) =>
    lookupCheckTarget(getCourseById, userId, courseId, lessonId),
  readState: (target) => readCheckState(getDb(), target, { live: getCheckRunRegistry() }),
  readAttempt: (target) => readAttempt(getDb(), target, { live: getCheckRunRegistry() }),
  readHistory: (target) => readAttemptHistory(getDb(), target),
  log: (line) => console.error(line),
});

const checkStart = createCheckStartAction({
  getCourseById,
  db: getDb,
  startDeps: productionCheckStartDeps,
  port: workspaceCheckRunPort,
  capturePort: workspaceTranscriptCapturePort,
  launch: launchCheckRun,
  log: (line) => console.error(line),
  readDeletionStarted: (userId) => isAccountDeletionStarted(getDb(), userId),
});

const quizDeps = {
  getCourseById,
  getQuizFile,
  db: getDb,
  log: (line: string) => console.error(line),
};
const quizSend = createQuizSend(quizDeps);
const quizRead = createQuizRead(quizDeps);
const questionCheck = createQuestionCheck(quizDeps);
const quizRestart = createQuizRestart(quizDeps);

export async function peekEnvironment(
  courseId: unknown,
  lessonId: unknown,
): Promise<EnvironmentResult> {
  return environment.peekEnvironment(() => getSession(), courseId, lessonId);
}

export async function startEnvironment(
  courseId: unknown,
  lessonId: unknown,
): Promise<EnvironmentResult> {
  return environment.startEnvironment(() => getSession(), courseId, lessonId);
}

export async function openTerminal(
  courseId: unknown,
  lessonId: unknown,
): Promise<OpenTerminalResult> {
  return environment.openTerminal(() => getSession(), courseId, lessonId);
}

export async function recordLessonStarted(
  courseId: unknown,
  lessonId: unknown,
): Promise<LessonStartedResult> {
  return environment.recordLessonStarted(() => getSession(), courseId, lessonId);
}

export async function restartEnvironment(
  courseId: unknown,
  lessonId: unknown,
): Promise<MaintenanceResult> {
  return environment.restartEnvironment(() => getSession(), courseId, lessonId);
}

export async function resetEnvironment(
  courseId: unknown,
  lessonId: unknown,
): Promise<MaintenanceResult> {
  return environment.resetEnvironment(() => getSession(), courseId, lessonId);
}

export async function readEnvironmentIdle(
  courseId: unknown,
  lessonId: unknown,
): Promise<IdleResult> {
  return environment.readEnvironmentIdle(() => getSession(), courseId, lessonId);
}

export async function recordEnvironmentActivity(
  courseId: unknown,
  lessonId: unknown,
): Promise<ActivityResult> {
  return environment.recordEnvironmentActivity(() => getSession(), courseId, lessonId);
}

export async function readAgentKeyStatus(): Promise<AgentKeyResult> {
  return environment.readAgentKeyStatus(() => getSession());
}

export async function readLessonCheckState(
  courseId: unknown,
  lessonId: unknown,
): Promise<CheckStateResult> {
  return checkReads.readCheckState(() => getSession(), courseId, lessonId);
}

export async function readCheckAttempt(
  courseId: unknown,
  lessonId: unknown,
  attemptId: unknown,
): Promise<AttemptResult> {
  return checkReads.readAttempt(() => getSession(), courseId, lessonId, attemptId);
}

export async function readLessonAttemptHistory(
  courseId: unknown,
  lessonId: unknown,
): Promise<HistoryResult> {
  return checkReads.readAttemptHistory(() => getSession(), courseId, lessonId);
}

export async function startLessonCheck(
  courseId: unknown,
  lessonId: unknown,
): Promise<StartCheckResult> {
  return checkStart(() => getSession(), courseId, lessonId);
}

export async function sendQuizAnswers(
  courseId: unknown,
  lessonId: unknown,
  body: unknown,
): Promise<QuizAnswer> {
  return toQuizAnswer(await quizSend(() => getSession(), courseId, lessonId, body));
}

/** Checks one question of an ordinary quiz. `body`: attemptId, questionId and optionIds. */
export async function checkQuizQuestion(
  courseId: unknown,
  lessonId: unknown,
  body: unknown,
): Promise<QuestionAnswer> {
  return toQuestionAnswer(await questionCheck(() => getSession(), courseId, lessonId, body));
}

/** Starts an ordinary quiz again. `body`: the attemptId the page holds. */
export async function restartQuiz(
  courseId: unknown,
  lessonId: unknown,
  body: unknown,
): Promise<RestartAnswer> {
  return toRestartAnswer(await quizRestart(() => getSession(), courseId, lessonId, body));
}

/** The quiz as the page shows it on load; null when it cannot be read, which the panel shows as its load error. */
export async function readLessonQuiz(
  courseId: unknown,
  lessonId: unknown,
): Promise<QuizView | null> {
  const result = await quizRead(() => getSession(), courseId, lessonId);
  return result.kind === "view" ? toQuizView(result.view) : null;
}
