import type { ReactElement } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ScrollableCode } from "@/components/markdown/scrollable-code";

// Quiz Markdown rendered on the server (ADR-0009 item 9), as lesson-markdown.tsx renders lesson text:
// react-markdown keeps raw HTML literal and drops javascript: URLs, and images are not rendered. A code
// block has no "Копировать" (quiz.md "Question block": copying a prompt helps nobody answer).

function blockComponents(codeLabel: string): Components {
  return { pre: ({ children }) => <ScrollableCode label={codeLabel}>{children}</ScrollableCode> };
}

// An option is one line inside a label, so its paragraph wrapper is dropped.
const inlineComponents: Components = { p: ({ children }) => <>{children}</> };

export function QuizMarkdown({
  markdown,
  codeLabel,
}: {
  markdown: string;
  codeLabel: string;
}): ReactElement {
  return (
    <div className="prose">
      <Markdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={["img"]}
        components={blockComponents(codeLabel)}
      >
        {markdown}
      </Markdown>
    </div>
  );
}

export function QuizInlineMarkdown({ markdown }: { markdown: string }): ReactElement {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      disallowedElements={["img"]}
      components={inlineComponents}
    >
      {markdown}
    </Markdown>
  );
}
