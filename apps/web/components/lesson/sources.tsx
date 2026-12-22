import type { ReactElement } from "react";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import { sourceCheckedLabel, sourcesHeading } from "@/lib/copy";
import type { SourceView } from "@/lib/course/view";

// design/pages/lesson, the sources block: each source a same-tab link with its check date. Omitted when
// no source survives the http(s) filter of the view (`#state-no-sources`).
// On the theory step (proto.css `.step-main .sources`) the block sits further from the text, under a rule, with a
// smaller heading, as the end of the step's reading.
const LAYOUTS = {
  tab: { block: "mt-10", heading: "text-xl" },
  step: { block: "mt-12 border-t border-border pt-8", heading: "text-lg" },
} as const;

export function Sources({
  sources,
  layout = "tab",
}: {
  sources: SourceView[];
  layout?: keyof typeof LAYOUTS;
}): ReactElement | null {
  if (sources.length === 0) return null;
  return (
    <div className={`max-w-[70ch] ${LAYOUTS[layout].block}`}>
      <h2 className={`font-semibold ${LAYOUTS[layout].heading}`}>{sourcesHeading}</h2>
      <ul className="mt-3 list-disc pl-5 text-sm [&>li+li]:mt-2">
        {sources.map((source) => (
          <li key={source.url}>
            <a href={source.url} className={inlineLinkClassName}>
              {source.title}
            </a>{" "}
            <span className="text-muted-foreground">{sourceCheckedLabel(source.checkedAt)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
