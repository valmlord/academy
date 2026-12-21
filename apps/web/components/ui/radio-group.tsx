"use client";

import { cn } from "cn";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import type * as React from "react";

// Mirrors design/system/proto.css `.choice-group` and `.radio`: a 1rem ring in --input; checked, the control
// is filled primary with a primary-foreground dot, as a checked checkbox is filled (README "RadioGroup and
// Checkbox", changed in #517). Focus is the global ring. The quiz review draws a chosen answer with
// the two exported class strings on plain spans, so both views share one look.

export const radioControlClassName =
  "mt-1 inline-grid size-4 shrink-0 cursor-[inherit] place-content-center rounded-full border border-input bg-background text-primary data-[state=checked]:border-primary data-[state=checked]:bg-primary";
export const radioDotClassName = "size-1.5 rounded-full bg-primary-foreground";

function RadioGroup({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Root>): React.JSX.Element {
  return (
    <RadioGroupPrimitive.Root
      data-slot="radio-group"
      className={cn("flex flex-col gap-3", className)}
      {...props}
    />
  );
}

function RadioGroupItem({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Item>): React.JSX.Element {
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-group-item"
      className={cn(radioControlClassName, className)}
      {...props}
    >
      <RadioGroupPrimitive.Indicator className={radioDotClassName} />
    </RadioGroupPrimitive.Item>
  );
}

export { RadioGroup, RadioGroupItem };
