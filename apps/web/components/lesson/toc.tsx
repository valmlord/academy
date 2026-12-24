"use client";

import { cn } from "cn";
import { ChevronDownIcon, ListIcon } from "lucide-react";
import { type MouseEvent, type ReactElement, useId, useState } from "react";
import {
  navLinkClassName,
  navListClassName,
  railRowClassName,
} from "@/components/lesson-steps/nav-list-styles";
import type { Section } from "@/components/markdown/headings";
import { tableOfContentsHeading } from "@/lib/copy";

// design/pages/lesson F7.3, AC18: a link (click or Enter) focuses its h2 (tabindex -1) and scrolls it into
// view without the browser's jump, so the URL gains no hash.
function focusSection(event: MouseEvent<HTMLAnchorElement>, id: string): void {
  const heading = document.getElementById(id);
  if (heading === null) return;
  event.preventDefault();
  heading.focus();
  heading.scrollIntoView();
}

// The theory step's own row of the rail (reference-structure.md A764-2), proto.css `.rail-toc`: closed on every load,
// it opens the list in place. The list stays in the DOM as `hidden`, so `aria-controls` names it in both states.
export function LessonContents({ sections }: { sections: Section[] }): ReactElement | null {
  const [isOpen, setOpen] = useState(false);
  const listId = useId();
  if (sections.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={listId}
        className={railRowClassName}
        onClick={() => setOpen((value) => !value)}
      >
        <ListIcon className="size-4" />
        <span className="underline-offset-[0.2em] group-hover:underline">
          {tableOfContentsHeading}
        </span>
        <ChevronDownIcon className="size-4 transition-transform duration-150 ease-[cubic-bezier(0.2,0,0,1)] group-aria-expanded:rotate-180 motion-reduce:transition-none" />
      </button>
      <ol
        role="list"
        id={listId}
        hidden={!isOpen}
        // The list's own `flex` would win over the `hidden` attribute.
        className={isOpen ? cn(navListClassName, "pl-3") : "hidden"}
      >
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
