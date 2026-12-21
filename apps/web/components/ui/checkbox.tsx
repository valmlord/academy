"use client";

import { cn } from "cn";
import { CheckIcon } from "lucide-react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import type * as React from "react";

// Mirrors design/system/proto.css `.checkbox`: a 1rem box in --input, filled primary with a check mark
// when checked. Focus is the global ring. The quiz review draws a chosen answer with the two exported class
// strings, as it does with the radio's.

export const checkboxControlClassName =
  "mt-1 inline-grid size-4 shrink-0 cursor-[inherit] place-content-center rounded-sm border border-input bg-background data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground";
export const checkboxMarkClassName = "size-3.5";

function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>): React.JSX.Element {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(checkboxControlClassName, className)}
      {...props}
    >
      <CheckboxPrimitive.Indicator>
        <CheckIcon className={checkboxMarkClassName} aria-hidden />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
