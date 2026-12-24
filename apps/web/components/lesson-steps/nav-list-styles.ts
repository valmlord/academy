// proto.css `.nav-list` and `.nav-link`, the rows of the rail and of the module's lessons Sheet: a row is a link at
// least 2.25rem tall (above the 24px target), text-sm 400, no underline; the current place is marked by weight, the
// accent surface and a 2px bar at its start edge, because the surface alone measures 1.090:1.
export const navListClassName = "m-0 flex list-none flex-col gap-0.5 p-0";
export const nestedNavListClassName = "mt-0.5 ml-5 border-l border-border pl-2";
export const navLinkClassName =
  "flex min-h-9 items-start gap-2 rounded-md px-3 py-2 text-sm text-foreground no-underline [overflow-wrap:anywhere] hover:bg-accent hover:text-accent-foreground aria-[current=page]:bg-accent aria-[current=page]:font-semibold aria-[current=page]:text-accent-foreground aria-[current=page]:shadow-[inset_2px_0_0_var(--foreground)]";
// proto.css `.rail-row`: a button row of the rail, `group` for its title's underline and its chevron.
export const railRowClassName =
  "group grid min-h-9 w-auto cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1.5 rounded-sm py-2 text-left text-sm xl:w-full";
// proto.css `.sr-only-inline`: hidden text that stays in its line, so the name holds exactly
// the visible title and the hidden status with no added space.
export const srOnlyInlineClassName =
  "text-[length:0] leading-[0] whitespace-nowrap [clip-path:inset(50%)]";
