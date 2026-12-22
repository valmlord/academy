import type { ReactElement, ReactNode } from "react";

export interface NoEnvironmentLayoutProps {
  /** The lesson pane section. */
  lesson: ReactNode;
}

// The lesson grid of a lesson with no `workspace` (#521 D3, proto.css
// `.lesson-layout[data-environment="none"]`): one column, the lesson pane scrolling in its row. No
// environment, split handle, pane switch or check bar, so none of LessonLayout's state applies.
export function NoEnvironmentLayout({ lesson }: NoEnvironmentLayoutProps): ReactElement {
  return (
    <main id="main" tabIndex={-1} className="lesson-layout" data-environment="none">
      {lesson}
    </main>
  );
}
