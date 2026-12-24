import type { ReactElement } from "react";
import { StatusIcon } from "@/components/status-icon";

export interface IconNoteProps {
  text: string;
  /** Renders the note as a focusable h2 with this id instead of a paragraph. */
  heading?: { id: string };
}

export const ICON_NOTE_CLASS_NAME =
  "flex items-start gap-2 text-sm font-normal text-muted-foreground";

// design/system/proto.css `.icon-note`: one muted text-sm line led by the info icon. The dashboard
// uses it for the Card's ES3 note and the progress error's h2, the account course list and the
// catalog for their "progress unavailable" line.
// The lesson's attempt history uses it for its error heading.
export function IconNote({ text, heading }: IconNoteProps): ReactElement {
  const children = (
    <>
      <StatusIcon kind="info" />
      <span>{text}</span>
    </>
  );
  if (heading === undefined) return <p className={ICON_NOTE_CLASS_NAME}>{children}</p>;
  return (
    <h2 id={heading.id} tabIndex={-1} className={ICON_NOTE_CLASS_NAME}>
      {children}
    </h2>
  );
}
