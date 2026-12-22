"use client";

import { type ReactElement, useState } from "react";
import { Button } from "@/components/ui/button";
import { collapsibleTriggerClassName } from "@/components/ui/collapsible";
import { outcomesHeading } from "@/lib/copy";

export interface OutcomesDisclosureProps {
  /** The id of the outcomes list, which the trigger controls. */
  id: string;
  headingLevel: 2 | 3;
  outcomes: string[];
}

// design/pages/catalog Components "Collapsible", proto.css `.outcomes`: the trigger is a ghost sm Button inside the
// heading, closed on load; the list stays in the DOM as `hidden`, so `aria-controls` names it in both states (the
// app's disclosure pattern). Not the Radix Collapsible: Radix 1.2.1 sets aria-controls only while open and unmounts
// the closed content. The negative margin lines the trigger's text up with the column (proto
// `:is(h2, h3) > .collapsible-trigger`).
export function OutcomesDisclosure({
  id,
  headingLevel,
  outcomes,
}: OutcomesDisclosureProps): ReactElement {
  const [isExpanded, setIsExpanded] = useState(false);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="flex flex-col gap-1">
      <Heading className="text-sm">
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
      </Heading>
      <ul id={id} hidden={!isExpanded} className="m-0 list-disc pl-6 text-sm [&>li+li]:mt-1">
        {outcomes.map((outcome) => (
          <li key={outcome}>{outcome}</li>
        ))}
      </ul>
    </div>
  );
}
