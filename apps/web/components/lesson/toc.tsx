"use client";

import { cn } from "cn";
import type { MouseEvent, ReactElement } from "react";
import { navLinkClassName, navListClassName } from "@/components/lesson-steps/nav-list-styles";
import type { Section } from "@/components/markdown/headings";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import { tableOfContentsHeading } from "@/lib/copy";

// design/pages/lesson F7.3, AC18: a link (click or Enter) focuses its h2 (tabindex -1) and scrolls it into
// view without the browser's jump, so the URL keeps `?tab=` and gains no hash.
function focusSection(event: MouseEvent<HTMLAnchorElement>, id: string): void {
  const heading = document.getElementById(id);
  if (heading === null) return;
  event.preventDefault();
  heading.focus();
  heading.scrollIntoView();
}

export function TableOfContents({
  sections,
  className = "mb-6",
}: {
  sections: Section[];
  /** The theory step draws it as a bordered block that the rail replaces from 80rem. */
  className?: string;
}): ReactElement | null {
  if (sections.length === 0) return null;
  return (
    <nav aria-labelledby="toc-heading" className={cn("text-sm", className)}>
      <h2 id="toc-heading" className="text-sm font-semibold">
        {tableOfContentsHeading}
      </h2>
      <ol className="mt-2 list-decimal pl-5">
        {sections.map((section) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              className={inlineLinkClassName}
              onClick={(event) => focusSection(event, section.id)}
            >
              {section.text}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

// The rail's table of contents on the theory step (proto.css `.rail-section`): the same links as rows of the
// rail's list,
// inside the rail's own `nav`, so a list named by its heading rather than a second landmark.
export function RailTableOfContents({ sections }: { sections: Section[] }): ReactElement | null {
  if (sections.length === 0) return null;
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-6">
      <h2 id="rail-toc-heading" className="text-sm font-semibold">
        {tableOfContentsHeading}
      </h2>
      <ol role="list" aria-labelledby="rail-toc-heading" className={cn(navListClassName, "-mx-3")}>
        {sections.map((section) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              className={navLinkClassName}
              onClick={(event) => focusSection(event, section.id)}
            >
              {section.text}
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}
