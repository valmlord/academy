import {
  FilePlusIcon,
  FolderPlusIcon,
  type LucideIcon,
  RefreshCwIcon,
  SearchIcon,
  TextSearchIcon,
} from "lucide-react";
import { Toolbar } from "radix-ui";
import { type ReactElement, useId } from "react";
import {
  environmentNotRunningReason,
  filesHeading,
  filesNotReadyText,
  newFileLabel,
  newFolderLabel,
  refreshFilesLabel,
  searchFilesLabel,
  searchInFilesLabel,
} from "@/lib/copy";
import { ToolButton } from "./tool-button";

// The "Файлы" region of the practice workspace (design/pages/lesson-practice/prototype.html). There is no way to read
// the working folder yet, so the tools are always disabled and the text stands where the tree will be.

const FILE_TOOLS: ReadonlyArray<{ label: string; icon: LucideIcon }> = [
  { label: newFileLabel, icon: FilePlusIcon },
  { label: newFolderLabel, icon: FolderPlusIcon },
  { label: searchFilesLabel, icon: SearchIcon },
  { label: searchInFilesLabel, icon: TextSearchIcon },
  { label: refreshFilesLabel, icon: RefreshCwIcon },
];

/** The tools and the tree, which the Sheet below 64rem shows too. */
export function FilesBody(): ReactElement {
  return (
    <div className="files-body">
      <Toolbar.Root
        orientation="horizontal"
        loop={false}
        aria-label={filesHeading}
        className="tree-tools"
        // Radix sets `outline: none` here, and after a mouse press Tab can stop on the toolbar itself.
        style={{ outline: undefined }}
      >
        {FILE_TOOLS.map(({ label, icon }) => (
          <ToolButton
            key={label}
            label={label}
            icon={icon}
            side="bottom"
            size="sm"
            note={environmentNotRunningReason}
            isDisabled
          />
        ))}
      </Toolbar.Root>
      <p className="px-3 py-2 text-sm text-muted-foreground">{filesNotReadyText}</p>
    </div>
  );
}

export function FilesRegion(): ReactElement {
  const headingId = useId();
  return (
    <section data-region aria-labelledby={headingId} className="workspace-files">
      <h2 id={headingId} className="sr-only">
        {filesHeading}
      </h2>
      <FilesBody />
    </section>
  );
}
