import type { ReactElement } from "react";
import { srOnlyInlineClassName } from "@/components/lesson-steps/nav-list-styles";

// The ". " between the fields of a row, read but not shown (A72-19). A plain component, not a constant of a
// "use client" module: such a constant would reach a server component as a client reference, not a string.
export function FieldJoint(): ReactElement {
  return <span className={srOnlyInlineClassName}>. </span>;
}
