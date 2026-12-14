// @vitest-environment node
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { entryPointKind, readSourceFiles } from "@/lib/entry-guard";

// Pages render their own <title> and nothing under app/ exports metadata; app/layout.tsx says why (#426). A text scan
// per file: it bans every metadata export, not only a title, and does not see which branch renders the <title>.

const METADATA_EXPORT =
  /^export\s+(?:const\s+|(?:async\s+)?function\s+|\{[^}]*\b)(?:metadata|generateMetadata)\b/m;
// The element with its expression, so a comment that names <title> does not count.
const TITLE_ELEMENT = /<title>\{/;
const NOT_FOUND_FILE = /\/not-found\.tsx$/;
// It always throws notFound(), so (app)/not-found.tsx renders its title.
const PAGE_WITHOUT_TITLE = "app/(app)/[...missing]/page.tsx";

const files = readSourceFiles(join(import.meta.dirname, "..")).filter((file) =>
  file.path.startsWith("app/"),
);

describe("page titles of apps/web", () => {
  it("come from a <title> in every page and not-found file, never from a metadata export", () => {
    const pages = files.filter(
      (file) => entryPointKind(file) === "page" || NOT_FOUND_FILE.test(file.path),
    );

    const metadataExports = files.filter((file) => METADATA_EXPORT.test(file.source));
    const untitledPages = pages.filter((file) => !TITLE_ELEMENT.test(file.source));

    expect({
      metadataExports: metadataExports.map((file) => file.path),
      untitledPages: untitledPages.map((file) => file.path),
    }).toEqual({ metadataExports: [], untitledPages: [PAGE_WITHOUT_TITLE] });
  });
});
