"use client";

import { KeyboardIcon } from "lucide-react";
import { Fragment, type ReactElement } from "react";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { regionKeyList, regionKeysLabel } from "@/lib/copy";
import { ToolButton } from "./tool-button";

export interface RegionKeysProps {
  /** Where the panel opens: beside the strip, or under it where the strip is a row. */
  side: "left" | "bottom";
}

/** The "Клавиши" tool: the keys that move focus between the regions, in a panel that is not modal. */
export function RegionKeys({ side }: RegionKeysProps): ReactElement {
  return (
    <Popover>
      {/* The panel is a group, so the button must not promise the dialog Radix names by default. */}
      <PopoverTrigger asChild aria-haspopup={undefined}>
        <ToolButton label={regionKeysLabel} icon={KeyboardIcon} side="left" />
      </PopoverTrigger>
      {/* `group`: Radix's own `dialog` role would turn F6 off (region-cycle.tsx) in the panel that explains F6. */}
      <PopoverContent side={side} role="group" aria-label={regionKeysLabel}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2">
          {regionKeyList.map(({ keys, action }) => (
            <Fragment key={action}>
              <dt className="flex flex-wrap items-start gap-1">
                {keys.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </dt>
              <dd>{action}</dd>
            </Fragment>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}
