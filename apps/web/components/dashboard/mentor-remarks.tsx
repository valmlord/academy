import Link from "next/link";
import type { ReactElement } from "react";
import { AttemptDate } from "@/components/attempt-date";
import { resultWordAndIcon } from "@/components/check-bar/check-row-view";
import { IconNote } from "@/components/dashboard/icon-note";
import { FieldJoint } from "@/components/field-joint";
import { StatusIcon } from "@/components/status-icon";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import { mentorRemarksEmptyText, mentorRemarksErrorText, mentorRemarksHeading } from "@/lib/copy";
import type { MentorRemarksRead, MentorRemarkView } from "@/lib/progress/mentor-remarks";
import { attemptDeepLinkPath } from "@/lib/routes";

export const MENTOR_REMARKS_ID = "mentor-remarks";
const MENTOR_REMARKS_HEADING_ID = "mentor-remarks-heading";

// design/pages/dashboard prototype `section#mentor-remarks` (F39, AC12): the h2, then the rows, the empty text or the
// error text `space-2` below it. Rendered on the server: only each row's start time crosses into the browser as a
// prop, so the date can be formatted in the learner's zone.
export function MentorRemarks({ read }: { read: MentorRemarksRead }): ReactElement {
  return (
    <section
      id={MENTOR_REMARKS_ID}
      aria-labelledby={MENTOR_REMARKS_HEADING_ID}
      className="flex flex-col gap-2"
    >
      <h2 id={MENTOR_REMARKS_HEADING_ID} className="text-xl font-semibold">
        {mentorRemarksHeading}
      </h2>
      <MentorRemarksBody read={read} />
    </section>
  );
}

function MentorRemarksBody({ read }: { read: MentorRemarksRead }): ReactElement {
  if (read.kind === "failed") return <IconNote text={mentorRemarksErrorText} />;
  if (read.remarks.length === 0) {
    return (
      <Empty>
        <EmptyDescription>{mentorRemarksEmptyText}</EmptyDescription>
      </Empty>
    );
  }
  return (
    <ItemGroup aria-labelledby={MENTOR_REMARKS_HEADING_ID}>
      {read.remarks.map((remark, index) => (
        // One attempt can hold two remarks, so the attempt id alone is not a unique key.
        <MentorRemarkRow key={`${remark.attemptId}:${index}`} remark={remark} />
      ))}
    </ItemGroup>
  );
}

/**
 * One link whose name is its fields joined by hidden ". " (A72-19): lesson title, course title, date, outcome word,
 * then the excerpt, in the prototype's order.
 */
function MentorRemarkRow({ remark }: { remark: MentorRemarkView }): ReactElement {
  // isCounted is read only for a timeout result, which the remarks read never returns.
  const { word, icon } = resultWordAndIcon({
    status: remark.status,
    isFormatError: remark.isFormatError,
    isCounted: true,
  });
  return (
    <li>
      <Item asChild>
        <Link href={attemptDeepLinkPath(remark.courseId, remark.lessonId, remark.attemptId)}>
          <StatusIcon kind={icon} />
          <ItemContent>
            <ItemTitle>
              {remark.lessonTitle}
              <FieldJoint />
            </ItemTitle>
            <ItemDescription>
              {remark.courseTitle}
              <FieldJoint />
            </ItemDescription>
            <ItemDescription>
              <AttemptDate startedAtIso={remark.startedAt.toISOString()} />
            </ItemDescription>
            <ItemDescription>
              {word}
              <FieldJoint />
            </ItemDescription>
            {/* A grader message can hold a path or URL longer than a 320 px column (AC11). */}
            <ItemDescription className="wrap-anywhere">{remark.excerpt}</ItemDescription>
          </ItemContent>
        </Link>
      </Item>
    </li>
  );
}
