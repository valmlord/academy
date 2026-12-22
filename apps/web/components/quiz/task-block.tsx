import type { ReactElement } from "react";
import { FocusOnMount } from "@/components/focus-on-mount";
import { TASK_BLOCK_TRIGGER_ID } from "@/components/lesson/lesson-panels";
import { LessonTextError, readLessonTextOrNull } from "@/components/lesson/lesson-text";
import { LessonMarkdown } from "@/components/markdown/lesson-markdown";

// The body of the quiz step's "Задание" block (A525-17, README "Задание on the quiz step"): task.md
// without its first heading, so the word shows once, with `##` as h3 under the block's own h2. The
// open and folded state lives with the quiz on the client (quiz-step.tsx), so the block returns as
// the learner left it when question 1 shows again.
export async function TaskBlockBody({ lessonDir }: { lessonDir: string }): Promise<ReactElement> {
  const markdown = await readLessonTextOrNull(lessonDir, "task");
  if (markdown === null) {
    return <LessonTextError kind="task" successTargetId={TASK_BLOCK_TRIGGER_ID} />;
  }
  return (
    <>
      <FocusOnMount id={TASK_BLOCK_TRIGGER_ID} />
      <LessonMarkdown markdown={markdown} kind="task" isTitleDropped hasOwnContainer={false} />
    </>
  );
}
