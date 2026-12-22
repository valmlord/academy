"use client";

import { type ReactElement, useState } from "react";
import { Button } from "@/components/ui/button";
import { collapsibleTriggerClassName } from "@/components/ui/collapsible";
import { outcomesHeading } from "@/lib/copy";

// Stand-in for #530's components/course/outcomes-disclosure.tsx, with its props, until main is merged here and the
// step header imports that one. proto.css `.outcomes`: a closed disclosure whose trigger is a ghost sm Button inside
// the heading; the list stays in the DOM as `hidden`, so `aria-controls` names it in both states (the app's
// disclosure pattern, components/lesson/outcomes.tsx says why not the Radix Collapsible).
export function OutcomesDisclosure({
  id,
  outcomes,
}: {
  id: string;
  headingLevel: 2;
  outcomes: string[];
}): ReactElement {
  const [isExpanded, setIsExpanded] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <h2 className="text-sm">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={isExpanded}
          aria-controls={id}
          className={`-ms-3 text-sm ${collapsibleTriggerClassName}`}
          onClick={() => setIsExpanded((value) => !value)}
        >
          {outcomesHeading}
        </Button>
      </h2>
      <ul id={id} hidden={!isExpanded} className="m-0 list-disc pl-6 text-sm [&>li+li]:mt-1">
        {outcomes.map((outcome) => (
          <li key={outcome}>{outcome}</li>
        ))}
      </ul>
    </div>
  );
}
